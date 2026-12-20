// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    crowdedValleyLine,
    formatFuelLeft,
    readFeedLine,
    readFuelLine,
    readLeavingLine,
} from "../../src/lantern/fuelLines";
import { FuelWarning, type LanternLevel } from "../../src/lantern/lantern";

//  What the lantern's window and the group's window say of a home's fuel:
//  its end, each warning with the hours left, the dark, and the line a
//  member reads before leaving.

const hour = 3_600;
const at = Date.UTC(2026, 10, 20, 18, 0) / 1000;

function light(
    level: LanternLevel,
    fuelSeconds: number,
    warning = FuelWarning.None,
) {
    return {
        level,
        isLit: fuelSeconds > 0,
        warning,
        fuelSeconds,
    };
}

describe("the fuel line", () => {
    it("gives the end and the tank's hours while no warning stands", () => {
        expect(readFuelLine(light(3, 40 * hour), at)).toMatch(
            /^Fuel until .+, 40 of 72 h\.$/,
        );
    });

    it("gives the hours left at a warning, and says to feed it", () => {
        expect(
            readFuelLine(light(4, 9.5 * hour, FuelWarning.Last), at),
        ).toMatch(/^Fuel until .+, 9\.5 h left: low, feed it embers\.$/);
    });

    it("says a dry lantern is dark until it is fed, level 1's too", () => {
        for (const level of [1, 2] as const)
            expect(readFuelLine(light(level, 0), at)).toBe(
                "Dark: no ward, no bell and no healing until it is fed embers, or packed to plant again.",
            );
    });
});

describe("the leaving line", () => {
    it("gives the hour the light lasts to, and the valley's one line", () => {
        const line = readLeavingLine(at);
        expect(line.startsWith("Away, the light lasts until ")).toBe(true);
        expect(line.endsWith(` ${crowdedValleyLine}`)).toBe(true);
        expect(crowdedValleyLine).toBe(
            "A crowded valley may take the land sooner, and everything travels with the lantern.",
        );
    });
});

describe("the hours", () => {
    it("reads minutes under an hour and hours to a tenth above, rounded up", () => {
        expect(formatFuelLeft(45 * 60)).toBe("45 min");
        expect(formatFuelLeft(30)).toBe("1 min");
        expect(formatFuelLeft(12 * hour)).toBe("12 h");
        expect(formatFuelLeft(9.42 * hour)).toBe("9.5 h");
    });
});

describe("the tank's feed line", () => {
    const open = { fill: 3, canFeed: 2, isNightCalled: false, isHelper: false };

    it("says nothing while an empty cell takes a press, or none is empty", () => {
        expect(readFeedLine(open)).toBeNull();
        for (const isHelper of [false, true])
            expect(
                readFeedLine({ ...open, fill: 0, canFeed: 0, isHelper }),
            ).toBeNull();
    });

    it("says why no cell takes a press: no embers, a called night or a helper's window", () => {
        expect(readFeedLine({ ...open, canFeed: 0 })).toBe(
            "No embers to feed it",
        );
        expect(readFeedLine({ ...open, canFeed: 0, isNightCalled: true })).toBe(
            "Feed it once the night ends",
        );
        expect(readFeedLine({ ...open, canFeed: 0, isHelper: true })).toBe(
            "Only the home feeds it",
        );
    });
});
