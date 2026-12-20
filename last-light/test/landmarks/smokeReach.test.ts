// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    pickSmokeRates,
    smokeFadeMetres,
    smokeLeaveReach,
    smokeSeenReach,
} from "../../src/landmarks/smokeReach";

/** A camp `metres` east of the camera at the origin. */
const campAt = (metres: number) => [metres, 0, 0] as const;

describe("pickSmokeRates", () => {
    const at = { x: 0, z: 0 };
    it.each([
        //  [what, metres, shown before, rate or absent]
        ["a near camp smokes whole", 100, false, 1],
        [
            "at the fade's start it smokes whole",
            smokeSeenReach - smokeFadeMetres,
            false,
            1,
        ],
        [
            "halfway through the fade, half",
            smokeSeenReach - smokeFadeMetres / 2,
            false,
            0.5,
        ],
        [
            "a camp entering at the seen reach mounts with no smoke",
            smokeSeenReach,
            false,
            0,
        ],
        [
            "past the seen reach, a camp not shown stays off",
            smokeSeenReach + 10,
            false,
            undefined,
        ],
        [
            "past the seen reach, a shown camp stays on with no smoke",
            smokeSeenReach + 10,
            true,
            0,
        ],
        ["at the leave reach, a shown camp stays on", smokeLeaveReach, true, 0],
        [
            "past the leave reach, a shown camp goes",
            smokeLeaveReach + 1,
            true,
            undefined,
        ],
    ])("%s", (_, metres, isShown, rate) => {
        const shown = new Map(isShown ? [[0, 0]] : []);
        expect(pickSmokeRates([campAt(metres)], at, shown).get(0)).toBe(rate);
    });

    it("steps the rate in quarters, so a camp crossing the fade writes it a few times", () => {
        const rates = Array.from({ length: 51 }, (_, step) =>
            pickSmokeRates(
                [campAt(smokeSeenReach - smokeFadeMetres + step)],
                at,
                new Map(),
            ).get(0),
        );
        expect(new Set(rates)).toEqual(new Set([1, 0.75, 0.5, 0.25, 0]));
    });

    it("keeps the camps in the order they come, by index", () => {
        const rates = pickSmokeRates(
            [campAt(400), campAt(10), campAt(200), campAt(-5)],
            at,
            new Map(),
        );
        expect([...rates.keys()]).toEqual([1, 2, 3]);
    });
});
