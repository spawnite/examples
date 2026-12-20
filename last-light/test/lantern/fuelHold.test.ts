// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createQuery,
    readUnixSeconds,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import {
    LanternTrait,
    readEmptyAtSeconds,
    readFuelSecondsAt,
    readFuelStampAt,
    readResumedEmptyAt,
    resumeFuelClock,
    writeTankFuel,
} from "../../src/lantern/lantern";
import { openNight } from "../night/scene";

//  The tank's clock a home night holds from its bell to its end: the fuel
//  read at a moment, and the stamp the night's end writes. The night's own
//  cases, a stalled room's tick among them, are in
//  test/night/streamNight.test.ts.

/** A lantern rung at 1,000 with 300 s of fuel left. */
const held = { emptyAtSeconds: 1_300, pausedAtSeconds: 1_000 };
const running = { emptyAtSeconds: 1_300, pausedAtSeconds: -1 };
/** The longest a night holds the clock, in these rows. */
const most = 2_400;

describe("a lantern's fuel while a night holds its clock", () => {
    it("reads the fuel left at the hold, however long the night runs", () => {
        //  [record, now, fuel left, empty at]
        const cases: [typeof held, number, number, number][] = [
            //  Not held: the stamp's own clock.
            [running, 1_000, 300, 1_300],
            [running, 1_300, 0, 1_300],
            [running, 5_000, 0, 1_300],
            //  Held, read before the hold began, as a page's clock behind
            //  the room's may.
            [held, 900, 400, 1_300],
            //  Held, at the hold, at the old stamp and long past it.
            [held, 1_000, 300, 1_300],
            [held, 1_300, 300, 1_600],
            [held, 9_000, 300, 9_300],
            //  Already dry at the bell: dry through the night.
            [{ emptyAtSeconds: 900, pausedAtSeconds: 1_000 }, 1_500, 0, 1_500],
        ];
        for (const [record, now, fuel, emptyAt] of cases) {
            expect(readFuelSecondsAt(record, now)).toBe(fuel);
            expect(readEmptyAtSeconds(record, now)).toBe(emptyAt);
        }
    });

    it("adds fuel fed while held to the fuel frozen at the hold", () => {
        const fed = {
            ...held,
            emptyAtSeconds: readFuelStampAt(held, 500, 2_000),
        };
        expect(readFuelSecondsAt(fed, 2_000)).toBe(500);
        expect(readFuelSecondsAt(fed, 2_400)).toBe(500);
        //  Not held: from now.
        expect(readFuelStampAt(running, 500, 2_000)).toBe(2_500);
    });
});

describe("the stamp a night's end writes", () => {
    it("moves the stamp by the night's length, up to the longest it may stand the clock", () => {
        //  [record, the night's end, the new stamp]
        const cases: [typeof held, number, number][] = [
            //  A night that ends early, after 600 s.
            [held, 1_600, 1_900],
            //  One that ends at its scheduled cutoff.
            [held, 1_000 + most, 1_300 + most],
            //  A stalled room's tick far past it: the time after the cutoff
            //  is charged.
            [held, 1_000 + most + 500, 1_300 + most],
            //  A restart mid-night, settled at the room's first step.
            [held, 2_000, 2_300],
            //  A restart long after the backstop.
            [held, 50_000, 1_300 + most],
            //  Not held: left alone.
            [running, 2_000, 1_300],
            //  Dry at the bell: stays dry.
            [{ emptyAtSeconds: 900, pausedAtSeconds: 1_000 }, 1_600, 900],
        ];
        for (const [record, end, stamp] of cases)
            expect(readResumedEmptyAt(record, end, most)).toBe(stamp);
    });

    it("leaves the fuel read the same across the night's end", () => {
        const end = 1_600;
        const after = {
            emptyAtSeconds: readResumedEmptyAt(held, end, most),
            pausedAtSeconds: -1,
        };
        expect(readFuelSecondsAt(after, end)).toBe(
            readFuelSecondsAt(held, end),
        );
        expect(readEmptyAtSeconds(after, end)).toBe(
            readEmptyAtSeconds(held, end),
        );
    });
});

describe("a refill while a night holds the clock", () => {
    it("writes the fuel from the hold, so the night's end credits only the time it stood", async () => {
        const night = await openNight({ second: 60 });
        const lantern = night.world.queryFirst(createQuery(LanternTrait));
        if (!lantern) throw new Error("No lantern.");
        const writer = requireAuthority(night.world);
        const now = readUnixSeconds(night.world);
        //  Held 100 s ago, then refilled to 500 s, as a playtest's reset
        //  or the bench's level writes one.
        setTrait(writer, lantern, LanternTrait, { pausedAtSeconds: now - 100 });
        writeTankFuel(writer, lantern, 500, now);
        const record = lantern.get(LanternTrait)!;
        expect(readFuelSecondsAt(record, now)).toBe(500);
        //  The night ends 50 s on: the 500 s stand whole at its end.
        resumeFuelClock(writer, lantern, now + 50, 2_400);
        expect(readFuelSecondsAt(lantern.get(LanternTrait)!, now + 50)).toBe(
            500,
        );
    });
});
