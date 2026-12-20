// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    arrival,
    readArrival,
    readDeparture,
    readSunDiscShare,
    readWallClock,
} from "../../src/night/arrival";
import { bellLeadSeconds, laneGlowLeadSeconds } from "../../src/night/table";

describe("the night's arrival", () => {
    it("runs its beats in the storyboard's order, each inside the bell's lead before the first call", () => {
        const starts = [
            arrival.drain.from,
            arrival.ground.from,
            arrival.wall.from,
            arrival.home.from,
        ];
        expect([...starts].sort((a, b) => a - b)).toEqual(starts);
        const call = bellLeadSeconds - laneGlowLeadSeconds;
        for (const beat of [
            arrival.drain,
            arrival.ground,
            arrival.wall,
            arrival.home,
        ])
            expect(beat.to).toBeLessThan(call);
        //  The ground settles dim before the call, so a drop's embers read.
        expect(arrival.groundSettle.to).toBeLessThanOrEqual(call);
    });

    it("puts the sun's disc out before the drain's light has finished falling", () => {
        expect(readSunDiscShare(0)).toBe(1);
        expect(readSunDiscShare(arrival.sunDiscOutWeight / 2)).toBeCloseTo(
            0.5,
            6,
        );
        expect(readSunDiscShare(arrival.sunDiscOutWeight)).toBe(0);
        expect(readSunDiscShare(1)).toBe(0);
        //  Held inside the range at both ends.
        expect(readSunDiscShare(-1e-9)).toBe(1);
        expect(readSunDiscShare(2)).toBe(0);
        //  A noon bell's sky is still open at 2 s, and shows no disc.
        expect(readArrival(2).drain).toBeLessThan(1);
        expect(readSunDiscShare(readArrival(2).drain)).toBe(0);
    });

    it("brings the head's black puffs in only once the wall stands, over seconds, so none flickers in mid-climb", () => {
        expect(arrival.puffs.from).toBeGreaterThanOrEqual(arrival.wall.to);
        expect(arrival.puffs.to - arrival.puffs.from).toBeGreaterThanOrEqual(5);
        expect(readArrival(arrival.wall.to).puffs).toBe(0);
        const rising = [6, 7, 8, 9, 10].map((at) => readArrival(at).puffs);
        expect([...rising].sort((a, b) => a - b)).toEqual(rising);
        expect(rising[0]).toBeGreaterThan(0);
        //  No more than about a quarter of the whole in any second.
        for (let at = arrival.puffs.from; at < arrival.puffs.to; at += 0.25)
            expect(
                readArrival(at + 1).puffs - readArrival(at).puffs,
            ).toBeLessThanOrEqual(0.26);
        expect(readArrival(arrival.puffs.to).puffs).toBe(1);
    });

    it("stands nothing before the bell and everything once its beats are done", () => {
        const before = readArrival(-1);
        expect(before.drain).toBe(0);
        expect(before.ground).toBe(0);
        expect(before.wall).toBe(0);
        expect(before.home).toBe(0);
        const after = readArrival(bellLeadSeconds);
        expect(after.drain).toBe(1);
        expect(after.ground).toBe(1);
        expect(after.wall).toBe(1);
        expect(after.home).toBe(1);
        expect(after.surge).toBe(0);
    });

    it("darkens the view by an even ratio over the drain, so the night reads before the wall sets out", () => {
        //  The view's light, the day's as 1, mixed with the night's by the
        //  drain's weight.
        const light = (at: number) =>
            1 - (1 - arrival.drainContrast) * readArrival(at).drain;
        const { from, to } = arrival.drain;
        const middle = (from + to) / 2;
        expect(light(middle)).toBeCloseTo(Math.sqrt(arrival.drainContrast), 5);
        expect(readArrival(from + (to - from) / 4).drain).toBeGreaterThan(0.4);
        expect(readArrival(arrival.wall.from).drain).toBeGreaterThan(0.95);
        expect(readArrival(arrival.ground.from).drain).toBeGreaterThan(0.25);
    });

    it("lifts the wall from the ground over its beat, never back down while the night runs", () => {
        let last = 0;
        for (let at = 0; at <= 12; at += 0.05) {
            const { wall } = readArrival(at);
            expect(wall).toBeGreaterThanOrEqual(last);
            last = wall;
        }
        expect(readArrival(arrival.wall.from).wall).toBe(0);
        expect(readArrival(arrival.wall.to).wall).toBe(1);
    });

    it("glows the ground bright as it spreads and faint by the call", () => {
        const spreading = readArrival(
            (arrival.ground.from + arrival.ground.to) / 2,
        ).glow;
        const atCall = readArrival(bellLeadSeconds - laneGlowLeadSeconds).glow;
        expect(spreading).toBe(1);
        expect(atCall).toBeCloseTo(arrival.restGlow, 5);
        expect(arrival.restGlow).toBeLessThan(0.35);
    });

    it("surges the wall only while it climbs", () => {
        expect(readArrival(arrival.wall.from - 0.5).surge).toBe(0);
        expect(
            readArrival((arrival.wall.from + arrival.wall.to) / 2).surge,
        ).toBeGreaterThan(0.5);
        expect(readArrival(arrival.wall.to + 3).surge).toBe(0);
    });

    it("runs the wall's billows faster while it climbs, and on its own clock after", () => {
        const before = readWallClock(arrival.wall.from);
        const after = readWallClock(arrival.wall.to + 2);
        //  A faster churn while it climbs: more billow-seconds than seconds.
        expect(after - before).toBeGreaterThan(
            arrival.wall.to + 2 - arrival.wall.from,
        );
        //  Then the clock runs at its own pace, a fixed offset past the rise.
        expect(readWallClock(60) - readWallClock(50)).toBeCloseTo(10, 6);
        //  The churn's gain is whole once the wall stands.
        expect(readWallClock(arrival.wall.to)).toBeCloseTo(
            arrival.wall.to + arrival.wallChurn,
            6,
        );
        expect(readWallClock(0)).toBe(0);
    });
});

describe("the night's departure", () => {
    it("takes the wall and its seam at once, the home starting back with them, and draws the ground in last, each whole by its end", () => {
        const start = readDeparture(0);
        expect(start.wall).toBe(1);
        expect(start.ground).toBe(1);
        expect(start.home).toBe(1);
        expect(start.seam).toBe(1);
        const end = readDeparture(1);
        expect(end.wall).toBe(0);
        expect(end.ground).toBe(0);
        expect(end.home).toBe(0);
        const begins = (key: "wall" | "ground" | "home") => {
            for (let share = 0; share <= 1; share += 0.01)
                if (readDeparture(share)[key] < 1) return share;
            return 1;
        };
        //  The home returns at once, as the design page's fade line asks,
        //  and the wall goes with it.
        expect(begins("home")).toBeLessThanOrEqual(0.01);
        expect(begins("wall")).toBeLessThanOrEqual(0.01);
        expect(begins("wall")).toBeLessThan(begins("ground"));
        //  Gone within 0.3 s of a 5 s draw back, the seam with it, so it
        //  never burns on with no wall over it.
        const goneBy = 0.3 / 5;
        expect(readDeparture(goneBy).wall).toBe(0);
        expect(readDeparture(goneBy).seam).toBe(0);
    });
});
