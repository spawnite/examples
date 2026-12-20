import { cosine, sine } from "@spawnite/engine/core";
import { homeStage, type StageSlot } from "../lobby/lobbyStage";
import { makeCarShade } from "../car/wheelPath";
import { DataTexture, LinearFilter, RedFormat, UnsignedByteType } from "three";
import { abs, max, texture, vec2 } from "three/tsl";
import type { Node } from "three/webgpu";
import { ease } from "../../arena/coast";
import { fadeOut } from "../court/courtMaterials";
import { lobbyLight } from "../light/lobbyLight";

// The ground from behind the cars to the far side of the beach bar.
// One texel spans 7.8 cm along the beach and 3.1 cm across a post.
export const beachShadeArea = { x: -16, z: -40, width: 80, depth: 32 };
const shadeTexels = 1024;
let shadeMap: DataTexture | undefined;

function readMap() {
    if (shadeMap) return shadeMap;
    shadeMap = new DataTexture(
        new Uint8Array(shadeTexels * shadeTexels),
        shadeTexels,
        shadeTexels,
        RedFormat,
        UnsignedByteType,
    );
    shadeMap.magFilter = LinearFilter;
    shadeMap.minFilter = LinearFilter;
    shadeMap.needsUpdate = true;
    return shadeMap;
}

/** The share of sun and sky blocked by the pieces on the beach. */
export function readBeachShade(xz: Node<"vec2">) {
    const { x, z, width, depth } = beachShadeArea;
    const spot = xz.sub(vec2(x, z)).div(vec2(width, depth)).add(0.5);
    const inside = fadeOut(
        0.47,
        0.5,
        max(abs(spot.x.sub(0.5)), abs(spot.y.sub(0.5))),
    );
    return texture(readMap(), spot).r.mul(inside);
}

/** Bake the visible geometry onto the lobby sand. Each group holds
 * triangles in world x, height above the ground and world z. */
export function bakeBeachShade(...groups: readonly (readonly number[])[]) {
    const field = new Float32Array(shadeTexels * shadeTexels);
    const data = new Uint8Array(field.length);
    const area = beachShadeArea;
    const [sx, sy, sz] = lobbyLight.sun.direction;
    const corner = new Float64Array(6);
    const distance = new Float64Array(3);
    for (const feet of groups) {
        for (let i = 0; i < feet.length; i += 9) {
            let highest = 0;
            for (let k = 0; k < 3; k++) {
                const index = i + 3 * k;
                const x = (feet[index] ?? 0) - area.x;
                const z = (feet[index + 2] ?? 0) - area.z;
                const up = Math.max(0, feet[index + 1] ?? 0);
                highest = Math.max(highest, up);
                distance[k] = up / sy;
                corner[k * 2] =
                    ((x - (up * sx) / sy) / area.width + 0.5) * shadeTexels;
                corner[k * 2 + 1] =
                    ((z - (up * sz) / sy) / area.depth + 0.5) * shadeTexels;
                // Upright legs project to a line seen from above. Keep
                // their actual base even when thinner than one texel.
                if (up >= 0.12) continue;
                pressFoot(data, x, z);
                // A timber sill can be one long edge with no vertices
                // between its ends. Keep contact all along the buried
                // edge, including the spans between the corner posts.
                const next = i + 3 * ((k + 1) % 3);
                if ((feet[next + 1] ?? 0) >= 0.12) continue;
                const dx = (feet[next] ?? 0) - area.x - x;
                const dz = (feet[next + 2] ?? 0) - area.z - z;
                const steps = Math.ceil(
                    Math.max(Math.abs(dx), Math.abs(dz)) / 0.2,
                );
                for (let j = 1; j < steps; j++)
                    pressFoot(data, x + dx * (j / steps), z + dz * (j / steps));
            }
            if (highest > 0.035) fillSpans(field, corner, distance);
        }
    }
    // Split the projected coverage by distance to the caster. At
    // the foot only linear filtering softens the edge. A distant leaf
    // spreads across 30 cm of sand. Both go into one channel, with the
    // upper third of its range reserved for close contact.
    const soft = new Float32Array(field.length);
    for (let i = 0; i < field.length; i++) {
        const travel = field[i];
        if (!travel) continue;
        const share = ease(0.8, 9, travel);
        const strength = 0.65 * (1 - 0.15 * ease(13, 42, travel));
        field[i] = strength * (1 - share);
        soft[i] = strength * share;
    }
    blurField(soft);
    for (let i = 0; i < field.length; i++)
        data[i] = Math.max(data[i], Math.min(0.65, field[i] + soft[i]) * 255);
    return data;
}

/** A soft skirt under the actual bottom vertices, including poles
 * narrower than a texel. It darkens the fill as well as the sun. */
function pressFoot(data: Uint8Array, x: number, z: number) {
    const { width, depth } = beachShadeArea;
    const c = Math.floor((x / width + 0.5) * shadeTexels);
    const r = Math.floor((z / depth + 0.5) * shadeTexels);
    if (c < 0 || c >= shadeTexels || r < 0 || r >= shadeTexels) return;
    const center = r * shadeTexels + c;
    if (data[center] === 255) return;
    const { eye, fieldOfView } = homeStage;
    const ahead = Math.max(1, x + beachShadeArea.x - eye.x);
    const slope = (z + beachShadeArea.z - eye.z) / ahead;
    // One pixel at the home eye spans meters along the beach by the
    // lookout. Filter the skirt along that ray, keeping its sides tight.
    const half = (fieldOfView * Math.PI) / 360;
    const focal = (960 * cosine(half)) / sine(half);
    const pixel = (ahead * ahead) / ((eye.y + 0.02) * focal);
    // A low ridge between the eye and the set can hide the nearest
    // two pixels too. Broaden the far skirt across the bank while
    // keeping the post and its actual footprint sharp.
    const far = ease(10, 27, ahead);
    const reach = Math.min(25, 0.25 + pixel * (2.25 + far * 4));
    const radius = 0.17 + 0.53 * far;
    const along = Math.ceil((radius * shadeTexels) / depth);
    const first = Math.max(-c, -Math.ceil((reach * shadeTexels) / width));
    for (let u = first; u <= 3 && c + u < shadeTexels; u++) {
        const dx = (u * width) / shadeTexels;
        const row = r + Math.round((slope * dx * shadeTexels) / depth);
        const off = dx / (dx < 0 ? reach : 0.2);
        for (let v = -along; v <= along; v++) {
            if (row + v < 0 || row + v >= shadeTexels) continue;
            const dz = (v * depth) / (radius * shadeTexels);
            const core = 1 - off * off - dz * dz;
            if (core <= 0) continue;
            const index = (row + v) * shadeTexels + c + u;
            data[index] = Math.max(data[index], 255 * core * core);
        }
    }
}

/** Sets every texel whose middle lies in the triangle at `corner`, columns
 *  and rows by turns, a row's span at a time. */
function fillSpans(
    field: Float32Array,
    corner: Float64Array,
    distance: Float64Array,
) {
    if (
        (corner[0] < 0 && corner[2] < 0 && corner[4] < 0) ||
        (corner[0] >= shadeTexels &&
            corner[2] >= shadeTexels &&
            corner[4] >= shadeTexels)
    )
        return;
    const ys = [corner[1] ?? 0, corner[3] ?? 0, corner[5] ?? 0];
    const top = Math.max(Math.ceil(Math.min(...ys) - 0.5), 0);
    const bottom = Math.min(Math.floor(Math.max(...ys) - 0.5), shadeTexels - 1);
    for (let row = top; row <= bottom; row++) {
        const y = row + 0.5;
        let left = Infinity;
        let right = -Infinity;
        let leftTravel = 0;
        let rightTravel = 0;
        for (let k = 0; k < 3; k++) {
            const ax = corner[k * 2] ?? 0;
            const ay = corner[k * 2 + 1] ?? 0;
            const bx = corner[((k + 1) % 3) * 2] ?? 0;
            const by = corner[((k + 1) % 3) * 2 + 1] ?? 0;
            if ((ay <= y && by > y) || (by <= y && ay > y)) {
                const t = (y - ay) / (by - ay);
                const x = ax + t * (bx - ax);
                const travel =
                    distance[k] * (1 - t) + distance[(k + 1) % 3] * t;
                if (x < left) {
                    left = x;
                    leftTravel = travel;
                }
                if (x > right) {
                    right = x;
                    rightTravel = travel;
                }
            }
        }
        const from = Math.max(Math.ceil(left - 0.5), 0);
        const to = Math.min(Math.floor(right - 0.5), shadeTexels - 1);
        // Sky fill softens the pier's long cast. Interpolate the
        // distance down the light ray so a post stays dark at its foot.
        if (right <= left) continue;
        const slope = (rightTravel - leftTravel) / (right - left);
        for (let column = from; column <= to; column++) {
            const travel = leftTravel + (column + 0.5 - left) * slope;
            const index = row * shadeTexels + column;
            // The nearest blocker defines the sharpest shadow.
            if (!field[index] || travel < field[index])
                field[index] = Math.max(travel, 0.001);
        }
    }
}

/** A fixed width in meters, even though the texels are rectangular. */
function blurField(field: Float32Array) {
    const copy = new Float32Array(shadeTexels);
    for (const [step, line, reach] of [
        [1, shadeTexels, 2],
        [shadeTexels, 1, 5],
    ] as const)
        for (let at = 0; at < shadeTexels; at++) {
            const offset = at * line;
            for (let i = 0; i < shadeTexels; i++)
                copy[i] = field[offset + i * step] ?? 0;
            let sum = 0;
            for (let i = 0; i <= reach; i++) sum += copy[i] ?? 0;
            for (let i = 0; i < shadeTexels; i++) {
                field[offset + i * step] = sum / (reach * 2 + 1);
                sum += (copy[i + reach + 1] ?? 0) - (copy[i - reach] ?? 0);
            }
        }
}

/** Cast the visiting cars past the edges of their small sand patches.
 * The own car's sharper shadow is already baked into the foreground mesh.
 * Restore the set on a lineup change without rasterizing the pier again. */
export function paintBeachShade(
    base: Uint8Array,
    lineup: readonly StageSlot[],
) {
    const map = readMap();
    const data = map.image.data as Uint8Array;
    data.set(base);
    for (const slot of lineup.slice(1)) {
        const yaw = (slot.yawDegrees * Math.PI) / 180;
        const c = cosine(yaw);
        const s = sine(yaw);
        const shade = makeCarShade(slot.yawDegrees);
        const [sx, sy, sz] = lobbyLight.sun.direction;
        const { x, z, width, depth } = beachShadeArea;
        const du = width / shadeTexels;
        const dv = depth / shadeTexels;
        const startX = x - width / 2 + du / 2 - slot.x;
        const startZ = z - depth / 2 + dv / 2 - slot.z;
        // Sweep a one-meter margin along the ray from the cabin roof.
        const reach = 0.47 / sy;
        for (let row = 0; row < shadeTexels; row++) {
            const dz = startZ + row * dv;
            if (dz < -1 || dz > 1 - reach * sz) continue;
            for (let col = 0; col < shadeTexels; col++) {
                const dx = startX + col * du;
                if (dx > 1 || dx < -1 - reach * sx) continue;
                const shadow = shade(dx * c - dz * s, dx * s + dz * c, 0);
                const index = row * shadeTexels + col;
                data[index] = Math.max(data[index], shadow * 0.73 * 255);
            }
        }
    }
    map.needsUpdate = true;
    return map;
}
