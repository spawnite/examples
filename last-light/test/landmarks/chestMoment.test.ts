// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    chestMoment,
    listChestStackTimes,
    readChestGlow,
    readLidHold,
    readLidRattle,
    stepChestOpening,
} from "../../src/landmarks/chestMoment";
import {
    chestLidSeconds,
    readChestLidTurn,
} from "../../src/landmarks/chestLid";

//  A camp chest's opening as one moment: the latch and a rattle of the
//  lid, the lid thrown back, warm light and embers spilling as it clears,
//  then each stack it held shown one at a time, held to read, and sent to
//  the bag. The whole moment ends inside about 3 s, and nothing it set
//  going runs after.

describe("the chest's moment", () => {
    it("holds the lid on a short rattle before it swings, spills as it clears and shows the first stack once it rests", () => {
        const { swingAtMs, spillAtMs, firstStackMs, lidMs } = chestMoment;
        expect(swingAtMs).toBeGreaterThanOrEqual(150);
        expect(swingAtMs).toBeLessThanOrEqual(300);
        expect(spillAtMs).toBeGreaterThan(swingAtMs);
        expect(spillAtMs).toBeLessThan(swingAtMs + lidMs);
        expect(firstStackMs).toBeGreaterThanOrEqual(swingAtMs + lidMs);
    });

    it("lifts the lid a few degrees twice in the rattle, and rests it shut before the swing and after", () => {
        expect(readLidRattle(-1)).toBe(0);
        expect(readLidRattle(0)).toBe(0);
        const lifts = Array.from({ length: 50 }, (_, index) =>
            readLidRattle((index / 50) * chestMoment.swingAtMs),
        );
        const highest = Math.max(...lifts);
        expect(highest).toBeGreaterThan(0);
        //  A few degrees, never an opening.
        expect(highest).toBeLessThan((6 * Math.PI) / 180);
        //  Two bumps: the lift falls back near shut between them.
        const peaks = lifts.filter(
            (lift, index) =>
                index > 0 &&
                index < lifts.length - 1 &&
                lift > lifts[index - 1] &&
                lift >= lifts[index + 1],
        );
        expect(peaks).toHaveLength(2);
        expect(readLidRattle(chestMoment.swingAtMs)).toBe(0);
        expect(readLidRattle(5_000)).toBe(0);
    });

    it("holds the lid on its latch, rattling, until the swing, and lets it go from then on and for a chest with no moment", () => {
        expect(readLidHold(0)).toBe(0);
        expect(readLidHold(chestMoment.swingAtMs / 4)).toBe(
            readLidRattle(chestMoment.swingAtMs / 4),
        );
        expect(readLidHold(chestMoment.swingAtMs / 4)).toBeGreaterThan(0);
        expect(readLidHold(chestMoment.swingAtMs)).toBeNull();
        expect(readLidHold(5_000)).toBeNull();
        expect(readLidHold(null)).toBeNull();
    });

    it("rattles a shut lid on its latch, then swings it by the time since the answer, and opens at once a chest emptied with no moment on this page", () => {
        const { swingAtMs, lidMs } = chestMoment;
        const rattling = stepChestOpening(0, true, 50, 1 / 60);
        expect(rattling.share).toBe(0);
        expect(rattling.turn).toBe(readLidRattle(50));
        //  A frame that straddles the latch's end swings only the time
        //  past it, not the whole gap since the frame before.
        const straddling = stepChestOpening(0, true, swingAtMs + 50, 0.25);
        expect(straddling.share).toBeCloseTo(50 / lidMs);
        expect(straddling.turn).toBe(readChestLidTurn(straddling.share));
        expect(stepChestOpening(0, true, swingAtMs + lidMs, 0.1).share).toBe(1);
        expect(stepChestOpening(0, true, 5_000, 0.1)).toEqual({
            share: 1,
            turn: readChestLidTurn(1),
        });
        //  No answer heard: an emptied chest's lid swings from the first frame.
        expect(stepChestOpening(0, true, null, 0.1).share).toBeGreaterThan(0);
        //  Offered again while its moment runs, as at a dawn, the lid swings
        //  shut on its own path.
        expect(stepChestOpening(1, false, 300, 0.1).share).toBeLessThan(1);
    });

    it("takes the lid's swing from the hinge's own time", () => {
        expect(chestMoment.lidMs).toBe(chestLidSeconds * 1_000);
    });

    it("shows each stack a step after the last, holds them all to read, and sends them to the bag one by one", () => {
        const times = listChestStackTimes(3);
        expect(times.map(({ showAtMs }) => showAtMs)).toEqual([
            chestMoment.firstStackMs,
            chestMoment.firstStackMs + chestMoment.stackStepMs,
            chestMoment.firstStackMs + 2 * chestMoment.stackStepMs,
        ]);
        //  The last stack stands at least its hold before any leaves.
        const lastShown = times[2].showAtMs;
        expect(times[0].bagAtMs - lastShown).toBeGreaterThanOrEqual(
            chestMoment.holdMs,
        );
        expect(times[1].bagAtMs).toBeGreaterThan(times[0].bagAtMs);
        expect(listChestStackTimes(0)).toEqual([]);
    });

    it("ends inside about 3 s for a chest of four stacks", () => {
        const [last] = listChestStackTimes(4).slice(-1);
        expect(last.bagAtMs + chestMoment.toBagMs).toBeLessThanOrEqual(3_200);
        expect(chestMoment.spillAtMs + chestMoment.glowMs).toBeLessThan(3_200);
    });

    it("brings the inner glow up fast as the lid clears and lets it die out, dark before and after", () => {
        expect(readChestGlow(-1)).toBe(0);
        expect(readChestGlow(0)).toBe(0);
        expect(readChestGlow(80)).toBeGreaterThan(0.6);
        const peak = Math.max(
            ...Array.from({ length: 40 }, (_, at) => readChestGlow(at * 10)),
        );
        expect(peak).toBeCloseTo(1, 1);
        expect(readChestGlow(chestMoment.glowMs * 0.8)).toBeLessThan(0.25);
        expect(readChestGlow(chestMoment.glowMs)).toBe(0);
        expect(readChestGlow(chestMoment.glowMs + 1)).toBe(0);
    });
});
