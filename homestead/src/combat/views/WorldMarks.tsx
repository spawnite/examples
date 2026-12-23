import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    Color,
    DataTexture,
    InstancedBufferAttribute,
    Matrix4,
    NearestFilter,
    Quaternion,
    Vector3,
    type InstancedMesh,
} from "three";
import {
    cameraFar,
    cameraNear,
    float,
    instancedBufferAttribute,
    perspectiveDepthToViewZ,
    positionView,
    texture,
    viewportDepthTexture,
    viewportSharedTexture,
} from "three/tsl";
import { MeshLambertNodeMaterial } from "three/webgpu";
import {
    axeFell,
    bottleClink,
    bruteSlam,
    crit,
    emberBurst,
    heavySmash,
    impactDirt1,
    impactDirt2,
    impactDirt3,
    impactRock1,
    impactRock2,
    impactRock3,
    impactWood1,
    impactWood2,
    impactWood3,
    rockCrack,
    shatter,
    stepGrass1,
    stepGrass2,
    stepGrass3,
} from "@spawnite/assets/sounds";
import leafBurst from "@spawnite/assets/particles/leaf-burst.json";
import impactSparks from "@spawnite/assets/particles/impact-sparks.json";
import {
    CoverClearing,
    playSound,
    readGameSeconds,
    readTrait,
    useEntity,
    useEvent,
    useParticles,
    usePixelTexture,
    useWorld,
    type PixelTextureMaps,
    type PlaySoundOptions,
} from "@spawnite/engine";
import effectWoodChips from "../particles/wood-chips.json";
import { particles } from "../kits/diorama-village";
import { hitEffects, markEffects } from "../hitFeel";
import {
    Burst,
    HitKind,
    measureMarkLayers,
    measureWornSize,
    readMarkRule,
    readMarkStrength,
    readWearThreshold,
    stagedPictures,
    SurfaceMaterial,
    SurfaceSound,
    SurfaceStruckEvent,
    worldDamageTuning,
    WorldMarksTrait,
    wornPictures,
    type Mark,
} from "../worldDamage";
import {
    linePictures,
    MarkPicture,
    markVariants,
    readCardTurn,
    readSlants,
    sweepPictures,
} from "../damage/markCards";
import { useCutClearings } from "./cutClearings";
import { readCutTexels, readMarkLooks } from "./markPictures";

/** Every effect the marks' bursts play, which the scene's `Particles` must
 *  hold beside its own. */
export const worldMarkEffects: readonly object[] = [leafBurst, impactSparks];

/** Cards each picture's draw holds: the cap, and the marks fading out. */
const capacity = worldDamageTuning.mostMarks + 96;

const facing = new Quaternion();
const roll = new Quaternion();
const place = new Vector3();
const scale = new Vector3();
const normal = new Vector3();
const matrix = new Matrix4();
const zAxis = new Vector3(0, 0, 1);
const xAxis = new Vector3(1, 0, 0);
const quarterTurn = Math.PI / 2;
const shade = new Color();
/** How much darker each blow of wear draws a mark. */
const wearShade = 0.12;
//  The play camera meets a wall's face at a slant and mostly in shade, so
//  a chip the size of the ground's reads as a speck there.
/** How much larger a mark draws on an upright face than its rule says. */
const uprightScale = 1.4;

/** Writes `mark`'s card into `matrix`: on its face, turned its roll about
 *  it, grown by its wear, shrinking away as it fades, a ground mark lifted
 *  by its `layer` over the older ones it overlaps. */
function composeMark(mark: Mark, layer: number) {
    normal.set(mark.normalX, mark.normalY, mark.normalZ);
    facing.setFromUnitVectors(zAxis, normal);
    //  Turned by quarter turns only, so the card's texels keep the grid of
    //  the pixel ground and walls under it; a line's turn between them
    //  draws the picture painted at that slant.
    roll.setFromAxisAngle(
        zAxis,
        readCardTurn(mark.picture, mark.rollRadians).quarterTurns * quarterTurn,
    );
    facing.multiply(roll);
    const left =
        mark.fadeSeconds < 0
            ? 1
            : Math.max(0, 1 - mark.fadeSeconds / worldDamageTuning.fadeSeconds);
    const upright = Math.abs(mark.normalY) < 0.5 ? uprightScale : 1;
    //  A staged picture draws at its most worn size from its first blow,
    //  and its wear shows its stages, so its texels stay the wall's.
    const size = stagedPictures.has(mark.picture)
        ? measureWornSize({ size: mark.size, wear: mostWear }) * left
        : (markEffects.wear ? measureWornSize(mark) : mark.size) *
          left *
          upright;
    //  A ground mark over the older ones it overlaps, so the newer draws
    //  over the older in the depth test; each card on a face a hair off it
    //  by its id, so two there never fight.
    const lift =
        mark.normalY >= 0.5
            ? layer * worldDamageTuning.layerLift
            : (mark.id % 16) * 0.0015;
    return matrix.compose(
        place.set(
            mark.x + normal.x * lift,
            mark.y + normal.y * lift,
            mark.z + normal.z * lift,
        ),
        facing,
        scale.set(size, size, size),
    );
}

const { mostWear } = worldDamageTuning;

/** Metres past a mark's texel, from the camera, the surface under it may
 *  lie: the card's lift off its face, met at a slant, and no more. */
const surfaceReach = 0.15;

//  Shared by every look: three copies the screen once a render per node.
const sceneDepth = viewportDepthTexture();
const sceneColor = viewportSharedTexture().rgb;

/** A look's material: its texels cut out at their edges, and at the
 *  stages its wear has not reached, and drawn only where a surface lies
 *  just behind, so no texel hangs in the air past a wall's top, a broken
 *  prop or a ledge, while one may run on over a neighbour that touches.
 *  Each card's strength mixes it with the scene drawn behind it, never
 *  with another mark, so where a weathered cut crosses another the newer
 *  shows at its own strength, one depth. It reads the scene's depth and
 *  colour, so it draws after everything opaque. */
//  ponytail: the engine's decals lack this clip, and it moves there
//  once they have it. A perspective camera only.
export function createMarkMaterial(
    maps: PixelTextureMaps,
    wear: InstancedBufferAttribute,
    strength: InstancedBufferAttribute,
    isStaged: boolean,
) {
    const material = new MeshLambertNodeMaterial({
        map: maps.map,
        normalMap: maps.normalMap,
        normalScale: maps.normalScale,
        transparent: true,
        //  A newer ground mark stands a layer over the older ones it
        //  overlaps, so the depth test keeps the newer wherever they cross.
        depthWrite: true,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
    });
    const alpha = texture(maps.map).a;
    const threshold = isStaged
        ? float(readWearThreshold(0)).sub(
              instancedBufferAttribute<"float">(wear, "float").div(
                  mostWear + 1,
              ),
          )
        : float(0.5);
    const behind = perspectiveDepthToViewZ(
        sceneDepth,
        cameraNear,
        cameraFar,
    ).negate();
    const isOnSurface = behind
        .sub(positionView.z.negate())
        .lessThan(surfaceReach);
    material.maskNode = isOnSurface.and(alpha.greaterThan(threshold));
    //  A texel that shows draws whole, whichever stage its alpha holds.
    material.opacityNode = float(1).div(alpha.max(1 / 255));
    material.backdropNode = sceneColor;
    material.backdropAlphaNode = float(1).sub(
        instancedBufferAttribute<"float">(strength, "float"),
    );
    return material;
}

/** One look of a picture: its variant, and the slant it is painted at. */
interface MarkLook {
    picture: MarkPicture;
    variant: number;
    slant: number;
}

/** Whether `mark` draws as `look`: with the variants off, every mark takes
 *  its picture's first look. */
function isDrawnAs(mark: Mark, look: MarkLook) {
    if (mark.picture !== look.picture) return false;
    const variant =
        markEffects.variants || sweepPictures.has(mark.picture)
            ? mark.variant
            : 0;
    const { slant } = readCardTurn(mark.picture, mark.rollRadians);
    return variant === look.variant && slant === look.slant;
}

/** Each mark's layer for the marks last read, measured once a change for
 *  every draw. */
let layered: { marks: readonly Mark[] | null; layers: Uint8Array } = {
    marks: null,
    layers: new Uint8Array(0),
};

function readLayers(marks: readonly Mark[]) {
    if (layered.marks !== marks)
        layered = { marks, layers: measureMarkLayers(marks) };
    return layered.layers;
}

/** The pictures whose strength is read each frame: the cuts, which
 *  weather, and the worn patches, whose strength a tuner may change. */
const agedPictures: ReadonlySet<MarkPicture> = new Set([
    ...linePictures,
    ...Object.values(wornPictures),
]);

/** What `PictureDraw` takes: its look, and the width its cuts are
 *  painted at. */
interface PictureDrawProps extends MarkLook {
    texels: number;
}

/** One look's marks: a single instanced draw of every card of it, its
 *  cards written again only when the world's marks change, each darker
 *  for its wear, or a staged one further spread, and a cut's strength
 *  read each frame from its age. */
const PictureDraw = memo(function PictureDraw({
    texels,
    ...look
}: PictureDrawProps) {
    const world = useWorld();
    const holder = useEntity();
    const meshRef = useRef<InstancedMesh>(null);
    const seenRef = useRef<readonly Mark[] | null>(null);
    const drawnRef = useRef<Mark[]>([]);
    const maps = usePixelTexture(
        readMarkLooks(texels)[look.picture][look.slant][look.variant],
    );
    const isStaged = stagedPictures.has(look.picture);
    const isAged = agedPictures.has(look.picture);
    const wears = useMemo(
        () => new InstancedBufferAttribute(new Float32Array(capacity), 1),
        [],
    );
    const strengths = useMemo(
        () =>
            new InstancedBufferAttribute(new Float32Array(capacity).fill(1), 1),
        [],
    );
    const material = useMemo(
        () => createMarkMaterial(maps, wears, strengths, isStaged),
        [maps, wears, strengths, isStaged],
    );
    useEffect(() => () => material.dispose(), [material]);
    useFrame(() => {
        const mesh = meshRef.current;
        const marks = readTrait(holder, WorldMarksTrait)?.marks;
        if (!mesh || !marks) return;
        const drawn = drawnRef.current;
        if (marks !== seenRef.current) {
            seenRef.current = marks;
            //  Made before the first draw, so the shader never changes
            //  when the first worn mark lands.
            mesh.instanceColor ??= new InstancedBufferAttribute(
                new Float32Array(capacity * 3).fill(1),
                3,
            );
            const layers = readLayers(marks);
            drawn.length = 0;
            marks.forEach((mark, index) => {
                if (!isDrawnAs(mark, look) || drawn.length >= capacity) return;
                const count = drawn.length;
                mesh.setMatrixAt(count, composeMark(mark, layers[index]));
                const wear = markEffects.wear ? mark.wear : 0;
                wears.setX(count, wear);
                mesh.setColorAt(
                    count,
                    shade.setScalar(isStaged ? 1 : 1 - wearShade * wear),
                );
                drawn.push(mark);
            });
            mesh.count = drawn.length;
            mesh.visible = drawn.length > 0;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.instanceColor.needsUpdate = true;
            wears.needsUpdate = true;
        }
        if (!isAged || drawn.length === 0) return;
        const now = readGameSeconds(world);
        drawn.forEach((mark, index) =>
            strengths.setX(index, readMarkStrength(mark, now)),
        );
        strengths.needsUpdate = true;
    });
    //  A ground mark lies a few centimetres over the block's top and is
    //  pulled toward the camera in the depth test, so it never fights the
    //  ground's own faces.
    return (
        <instancedMesh
            ref={meshRef}
            args={[undefined, undefined, capacity]}
            material={material}
            frustumCulled={false}
            visible={false}
            receiveShadow
            renderOrder={-1}
        >
            <planeGeometry args={[1, 1]} />
        </instancedMesh>
    );
});

/** The grass each standing cut or flattened mark parts, so its blades and
 *  flowers go and the ground shows. A mark that fades gives its grass
 *  back. */
function GrassCuts() {
    return useCutClearings(useEntity()).map(({ key, x, z, radius }) => (
        <CoverClearing
            key={key}
            center={[x, z]}
            radius={radius}
            falloff={0.6}
        />
    ));
}

//  The library holds no splash, no blade on glass and no grass cut, so
//  each stands in: a dirt knock pitched high for water, a bottle's clink
//  for a lamp's glass, the grass steps and a leaf rustle for cut grass.
//  A sound designer would replace them.
/** A sound's file or files, one drawn each time, and how it plays. */
interface SoundPlay extends PlaySoundOptions {
    url: string | readonly string[];
}

const sounds: Readonly<Record<SurfaceSound, SoundPlay>> = {
    [SurfaceSound.Rustle]: {
        url: [stepGrass1, stepGrass2, stepGrass3],
        pitch: [1.3, 1.5],
        volume: 0.45,
    },
    [SurfaceSound.Dirt]: {
        url: [impactDirt1, impactDirt2, impactDirt3],
        pitch: [0.9, 1.05],
        volume: 0.55,
    },
    [SurfaceSound.Stone]: {
        url: [impactRock1, impactRock2, impactRock3],
        pitch: [1.1, 1.25],
        volume: 0.5,
    },
    [SurfaceSound.Crack]: { url: rockCrack, pitch: [1, 1.1], volume: 0.55 },
    [SurfaceSound.Wood]: {
        url: [impactWood1, impactWood2, impactWood3],
        pitch: [1, 1.15],
        volume: 0.6,
    },
    [SurfaceSound.Glass]: { url: bottleClink, pitch: [0.8, 0.95], volume: 0.5 },
    [SurfaceSound.Shatter]: { url: shatter, pitch: [1, 1.1], volume: 0.7 },
    [SurfaceSound.Fire]: { url: emberBurst, pitch: [1, 1.2], volume: 0.4 },
    [SurfaceSound.Splinter]: { url: axeFell, pitch: [1.1, 1.3], volume: 0.6 },
    [SurfaceSound.Collapse]: {
        url: heavySmash,
        pitch: [0.85, 1],
        volume: 0.65,
    },
    [SurfaceSound.Thud]: { url: bruteSlam, pitch: [0.8, 0.9], volume: 0.6 },
    [SurfaceSound.Water]: {
        url: [impactDirt1, impactDirt2, impactDirt3],
        pitch: [1.7, 1.9],
        volume: 0.35,
    },
};

/** What a blow on the world sounds like. */
export const surfaceSounds: readonly string[] = [
    crit,
    ...Object.values(sounds).flatMap(({ url }) => url),
];

/** What a thing of each material sounds like as it comes down. */
const breakSounds: Readonly<Record<SurfaceMaterial, SurfaceSound>> = {
    [SurfaceMaterial.Grass]: SurfaceSound.Rustle,
    [SurfaceMaterial.Dirt]: SurfaceSound.Dirt,
    [SurfaceMaterial.Stone]: SurfaceSound.Collapse,
    [SurfaceMaterial.Wall]: SurfaceSound.Collapse,
    [SurfaceMaterial.Rock]: SurfaceSound.Collapse,
    [SurfaceMaterial.Bark]: SurfaceSound.Splinter,
    [SurfaceMaterial.Wood]: SurfaceSound.Splinter,
    [SurfaceMaterial.Lamp]: SurfaceSound.Shatter,
    [SurfaceMaterial.Crate]: SurfaceSound.Splinter,
    [SurfaceMaterial.Fire]: SurfaceSound.Fire,
    [SurfaceMaterial.Water]: SurfaceSound.Water,
    [SurfaceMaterial.Straw]: SurfaceSound.Rustle,
};

/** Leaves a struck trunk shakes down from its crown, metres up. */
const crownHeight = 2.6;

/** The materials a blade rings on, whose contact layers the blade's
 *  edge, as layer 4's hits do. */
const ringing = new Set([
    SurfaceMaterial.Stone,
    SurfaceMaterial.Wall,
    SurfaceMaterial.Rock,
    SurfaceMaterial.Lamp,
]);
const blades = new Set([
    HitKind.Slash,
    HitKind.Chop,
    HitKind.Diagonal,
    HitKind.Thrust,
    HitKind.Plunge,
    HitKind.Spin,
    HitKind.HeavyCut,
]);

const at = new Vector3();
const out = new Vector3();
const side = new Vector3();

/** A ring a texel wide, clear inside and out: a ripple's picture. */
function drawRing(size: number) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1)
        for (let x = 0; x < size; x += 1) {
            const away = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
            const isRing = Math.abs(away - (size / 2 - 1.5)) < 0.75;
            data.fill(
                isRing ? 255 : 0,
                (y * size + x) * 4,
                (y * size + x + 1) * 4,
            );
        }
    const texture = new DataTexture(data, size, size);
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
}

//  ponytail: a game's own ripple cards, since the engine's water has its
//  ambient ripples only; a ripple at a point on the water would lift it.
const ringPicture = drawRing(24);
/** Ripples running at once, the oldest taken by the next. */
const mostRipples = 12;
/** Seconds a ripple runs out over, metres across at its end, and the
 *  seconds the second ripple of a splash follows the first. */
const rippleSeconds = 0.9;
const rippleSize = 1.6;
const rippleFollow = 0.18;
const rippleColor = new Color("#d8f0f6");

/** One ripple on the water: where, and the clock second it starts. */
interface Ripple {
    x: number;
    y: number;
    z: number;
    startAt: number;
}

/** Every struck surface's bursts and sound, from the table: once a frame
 *  for each sound, however many points a swing touched. */
function SurfaceEffects() {
    const effects = useParticles();
    const playedRef = useRef(new Set<SurfaceSound | "edge">());
    const ringsRef = useRef<InstancedMesh>(null);
    const clockRef = useRef(0);
    const [ripples] = useState<Ripple[]>(() => []);
    useFrame(({ clock }) => {
        playedRef.current.clear();
        clockRef.current = clock.elapsedTime;
        const rings = ringsRef.current;
        if (!rings) return;
        let count = 0;
        for (const ripple of ripples) {
            const age = (clock.elapsedTime - ripple.startAt) / rippleSeconds;
            if (age < 0 || age >= 1) continue;
            const size = rippleSize * (0.15 + 0.85 * Math.sqrt(age));
            rings.setMatrixAt(
                count,
                matrix.compose(
                    place.set(ripple.x, ripple.y, ripple.z),
                    facing.setFromAxisAngle(xAxis, -quarterTurn),
                    scale.set(size, size, size),
                ),
            );
            //  Additive, so a darker colour is a fainter ring.
            rings.setColorAt(
                count,
                shade.copy(rippleColor).multiplyScalar(1.2 * (1 - age)),
            );
            count += 1;
        }
        rings.count = count;
        rings.visible = count > 0;
        rings.instanceMatrix.needsUpdate = true;
        if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
    });
    useEvent(SurfaceStruckEvent, ({ record }) => {
        const found = readMarkRule(record.material, record.kind);
        if (!found) return;
        at.set(record.x, record.y + 0.05, record.z);
        out.set(record.normalX, Math.max(record.normalY, 0.4), record.normalZ);
        side.set(record.aimZ, 0, -record.aimX);
        if (hitEffects.spark)
            for (const burst of found.bursts) playBurst(burst, record.normalY);
        if (record.isBreak && hitEffects.spark) {
            effects.spawn(effectWoodChips, {
                at,
                direction: out,
                color: "#ffe2b0",
                count: 18,
                scale: 0.5,
            });
            effects.spawn(impactSparks, { at, count: 12 });
        }
        if (!hitEffects.sound) return;
        const played = playedRef.current;
        const layers: (SurfaceSound | "edge")[] = [...found.sounds];
        if (blades.has(record.kind) && ringing.has(record.material))
            layers.push("edge");
        if (record.isBreak) layers.push(breakSounds[record.material]);
        if (record.kind === HitKind.Fall) layers.push(SurfaceSound.Thud);
        for (const layer of layers) {
            if (played.has(layer)) continue;
            played.add(layer);
            if (layer === "edge")
                playSound(crit, { pitch: [1.6, 1.8], volume: 0.2 });
            else {
                const { url, ...options } = sounds[layer];
                playSound(url, options);
            }
        }
    });

    /** Plays one of a rule's bursts at the scratch point. */
    function playBurst(burst: Burst, normalY: number) {
        switch (burst) {
            case Burst.Clippings:
                effects.spawn(leafBurst, {
                    at,
                    color: "#9cbc46",
                    count: 5,
                    scale: 0.45,
                });
                return;
            case Burst.Swath:
                //  Mown blades thrown wide either side of the lane, past
                //  the tall grass's tops.
                if (!markEffects.swath) return;
                for (const way of [1, -1]) {
                    out.set(side.x * way, 0.9, side.z * way);
                    effects.spawn(leafBurst, {
                        at,
                        direction: out,
                        color: "#9cbc46",
                        count: 9,
                        scale: 0.7,
                    });
                }
                effects.spawn(leafBurst, {
                    at,
                    color: "#6b9a3a",
                    count: 4,
                    scale: 0.5,
                });
                return;
            case Burst.Rings:
                if (!markEffects.rings) return;
                for (const delay of [0, rippleFollow]) {
                    ripples.push({
                        x: at.x,
                        y: at.y + 0.02,
                        z: at.z,
                        startAt: clockRef.current + delay,
                    });
                    if (ripples.length > mostRipples) ripples.shift();
                }
                return;
            case Burst.Petals:
                effects.spawn(leafBurst, {
                    at,
                    color: "#f4efe2",
                    count: 2,
                    scale: 0.35,
                });
                return;
            case Burst.Dust:
                if (normalY > 0.5)
                    effects.spawn(particles.dustPuff, { at, count: 3 });
                return;
            case Burst.StoneChips:
                effects.spawn(effectWoodChips, {
                    at,
                    direction: out,
                    color: "#b9bec4",
                    count: 6,
                    scale: 0.6,
                });
                return;
            case Burst.Sparks:
                effects.spawn(particles.meleePuff, { at, count: 4 });
                return;
            case Burst.Splinters:
                effects.spawn(effectWoodChips, {
                    at,
                    direction: out,
                    count: 7,
                    scale: 0.6,
                });
                return;
            case Burst.Leaves:
                effects.spawn(leafBurst, {
                    at: { x: at.x, y: at.y + crownHeight, z: at.z },
                    count: 10,
                });
                return;
            case Burst.Embers:
                effects.spawn(impactSparks, {
                    at,
                    color: "#ffb46b",
                    count: 10,
                });
                return;
            case Burst.Splash:
                effects.spawn(particles.dustPuff, {
                    at,
                    color: "#d6ecf2",
                    count: 8,
                    scale: 0.8,
                });
                effects.spawn(particles.meleePuff, {
                    at,
                    color: "#eef8fb",
                    count: 6,
                });
                return;
            case Burst.Glass:
                effects.spawn(effectWoodChips, {
                    at,
                    direction: out,
                    color: "#ffe2b0",
                    count: 5,
                    scale: 0.4,
                });
                return;
        }
    }
    return (
        <instancedMesh
            ref={ringsRef}
            args={[undefined, undefined, mostRipples]}
            frustumCulled={false}
            visible={false}
            renderOrder={3}
            onUpdate={(mesh) => {
                mesh.instanceColor ??= new InstancedBufferAttribute(
                    new Float32Array(mostRipples * 3),
                    3,
                );
            }}
        >
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial
                alphaMap={ringPicture}
                transparent
                depthWrite={false}
                blending={AdditiveBlending}
            />
        </instancedMesh>
    );
}

/** Every look of every picture, each its own draw. */
const allLooks: readonly MarkLook[] = Object.values(MarkPicture).flatMap(
    (picture) =>
        Array.from({ length: readSlants(picture) }, (_, slant) =>
            Array.from({ length: markVariants[picture] }, (_, variant) => ({
                picture,
                variant,
                slant,
            })),
        ).flat(),
);

/** The world's marks, the grass they part and every surface's answer at
 *  contact: in the `WorldDamage` entity's views. The cuts draw at the
 *  painted width nearest the tuning's `cutTexels`, read each frame so a
 *  devtools change shows at once. */
export function WorldMarks() {
    const [texels, setTexels] = useState(() =>
        readCutTexels(worldDamageTuning.cutTexels),
    );
    useFrame(() => {
        const tuned = readCutTexels(worldDamageTuning.cutTexels);
        if (tuned !== texels) setTexels(tuned);
    });
    return (
        <>
            {allLooks.map((look) => (
                <PictureDraw
                    key={`${look.picture}-${look.variant}-${look.slant}-${texels}`}
                    texels={texels}
                    {...look}
                />
            ))}
            <GrassCuts />
            <SurfaceEffects />
        </>
    );
}
