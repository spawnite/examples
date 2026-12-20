import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
    DataTexture,
    NearestFilter,
    SRGBColorSpace,
    type Sprite as ThreeSprite,
} from "three";
import {
    playSound,
    readTrait,
    TransformTrait,
    useEntity,
    useParticles,
    useWorld,
    WarmCopies,
} from "@spawnite/engine";
import { arrowLoose3 } from "@spawnite/assets/sounds";
import { particles } from "../kits/diorama-village";
import {
    HayknotAct,
    HayknotTrait,
    hayknotVariants,
    peaHeight,
    readPeaAlong,
    readPeaLine,
    type HayknotState,
    type PeaShot,
} from "../hayknots";
import { findGroundMaterial } from "../views/groundMaterial";
import { SurfaceMaterial } from "../worldDamage";

/** A pea in the greens of the sheet's own, eight texels across: the dark
 *  outline, the shade, the body and the shine. */
const peaPicture = [
    "..oooo..",
    ".osbbbo.",
    "osbhhbbo",
    "osbhbbbo",
    "ossbbbbo",
    "osssbbso",
    ".osssso.",
    "..oooo..",
];
type PeaColours = Record<string, readonly number[]>;
const greenPea: PeaColours = {
    ".": [0, 0, 0, 0],
    o: [24, 48, 16, 255],
    s: [120, 176, 48, 255],
    b: [196, 238, 110, 255],
    h: [236, 252, 180, 255],
};
const purplePea: PeaColours = {
    ".": [0, 0, 0, 0],
    o: [38, 18, 62, 255],
    s: [134, 82, 196, 255],
    b: [204, 162, 250, 255],
    h: [240, 222, 255, 255],
};

/** The most peas a volley holds. */
const peasDrawn = 3;

/** Metres a drawn pea is across: half again the pod's, so it reads at a
 *  run. */
const peaSize = 0.3;
/** Metres before the pod's middle the peas are first seen, at its mouth. */
const mouth = 0.45;
/** Metres a pea flies from one kick of the ground to the next. */
const kickMetres = 0.6;
const kickColours = { grass: ["#8fbf4a", "#a9cf5c"], bare: ["#b89a6a"] };
const burstColour = "#f6e6b2";

/** The small pea left in the pod, which hops out as it droops: how far it
 *  rolls, how high it hops, and the seconds it waits, rolls and lies. */
const lastPea = {
    size: 0.2,
    metres: 0.9,
    hop: 0.28,
    waitSeconds: 0.35,
    rollSeconds: 0.6,
};

/** The peas a snap pea spits down its line: each kicks up the ground it
 *  passes and bursts where it lands, and a last small one hops out after.
 *  Mount it in the pea's `Views`. */
export function PeaVolley({ purple }: { purple: boolean }) {
    const world = useWorld();
    const entity = useEntity();
    const effects = useParticles();
    const peasRef = useRef<(ThreeSprite | null)[]>([]);
    const lastRef = useRef<ThreeSprite>(null);
    //  How many kicks each pea has made down its line, Infinity once it has
    //  burst. A volley already under way as this mounts kicks up nothing.
    const kicksRef = useRef<{ lash?: number; kicks: number[] }>({ kicks: [] });
    const texture = useMemo(
        () => createPeaTexture(purple ? purplePea : greenPea),
        [purple],
    );
    useEffect(() => () => texture.dispose(), [texture]);
    useFrame(() => {
        const pea = readTrait(entity, HayknotTrait);
        const at = entity.get(TransformTrait)?.position;
        const shot = pea && hayknotVariants[pea.variant].shot;
        if (!at || !shot) return;
        const flown = kicksRef.current;
        flown.lash ??= pea.lashes;
        if (flown.lash !== pea.lashes) {
            flown.lash = pea.lashes;
            flown.kicks = Array.from({ length: shot.peas }, () => 0);
        }
        for (let index = 0; index < shot.peas; index++) {
            const sprite = peasRef.current[index];
            if (!sprite) continue;
            const line = readPeaLine(shot, index, pea, lineScratch);
            const place = (along: number) => ({
                x: at.x + line.x * along,
                y: at.y,
                z: at.z + line.z * along,
            });
            const along = readFlown(shot, index, pea);
            const isStruck = (pea.spentPeas & (1 << index)) !== 0;
            const isOver = isStruck || along >= line.reach;
            sprite.visible = along >= mouth && !isOver;
            sprite.position.set(line.x * along, peaHeight, line.z * along);
            const kicks = flown.kicks[index] ?? Infinity;
            if (along < 0 || kicks === Infinity) continue;
            if (kicks === 0)
                playSound(arrowLoose3, {
                    pitch: [1.1 + index * 0.1, 1.15 + index * 0.1],
                    volume: 0.7,
                });
            if (isOver) {
                flown.kicks[index] = Infinity;
                const end = place(Math.min(along, line.reach));
                effects.spawn(particles.meleePuff, {
                    at: { ...end, y: at.y + peaHeight },
                    count: 10,
                    color: burstColour,
                });
                kick(end, 3);
                continue;
            }
            if (along < kicks * kickMetres) continue;
            flown.kicks[index] = Math.floor(along / kickMetres) + 1;
            if (along >= mouth) kick(place(along), 1);
        }
        drawLastPea(lastRef.current, pea);
        /** Throws up the ground's own bits at `point`, along the line. */
        function kick(
            point: { x: number; y: number; z: number },
            tufts: number,
        ) {
            const isGrass =
                findGroundMaterial(world, point) === SurfaceMaterial.Grass;
            const colours = isGrass ? kickColours.grass : kickColours.bare;
            for (let tuft = 0; tuft < tufts; tuft++)
                effects.spawn(
                    isGrass ? particles.gustStreaks : particles.gustGrit,
                    {
                        at: { ...point, y: point.y + 0.15 },
                        count: 3,
                        color: colours[tuft % colours.length],
                        direction: {
                            x: lineScratch.x,
                            y: 0.8,
                            z: lineScratch.z,
                        },
                    },
                );
        }
    });
    return (
        <>
            {Array.from({ length: peasDrawn }, (_, index) => (
                <sprite
                    key={index}
                    ref={(sprite) => {
                        peasRef.current[index] = sprite;
                    }}
                    scale={peaSize}
                    visible={false}
                >
                    <spriteMaterial map={texture} alphaTest={0.5} />
                </sprite>
            ))}
            <sprite ref={lastRef} scale={lastPea.size} visible={false}>
                <spriteMaterial map={texture} alphaTest={0.5} />
            </sprite>
            {/*  The peas stand hidden until a volley, and a compile skips a
                 hidden object, so this copy builds their shader under the
                 loading screen rather than at the first volley. */}
            <WarmCopies>
                <sprite>
                    <spriteMaterial map={texture} alphaTest={0.5} />
                </sprite>
            </WarmCopies>
        </>
    );
}

const lineScratch = { x: 0, z: 0, reach: 0 };

/** Metres down the line pea `index` of `pea`'s volley is: below 0 before it
 *  flies, Infinity once the volley is over. */
function readFlown(flight: PeaShot, index: number, pea: HayknotState) {
    if (pea.act === HayknotAct.Lash)
        return readPeaAlong(flight, index, pea.seconds);
    return pea.act === HayknotAct.Recover ? Infinity : -1;
}

/** Puts the last small pea where its hop out of the drooping pod has it: two
 *  bounces, then it lies until the pod stirs. */
function drawLastPea(sprite: ThreeSprite | null, pea: HayknotState) {
    if (!sprite) return;
    const rolled = (pea.seconds - lastPea.waitSeconds) / lastPea.rollSeconds;
    sprite.visible =
        pea.act === HayknotAct.Recover &&
        rolled >= 0 &&
        pea.seconds < hayknotVariants[pea.variant].pauseSeconds;
    if (!sprite.visible) return;
    const share = Math.min(1, rolled);
    const along = mouth + lastPea.metres * share;
    const hop =
        share < 0.6
            ? Math.sin((share / 0.6) * Math.PI)
            : 0.35 * Math.sin(((share - 0.6) / 0.4) * Math.PI);
    sprite.position.set(
        pea.facingX * along,
        lastPea.size / 2 + lastPea.hop * hop,
        pea.facingZ * along,
    );
}

/** The pea's picture as a texture, its first row at the top. */
function createPeaTexture(peaColours: PeaColours) {
    const size = peaPicture.length;
    const texels = [...peaPicture]
        .reverse()
        .flatMap((row) => row.split("").flatMap((texel) => peaColours[texel]));
    const texture = new DataTexture(new Uint8Array(texels), size, size);
    texture.magFilter = texture.minFilter = NearestFilter;
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}
