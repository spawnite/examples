import { useFrame } from "@react-three/fiber";
import {
    useActiveQualityLevel,
    useParticles,
    useWorld,
} from "@spawnite/engine";
import { cosine, sine } from "@spawnite/engine/core";
import { inverseExposure } from "@spawnite/engine/nodes";
import { useEffect, useMemo } from "react";
import {
    BufferGeometry,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    IcosahedronGeometry,
    InstancedMesh,
    Matrix4,
    Mesh,
    Quaternion,
    Vector3,
} from "three";
import {
    abs,
    dot,
    float,
    Fn,
    instanceIndex,
    mix,
    normalView,
    positionViewDirection,
    pow,
    saturate,
    sin,
    smoothstep,
    uv,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { readBloomBeads, readBloomBurst, readBloomDust } from "./courtEffects";
import { isLowQuality } from "./effectLook";
import {
    bloomBeadLife,
    bloomCounts,
    countDustWavesInFrame,
    createDrawnBloom,
    isBloomBurstFrame,
    pearlBloomCards,
    petalCount,
    readBloomPace,
    readBloomSeconds,
    readPetalTurn,
    writePearlBloom,
} from "./pearlBloom";
import {
    createEffectCardMeshes,
    holdHidden,
    writeEffectCardMeshes,
} from "./pointCards";
import { PointEffectName, type PlayedPoint } from "./pointEffectDefinitions";
import {
    createEffectClock,
    isPointPlaying,
    takeBallOnCue,
    tickEffectClock,
    type PointEffectViewProps,
} from "./pointPlay";

//  The pearl bloom's meshes: twelve shell petals in one instanced draw,
//  the pearl in one, and the cards its timeline names, each built hidden
//  and kept mounted, and its beads and burst played through the court's
//  particles. The petals and the pearl are unlit: their colour is a
//  pearl's sheen, with pink and blue reflections held through the
//  frame's exposure as the glow cards are.

const ivory = vec3(1, 0.87, 0.75);
const blush = vec3(1, 0.065, 0.46);
const ice = vec3(0.17, 0.77, 1.08);

/** How far toward the rim a surface faces the eye: 0 facing it, 1 edge
 *  on, raised to `power`. */
function readRimShare(power: number) {
    return pow(
        float(1).sub(saturate(abs(dot(normalView, positionViewDirection)))),
        power,
    );
}

/** Pink to icy blue across the shell, with fine ivory ridges and
 *  warm light rising from the pearl. All twelve fade in one draw. */
function createPetalMaterial() {
    const material = new MeshBasicNodeMaterial({
        side: DoubleSide,
        alphaHash: true,
        toneMapped: false,
        name: "Pearl bloom petal",
    });
    material.colorNode = Fn(() => {
        const rim = readRimShare(1.5);
        const across = uv().x;
        const along = uv().y;
        const hue = sin(
            across.mul(6).add(float(instanceIndex).mul(1.73)).add(along.mul(3)),
        )
            .mul(0.5)
            .add(0.5);
        const sheen = mix(blush, ice, hue.mul(0.85).add(rim.mul(0.15)));
        const ribs = sin(across.mul(Math.PI * 13))
            .mul(0.5)
            .add(0.5);
        const edge = smoothstep(0.41, 0.5, abs(across.sub(0.5)));
        const base = smoothstep(0.08, 0.55, along).oneMinus();
        const shell = mix(sheen, vec3(1.65, 0.52, 0.31), base);
        const shine = ribs.pow2().pow2().mul(0.52).add(edge).add(rim);
        return shell
            .mul(ribs.mul(0.56).add(0.83))
            .add(ivory.mul(shine.mul(1.24).add(base.mul(0.55))))
            .mul(inverseExposure);
    })();
    return material;
}

/** A soft blue reflection opposite a compact warm highlight. View-space
 *  lighting keeps the sphere legible even in the unlit preview. */
function createPearlMaterial() {
    const material = new MeshBasicNodeMaterial({
        toneMapped: false,
        name: "Pearl bloom pearl",
    });
    material.colorNode = Fn(() => {
        const rim = readRimShare(1);
        const facing = saturate(dot(normalView, vec3(0.44, -0.2, 0.875)));
        const glint = facing.pow2().pow2().pow2();
        const shade = mix(vec3(0.36, 0.085, 0.2), ivory, facing);
        const reflection = saturate(dot(normalView, vec3(-0.73, -0.18, 0.66)));
        const shell = shade.add(ice.mul(reflection.pow2().pow2().mul(0.88)));
        return mix(shell, blush, rim.mul(0.65))
            .add(
                ivory.mul(
                    rim.pow2().mul(2.1).add(glint.pow2().pow2().mul(4.5)),
                ),
            )
            .add(
                vec3(1.8, 0.64, 0.19).mul(
                    saturate(normalView.y.negate()).pow2().pow2(),
                ),
            )
            .mul(inverseExposure);
    })();
    return material;
}

/** Steps along a petal and across it. */
const petalRows = 10;
const petalColumns = 6;

/** A shell petal a metre long and a metre wide, its base at the origin,
 *  growing up +y, as wide as it is across z, its edges cupped in toward
 *  -x, the flower's middle, and its tip curled out toward +x. */
function createPetalGeometry() {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let row = 0; row <= petalRows; row += 1) {
        const along = row / petalRows;
        //  Narrow at the base, widest past the middle, rounded to the tip.
        const halfWidth = 0.5 * Math.sin(Math.PI * along ** 0.8);
        for (let column = 0; column <= petalColumns; column += 1) {
            const across = (column / petalColumns) * 2 - 1;
            const cup =
                (1 - across * across) * 0.16 * Math.sin(Math.PI * along);
            positions.push(
                cup + 0.14 * along * along,
                along,
                across * halfWidth,
            );
            uvs.push(column / petalColumns, along);
        }
    }
    const width = petalColumns + 1;
    for (let row = 0; row < petalRows; row += 1)
        for (let column = 0; column < petalColumns; column += 1) {
            const at = row * width + column;
            indices.push(
                at,
                at + width,
                at + 1,
                at + 1,
                at + width,
                at + width + 1,
            );
        }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

/** The bloom's meshes, hidden: its petals, its pearl and its cards. */
function createPearlBloomMeshes() {
    const petals = new InstancedMesh(
        createPetalGeometry(),
        createPetalMaterial(),
        petalCount,
    );
    const pearl = new Mesh(
        new IcosahedronGeometry(1, 4),
        createPearlMaterial(),
    );
    petals.name = "pearl-bloom-petals";
    pearl.name = "pearl-bloom-pearl";
    for (const mesh of [petals, pearl]) {
        mesh.frustumCulled = false;
        mesh.visible = false;
        mesh.castShadow = false;
    }
    return {
        petals,
        pearl,
        cards: createEffectCardMeshes(pearlBloomCards),
    };
}

/** A copy of each of the bloom's meshes, for the loading screen to draw once
 *  so a point's first frame builds no pipeline and uploads no sprite. */
export function createPearlBloomCopies() {
    const { petals, pearl, cards } = createPearlBloomMeshes();
    return [petals, pearl, ...cards];
}

/** The beads' pearl pink, the burst's ivory and the dust's pale pearl,
 *  past 1 for the bloom. */
const beadGlow = new Color(1, 0.8, 0.9).multiplyScalar(2.2);
const burstGlow = new Color(1, 0.94, 0.86).multiplyScalar(2.8);
const dustGlow = new Color(1, 0.92, 0.96).multiplyScalar(1.6);

/** Each part's effect and glow. */
const bloomParts = {
    beads: { read: readBloomBeads, glow: beadGlow },
    burst: { read: readBloomBurst, glow: burstGlow },
    dust: { read: readBloomDust, glow: dustGlow },
};

/** Scratch for each petal's place. */
const petalBase = new Vector3();
const petalScale = new Vector3();
const petalLean = new Quaternion();
const petalTurn = new Quaternion();
const petalMatrix = new Matrix4();
const columnIndex = pearlBloomCards.findIndex((card) => card.name === "column");
const ringIndex = pearlBloomCards.findIndex(
    (card) => card.name === "team-ring",
);
const upAxis = new Vector3(0, 1, 0);
const leanAxis = new Vector3(0, 0, 1);

/** The pearl bloom: its pearl, petals and cards each frame by
 *  `pearlBloom.ts`'s timeline, its beads as it starts and its burst on the
 *  frame its pearl bursts. */
export function PearlBloomView({ play, idleAge }: PointEffectViewProps) {
    const world = useWorld();
    const particles = useParticles();
    const isLow = isLowQuality(useActiveQualityLevel());
    const bloom = useMemo(() => {
        const meshes = createPearlBloomMeshes();
        return {
            meshes,
            //  Each mesh it shows, which an idle frame keeps hidden.
            shown: [meshes.petals, meshes.pearl, ...meshes.cards],
            drawn: createDrawnBloom(),
            clock: createEffectClock(play),
            lastAge: -Infinity,
            //  Each mesh is built hidden.
            isHidden: true,
        };
    }, [play]);
    useEffect(
        () => () => {
            const { petals, pearl, cards } = bloom.meshes;
            for (const mesh of [petals, pearl, ...cards]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
            petals.dispose();
        },
        [bloom],
    );
    useFrame((_state, delta) => {
        const { clock, meshes, drawn } = bloom;
        const name = PointEffectName.PearlBloom;
        const { point } = play;
        //  Until just before the next serve, as the match's pause runs: a
        //  pause too short for the whole bloom plays it faster, and throws
        //  no bead that would outlive it.
        const seconds = readBloomSeconds(point.pauseSeconds);
        const pace = readBloomPace(point.pauseSeconds);
        if (tickEffectClock(clock, { play, name, delta })) {
            bloom.lastAge = -Infinity;
            if (seconds / pace >= bloomBeadLife.max)
                spawnAtPearl(point, "beads");
        }
        const elapsed = (clock.elapsed - clock.startedAt) * pace;
        // Keep the real open pose in inspection. Holding it must never
        // replay a burst, particle wave or scoring cue.
        const held = elapsed >= seconds ? idleAge : undefined;
        const age = held ?? elapsed;
        const isPlaying = held === undefined && isPointPlaying(play, name);
        const isCue = isPlaying && takeBallOnCue(world, play, age);
        if (isPlaying && isBloomBurstFrame(bloom.lastAge, age, seconds, pace))
            spawnAtPearl(point, "burst");
        const waves = isPlaying
            ? countDustWavesInFrame(bloom.lastAge, age, seconds, pace)
            : 0;
        for (let wave = 0; wave < waves; wave += 1) spawnAtPearl(point, "dust");
        bloom.lastAge = age;
        //  Past its seconds the bloom draws nothing, so once its meshes
        //  are hidden, an idle frame writes none.
        const isOver = age >= seconds;
        if (isOver && bloom.isHidden) {
            holdHidden(bloom.shown);
            return;
        }
        bloom.isHidden = isOver;
        writePearlBloom(drawn, {
            age,
            point,
            //  The ball goes on the first frame, inside the swap's flash.
            flashAgeLimit: isCue ? 0 : Infinity,
        });
        // The tall scoring beam reaches beyond the studio backdrop.
        // Keep the burst, ring and halo, and the full column in play.
        if (idleAge !== undefined) {
            drawn.cards[columnIndex].opacity = 0;
            // The studio floor is solid. As the pearl swells, lift its
            // equator and the shell with it, keeping the ring on the floor.
            drawn.pearl.y = Math.max(drawn.pearl.y, drawn.pearl.radius);
            drawn.petals.y = drawn.pearl.y;
        }
        writeEffectCardMeshes(pearlBloomCards, meshes.cards, {
            drawn: drawn.cards,
            side: point.side,
        });
        // The studio's bright floor washes out the additive ring.
        if (idleAge !== undefined && meshes.cards[ringIndex].visible)
            meshes.cards[ringIndex].material.color.multiplyScalar(2.6);
        const { pearl } = meshes;
        pearl.visible = drawn.pearl.opacity > 0;
        pearl.position.set(drawn.pearl.x, drawn.pearl.y, drawn.pearl.z);
        pearl.scale.setScalar(drawn.pearl.radius);
        const { petals } = meshes;
        const shape = drawn.petals;
        petals.visible = shape.opacity > 0;
        if (!petals.visible) return;
        petals.material.opacity = shape.opacity;
        petalScale.set(shape.width, shape.length, shape.width);
        //  Each petal leans out from straight up, then turns to its place.
        petalLean.setFromAxisAngle(leanAxis, -shape.tilt);
        for (let index = 0; index < petalCount; index += 1) {
            const turn = readPetalTurn(shape, index);
            petalTurn.setFromAxisAngle(upAxis, -turn);
            petalBase.set(
                shape.x + shape.spread * cosine(turn),
                shape.y,
                shape.z + shape.spread * sine(turn),
            );
            petalMatrix.compose(
                petalBase,
                petalTurn.multiply(petalLean),
                petalScale,
            );
            petals.setMatrixAt(index, petalMatrix);
        }
        petals.instanceMatrix.needsUpdate = true;
    });

    /** Throws the bloom's beads, its burst or a wave of its dust out of
     *  the pearl. */
    function spawnAtPearl(point: Readonly<PlayedPoint>, part: BloomPart) {
        const counts = bloomCounts[part];
        const { read, glow } = bloomParts[part];
        particles.spawn(read(), {
            at: { x: point.x, y: point.y, z: point.z },
            color: glow,
            count: isLow ? counts.low : counts.full,
        });
    }

    const { petals, pearl, cards } = bloom.meshes;
    return (
        <>
            <primitive object={petals} />
            <primitive object={pearl} />
            {cards.map((mesh) => (
                <primitive key={mesh.uuid} object={mesh} />
            ))}
        </>
    );
}

/** A part of the bloom played through the court's particles. */
type BloomPart = keyof typeof bloomCounts;
