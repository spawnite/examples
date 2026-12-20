import { MathUtils } from "three";

//  The wall's sign: a low line of embers smouldering on the ground along a
//  round map's stop, so a player in the dark sees where they stop before
//  they do. Everything lies on the ground: a floating ember reads as a
//  firefly. Placed by the arc's own whole metres, so nothing swims as the
//  camera moves.

/** Metres from the camera within which the line draws, and the share of
 *  its reach it fades out over. */
export const emberReach = 40;
const fadeShare = 0.45;

/** Embers along each metre of the stop. */
const embersPerMetre = 14;

/** Embers drawn at most. */
export const emberCapacity = Math.ceil(2 * emberReach * embersPerMetre) + 2;

/** Metres past the stop the embers and the glow reach, and before it: a
 *  player stops at the line's near side with it at their feet. */
export const emberBand = { before: 0.9, past: 2.8 } as const;

/** Metres past the stop the embers lie, from its near side on. */
const emberSpread = { near: -0.4, far: 2.2 } as const;

/** The glow's section across the stop: metres past it, and the share of
 *  the glow there. */
const glowSection = [
    { past: -emberBand.before, share: 0 },
    { past: 0, share: 0.6 },
    { past: 0.7, share: 1 },
    { past: 1.6, share: 0.4 },
    { past: emberBand.past, share: 0 },
] as const;

/** The glow's columns, a metre apart along the stop, and its vertices. */
const glowColumns = 2 * emberReach + 1;
export const glowRows = glowSection.length;
export const glowVertices = glowColumns * glowRows;

/** The strip's triangles, laid once. */
export function listGlowIndices(): number[] {
    const indices: number[] = [];
    for (let column = 0; column < glowColumns - 1; column++)
        for (let row = 0; row < glowRows - 1; row++) {
            const a = column * glowRows + row;
            const b = a + glowRows;
            indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
    return indices;
}

/** A number from 0 to 1 that `index` and `salt` give every time. */
function readHash(index: number, salt: number) {
    const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

/** Where the line is laid from: the stop's circle, its middle, the
 *  camera's place, how far from it the smoke lets the line draw, and the
 *  ground. */
export interface EmberLine {
    radius: number;
    middle: { x: number; z: number };
    eye: { x: number; y: number; z: number };
    reach: number;
    readHeight: (x: number, z: number) => number;
}

/** Whether a camera at `eye` stands near enough for the line to draw. */
export function isEmberLineNear({
    radius,
    middle,
    eye,
}: Pick<EmberLine, "radius" | "middle"> & { eye: { x: number; z: number } }) {
    return (
        Math.abs(Math.hypot(eye.x - middle.x, eye.z - middle.z) - radius) <
        emberReach
    );
}

/** The share of the line's strength at a point: none at its reach from the
 *  camera, so the smoke never cuts it. */
function readFade({ eye, reach }: EmberLine, x: number, y: number, z: number) {
    const most = Math.min(reach, emberReach);
    const away = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    return MathUtils.clamp((most - away) / (most * fadeShare), 0, 1);
}

/** The camera's bearing round the middle, in turns from 0 to 1. */
const readTurns = ({ middle, eye }: EmberLine) =>
    Math.atan2(eye.z - middle.z, eye.x - middle.x) / (Math.PI * 2);

/** The whole numbers round a ring of `perMetre` things a metre: the same
 *  ring at both ends of the bearing's turnover. */
const readRing = (radius: number, perMetre: number) =>
    Math.round(radius * Math.PI * 2 * perMetre);

/** `index` round a ring of `size`, from 0 to `size`. */
const wrap = (index: number, size: number) => ((index % size) + size) % size;

/** An ember: where it lies, its size, its turn and its brightness. */
export interface LineEmber {
    x: number;
    y: number;
    z: number;
    size: number;
    turn: number;
    brightness: number;
}

/** Gives `write` each ember to draw, at most `emberCapacity`, in one
 *  record it writes again for each; returns how many. */
export function layEmbers(
    line: EmberLine,
    write: (index: number, ember: LineEmber) => void,
): number {
    const { radius, middle, readHeight } = line;
    const ring = readRing(radius, embersPerMetre);
    const arc = readTurns(line) * ring;
    const span = emberReach * embersPerMetre;
    const ember: LineEmber = {
        x: 0,
        y: 0,
        z: 0,
        size: 0,
        turn: 0,
        brightness: 0,
    };
    let count = 0;
    for (
        let index = Math.ceil(arc - span);
        index <= arc + span && count < emberCapacity;
        index++
    ) {
        const id = wrap(index, ring);
        const angle = (id / ring) * Math.PI * 2;
        //  Most lie near the stop, thinning past it.
        const depth = readHash(id, 1) ** 2;
        const out =
            radius + MathUtils.lerp(emberSpread.near, emberSpread.far, depth);
        ember.x = middle.x + Math.cos(angle) * out;
        ember.z = middle.z + Math.sin(angle) * out;
        ember.y = readHeight(ember.x, ember.z);
        const fade = readFade(line, ember.x, ember.y, ember.z);
        if (fade === 0) continue;
        ember.size = 0.5 + 1.2 * readHash(id, 4) ** 2;
        ember.turn = readHash(id, 3) * Math.PI * 2;
        ember.brightness =
            (0.35 + 0.65 * readHash(id, 2)) * (1 - depth * 0.6) * fade;
        write(count++, ember);
    }
    return count;
}

/** About how long a patch of the glow is, brighter or darker than the
 *  next, in metres. */
const patchMetres = 3;

/** Metres the glow's middle wanders across the line, side to side. */
const glowWander = 1;

/** Metres the glow stands over the ground, clear of its triangles. */
const glowLift = 0.06;

/** Writes the glow's strip into `positions` and `colours`, three numbers a
 *  vertex: on the ground, brighter and darker along the stop. */
export function layGlow(
    line: EmberLine,
    positions: Float32Array,
    colours: Float32Array,
) {
    const { radius, middle, readHeight } = line;
    const ring = readRing(radius, 1);
    const patches = Math.round(ring / patchMetres);
    const arc = Math.round(readTurns(line) * ring);
    for (let column = 0; column < glowColumns; column++) {
        const metre = wrap(arc + column - emberReach, ring);
        const angle = (metre / ring) * Math.PI * 2;
        //  Its patch, eased into the next: how bright it smoulders, most
        //  of them dim, and how far it lies from the line.
        const at = (metre / ring) * patches;
        const from = Math.floor(at);
        const ease = MathUtils.smoothstep(at - from, 0, 1);
        const readPatch = (salt: number) =>
            MathUtils.lerp(
                readHash(from, salt),
                readHash(wrap(from + 1, patches), salt),
                ease,
            );
        const bright = 0.12 + 0.88 * readPatch(5) ** 2;
        const aside = (readPatch(6) - 0.5) * glowWander;
        for (const [row, { past, share }] of glowSection.entries()) {
            const out = radius + past + (share === 0 ? 0 : aside);
            const x = middle.x + Math.cos(angle) * out;
            const z = middle.z + Math.sin(angle) * out;
            const vertex = (column * glowRows + row) * 3;
            positions[vertex] = x;
            const y = readHeight(x, z) + glowLift;
            positions[vertex + 1] = y;
            positions[vertex + 2] = z;
            colours.fill(
                share * bright * readFade(line, x, y, z),
                vertex,
                vertex + 3,
            );
        }
    }
}
