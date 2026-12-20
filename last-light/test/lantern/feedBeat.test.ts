// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    bankArrivalSeconds,
    bankTrailSeconds,
    feedSwellSeconds,
    readBankSwell,
    formatTankHours,
    isFeedJump,
    readFeedSwell,
} from "../../src/lantern/feedBeat";
import { emberSeconds } from "../../src/lantern/lantern";

//  The beat a lantern gives as it is fed, on every page that draws it: a
//  jump in its tank read from its record, and the flame's swell after.

describe("the feed's beat", () => {
    it("reads a feed in a tank's jump of an ember or more, and nothing on the first read", () => {
        expect(isFeedJump(null, 1_000)).toBe(false);
        expect(isFeedJump(1_000, 1_000 + emberSeconds)).toBe(true);
        expect(isFeedJump(1_000, 1_000 + emberSeconds / 4)).toBe(false);
        expect(isFeedJump(1_000, 900)).toBe(false);
    });

    it("swells the flame at once and lets it settle", () => {
        expect(readFeedSwell(null)).toBe(0);
        expect(readFeedSwell(0.15)).toBe(1);
        expect(readFeedSwell(0.8)).toBeGreaterThan(0);
        expect(readFeedSwell(0.8)).toBeLessThan(1);
        expect(readFeedSwell(feedSwellSeconds - 0.05)).toBeGreaterThan(0);
        expect(readFeedSwell(feedSwellSeconds)).toBe(0);
    });
});

describe("the tank's hours", () => {
    it("reads the fuel left against the full tank in hours, to a tenth", () => {
        const hour = 3_600;
        expect(formatTankHours(40.5 * hour, 48 * hour)).toBe("40.5 of 48 h");
        expect(formatTankHours(3 * hour, 3 * hour)).toBe("3 of 3 h");
        expect(formatTankHours(60, 3 * hour)).toBe("0.1 of 3 h");
        expect(formatTankHours(0, 168 * hour)).toBe("0 of 168 h");
    });

    it("reads a tank saved over its level's tank as its hours alone, until it burns down to it", () => {
        const hour = 3_600;
        //  A level-12 tank filled to the old 504 h.
        expect(formatTankHours(504 * hour, 168 * hour)).toBe("504 h");
        expect(formatTankHours(168.05 * hour, 168 * hour)).toBe("168.1 h");
        expect(formatTankHours(168 * hour, 168 * hour)).toBe("168 of 168 h");
    });
});

describe("a bank's beat at the lamp", () => {
    it("holds the flame until the first ember lands, then steps it up with each ember that lands", () => {
        expect(readBankSwell(0, 3)).toBe(0);
        expect(readBankSwell(bankArrivalSeconds, 3)).toBe(0);
        const first = readBankSwell(bankArrivalSeconds + bankTrailSeconds, 3);
        const third = readBankSwell(
            bankArrivalSeconds + 2 * bankTrailSeconds + 0.12,
            3,
        );
        expect(first).toBeGreaterThan(0);
        expect(third).toBeGreaterThan(first * 2);
        //  A bank of one swells less than a bank of three.
        expect(
            readBankSwell(bankArrivalSeconds + 2 * bankTrailSeconds + 0.12, 1),
        ).toBeLessThan(third / 2);
        //  Never more than three embers' steps.
        expect(
            readBankSwell(bankArrivalSeconds + 2 * bankTrailSeconds + 0.12, 9),
        ).toBe(third);
        expect(readBankSwell(bankArrivalSeconds + 3, 3)).toBe(0);
    });
});
