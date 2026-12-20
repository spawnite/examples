// @vitest-environment node
import { describe, expect, it } from "vitest";
import { InstancedBufferAttribute } from "three";
import {
    addNearChunk,
    createNearSet,
    fillNear,
    hasNearChunkSince,
    markFilled,
} from "../../src/deep/nearInstances";
import { listBurnScatter } from "../../src/deep/burnScatter";
import { designMapValley } from "../../src/lantern/valley";
import { glintCapacity, glintReach } from "../../src/deep/BurnEmbers";
import { poolCapacity, poolReach } from "../../src/deep/BurnCharPools";

//  The instances drawn near the camera: a field's placements found by
//  their grid, so a mesh draws only those within reach.

/** A 400 m square field, a placement every 4 m, each matrix holding its
 *  own index in its first float. */
function createField() {
    const places: { x: number; z: number }[] = [];
    for (let x = -200; x < 200; x += 4)
        for (let z = -200; z < 200; z += 4) places.push({ x: x + 1, z: z + 1 });
    const matrices = new Float32Array(places.length * 16);
    const colours = new Float32Array(places.length * 3);
    places.forEach((_, index) => {
        matrices[index * 16] = index;
        colours[index * 3] = index;
    });
    //  Two chunks, as two tiles laid one after the other.
    const half = places.length / 2;
    const set = createNearSet(30);
    addNearChunk(set, {
        places: places.slice(0, half),
        matrices: matrices.subarray(0, half * 16),
        colours: colours.subarray(0, half * 3),
    });
    addNearChunk(set, {
        places: places.slice(half),
        matrices: matrices.subarray(half * 16),
        colours: colours.subarray(half * 3),
    });
    return { places, set, matrices };
}

describe("the instances near the camera", () => {
    it("copies every placement within reach, once each, and none past it", () => {
        const { places, set } = createField();
        const matrices = new Float32Array(10000 * 16);
        const colours = new Float32Array(10000 * 3);
        const count = fillNear({
            set,
            x: 13,
            z: -7,
            reach: 50,
            shrinkWidth: 1e-6,
            capacity: 10000,
            matrices,
            colours,
        });
        const copied = new Set<number>();
        for (let at = 0; at < count; at++) {
            const index = matrices[at * 16];
            expect(colours[at * 3]).toBe(index);
            copied.add(index);
        }
        const within = places.flatMap(({ x, z }, index) =>
            Math.hypot(x - 13, z + 7) <= 50 ? [index] : [],
        );
        expect(copied.size).toBe(count);
        expect([...copied].sort((a, b) => a - b)).toEqual(within);
    });

    it("stops at its capacity", () => {
        const { set } = createField();
        const matrices = new Float32Array(100 * 16);
        expect(
            fillNear({
                set,
                x: 0,
                z: 0,
                reach: 90,
                shrinkWidth: 15,
                capacity: 100,
                matrices,
            }),
        ).toBe(100);
    });

    it("copies none far from the field", () => {
        const { set } = createField();
        const matrices = new Float32Array(16);
        expect(
            fillNear({
                set,
                x: 2000,
                z: 2000,
                reach: 90,
                shrinkWidth: 15,
                capacity: 1,
                matrices,
            }),
        ).toBe(0);
    });

    it("shrinks the pieces in the last band of its reach into nothing at its edge", () => {
        const { set, matrices: placed } = createField();
        placed.fill(1);
        const matrices = new Float32Array(10000 * 16);
        const count = fillNear({
            set,
            x: 1,
            z: 1,
            reach: 50,
            shrinkWidth: 10,
            capacity: 10000,
            matrices,
        });
        for (let at = 0; at < count; at++) {
            //  Its column of x: 1 inside the band, shrinking toward the edge.
            expect(matrices[at * 16]).toBeGreaterThanOrEqual(0);
            expect(matrices[at * 16]).toBeLessThanOrEqual(1);
            expect(matrices[at * 16 + 12]).toBe(1);
        }
        expect(
            matrices
                .subarray(0, count * 16)
                .some((value, part) => part % 16 === 0 && value < 0.5),
        ).toBe(true);
    });

    it("refills for a chunk laid within reach, and not for one far off", () => {
        const set = createNearSet(30);
        const chunk = (x: number) =>
            addNearChunk(set, {
                places: [
                    { x, z: 0 },
                    { x: x + 40, z: 10 },
                ],
                matrices: new Float32Array(32),
            });
        chunk(500);
        const at = { x: 0, z: 0 };
        expect(hasNearChunkSince(set, { since: 0, at, reach: 92 })).toBe(false);
        //  Its near corner 60 m off.
        chunk(-100);
        expect(hasNearChunkSince(set, { since: 1, at, reach: 92 })).toBe(true);
        expect(hasNearChunkSince(set, { since: 2, at, reach: 92 })).toBe(false);
        expect(hasNearChunkSince(set, { since: 1, at, reach: 50 })).toBe(false);
    });

    it("keeps the Deep's densest view under each set's capacity", () => {
        const { pools, glints } = listBurnScatter(designMapValley, 4);
        const glintSet = createNearSet(30);
        addNearChunk(glintSet, {
            places: glints,
            matrices: new Float32Array(glints.length * 16),
        });
        const poolSet = createNearSet(30);
        addNearChunk(poolSet, {
            places: pools,
            matrices: new Float32Array(pools.length * 16),
        });
        const glintBuffer = new Float32Array((glintCapacity + 1) * 16);
        const poolBuffer = new Float32Array((poolCapacity + 1) * 16);
        let most = [0, 0];
        for (let x = -1200; x <= 1200; x += 60)
            for (let z = -1200; z <= 1200; z += 60) {
                if (Math.hypot(x, z) < 600) continue;
                most = [
                    Math.max(
                        most[0],
                        fillNear({
                            set: glintSet,
                            x,
                            z,
                            reach: glintReach,
                            shrinkWidth: 15,
                            capacity: glintCapacity + 1,
                            matrices: glintBuffer,
                        }),
                    ),
                    Math.max(
                        most[1],
                        fillNear({
                            set: poolSet,
                            x,
                            z,
                            reach: poolReach,
                            shrinkWidth: 15,
                            capacity: poolCapacity + 1,
                            matrices: poolBuffer,
                        }),
                    ),
                ];
            }
        expect(most[0]).toBeLessThanOrEqual(glintCapacity);
        expect(most[1]).toBeLessThanOrEqual(poolCapacity);
    }, 30_000);
});

describe("markFilled", () => {
    //  The Deep's glints and char pools keep three's default usage, so a
    //  refill draws only once this marks its buffers.
    it("marks the filled floats for upload, and only those, at each fill", () => {
        const buffer = new InstancedBufferAttribute(new Float32Array(64), 16);
        buffer.addUpdateRange(0, 64);
        const version = buffer.version;
        markFilled(buffer, 32);
        expect(buffer.version).toBeGreaterThan(version);
        expect(buffer.updateRanges).toEqual([{ start: 0, count: 32 }]);
        markFilled(buffer, 16);
        expect(buffer.version).toBe(version + 2);
        expect(buffer.updateRanges).toEqual([{ start: 0, count: 16 }]);
    });
});
