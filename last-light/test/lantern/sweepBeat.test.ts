// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    burnSeconds,
    endPlantingBeat,
    findPlantingBeat,
    plantSweep,
    readSweepArrival,
    readSweepGlow,
    readSweepRadius,
    startPlantingBeat,
} from "../../src/lantern/sweepBeat";
import {
    flameCatchFromSeconds,
    readFlameCatch,
} from "../../src/lantern/plantBeat";

//  The planting's clearing as one clock: a ring of embers runs out from
//  the lantern's foot to the land's edge, and each sapling burns away as
//  the ring reaches it, on every page that sees the planting.

describe("the ember ring's sweep", () => {
    it("waits for the flame to catch, then runs out to the land's edge and stops there", () => {
        expect(readSweepRadius(0, 20)).toBe(0);
        //  None while the post rises and the flame stands unlit, the
        //  planting moment's own clock (`plantBeat.ts`).
        expect(readFlameCatch(flameCatchFromSeconds)).toBe(0);
        expect(readSweepRadius(flameCatchFromSeconds, 20)).toBe(0);
        expect(
            readSweepRadius(flameCatchFromSeconds + 0.05, 20),
        ).toBeGreaterThan(0);
        expect(readFlameCatch(flameCatchFromSeconds + 0.05)).toBeGreaterThan(0);
        const end = plantSweep.delaySeconds + plantSweep.seconds;
        expect(readSweepRadius(end, 20)).toBeCloseTo(20, 6);
        expect(readSweepRadius(end + 5, 20)).toBe(20);
    });

    it("runs fast from the foot and eases into the edge", () => {
        const at = (share: number) =>
            plantSweep.delaySeconds + plantSweep.seconds * share;
        const first = readSweepRadius(at(0.25), 20);
        const last = 20 - readSweepRadius(at(0.75), 20);
        expect(first).toBeGreaterThan(last * 2);
        let before = 0;
        for (let step = 1; step <= 20; step++) {
            const radius = readSweepRadius(at(step / 20), 20);
            expect(radius).toBeGreaterThan(before);
            before = radius;
        }
    });

    it("reaches each distance at the second its radius says", () => {
        for (const distance of [0.5, 4, 11, 19.5]) {
            const seconds = readSweepArrival(distance, 20);
            expect(readSweepRadius(seconds, 20)).toBeCloseTo(distance, 5);
        }
        expect(readSweepArrival(25, 20)).toBe(
            plantSweep.delaySeconds + plantSweep.seconds,
        );
    });

    it("glows from its start, and is gone a moment after it reaches the edge", () => {
        expect(readSweepGlow(0)).toBe(0);
        expect(readSweepGlow(plantSweep.delaySeconds + 0.3)).toBe(1);
        const end = plantSweep.delaySeconds + plantSweep.seconds;
        expect(readSweepGlow(end)).toBeGreaterThan(0);
        expect(readSweepGlow(end + plantSweep.fadeSeconds)).toBe(0);
    });

    it("burns a sapling at the edge away before the ring has faded", () => {
        const edge = readSweepArrival(20, 20);
        expect(edge + burnSeconds).toBeLessThanOrEqual(
            plantSweep.delaySeconds +
                plantSweep.seconds +
                plantSweep.fadeSeconds,
        );
    });
});

describe("a planting's beat on the page", () => {
    it("is found at its lantern's foot until it ends, apart from another planting's and another world's", () => {
        const world = {};
        const other = {};
        const home = startPlantingBeat(world, 4, -2);
        const neighbour = startPlantingBeat(world, 60, 0);
        expect(home).toMatchObject({ x: 4, z: -2, seconds: 0, isOver: false });
        expect(findPlantingBeat(world, 4.2, -2)).toBe(home);
        expect(findPlantingBeat(world, 60, 0)).toBe(neighbour);
        expect(findPlantingBeat(world, 5, -2)).toBeUndefined();
        expect(findPlantingBeat(other, 4, -2)).toBeUndefined();
        endPlantingBeat(world, home);
        expect(home.isOver).toBe(true);
        expect(findPlantingBeat(world, 4, -2)).toBeUndefined();
        expect(findPlantingBeat(world, 60, 0)).toBe(neighbour);
    });
});
