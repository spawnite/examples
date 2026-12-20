import { useEffect, useMemo, useRef, type ReactNode, use } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Quaternion,
    SubtractiveBlending,
    Vector3,
    type Group,
    type Mesh,
    type MeshBasicMaterial,
    type Texture,
} from "three";
import {
    arrowLoose1,
    boltClose,
    arrowLoose2,
    arrowLoose3,
    emberBurst,
    impactDirt1,
    impactDirt2,
    impactDirt3,
    pickup,
} from "@spawnite/assets/sounds";
import {
    CharacterTrait,
    playSound,
    useEvent,
    useSpriteTexture,
    readLocalCharacter,
    readTrait,
    TransformTrait,
    useParticles,
    useWorld,
    useWorldRead,
    type CharacterViewProps,
    type Entity,
} from "@spawnite/engine";
//  ponytail: the farm's hook in the combat code, kept to this import and
//  the four reads of `swordLook`: the sword's pictures and plain slash
//  shades come from its tier.
import { swordLook } from "../../farm/swordLook";
import scabbardLayerData from "@spawnite/assets/sprites/characters/character-adventurer-scabbard.json";
import scabbardDrawnLayerData from "@spawnite/assets/sprites/characters/character-adventurer-scabbard-drawn.json";
import swordLayerData from "@spawnite/assets/sprites/characters/character-adventurer-sword.json";
import {
    CharacterSprite,
    ClipLoopMode,
    usePointerPlanePoint,
    defineSpriteSheet,
    SpriteShadowCasting,
    type CharacterSpriteProps,
    type SpriteSheet,
} from "@spawnite/engine/2d";
import swordEffectsData from "../effects/sword-effects.json";
import {
    particles,
    readCadencedSheet,
    readLayerSheet,
    requireAppearanceSheet,
} from "../kits/diorama-village";
import {
    readSheetDirections,
    type RowWay,
} from "../kits/diorama-village/characters";
import { playerAppearance } from "../adventurer";
import {
    comboStacks,
    empowerSwing,
    findSwing,
    HurtTrait,
    readSlashReveal,
    readSwingTravel,
    isSlashBehindBody,
    readWave,
    SwingName,
    swings,
    SwordStruckEvent,
    SwordTrait,
    swordBlade,
    swordTuning,
    type Swing,
} from "../swordplay";
import { comboColors, ComboTrait, comboTuning, readComboLevel } from "../combo";
import { SkillName, SkillStruckEvent } from "../skillHits";
import { readShownCut, TripleSlashTrait } from "../tripleSlash";
import {
    hitEffects,
    hitFeel,
    readSlashPlace,
    readSlashGlow,
    readSlashVariant,
    runFeel,
    slashVariantCount,
} from "../hitFeel";
import { defineFlipbooks } from "./Flipbooks";
import { JumpSquatTrait } from "../jump";
import { isReduced } from "./Rootcleaver";
import { WeaponName, WeaponRest, weaponRows, WeaponTrait } from "../weapons";
import { CharacterLightContext } from "../../views/characterLight";

/** Where the mouse meets the ground at the local character's feet, as
 *  the last frame read it: the devtools' scorch lands here. */
export const pointerGround = { x: 0, z: 0, isSet: false };

/** Reads where the mouse meets the ground each frame, for the devtools.
 *  The sword does not aim at it: a press swings the way the character
 *  moves or faces. */
export function SwordAim() {
    const world = useWorld();
    const pointer = usePointerPlanePoint();
    useFrame(({ camera }) => {
        const point = pointer.current;
        const character = readLocalCharacter(world);
        const at = character?.get(TransformTrait)?.position;
        pointerGround.isSet = false;
        if (!point || !at) return;
        //  The pointer's point lies on the scene's plane; along the
        //  camera's ray to it, find where it crosses the character's own
        //  height, so the dais's 1.5 m step skews no aim.
        const eye = camera.position;
        const along = (at.y + 1 - eye.y) / (point.y - eye.y || 1);
        const x = eye.x + (point.x - eye.x) * along - at.x;
        const z = eye.z + (point.z - eye.z) * along - at.z;
        pointerGround.x = at.x + x;
        pointerGround.z = at.z + z;
        pointerGround.isSet = true;
    });
    return null;
}

//  Hades plays a distinct swish for each of the Stygian Blade's
//  strikes. The library holds no sword swish, so the bow's arrow whoosh
//  plays at a pitch a move: lighter for the quick ones, heavier for the
//  heavy ones.
const swishes: Readonly<
    Record<SwingName, { url: string; pitch: number; volume: number }>
> = {
    [SwingName.Sweep]: { url: arrowLoose1, pitch: 1.25, volume: 0.6 },
    [SwingName.Chop]: { url: arrowLoose2, pitch: 0.95, volume: 0.7 },
    [SwingName.Diagonal]: { url: arrowLoose3, pitch: 0.7, volume: 0.8 },
    [SwingName.Plunge]: { url: arrowLoose3, pitch: 0.6, volume: 0.8 },
    [SwingName.Spin]: { url: arrowLoose2, pitch: 0.8, volume: 0.85 },
    [SwingName.RunningCut]: { url: arrowLoose1, pitch: 1.1, volume: 0.65 },
    [SwingName.Thrust]: { url: arrowLoose1, pitch: 1.15, volume: 0.6 },
    [SwingName.RisingDiagonal]: { url: arrowLoose2, pitch: 1.2, volume: 0.6 },
    [SwingName.CrossCut]: { url: arrowLoose3, pitch: 0.75, volume: 0.8 },
    [SwingName.RisingCut]: { url: arrowLoose2, pitch: 0.85, volume: 0.8 },
    [SwingName.HeavyCut]: { url: arrowLoose3, pitch: 0.55, volume: 0.9 },
};
const landings = [impactDirt1, impactDirt2, impactDirt3];
//  The spin's ready chime plays on the tick the charge fills, never late.
/** What a swing and the spin sound like. */
export const swingSounds: readonly string[] = [
    pickup,
    boltClose,
    emberBurst,
    ...landings,
    ...Object.values(swishes).map(({ url }) => url),
];

const parentTurn = new Quaternion();

/** The slash's cream, which the view brightens past white by the slash's
 *  glow, so the bloom takes its leading edge. */
export const slashCream = new Color("#fff4d6");

/** The shade under each crescent: a copy a share wider and one a share
 *  narrower about the swinger that darken what lies behind them, so the
 *  cream keeps an edge on both sides over bright sand by day. They only
 *  darken, so over grass and at night, where the ground is already dark,
 *  they all but go. */
export const slashShade = {
    /** Each copy's size against its crescent: the wider edges its outer
     *  side, the narrower its inner. */
    scales: [1.1, 0.9],
    /** The same for a crescent with no strip: its shade has no soft edge,
     *  so the copies sit closer to keep the edge a line. */
    ribbonScales: [1.03, 0.97],
    /** The share of each channel the shade takes off the ground at full
     *  strength: more blue than red, so sand darkens to a warm brown. */
    darkening: new Color(0.8, 0.88, 0.95),
};

/** What `SlashShade` draws: its crescent's geometry, and its strip where
 *  the crescent takes its shape from one. Without a strip the shade is
 *  even along the ribbon, as the crescent's own fading colours would
 *  leave it all but gone. */
interface SlashShadeProps {
    geometry: BufferGeometry;
    map?: Texture;
}

/** A crescent's shade, as `slashShade` sets it, mounted as the crescent's
 *  only children so it takes its place, turn and side. */
export function SlashShade({ geometry, map }: SlashShadeProps) {
    const scales = map ? slashShade.scales : slashShade.ribbonScales;
    return scales.map((scale) => (
        <mesh key={scale} geometry={geometry} scale={scale} renderOrder={9}>
            <meshBasicMaterial
                map={map}
                color={slashShade.darkening}
                toneMapped={false}
                fog={false}
                transparent
                premultipliedAlpha
                depthWrite={false}
                //  Premultiplied, it takes the frame by 1 - its colour and
                //  keeps the frame's alpha.
                blending={SubtractiveBlending}
                side={DoubleSide}
            />
        </mesh>
    ));
}

/** Keeps `crescent`'s shade on its geometry and strip, drawn just before
 *  it, at its `opacity`. */
export function syncSlashShade(crescent: Mesh, opacity: number) {
    //  `SlashShade` mounts the shade as the crescent's only children.
    for (const child of crescent.children) {
        const shade = child as Mesh;
        shade.geometry = crescent.geometry;
        shade.renderOrder = crescent.renderOrder - 1;
        const material = shade.material as MeshBasicMaterial;
        material.map = (crescent.material as MeshBasicMaterial).map;
        material.opacity = opacity;
        shade.visible = opacity > 0;
    }
}

/** The tint a slash takes: its combo level's colour, or with no combo
 *  counted the sword's own shades (`swordLook`'s) in turn by its swing,
 *  from 1, so a plain string still reads as three blows. */
export const readSlashTint = (
    level: number,
    swing: number,
    plainTints = swordLook.slashTints,
) =>
    level > 0 || comboStacks.isOn
        ? comboColors[level]
        : plainTints[(swing - 1) % plainTints.length];

/** Points along each slash's length. */
export const ribbonPoints = 24;

/** Places a slash's middle at `t`, 0 at its tail to 1 at its leading
 *  edge, and the way across it toward its bright outer edge. */
type PlaceRibbon = (t: number, middle: Vector3, out: Vector3) => void;

const middle = new Vector3();
const out = new Vector3();

/** A slash as a ribbon `thickness` across at its widest: a crescent
 *  pointed at both ends, widest near its leading edge, bright along its
 *  outer edge there and fading toward its tail, as Hades draws its
 *  blade's arcs. Its colours are its brightness, for additive blending.
 *  Several places draw a crescent each, in the order they grow. */
export function drawRibbon(
    place: PlaceRibbon | readonly PlaceRibbon[],
    thickness: number,
) {
    const places = Array.isArray(place) ? place : [place];
    const positions = new Float32Array(places.length * ribbonPoints * 6);
    const colors = new Float32Array(places.length * ribbonPoints * 6);
    //  A drawn strip lies along it: u from its tail to its leading edge,
    //  v from its inner edge to its outer, kept off the strip's own edge
    //  rows so a strip above or below never shows.
    const uvs = new Float32Array(places.length * ribbonPoints * 4);
    const indices: number[] = [];
    for (let index = 0; index < places.length * ribbonPoints; index += 1) {
        const point = index % ribbonPoints;
        const t = point / (ribbonPoints - 1);
        places[Math.floor(index / ribbonPoints)](t, middle, out);
        const half = (thickness * Math.sin(Math.PI * t ** 1.8)) / 2;
        const bright = t ** 1.4;
        middle
            .clone()
            .addScaledVector(out, half)
            .toArray(positions, index * 6);
        middle
            .clone()
            .addScaledVector(out, -half)
            .toArray(positions, index * 6 + 3);
        colors.fill(bright, index * 6, index * 6 + 3);
        colors.fill(bright * 0.15, index * 6 + 3, index * 6 + 6);
        uvs.set([t, 0.97, t, 0.03], index * 4);
        if (point > 0) {
            const at = index * 2;
            indices.push(at - 2, at - 1, at, at - 1, at + 1, at);
        }
    }
    return new BufferGeometry()
        .setAttribute("position", new BufferAttribute(positions, 3))
        .setAttribute("color", new BufferAttribute(colors, 3))
        .setAttribute("uv", new BufferAttribute(uvs, 2))
        .setIndex(indices);
}

/** The diagonal's tilt off the ground, from the right shoulder down
 *  to the left hip, and how high its middle rides: its low end grazes the
 *  ground and its high end stands over the head. */
const diagonalTilt = 35 * (Math.PI / 180);
const diagonalLift = 0.45;
/** The way across the diagonal's crescent, the swinger's right and up. */
const diagonalSide = new Vector3(
    Math.cos(diagonalTilt),
    0,
    Math.sin(diagonalTilt),
);

/** The diagonal's middle at `t`, from its high end at 0 to its low end at
 *  1, and the way out from its middle, into `out`. It passes in front of
 *  the swinger at `ahead`, `radius` metres out. */
function placeDiagonal(
    t: number,
    at: Vector3,
    across: Vector3,
    ahead: number,
    radius: number,
) {
    const swing = findSwing(SwingName.Diagonal) ?? swings[0];
    const angle = Math.PI / 2 + (t - ahead) * swing.arcRadians;
    across.copy(diagonalSide).multiplyScalar(Math.cos(angle));
    across.y += Math.sin(angle);
    at.copy(across).multiplyScalar(radius);
    at.z += diagonalLift;
}

/** The rising diagonal's middle at `t`, from its low end on the sword
 *  side to its high end on the other: the diagonal's path mirrored and
 *  run backward, so the two cross. */
function placeRisingDiagonal(
    t: number,
    at: Vector3,
    across: Vector3,
    ahead: number,
    radius: number,
) {
    placeDiagonal(1 - t, at, across, 1 - ahead, radius);
    at.x = -at.x;
    across.x = -across.x;
}

/** Where the cross cut's two crescents pass in front, near their widest,
 *  so they cross in an X rather than meet at their ends. */
const crossAhead = 0.65;

/** -1 to mirror the diagonal's crescent across its aim, so its high end
 *  lies on the side away from the camera: tilted up toward the camera, at
 *  about the camera's own pitch, it shows edge on as a thin line. */
export function readDiagonalSide(aimX: number) {
    //  The swinger's right, (-aimZ, aimX), faces the camera when aimX > 0.
    return aimX > 0 ? -1 : 1;
}

/** The rising diagonal's mirror: its high end lies on the swinger's left,
 *  so side on it keeps away from the camera as the diagonal's does, and
 *  facing up or down it crosses the diagonal's. */
export const readRisingSide = (aimX: number, aimZ: number) =>
    Math.abs(aimX) >= Math.abs(aimZ) ? -readDiagonalSide(aimX) : 1;

//  Each swing's slash, made once, pointing along local +y, which the view
//  turns to the aim, with local +x the swinger's right and +z up: the
//  sweep a wide crescent on the ground from left to right, the chop one
//  standing over the head down to the ground ahead, and the diagonal a
//  wider one tilted from high on the right to low on the left, the rising
//  diagonal's from low on the right to high on the left, and the cross
//  cut's both, crossing. The running cut's, the spin's and the plunge's
//  lie on the ground across their arcs, the spin's and the plunge's a
//  whole ring.
/** A slash's width and its middle's radius, as shares of the blade's. */
export interface SlashShape {
    thickness: number;
    radius: number;
}

const reached = { ...swings[0] };

/** One swing's slash in `shape` at combo `level`, in metres: at its
 *  widest it spans the sword's guard to its tip, past the tip by the reach
 *  an empowered move adds, so the arc lies on the blade. */
export function drawSlash(
    swing: Swing,
    { thickness, radius }: SlashShape,
    level = 0,
) {
    const reach =
        swordBlade.tipMetres +
        empowerSwing(swing, swing.isHeavy ? level : 0, reached).reach -
        swing.reach;
    const guard = swordBlade.guardMetres;
    const middle = ((guard + reach) / 2) * radius;
    const width = (reach - guard) * thickness;
    if (swing.name === SwingName.Diagonal)
        return drawRibbon(
            (t, at, across) => placeDiagonal(t, at, across, 0.5, middle),
            width,
        );
    if (swing.name === SwingName.RisingDiagonal)
        return drawRibbon(
            (t, at, across) => placeRisingDiagonal(t, at, across, 0.5, middle),
            width,
        );
    if (swing.name === SwingName.CrossCut)
        return drawRibbon(
            [
                (t, at, across) =>
                    placeDiagonal(t, at, across, crossAhead, middle),
                (t, at, across) =>
                    placeRisingDiagonal(t, at, across, crossAhead, middle),
            ],
            width,
        );
    //  A thrust draws a thin straight streak along the blade, guard to tip.
    if (swing.name === SwingName.Thrust)
        return drawRibbon((t, at, across) => {
            across.set(1, 0, 0);
            at.set(0, guard + (reach - guard) * t, 0);
        }, 0.14 * thickness);
    if (swing.name === SwingName.Chop)
        return drawRibbon((t, at, across) => {
            const angle = (110 - t * 130) * (Math.PI / 180);
            across.set(0, Math.cos(angle), Math.sin(angle));
            at.copy(across).multiplyScalar(middle);
        }, width);
    return drawRibbon((t, at, across) => {
        const angle = Math.PI / 2 + swing.arcRadians / 2 - t * swing.arcRadians;
        across.set(Math.cos(angle), Math.sin(angle), 0);
        at.copy(across).multiplyScalar(middle);
    }, width);
}

export const slashGeometries = swings.map((swing) =>
    drawSlash(swing, { thickness: 1, radius: 1 }),
);

//  The slash's looks, one for each strip of slash-strips.png in order,
//  which the swing count takes in turn: a blade, thin speed lines out
//  wide, and a thick feathered edge drawn in close.
export const slashShapes: readonly SlashShape[] = [
    { thickness: 0.8, radius: 1 },
    { thickness: 0.6, radius: 1.06 },
    { thickness: 0.95, radius: 0.92 },
];

/** The run's tuned cadence, read each frame. */
export const readRunCadence = () => runFeel.cadence;

/** The adventurer's sheet as it plays, its run at the tuned cadence. A
 *  layer copies its clips, so it keeps the body's stride. */
export const playerSheet = readCadencedSheet(
    requireAppearanceSheet(playerAppearance),
    readRunCadence,
);

/** The body's rows drawn with the sword out, played in place of its bare
 *  idle, walk and run while the sword is drawn, so the fist closes round
 *  the hilt. A diagonal draws no walk, bare or drawn. */
export const swordCarryClips = {
    idle: "sword-idle",
    walk: "sword-walk",
    run: "sword-run",
} as const;

/** The body's drawn-sword rows, each way. */
export type SwordCarryClip =
    `${(typeof swordCarryClips)[keyof typeof swordCarryClips]}-${RowWay}`;

/** The ways the adventurer's body faces, which every layer over it faces
 *  too, so a layer plays the body's own frame. */
export const playerDirections = readSheetDirections(playerSheet);

//  Ragnarok Online and Stardew Valley draw the weapon as its own layer
//  over a body drawn bare-handed, placed by the body's frame, so a new
//  weapon of the same grip needs no body redrawn. The layer's sheet holds
//  only the sword, a frame for each of the body's, empty where the hand
//  holds none, and plays the body's own clips.
/** The adventurer's sword, drawn over its body. */
export const swordLayer = readLayerSheet(
    playerSheet,
    defineSpriteSheet({
        image: swordLook.sword,
        data: swordLayerData,
        pixelsPerMetre: 58,
    }),
);

/** What picks the sword's frame, shared by every sprite drawn from it,
 *  so its combo cue shows the frame the hand holds. */
export const swordLayerProps = {
    sheet: swordLayer,
    directions: playerDirections,
    clips: swordCarryClips,
} satisfies Pick<
    CharacterSpriteProps<string>,
    "sheet" | "directions" | "clips"
>;

/** The character's sword: a sprite over its body that plays the body's
 *  clip, the way it faces, so the blade stays in the hand. */
export function SwordLayer({ entity }: Pick<CharacterViewProps, "entity">) {
    return (
        //  The layer copies every clip of the body, its drawn rows among
        //  them, which its type, the figure's clips, leaves out.
        <CharacterSprite<string>
            entity={entity}
            {...swordLayerProps}
            upright
            lean={0}
            lit={use(CharacterLightContext)}
            castShadow={SpriteShadowCasting.Layer}
            sortingOrder={1}
        />
    );
}

//  Octopath Traveler's field sprites hang the sword at the hip, hilt
//  forward and tip trailing, and the hand passes in front of it (from
//  memory). The scabbard rides the body as the sword layer does.
/** The adventurer's scabbard with the sword in. */
export const scabbardLayer = readLayerSheet(
    playerSheet,
    defineSpriteSheet({
        image: swordLook.scabbard,
        data: scabbardLayerData,
        pixelsPerMetre: 58,
    }),
);

/** The scabbard while the sword is drawn: empty where the sword layer
 *  shows the sword, with the sword in where it shows none. */
export const scabbardDrawnLayer = readLayerSheet(
    playerSheet,
    defineSpriteSheet({
        image: swordLook.scabbardDrawn,
        data: scabbardDrawnLayerData,
        pixelsPerMetre: 58,
    }),
);

/** The layers a weapon rests in, by where it rests: the hip's scabbard.
 *  The back has none until the staff's is drawn. */
const restLayers: Partial<
    Record<
        WeaponRest,
        { sheathed: SpriteSheet<string>; drawn: SpriteSheet<string> }
    >
> = {
    [WeaponRest.Hip]: { sheathed: scabbardLayer, drawn: scabbardDrawnLayer },
};

/** Each weapon at rest over the body, with it in, or drawn while it is
 *  held and out, and a glint and a soft click as it goes back. */
export function WeaponRests({ entity }: Pick<CharacterViewProps, "entity">) {
    //  Read field by field, so the rest's ticking seconds draw nothing.
    const held = useWorldRead(() => readTrait(entity, WeaponTrait)?.held);
    const isDrawn = useWorldRead(
        () => readTrait(entity, WeaponTrait)?.isDrawn ?? false,
    );
    const sheathes = useWorldRead(
        () => readTrait(entity, WeaponTrait)?.sheathes ?? 0,
    );
    const seenRef = useRef(sheathes);
    useEffect(() => {
        if (sheathes === seenRef.current) return;
        seenRef.current = sheathes;
        playSound(boltClose, { volume: 0.3, pitch: [1.3, 1.4] });
    }, [sheathes]);
    return weaponRows.map((row) => {
        const layers = restLayers[row.rest];
        if (!layers) return null;
        const isHeld = row.name === held;
        const sheet = isHeld && isDrawn ? layers.drawn : layers.sheathed;
        return (
            <CharacterSprite<string>
                //  Keyed by its sheet too, so a sprite that keeps its last
                //  sheet while the next loads never shows the sword sheathed
                //  while it is in hand, or the other way round.
                key={`${row.name}-${sheet.name}`}
                entity={entity}
                sheet={sheet}
                clips={
                    held === WeaponName.Sword && isDrawn
                        ? swordCarryClips
                        : undefined
                }
                directions={playerDirections}
                upright
                lean={0}
                lit={use(CharacterLightContext)}
                castShadow={SpriteShadowCasting.Layer}
                sortingOrder={1}
                flash={
                    isHeld && !isReduced()
                        ? {
                              color: "#fff4d6",
                              durationSeconds: 0.2,
                              plays: sheathes,
                          }
                        : undefined
                }
            />
        );
    });
}

//  The middle of the blade, where the diagonal's crescent rides.
const bladeMiddle = (swordBlade.guardMetres + swordBlade.tipMetres) / 2;
const cutPoint = new Vector3();
const cutAcross = new Vector3();

/** Throws dust along the diagonal's low end, where its crescent meets the
 *  ground on the swinger's left, and sparks where the blade comes down. */
function kickUpTheCut(
    effects: ReturnType<typeof useParticles>,
    entity: CharacterViewProps["entity"],
    aim: { aimX: number; aimZ: number },
) {
    const at = entity.get(TransformTrait)?.position;
    if (!at) return;
    for (const t of [0.72, 0.86, 1]) {
        placeDiagonal(t, cutPoint, cutAcross, 0.5, bladeMiddle);
        //  Local +y is the aim and +x the swinger's right, (-aimZ, aimX).
        const side = cutPoint.x * readDiagonalSide(aim.aimX);
        const x = at.x + aim.aimX * cutPoint.y - aim.aimZ * side;
        const z = at.z + aim.aimZ * cutPoint.y + aim.aimX * side;
        effects.spawn(particles.dustPuff, { at: { x, y: at.y + 0.05, z } });
        if (t === 1)
            effects.spawn(particles.meleePuff, {
                at: { x, y: at.y + 0.25, z },
                count: 12,
            });
    }
}

/** The empowered finisher's wave: a crescent about its middle, 0.65 m
 *  round and wide as the wave strikes, which the view carries down the
 *  aim. */
const waveRadius = 0.65;
const waveGeometry = drawRibbon((t, at, across) => {
    const spread = 150 * (Math.PI / 180);
    const angle = Math.PI / 2 + spread / 2 - t * spread;
    across.set(Math.cos(angle), Math.sin(angle), 0);
    at.copy(across).multiplyScalar(waveRadius);
}, 0.5);
const waveSwing = { ...swings[0] };

const base = import.meta.env.BASE_URL;
const once = { loop: ClipLoopMode.Once };

/** The sword's drawn one-shots, from art/sword-effects.px.js at the
 *  adventurer's 58 pixels a metre: the cut line through a struck body,
 *  the sparks off a finisher's tip, and the hop strike's arc and scrape. */
export const swordEffectsSheet = defineSpriteSheet({
    image: `${base}effects/sword-effects.png`,
    data: swordEffectsData,
    pixelsPerMetre: 58,
    clips: {
        "cut-line": once,
        "cut-line-falling": once,
        "tip-sparks": once,
        "hop-arc-right": once,
        "hop-arc-left": once,
        "hop-arc-down": once,
        "hop-arc-up": once,
        "tip-scrape": once,
    },
});

/** Each one-shot of the sword, played at a point, standing to the camera. */
export const swordFlipbooks = defineFlipbooks(swordEffectsSheet, {
    upright: true,
});

/** The slash's drawn strips, three stacked, each laid along a crescent. */
const slashStripsImage = `${base}effects/slash-strips.png`;

/** Metres above the feet a struck body's cut line crosses it. */
const cutLineHeight = 0.8;
/** Seconds after a finisher's slash its after-image follows, dimmer, and
 *  how bright. */
const echo = { delaySeconds: 0.04, opacity: 0.45 };

const tipAt = new Vector3();
const tipOther = new Vector3();

/** Where a blow landed and who struck it, as the sword's and the
 *  skills' struck events carry it. */
interface StruckPoint {
    x: number;
    y: number;
    z: number;
    by: Entity | null;
}

/** The world point of a slash's leading tip, as its mesh stands now. */
function readSlashTip(mesh: Mesh, out: Vector3) {
    const positions = mesh.geometry.getAttribute("position");
    const last = (ribbonPoints - 1) * 2;
    out.fromBufferAttribute(positions, last)
        .add(tipOther.fromBufferAttribute(positions, last + 1))
        .multiplyScalar(0.5);
    mesh.updateWorldMatrix(true, false);
    return mesh.localToWorld(out);
}

/** The character's sword effects: a slash along each swing's area in the
 *  combo level's colour, a swish for each, the empowered finisher's wave
 *  run down its aim, dust as a jump leaves the ground, and a thud as it
 *  lands, with dust. Each slash takes the next of the drawn looks, grows
 *  along its string, brightens and cuts through what it lands on, and a
 *  finisher's trails an after-image and throws sparks off its tip. Each
 *  hit's own sound and sparks are `HitEffects`'. */
export function SwordEffects({ entity }: Pick<CharacterViewProps, "entity">) {
    const effects = useParticles();
    const slashesRef = useRef<(Mesh | null)[]>([]);
    const holderRef = useRef<Group>(null);
    const waveRef = useRef<Mesh>(null);
    const echoRef = useRef<Mesh>(null);
    const strips = useSpriteTexture(slashStripsImage);
    //  Each look reads its own strip of the one image.
    const stripMaps = useMemo(
        () =>
            slashShapes.map((_shape, variant) => {
                const map = strips.clone();
                map.repeat.set(1, 1 / slashVariantCount);
                map.offset.set(
                    0,
                    (slashVariantCount - 1 - variant) / slashVariantCount,
                );
                map.needsUpdate = true;
                return map;
            }),
        [strips],
    );
    //  Each swinger reveals its own slash, so it draws its own copies: a
    //  swing's slash in each look, look by look, at each combo level, so an
    //  empowered move's outreaches the tip and keeps its inner edge on the
    //  blade.
    const levelSlashes = useMemo(
        () =>
            Array.from({ length: comboTuning.levels + 1 }, (_, level) =>
                slashShapes.flatMap((shape) =>
                    swings.map((swing) => drawSlash(swing, shape, level)),
                ),
            ),
        [],
    );
    const slashes = levelSlashes[0];
    useEffect(
        () => () => {
            levelSlashes.flat().forEach((geometry) => geometry.dispose());
            stripMaps.forEach((map) => map.dispose());
        },
        [levelSlashes, stripMaps],
    );
    const seenRef = useRef({
        count: 0,
        struck: false,
        shownSeconds: 99,
        activeSeconds: 0,
        slashSeconds: hitFeel.slashSeconds,
        takeoffs: 0,
        //  The combo's level as the swing started, before its own hit's
        //  stack, and the wave's run: its seconds, reach and aim.
        level: 0,
        waveSeconds: 99,
        waveReach: 0,
        waveAimX: 0,
        waveAimZ: -1,
        isSpinReady: false,
        //  The swing's place in its string, the seconds since the last
        //  swing started, the slash's colour and brightness, whether it
        //  landed, its after-image's seconds and whether its tip's sparks
        //  are still to fly.
        place: 0,
        sinceSwingSeconds: 99,
        tint: new Color(),
        glow: 1,
        isHit: false,
        //  A strike heard since the last frame, which a cut starting in
        //  that same frame keeps as its own.
        isHitHeard: false,
        echoSeconds: 99,
        isSparkOwed: false,
    });
    const cutThrough = ({ record }: { record: StruckPoint }) => {
        //  Every character's view hears each strike: only the striker's
        //  draws its cut.
        if (record.by !== entity) return;
        const state = seenRef.current;
        state.isHit = true;
        state.isHitHeard = true;
        if (!hitEffects.slash) return;
        swordFlipbooks.play(
            state.count % 2 === 0 ? "cut-line" : "cut-line-falling",
            {
                at: { x: record.x, y: record.y + cutLineHeight, z: record.z },
                opacity: isReduced() ? 0.5 : 1,
            },
        );
    };
    useEvent(SwordStruckEvent, cutThrough);
    useEvent(SkillStruckEvent, (struck) => {
        if (struck.record.skill === SkillName.TripleSlash) cutThrough(struck);
    });
    const wasGroundedRef = useRef(true);
    useFrame((_state, deltaSeconds) => {
        const state = seenRef.current;
        const isHitHeard = state.isHitHeard;
        state.isHitHeard = false;
        const takeoffs = readTrait(entity, JumpSquatTrait)?.takeoffs ?? 0;
        if (takeoffs !== state.takeoffs) {
            state.takeoffs = takeoffs;
            const at = entity.get(TransformTrait)?.position;
            if (at)
                effects.spawn(particles.dustPuff, {
                    at: { x: at.x, y: at.y - 0.05, z: at.z },
                });
        }
        const grounded = entity.get(CharacterTrait)?.isGrounded ?? true;
        if (grounded && !wasGroundedRef.current) {
            const at = entity.get(TransformTrait)?.position;
            playSound(landings, { volume: 0.45, pitch: [0.7, 0.8] });
            if (at)
                for (const side of [-0.25, 0.25])
                    effects.spawn(particles.dustPuff, {
                        at: { x: at.x + side, y: at.y + 0.05, z: at.z },
                    });
        }
        wasGroundedRef.current = grounded;
        const sword = readTrait(entity, SwordTrait);
        if (!sword) return;
        //  The spin's ready tell, as A Link to the Past's blade flashes
        //  and chimes once the charge is full.
        if (sword.isSpinReady && !state.isSpinReady) {
            const at = entity.get(TransformTrait)?.position;
            if (hitEffects.sound)
                playSound(pickup, { pitch: [1.45, 1.5], volume: 0.5 });
            if (at && hitEffects.spark)
                effects.spawn(particles.meleePuff, {
                    at: { x: at.x, y: at.y + 0.9, z: at.z },
                    count: 10,
                });
        }
        state.isSpinReady = sword.isSpinReady;
        //  The slash lies in the world's axes at the exact aim, whatever
        //  way the body the view hangs under turns.
        const parent = holderRef.current?.parent;
        if (parent && holderRef.current)
            holderRef.current.quaternion
                .copy(parent.getWorldQuaternion(parentTurn))
                .invert();
        state.sinceSwingSeconds += deltaSeconds;
        //  The multi slash's cuts draw as the combo's moves they play.
        const cut = readShownCut(readTrait(entity, TripleSlashTrait), sword);
        if (cut.count !== state.count && cut.swing > 0) {
            state.count = cut.count;
            state.struck = false;
            state.isHit = isHitHeard;
            state.place = readSlashPlace(state.place, state.sinceSwingSeconds);
            state.sinceSwingSeconds = 0;
            //  A skill's cut draws at the plain level: its stacks send no
            //  wave.
            state.level =
                cut === sword
                    ? readComboLevel(readTrait(entity, ComboTrait)?.stacks ?? 0)
                    : 0;
            const swish = swishes[swings[cut.swing - 1].name];
            if (hitEffects.sound)
                playSound(swish.url, {
                    pitch: [swish.pitch * 0.96, swish.pitch * 1.04],
                    volume: swish.volume,
                });
        }
        if (cut.isStruck && !state.struck && cut.swing > 0) {
            state.struck = true;
            state.shownSeconds = 0;
            const swing = swings[cut.swing - 1];
            state.activeSeconds =
                (swing?.activeSeconds ?? 0) / swordTuning.tempo;
            const isHeavy = !!swing?.isHeavy;
            const isFull = isHeavy && !isReduced();
            const isEmpowered = isHeavy && state.level > 0;
            state.tint.set(readSlashTint(state.level, cut.swing));
            if (isEmpowered && hitEffects.slash) {
                state.waveSeconds = 0;
                state.waveReach = readWave(swing, state.level, waveSwing).reach;
                state.waveAimX = cut.aimX;
                state.waveAimZ = cut.aimZ;
                if (hitEffects.sound)
                    playSound(emberBurst, {
                        pitch: 1.15 - state.level * 0.1,
                        volume: 0.55,
                    });
            }
            state.slashSeconds = isHeavy
                ? hitFeel.heavySlashSeconds
                : hitFeel.slashSeconds;
            if (
                isFull &&
                hitEffects.spark &&
                swing?.name === SwingName.Diagonal
            )
                kickUpTheCut(effects, entity, sword);
            const variant = readSlashVariant(cut.count);
            state.glow =
                (isFull ? hitFeel.heavySlashGlow : hitFeel.slashGlow) *
                readSlashGlow(state.place);
            let shown: Mesh | null = null;
            for (const [slot, mesh] of slashesRef.current.entries()) {
                if (!mesh) continue;
                const index = slot % swings.length;
                mesh.visible =
                    hitEffects.slash &&
                    index === cut.swing - 1 &&
                    Math.floor(slot / swings.length) === variant;
                if (!mesh.visible) continue;
                shown = mesh;
                mesh.rotation.set(
                    -Math.PI / 2,
                    0,
                    Math.atan2(-cut.aimX, -cut.aimZ),
                );
                //  The sprite batch draws at -1: before it, the body hides
                //  an arc beyond it.
                mesh.renderOrder = isSlashBehindBody(cut.aimX, cut.aimZ)
                    ? -2
                    : 10;
                const name = swings[index]?.name;
                const side =
                    name === SwingName.Diagonal
                        ? readDiagonalSide(cut.aimX)
                        : name === SwingName.RisingDiagonal ||
                            name === SwingName.CrossCut
                          ? readRisingSide(cut.aimX, cut.aimZ)
                          : readSwingTravel(cut.aimX, cut.aimZ);
                mesh.geometry =
                    levelSlashes[Math.min(state.level, comboTuning.levels)][
                        slot
                    ];
                mesh.scale.set(side, 1, 1);
            }
            const trail = echoRef.current;
            state.isSparkOwed = isFull && hitEffects.slash && !!shown;
            state.echoSeconds = isFull && shown && trail ? 0 : 99;
            if (shown && trail && isFull) {
                const from = shown;
                trail.geometry = from.geometry;
                trail.rotation.copy(from.rotation);
                //  The after-image keeps its slash's size, on the blade.
                trail.scale.copy(from.scale);
                trail.renderOrder = from.renderOrder;
                (trail.material as MeshBasicMaterial).map = stripMaps[variant];
            }
        }
        stepWave(waveRef.current, state, deltaSeconds);
        state.shownSeconds += deltaSeconds;
        const { share, opacity } = readSlashReveal(
            state.shownSeconds,
            state.activeSeconds,
            state.slashSeconds,
        );
        const glow = Math.min(
            hitFeel.maxSlashGlow,
            state.glow * (state.isHit ? hitFeel.hitSlashGlow : 1),
        );
        for (const mesh of slashesRef.current) {
            if (!mesh?.visible) continue;
            //  The arc grows with the blade, so facing up it never crosses
            //  the head before the blade comes round.
            const quads = (mesh.geometry.index?.count ?? 0) / 6;
            mesh.geometry.setDrawRange(0, Math.ceil(share * quads) * 6);
            const material = mesh.material as MeshBasicMaterial;
            material.color.copy(state.tint).multiplyScalar(glow);
            material.opacity = opacity;
            syncSlashShade(mesh, opacity);
            if (share >= 1 && state.isSparkOwed) {
                state.isSparkOwed = false;
                swordFlipbooks.play("tip-sparks", {
                    at: readSlashTip(mesh, tipAt),
                });
            }
            if (opacity === 0) mesh.visible = false;
        }
        stepEcho(echoRef.current, state, glow, deltaSeconds);
        const trail = echoRef.current;
        //  Over its slash, the after-image shades only what the slash's own
        //  shade leaves, so the two make one rim rather than darken twice.
        if (trail?.visible) {
            const echoOpacity = (trail.material as MeshBasicMaterial).opacity;
            syncSlashShade(trail, Math.max(0, echoOpacity - opacity));
        }
    });
    const slashMaterial = (variant: number) => (
        <meshBasicMaterial
            map={stripMaps[variant]}
            toneMapped={false}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
            side={DoubleSide}
        />
    );
    return (
        <group ref={holderRef} position={[0, 0.5, 0]}>
            {slashes.map((geometry, index) => {
                const variant = Math.floor(index / swings.length);
                return (
                    <mesh
                        key={`${variant}-${swings[index % swings.length].name}`}
                        ref={(mesh) => {
                            slashesRef.current[index] = mesh;
                        }}
                        geometry={geometry}
                        visible={false}
                        renderOrder={10}
                    >
                        {slashMaterial(variant)}
                        <SlashShade
                            geometry={geometry}
                            map={stripMaps[variant]}
                        />
                    </mesh>
                );
            })}
            <mesh
                ref={echoRef}
                geometry={slashes[0]}
                visible={false}
                renderOrder={10}
            >
                {slashMaterial(0)}
                <SlashShade geometry={slashes[0]} map={stripMaps[0]} />
            </mesh>
            <mesh
                ref={waveRef}
                geometry={waveGeometry}
                visible={false}
                renderOrder={10}
            >
                <meshBasicMaterial
                    vertexColors
                    toneMapped={false}
                    transparent
                    depthWrite={false}
                    blending={AdditiveBlending}
                    side={DoubleSide}
                />
            </mesh>
        </group>
    );
}

/** A finisher's after-image: its seconds, and its slash's colour. */
interface EchoRun {
    echoSeconds: number;
    tint: Color;
    slashSeconds: number;
}

/** Shows a finisher's after-image a beat behind its slash, fading. */
function stepEcho(
    mesh: Mesh | null,
    state: EchoRun,
    glow: number,
    deltaSeconds: number,
) {
    if (!mesh) return;
    const lifeSeconds = state.slashSeconds + 0.1;
    const share = (state.echoSeconds - echo.delaySeconds) / lifeSeconds;
    state.echoSeconds += deltaSeconds;
    mesh.visible = share >= 0 && share < 1;
    if (!mesh.visible) return;
    const material = mesh.material as MeshBasicMaterial;
    material.color.copy(state.tint).multiplyScalar(glow);
    material.opacity = echo.opacity * (1 - share);
}

/** A wave's run: the level it was sent at, its seconds so far, its reach
 *  and its aim. */
interface WaveRun {
    level: number;
    waveSeconds: number;
    waveReach: number;
    waveAimX: number;
    waveAimZ: number;
}

/** Carries the wave down its aim, from inside the slash to its reach,
 *  fading over its last half. */
function stepWave(mesh: Mesh | null, state: WaveRun, deltaSeconds: number) {
    if (!mesh) return;
    const share = state.waveSeconds / comboTuning.waveSeconds;
    mesh.visible = share < 1;
    state.waveSeconds += deltaSeconds;
    if (share >= 1) return;
    const distance = 0.6 + (state.waveReach - waveRadius - 0.6) * share;
    mesh.position.set(state.waveAimX * distance, 0, state.waveAimZ * distance);
    mesh.rotation.set(
        -Math.PI / 2,
        0,
        Math.atan2(-state.waveAimX, -state.waveAimZ),
    );
    const material = mesh.material as MeshBasicMaterial;
    material.color
        .set(comboColors[state.level])
        .multiplyScalar(hitFeel.heavySlashGlow);
    material.opacity = Math.min(1, 2 * (1 - share));
}

/** Blinks its children while the character is protected after a blow. */
export function HurtBlink({
    entity,
    children,
}: Pick<CharacterViewProps, "entity"> & { children: ReactNode }) {
    const groupRef = useRef<Group>(null);
    useFrame(({ clock }) => {
        const hurt = readTrait(entity, HurtTrait);
        if (!groupRef.current) return;
        groupRef.current.visible =
            !hurt ||
            hurt.protectSeconds <= 0 ||
            Math.sin(clock.elapsedTime * 2 * Math.PI * 12) > 0;
    });
    return <group ref={groupRef}>{children}</group>;
}
