import { cosine, sine, measureLength } from "@spawnite/engine/core";
import { lazy } from "react";
import { BufferGeometry, Float32BufferAttribute } from "three";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    ease,
    hashPair,
    measureGround,
    measureWaterline,
    sampleNoise,
} from "../../arena/coast";
import { keepBuilt } from "../court/keepBuilt";
import { lobbyLight } from "../light/lobbyLight";
import {
    frontAxle,
    makeCarShade,
    measureTrack,
    tireTrack,
    wheelPath,
} from "../car/wheelPath";
import { flagPoles, homeStage } from "./lobbyStage";

// The car prefab loads its view before the car dimensions are ready.
// The land material reaches those dimensions through the ball, so load
// it only when the lobby actually mounts sand.
export const StageSand = lazy(() => import("./StageSand"));

// The eye looks along +x. Keep the fine cells in the first two visible
// meters. The extra rows behind them cover the Practice camera's retreat.
const rows = 168;
const columns = 136;
const stride = columns + 1;
const patchCount = stride * (rows + 1);

// Scrapes in meters ahead of the eye and to its right. Each scoops a
// shallow hollow and pushes a few clumps up on one side. Sand between
// scrapes stays level, including the approach to the parked cars.
const scuffs = [
    // Ahead, across, half length, half width, turn, height.
    [1.71, 0.69, 0.15, 0.115, -0.42, 0.019],
    [1.93, 0.52, 0.115, 0.085, 0.32, 0.022],
    [2.24, 0.07, 0.18, 0.125, -0.72, 0.021],
    [2.09, -0.065, 0.074, 0.059, 1.12, 0.016],
    [2.52, 0.23, 0.09, 0.07, 0.34, 0.023],
    [2.55, 1.21, 0.22, 0.16, -0.69, 0.031],
    [2.76, 1.08, 0.105, 0.082, 0.07, 0.021],
    [2.87, -0.22, 0.22, 0.12, 0.46, 0.029],
    [3.15, 0.02, 0.13, 0.095, 0.86, 0.025],
    [3.86, 1.96, 0.26, 0.16, 0.86, 0.031],
    [4.6, -0.29, 0.23, 0.13, 0.53, 0.023],
    [5.37, 1.65, 0.28, 0.16, -0.87, 0.027],
    [6.18, 0.48, 0.29, 0.16, -0.36, 0.024],
] as const;

function measureScuffs(ahead: number, across: number) {
    let height = 0;
    for (const [x, z, along, width, turn, rise] of scuffs) {
        const dx = ahead - x;
        const dz = across - z;
        if (Math.abs(dx) > along * 2 || Math.abs(dz) > along * 2) continue;
        const broken = sampleNoise(ahead * 12, across * 12) - 0.5;
        const crumbs = sampleNoise(ahead * 25, across * 25) - 0.5;
        const tangent = (dx * cosine(turn) + dz * sine(turn)) / (along * 0.61);
        const side = (dz * cosine(turn) - dx * sine(turn)) / (width * 0.58);
        const radius =
            measureLength(tangent, side) + broken * 0.28 + crumbs * 0.12;
        const rim = ease(0.46, 0.97, radius) * ease(1.84, 1.16, radius);
        const pile = ease(-0.64, 0.66, side + 0.45 * broken + tangent * 0.35);
        const clumps = 0.58 + 0.51 * crumbs + 0.38 * broken;
        height +=
            rise * (rim * pile * clumps - 0.52 * ease(0.95, 0.28, radius));
    }
    return height;
}

function readOwnSlot() {
    const own = homeStage.lineups[0][0];
    const yaw = (own.yawDegrees * Math.PI) / 180;
    return { own, cosYaw: cosine(yaw), sinYaw: sine(yaw) };
}

// March up the mesh toward the sun. Interpolate between columns so
// the shadow of a winding windward edge follows the same curve.
function bakeSun(geometry: BufferGeometry, hasCar: boolean) {
    const { own, cosYaw, sinYaw } = readOwnSlot();
    const carShade = hasCar ? makeCarShade() : null;
    const [x, y, z] = lobbyLight.sun.direction;
    const p = geometry.getAttribute("position");
    const sunlight = new Float32Array(p.count * 3);
    // The detached flag drifts receive their shadow from the set mask.
    sunlight.fill(1, patchCount * 3);
    for (let index = 0; index < patchCount; index++) {
        const row = Math.floor(index / stride);
        let column = index % stride;
        let blocked = 0;
        for (let step = 1; step <= 23 && row + step <= rows; step++) {
            const start = (row + step) * stride;
            const distance = (p.getX(start + column) - p.getX(index)) / x;
            if (distance > 0.52) break;
            const at = p.getZ(index) + z * distance;
            while (column > 0 && p.getZ(start + column) > at) column--;
            while (column < columns - 1 && p.getZ(start + column + 1) < at)
                column++;
            if (column === columns) break;
            const a = start + column;
            const t = Math.min(
                1,
                Math.max(0, (at - p.getZ(a)) / (p.getZ(a + 1) - p.getZ(a))),
            );
            const top = p.getY(a) + t * (p.getY(a + 1) - p.getY(a));
            blocked = Math.max(
                blocked,
                (top - p.getY(index) - distance * y) /
                    (0.003 + distance * 0.022),
            );
        }
        const dx = p.getX(index) - own.x;
        const dz = p.getZ(index) - own.z;
        const shadow =
            carShade?.(
                dx * cosYaw - dz * sinYaw,
                dx * sinYaw + dz * cosYaw,
                p.getY(index),
            ) ?? 0;
        // The crest hides the floor from direct sun, but light off
        // the crest still reaches the tread unless the car shades both.
        sunlight[index * 3] = (1 - shadow) * (1 - ease(0, 1, blocked));
        sunlight[index * 3 + 1] = 1 - shadow;
        // The enclosed sand is on the separate patch under each car.
        sunlight[index * 3 + 2] = 1;
    }
    geometry.setAttribute("sunlight", new Float32BufferAttribute(sunlight, 3));
}

// A broken ridge where the wash last stopped. The uneven top rolls
// gently down to the dry sand. Keep it clear of the Invite ring.
function measureLip(ahead: number, inland: number) {
    const wander = sampleNoise(ahead * 1.7, 2);
    const side = inland - 4.11 - 0.25 * (wander - 0.5);
    const height = 0.005 + 0.005 * sampleNoise(ahead * 7, inland * 6);
    return (
        ease(0.12, 0.5, wander) *
        ease(5.4, 4.6, ahead) *
        height *
        ease(-0.14, 0, side) *
        ease(0.29, 0.02, side)
    );
}

/** How much sky a scrape loses or gains relative to flat sand. A
 * hollow loses sky on all sides, an exposed rim gains a little back.
 * The direction of the light comes from the beach material. */
function bakeShade(geometry: BufferGeometry) {
    const position = geometry.getAttribute("position");
    const shade = new Float32Array(position.count);
    for (let index = 0; index < patchCount; index++) {
        const column = index % stride;
        for (const direction of [-1, 1, -stride, stride]) {
            if (
                (direction === -1 && column < 3) ||
                (direction === 1 && column > columns - 3)
            )
                continue;
            const next = index + direction * 3;
            if (next < 0 || next >= patchCount) continue;
            const distance = measureLength(
                position.getX(next) - position.getX(index),
                position.getZ(next) - position.getZ(index),
            );
            const rise = position.getY(next) - position.getY(index);
            const slope = rise / distance;
            shade[index] +=
                0.09 * ease(0, 0.3, slope) - 0.16 * ease(0.05, 0.28, -slope);
        }
    }
    geometry.setAttribute("shade", new Float32BufferAttribute(shade, 1));
}

const keepParked = keepBuilt<BufferGeometry>();

/** Every visit uses the same foreground, including a solo return
 *  while the rest of the party plays. */
export function readHomeSand(numbers: ArenaNumbers) {
    return keepParked(numbers, false, [], () => buildHomeSand(numbers, true));
}

export function buildHomeSand(numbers: ArenaNumbers, hasCar: boolean) {
    const { own, cosYaw, sinYaw } = readOwnSlot();
    const positions: number[] = [];
    const base: number[] = [];
    const tracks: number[] = [];
    const detail: number[] = [];
    const indices: number[] = [];
    for (let row = 0; row <= rows; row++) {
        const depth = row - 9;
        const far = Math.max(0, depth - 108);
        const back = Math.min(depth, 0);
        const forward =
            1.34 + depth * 0.021 + 0.00133 * far * far - 0.023 * back * back;
        for (let column = 0; column <= columns; column++) {
            // Break up the grid so a sharp lip never follows a row.
            const offset = (column / columns) * 2 - 1;
            const ahead = forward + (hashPair(row, column) - 0.5) * 0.007;
            const across =
                0.07 +
                1.29 * offset +
                1.96 * offset * offset * offset +
                (hashPair(column, row + 5) - 0.5) * 0.007;
            const x = homeStage.eye.x + ahead;
            const z = homeStage.eye.z + across;
            const inland = measureWaterline(numbers, x) + z;
            const edge = Math.min(
                ahead + 0.7,
                7.9 - ahead,
                3 - across,
                across + 3.1,
            );
            const border = ease(0.5, 1.45, edge);
            // Lose the last grains before the skirt meets the coarse beach.
            const dry = ease(3.65, 4.32, inland);
            detail.push(dry * border, 0);
            const localX = (x - own.x) * cosYaw - (z - own.z) * sinYaw;
            const aheadOfCar = (own.x - x) * sinYaw + (own.z - z) * cosYaw;
            const { side, run } = wheelPath(localX, aheadOfCar);
            tracks.push(side, hasCar ? run : 0);
            const furrow = hasCar ? measureTrack(side, run) : 0;
            // Wind combs shallow banks on a diagonal. Break the crests up
            // on two shorter scales, leaving room for the wheel marks.
            const wind =
                ahead -
                0.64 * across +
                0.07 * sampleNoise(ahead * 3, across * 3);
            const drift = sampleNoise(wind * 3.1, across * 1.8);
            const rough = sampleNoise(ahead * 24, across * 27);
            const wash = ease(1.1, 1.6, ahead) * ease(5.8, 3.15, ahead);
            const streak = ease(0.56, 0.84, sampleNoise(wind * 34, across * 8));
            const dimple = ease(0.67, 0.97, rough);
            const ridges =
                wash *
                (0.006 * (drift - 0.5) + streak * 0.0022 - dimple * 0.004);
            const compact = hasCar
                ? ease(
                      0.108,
                      0.044,
                      Math.abs(Math.abs(side) - frontAxle.halfSpan),
                  ) *
                  ease(tireTrack.end, tireTrack.fadeStart, run) *
                  ease(0.36, 0.55, run)
                : 0;
            // Surface beneath the contact layer is pressed level. Stop
            // before its outer skirt, where the two meshes share a rut.
            const loose = hasCar
                ? ease(
                      0.68,
                      0.91,
                      Math.max(Math.abs(localX) * 1.32, Math.abs(aheadOfCar)),
                  )
                : 1;
            const prints =
                (ridges + 0.31 * measureScuffs(ahead, across)) * dry +
                measureLip(ahead, inland);
            const relief =
                (prints * (1 - compact) + furrow * ease(3.68, 3.96, inland)) *
                    loose -
                (1 - loose) * 0.006;
            positions.push(x, relief * border, z);
            base.push(
                measureGround(numbers, x, z) -
                    ease(1.15, 0, edge) * (0.03 + 0.23 * ease(4.9, 3, inland)) -
                    ease(3.67, 2.45, inland) * 0.49,
            );
            if (row === rows || column === columns) continue;
            const here = row * stride + column;
            const next = here + stride;
            indices.push(here, here + 1, next, next, here + 1, next + 1);
        }
    }
    // Wind piles a short ridge against each thin flagpole. Give it real
    // height in this draw so the eye sees sand in front of the stitching.
    // The edge sinks under the surrounding land, two cm below the court.
    for (const { x, z } of flagPoles) {
        const lean = hashPair(13, z);
        for (let i = -4; i <= 4; i++) {
            for (let j = -4; j <= 4; j++) {
                const at = base.length;
                const grit = hashPair(at, i + 4);
                const along = i + (0.27 + lean * 0.31) * j;
                const distance = measureLength(along, j) + (grit - 0.5) * 0.94;
                const rise =
                    ease(4, 3, Math.max(Math.abs(i), Math.abs(j))) *
                    ease(3.6, 0.15, distance) *
                    (0.031 + lean * 0.019 + grit * 0.015);
                positions.push(
                    x + i * (i < 0 ? 0.081 + lean * 0.04 : 0.045),
                    rise,
                    z + j * 0.039,
                );
                base.push(-0.023);
                tracks.push(0, 0);
                detail.push(0, 0);
                if (i === 4 || j === 4) continue;
                indices.push(at, at + 1, at + 9, at + 9, at + 1, at + 10);
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.setAttribute("track", new Float32BufferAttribute(tracks, 2));
    geometry.setAttribute("sandDetail", new Float32BufferAttribute(detail, 2));
    bakeShade(geometry);
    bakeSun(geometry, hasCar);
    // Sink the border through the coarse beach without lighting that
    // hidden skirt as another ridge.
    const vertices = geometry.getAttribute("position");
    for (let index = 0; index < vertices.count; index++)
        vertices.setY(index, vertices.getY(index) + base[index]);
    return geometry;
}
