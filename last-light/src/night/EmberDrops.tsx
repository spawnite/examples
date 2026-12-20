import { useFrame } from "@react-three/fiber";
import { setExposureWeight, useEvent, useWorld } from "@spawnite/engine";
import {
    createQuery,
    readDrawnPose,
    readRoomSeconds,
    TransformTrait,
    type DrawnPose,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    BufferAttribute,
    Color,
    DataTexture,
    IcosahedronGeometry,
    LinearFilter,
    InstancedBufferAttribute,
    InstancedMesh,
    MeshBasicMaterial,
    Object3D,
    PerspectiveCamera,
    PlaneGeometry,
    Quaternion,
    Vector3,
} from "three";
import { measureCoalGlow } from "../deep/EmberCoalView";
import { bankArrivalSeconds, bankTrailSeconds } from "../lantern/feedBeat";
import { readLampShareAt } from "./firstDusk";
import {
    EmberBankedEvent,
    EmberCarryTrait,
    EmberDropTrait,
    EmberOutEvent,
    EmberTakenEvent,
    readEmberFlightSeconds,
} from "./embers";
import { EmberSound, playEmberSound } from "./emberSounds";
import { SiegeTrait } from "./siege";
import { readFlamePoint } from "./WardRim";

//  Every ember of the ward's nights as a page draws it, in three instanced
//  draws for all of them. The drops on the ground and each arc from a kill
//  take two: a faceted coal glowing through the char, and a soft halo that
//  faces the camera, so a drop reads from 15 m off at the player's low
//  camera in the dark. A drop flashes its last seconds by brightness
//  alone, its hue held. The third draws the carried embers in a pure
//  orange, blue none, so the Deep's night grade spares it: one glow a
//  pocket at the hip, sized by its count, with sparks drifting off it, and
//  each bank's flight into the lamp with a flash there as each lands.
//  Every glow holds through the frame's exposure, as the Deep's coal does,
//  and lights nothing: no light slot, the same at every quality level, as
//  a cue draws. Every frame moves them: a pocket follows its carrier's
//  drawn body, and an arc, a spark and a flash run on the room's clock to
//  the fraction of a tick, so none holds between the room's 20 steps a
//  second beside the bodies the engine eases.

/** The most embers drawn at once: the room's cap on drops, and the
 *  pockets and the banks' flights beside them. */
const mostEmbers = 512;
/** The coal's colour and its halo's at rest, before the night's glow
 *  strength: estimates read at night from 3 m and 15 m. */
//  The coal is the dark shape inside its glow, never the brightest one: a
//  deep ember red at about a third of the halo's strength, its facets
//  shaded apart so it reads as a lump; the halo carries the heat, a soft
//  hot core fading through orange to nothing.
const coalColor = new Color("#a83000").multiplyScalar(0.55);
const haloStrength = 1;
/** Metres across a drop's coal and its halo. */
const coalSize = 0.13;
const haloSize = 1.1;
/** Metres above its spot a lying drop's coal sits; its halo's middle
 *  sits on the coal's top. */
const coalLift = 0.08;
/** Metres the arc from a kill climbs at its top, and a metre of its
 *  length adds. */
const arcRise = 1.2;
const arcRisePerMetre = 0.08;
/** A carried pocket's middle: at the hip, metres above the feet, a
 *  little behind the body and out to its side, in the character's own
 *  turn. */
const pocketHeight = 0.92;
const pocketBehind = 0.06;
const pocketSide = 0.26;
/** A carried pocket's one glow by its count: metres across from
 *  `pocketFar` metres out, a quarter more a step, and its brightness, so
 *  one reads small and dim and three larger and hotter, three capped at
 *  the carried lantern's own level. Held whole in the dark and in the
 *  light alike. */
const pocketLooks = [
    { size: 0, bright: 0 },
    { size: 0.4, bright: 0.7 },
    { size: 0.5, bright: 0.85 },
    { size: 0.625, bright: 1 },
] as const;
/** Pixels across the least a carried glow draws at a 1080-pixel-tall
 *  view, so a carrier far off still shows. */
const pocketFloorPixels = 14;
/** Metres from the viewer within which a carried glow is whole, and the
 *  least share of its size it keeps nearer, so the carrier's own view
 *  reads a coal at the hip rather than a disc. */
const pocketFar = 10;
const pocketNearShare = 0.4;
/** Metres a pocket's glows stand toward the viewer, so the carrier's own
 *  body never hides them; a trunk or a wall between still does. */
const pocketToward = 0.15;
/** A banked ember in flight: metres across its glow, its brightness, and
 *  metres its low arc climbs. Full strength in the lamp's light, where the
 *  night's glow factor would dim it. */
const flight = { size: 0.6, bright: 1.6, rise: 0.5 };
/** The flash at the lamp as each ember lands: metres across at its start
 *  and its end, seconds it rises and fades, and its brightness at its
 *  peak. */
const flash = { from: 0.8, to: 2.4, rise: 0.06, fade: 0.3, bright: 2.4 };
/** Seconds from a bank to its last flash's end. */
const bankEndSeconds =
    bankArrivalSeconds + 2 * bankTrailSeconds + flash.rise + flash.fade;
/** The sparks that drift up off a carried pocket, so another player sees a
 *  carrier by the motion above the hip: one every `period` seconds, each
 *  living `life` seconds, climbing `rise` metres and swaying `sway` metres
 *  across, `size` metres across from 10 m out, at `bright`. */
const spark = {
    period: 0.4,
    life: 0.8,
    rise: 0.3,
    sway: 0.04,
    size: 0.16,
    bright: 0.9,
    floorPixels: 6,
};
/** Texels across the halo's falloff, and its hot core's and its rim's
 *  colours, the core within the middle tenth. */
const haloTexels = 64;
const haloCore = new Color("#fff0c8");
const haloRim = new Color("#ff5a00");
/** The carried glow's hot core and its rim, each with blue none, as the
 *  Deep's night grade asks of what burns. */
const glowCore = new Color(1, 0.8, 0);
const glowRim = new Color(1, 0.2, 0);
/** A flash's beats a second as its last seconds start and as it goes, and
 *  the least of its brightness at the bottom of a beat. */
const flashBeats = { from: 1.5, to: 5 };
const flashLow = 0.2;
/** Seconds after landing a drop first seen still plays its landing, so a
 *  drop that streams in long after it landed lands silently. */
const landHeard = 0.5;

const drops = createQuery(EmberDropTrait, TransformTrait);
const carriers = createQuery(EmberCarryTrait, TransformTrait);
const placer = new Object3D();
const shade = new Color();
/** A carrier's drawn pose, read into for each pocket and bank. */
const carrierPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** The glow a pocket of `count` embers draws, three at most. */
export function readPocketLook(count: number) {
    return pocketLooks[Math.min(Math.max(Math.floor(count), 0), 3)];
}

/** The share of its size a glow that shrinks near keeps at `distance`
 *  metres from the viewer. */
function measureNearShare(distance: number) {
    return Math.min(Math.max(distance / pocketFar, pocketNearShare), 1);
}

/** How far ember `index` of a banked pocket has flown into the lamp
 *  `seconds` after the bank, 0 to 1: each a little behind the one
 *  before. */
export function measureBankFlight(seconds: number, index: number) {
    const along = (seconds - index * bankTrailSeconds) / bankArrivalSeconds;
    return Math.min(Math.max(along, 0), 1);
}

/** The flash at the lamp `seconds` after a bank, 0 to 1: none until the
 *  first ember lands, a quick rise, then a fade. */
export function measureBankFlash(seconds: number) {
    const since = seconds - bankArrivalSeconds;
    if (since <= 0) return 0;
    if (since < flash.rise) return since / flash.rise;
    const fading = (since - flash.rise) / flash.fade;
    return fading >= 1 ? 0 : (1 - fading) * (1 - fading);
}

/** Where a bank's flight leaves from, its carrier's feet: where the page
 *  draws the carrier now, as its pocket last drew, and the record's spot
 *  for a carrier the page does not draw. */
export function readBankFrom(
    world: World,
    record: { by: Entity | null; x: number; y: number; z: number },
): { x: number; y: number; z: number } {
    const drawn = record.by && readDrawnPose(world, record.by, carrierPose);
    return drawn ? drawn.position : record;
}

/** One banked pocket's flight into its lantern. */
interface BankFlight {
    from: { x: number; y: number; z: number };
    to: { x: number; y: number; z: number };
    count: number;
    startAtSeconds: number;
}

/** A drop's brightness at `now`: whole until it flashes, then beating
 *  faster toward its end, never below `flashLow`. */
export function measureEmberFlash(
    now: number,
    flashAtSeconds: number,
    goneAtSeconds: number,
) {
    if (now < flashAtSeconds) return 1;
    const span = Math.max(goneAtSeconds - flashAtSeconds, 1e-3);
    const along = Math.min((now - flashAtSeconds) / span, 1);
    const beats = flashBeats.from + (flashBeats.to - flashBeats.from) * along;
    const phase = (now - flashAtSeconds) * beats;
    const beat = 0.5 + 0.5 * Math.cos(phase * Math.PI * 2);
    return flashLow + (1 - flashLow) * beat;
}

/** Where a drop arcing from `from` to `to` stands at `along`, 0 to 1,
 *  climbing `rise` metres at its top: a kill's arc by its length unless
 *  given. */
function placeOnArc(
    from: { x: number; y: number; z: number },
    to: { x: number; y: number; z: number },
    along: number,
    into: { x: number; y: number; z: number },
    rise = arcRise + arcRisePerMetre * Math.hypot(to.x - from.x, to.z - from.z),
) {
    into.x = from.x + (to.x - from.x) * along;
    into.z = from.z + (to.z - from.z) * along;
    into.y = from.y + (to.y - from.y) * along + 4 * rise * along * (1 - along);
}

/** 0 at `from` or under, 1 at `to` or over, eased between. */
function smoothstep(value: number, from: number, to: number) {
    const along = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return along * along * (3 - 2 * along);
}

/** The halo's map: a hot near-white core in its middle tenth that turns
 *  orange and fades to nothing at the edge, so its brightest part is soft
 *  and its colour its own; the instance colour sets its strength alone. */
function createHaloMap() {
    return createGlowMap({
        core: haloCore,
        rim: haloRim,
        fadePower: 2.2,
        isCutBelow: true,
    });
}

/** The carried glow's map: the halo's falloff from `glowCore` to
 *  `glowRim`, pure. */
export function createPocketGlowMap() {
    return createGlowMap({
        core: glowCore,
        rim: glowRim,
        fadePower: 1.4,
        isCutBelow: false,
    });
}

/** How a glow's map is drawn: its colour in the middle and at its rim, the
 *  power its falloff takes, and whether its lower half fades out before
 *  the ground, as a lying drop's does. A carried glow hangs in the air and
 *  falls off softer, so it reads its whole size from 10 m. */
interface GlowMapOptions {
    core: Color;
    rim: Color;
    fadePower: number;
    isCutBelow: boolean;
}

/** A glow's map from its core in the middle to its rim, fading to nothing
 *  at the edge. */
function createGlowMap({ core, rim, fadePower, isCutBelow }: GlowMapOptions) {
    const data = new Uint8Array(haloTexels * haloTexels * 4);
    const hue = new Color();
    for (let row = 0; row < haloTexels; row++)
        for (let column = 0; column < haloTexels; column++) {
            const across = Math.hypot(
                (column + 0.5) / haloTexels - 0.5,
                (row + 0.5) / haloTexels - 0.5,
            );
            //  Its lower half fades out before the ground, so the ground
            //  never cuts it in a line; its core sits on the coal's top.
            const below = (row + 0.5) / haloTexels;
            const lower =
                !isCutBelow || below >= 0.5 ? 1 : smoothstep(below, 0.2, 0.5);
            const fade = Math.max(1 - across * 2, 0) ** fadePower * lower;
            const toRim = Math.min(Math.max((across - 0.03) / 0.12, 0), 1);
            hue.copy(core).lerp(rim, toRim).multiplyScalar(fade);
            data.set(
                [hue.r * 255, hue.g * 255, hue.b * 255, 255].map(Math.round),
                (row * haloTexels + column) * 4,
            );
        }
    const texture = new DataTexture(data, haloTexels, haloTexels);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** The coal's lump: a rounded twenty-sided shape whose faces are shaded
 *  apart, darker and lighter checks of one red. */
function createCoalGeometry() {
    const geometry = new IcosahedronGeometry(coalSize, 1);
    const count = geometry.getAttribute("position").count;
    const shades = new Float32Array(count * 3);
    for (let face = 0; face < count / 3; face++) {
        const value = 0.45 + 0.55 * ((face * 0.618034) % 1);
        for (let corner = 0; corner < 9; corner++)
            shades[face * 9 + corner] = value;
    }
    geometry.setAttribute("color", new BufferAttribute(shades, 3));
    return geometry;
}

/** Three instanced meshes: the coals, their halos, and the carried
 *  glows. */
function createEmberMeshes() {
    const coalMaterial = new MeshBasicMaterial({
        name: "ember-drop-coal",
        vertexColors: true,
    });
    setExposureWeight(coalMaterial, 0);
    const coals = new InstancedMesh(
        createCoalGeometry(),
        coalMaterial,
        mostEmbers,
    );
    const haloMaterial = new MeshBasicMaterial({
        name: "ember-drop-halo",
        map: createHaloMap(),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
    });
    setExposureWeight(haloMaterial, 0);
    const halos = new InstancedMesh(
        new PlaneGeometry(1, 1),
        haloMaterial,
        mostEmbers,
    );
    const glowMaterial = new MeshBasicMaterial({
        name: "ember-pocket-glow",
        map: createPocketGlowMap(),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
    });
    setExposureWeight(glowMaterial, 0);
    const glows = new InstancedMesh(
        new PlaneGeometry(1, 1),
        glowMaterial,
        mostEmbers,
    );
    for (const mesh of [coals, halos, glows]) {
        mesh.instanceColor = new InstancedBufferAttribute(
            new Float32Array(mostEmbers * 3),
            3,
        );
        mesh.count = 0;
        mesh.frustumCulled = false;
    }
    //  After the dark's curtain at the rim, so a carrier's halo outside the
    //  light still shows from inside it.
    halos.renderOrder = 10;
    glows.renderOrder = 10;
    //  Faced again for each camera that draws them, such as a second view
    //  or a shot's, not only the player's.
    halos.onBeforeRender = (_renderer, _scene, camera) => {
        if (halos.count === 0) return;
        for (let index = 0; index < halos.count; index++)
            placeHalo(halos, index, camera);
        halos.instanceMatrix.needsUpdate = true;
    };
    glows.onBeforeRender = (_renderer, _scene, camera) => {
        if (glows.count === 0) return;
        placeGlows(glows, camera);
        glows.instanceMatrix.needsUpdate = true;
    };
    coals.name = "ember-drop-coals";
    halos.name = "ember-drop-halos";
    glows.name = "ember-pocket-glows";
    return { coals, halos, glows };
}

/** What one frame writes its embers into. */
interface Frame {
    coals: InstancedMesh;
    halos: InstancedMesh;
    count: number;
    /** The carried glows, counted apart from the drops. */
    glows: InstancedMesh;
    glowCount: number;
    camera: Object3D;
    /** The night's glow strength at the camera, which every ember takes. */
    glow: number;
}

const spot = { x: 0, y: 0, z: 0 };
/** Each halo's middle and size, four numbers an ember, so a halo faces
 *  whichever camera draws it. */
const haloSpots = new Float32Array(mostEmbers * 4);

/** Places halo `index` at its spot, facing `camera`. */
function placeHalo(halos: InstancedMesh, index: number, camera: Object3D) {
    placer.position.set(
        haloSpots[index * 4],
        haloSpots[index * 4 + 1],
        haloSpots[index * 4 + 2],
    );
    camera.getWorldQuaternion(placer.quaternion);
    placer.scale.setScalar(haloSpots[index * 4 + 3]);
    placer.updateMatrix();
    halos.setMatrixAt(index, placer.matrix);
}
const arcFrom = { x: 0, y: 0, z: 0 };

/** One carried glow as `writeGlow` takes it: its spot, metres across, its
 *  brightness, metres it stands from its spot in the viewer's own frame,
 *  across, up and toward the viewer, whether it shrinks as the viewer
 *  comes near, and the least pixels across it draws, 0 for none. */
interface Glow {
    x: number;
    y: number;
    z: number;
    size: number;
    bright: number;
    across: number;
    up: number;
    toward: number;
    shrinksNear: boolean;
    floorPixels: number;
}
const glow: Glow = {
    x: 0,
    y: 0,
    z: 0,
    size: 0,
    bright: 0,
    across: 0,
    up: 0,
    toward: 0,
    shrinksNear: false,
    floorPixels: 0,
};
/** Each carried glow's spot, size, offset, shrink mark and floor, nine
 *  numbers a glow, so it faces and sizes for whichever camera draws it. */
const glowFloats = 9;
const glowSpots = new Float32Array(mostEmbers * glowFloats);
const viewRight = new Vector3();
const viewUp = new Vector3();
const viewBack = new Vector3();
const viewAt = new Vector3();
/** The view height the pixel floors are counted at. */
const floorViewPixels = 1080;

/** Writes `from` as the frame's next carried glow. */
function writeGlow(frame: Frame, from: Glow) {
    if (frame.glowCount >= mostEmbers) return;
    const index = frame.glowCount++;
    const at = index * glowFloats;
    glowSpots[at] = from.x;
    glowSpots[at + 1] = from.y;
    glowSpots[at + 2] = from.z;
    glowSpots[at + 3] = from.size;
    glowSpots[at + 4] = from.across;
    glowSpots[at + 5] = from.up;
    glowSpots[at + 6] = from.toward;
    glowSpots[at + 7] = from.shrinksNear ? 1 : 0;
    glowSpots[at + 8] = from.floorPixels;
    frame.glows.setColorAt(index, shade.setScalar(from.bright));
}

/** Places every carried glow at its spot and offset, facing `camera`,
 *  never under its floor in pixels of a 1080-pixel-tall view at the
 *  camera's field of view. */
function placeGlows(glows: InstancedMesh, camera: Object3D) {
    //  Metres a pixel spans a metre from a perspective camera, from a view
    //  1080 pixels tall, so the floor reads the same at every size.
    const pixelSpan =
        camera instanceof PerspectiveCamera
            ? (2 * Math.tan((camera.fov * Math.PI) / 360)) / floorViewPixels
            : 0;
    viewRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    viewUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    viewBack.setFromMatrixColumn(camera.matrixWorld, 2).normalize();
    camera.getWorldQuaternion(placer.quaternion);
    camera.getWorldPosition(viewAt);
    for (let index = 0; index < glows.count; index++) {
        const at = index * glowFloats;
        placer.position
            .set(glowSpots[at], glowSpots[at + 1], glowSpots[at + 2])
            .addScaledVector(viewRight, glowSpots[at + 4])
            .addScaledVector(viewUp, glowSpots[at + 5])
            .addScaledVector(viewBack, glowSpots[at + 6]);
        const distance = placer.position.distanceTo(viewAt);
        const size =
            glowSpots[at + 3] *
            (glowSpots[at + 7] === 1 ? measureNearShare(distance) : 1);
        placer.scale.setScalar(
            Math.max(size, glowSpots[at + 8] * pixelSpan * distance),
        );
        placer.updateMatrix();
        glows.setMatrixAt(index, placer.matrix);
    }
}

/** Writes one ember at `at`, `size` times a lying one's, at `bright`. */
function writeEmber(
    frame: Frame,
    at: { x: number; y: number; z: number },
    size: number,
    bright: number,
) {
    if (frame.count >= mostEmbers) return;
    const index = frame.count++;
    placer.position.set(at.x, at.y + coalLift * size, at.z);
    placer.rotation.set(0.4, (at.x + at.z) * 1.7, 0.2);
    placer.scale.set(size, size * 0.75, size);
    placer.updateMatrix();
    frame.coals.setMatrixAt(index, placer.matrix);
    frame.coals.setColorAt(
        index,
        shade.copy(coalColor).multiplyScalar(frame.glow * bright),
    );
    haloSpots[index * 4] = at.x;
    haloSpots[index * 4 + 1] = at.y + (coalLift + coalSize * 0.75) * size;
    haloSpots[index * 4 + 2] = at.z;
    haloSpots[index * 4 + 3] = haloSize * size;
    frame.halos.setColorAt(
        index,
        shade.setScalar(haloStrength * frame.glow * bright),
    );
}

/** The lying drops and their arcs, playing a drop's landing once. */
function writeDrops(
    world: World,
    frame: Frame,
    now: number,
    landed: Set<Entity>,
) {
    for (const entity of world.query(drops)) {
        const drop = entity.get(EmberDropTrait);
        const at = entity.get(TransformTrait)?.position;
        if (!drop || !at) continue;
        if (now < drop.landsAtSeconds) {
            arcFrom.x = drop.fromX;
            arcFrom.y = drop.fromY + 1;
            arcFrom.z = drop.fromZ;
            const flight = readEmberFlightSeconds(
                Math.hypot(at.x - arcFrom.x, at.z - arcFrom.z),
            );
            const along = 1 - (drop.landsAtSeconds - now) / flight;
            placeOnArc(arcFrom, at, Math.max(along, 0), spot);
            writeEmber(frame, spot, 1, 1.4);
            continue;
        }
        if (!landed.has(entity)) {
            landed.add(entity);
            if (now - drop.landsAtSeconds < landHeard)
                playEmberSound(EmberSound.Land, at);
        }
        writeEmber(
            frame,
            at,
            1,
            measureEmberFlash(now, drop.flashAtSeconds, drop.goneAtSeconds),
        );
    }
}

/** Each carried pocket's glow at the hip, and the sparks off it. */
function writePockets(world: World, frame: Frame, now: number) {
    for (const entity of world.query(carriers)) {
        const carry = entity.get(EmberCarryTrait);
        if (!carry || carry.count <= 0) continue;
        //  Where the frame drew the carrier, eased between the room's
        //  steps, so the pocket rides the hip the player sees.
        const place = readDrawnPose(world, entity, carrierPose);
        if (!place) continue;
        const look = readPocketLook(carry.count);
        //  At the side, +x in its own turn, a little behind, -z.
        pocketOffset
            .set(pocketSide, 0, -pocketBehind)
            .applyQuaternion(place.rotation);
        glow.x = place.position.x + pocketOffset.x;
        glow.y = place.position.y + pocketHeight;
        glow.z = place.position.z + pocketOffset.z;
        glow.size = look.size;
        glow.bright = look.bright;
        glow.across = 0;
        glow.up = 0;
        glow.toward = pocketToward;
        glow.shrinksNear = true;
        glow.floorPixels = pocketFloorPixels;
        writeGlow(frame, glow);
        writeSparks(frame, now, entity.id());
    }
}
const pocketOffset = new Vector3();

/** The sparks off the pocket whose middle `glow` holds, at `now`, each
 *  carrier's on a phase of its own from `seed`. */
function writeSparks(frame: Frame, now: number, seed: number) {
    const fromY = glow.y;
    const phase = ((seed * 0.618034) % 1) * spark.period;
    glow.size = spark.size;
    glow.floorPixels = spark.floorPixels;
    glow.up = 0;
    for (let each = 0; each * spark.period < spark.life; each++) {
        const age =
            ((now + phase + each * spark.period) % spark.life) / spark.life;
        glow.y = fromY + spark.rise * age;
        glow.across = spark.sway * Math.sin((age + each * 0.5) * Math.PI * 2);
        glow.bright = spark.bright * Math.sin(age * Math.PI);
        writeGlow(frame, glow);
    }
    glow.y = fromY;
}

/** Each banking pocket's flight into its lamp and the flash there,
 *  dropping finished banks from `banks`. */
function writeBanks(frame: Frame, now: number, banks: BankFlight[]) {
    glow.across = 0;
    glow.up = 0;
    glow.toward = 0;
    glow.shrinksNear = false;
    glow.floorPixels = 0;
    for (let index = banks.length - 1; index >= 0; index--) {
        const bank = banks[index];
        const since = now - bank.startAtSeconds;
        if (since >= bankEndSeconds) {
            banks.splice(index, 1);
            continue;
        }
        for (let each = 0; each < Math.min(bank.count, 3); each++) {
            //  Not yet left: the pocket's glow is gone, so nothing draws.
            if (since < each * bankTrailSeconds) continue;
            const along = measureBankFlight(since, each);
            if (along < 1) {
                glow.size = flight.size;
                glow.bright = flight.bright;
                placeOnArc(bank.from, bank.to, along, glow, flight.rise);
                writeGlow(frame, glow);
                continue;
            }
            //  Landed: its own flash at the lamp.
            const landed = since - each * bankTrailSeconds;
            const flashing = measureBankFlash(landed);
            if (flashing === 0) continue;
            const grown = Math.min(
                (landed - bankArrivalSeconds) / (flash.rise + flash.fade),
                1,
            );
            glow.x = bank.to.x;
            glow.y = bank.to.y;
            glow.z = bank.to.z;
            glow.size = flash.from + (flash.to - flash.from) * grown;
            glow.bright = flash.bright * flashing;
            writeGlow(frame, glow);
        }
    }
}
const flamePoint = new Vector3();

/** Every ember of the ward's nights. Mount it once in a scene's views. */
export function EmberDrops() {
    const world = useWorld();
    const { coals, halos, glows } = useMemo(() => createEmberMeshes(), []);
    const meshes = useMemo(() => [coals, halos, glows], [coals, halos, glows]);
    const landed = useMemo(() => new Set<Entity>(), []);
    const flights = useMemo<BankFlight[]>(() => [], []);
    useEffect(
        () => () => {
            halos.material.map?.dispose();
            glows.material.map?.dispose();
            for (const mesh of [coals, halos, glows]) {
                mesh.geometry.dispose();
                mesh.material.dispose();
            }
        },
        [coals, halos, glows],
    );
    useEvent(EmberTakenEvent, ({ record }) =>
        playEmberSound(EmberSound.Take, record),
    );
    useEvent(EmberOutEvent, ({ record }) =>
        playEmberSound(EmberSound.Out, record),
    );
    useEvent(EmberBankedEvent, ({ entity, record }) => {
        const post = entity?.get(TransformTrait)?.position;
        if (!post || !entity?.has(SiegeTrait)) return;
        const feet = readBankFrom(world, record);
        const from = { x: feet.x, y: feet.y + pocketHeight, z: feet.z };
        readFlamePoint(entity, post, flamePoint);
        const to = { x: flamePoint.x, y: flamePoint.y, z: flamePoint.z };
        flights.push({
            from,
            to,
            count: record.count,
            startAtSeconds: readRoomSeconds(world),
        });
        playEmberSound(EmberSound.Bank, to);
    });
    const frame = useMemo<Frame>(
        () => ({
            coals,
            halos,
            count: 0,
            glows,
            glowCount: 0,
            camera: placer,
            glow: 1,
        }),
        [coals, halos, glows],
    );
    useFrame(({ camera }) => {
        //  The flight above starts on this clock too, so an arc runs its
        //  whole length on one time.
        const now = readRoomSeconds(world);
        frame.count = 0;
        frame.glowCount = 0;
        frame.camera = camera;
        frame.glow = measureCoalGlow(
            readLampShareAt(world, camera.position.x, camera.position.z),
        ).glow;
        writeDrops(world, frame, now, landed);
        writePockets(world, frame, now);
        writeBanks(frame, now, flights);
        coals.count = frame.count;
        halos.count = frame.count;
        glows.count = frame.glowCount;
        //  A mesh that draws none uploads nothing: most frames hold no
        //  ember far from the Deep and the siege.
        for (const mesh of meshes) {
            if (mesh.count === 0) continue;
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
        //  A drop seen once and gone no longer needs its landing kept.
        if (landed.size > mostEmbers * 4) landed.clear();
    });
    return (
        <>
            <primitive object={coals} />
            <primitive object={halos} />
            <primitive object={glows} />
        </>
    );
}
