// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    findWalkSpot,
    isBrandFit,
    isBrandGap,
    isOnDeck,
    isOnStretch,
    readBrandLandsAfter,
    readStretch,
    readThrowClipSeconds,
    readWallFrame,
    wardenBrand,
    type FortWalk,
} from "../../src/pine/brand";
import { pineBossStrike } from "../../src/pine/bossRules";

//  The Warden's brand at the walls: which stretch of walk it marks, who
//  stands on it, when it lands, and in which gaps it throws.

/** A square fort 20 m from its middle, its gateways on the four axes. */
const fort: FortWalk = {
    sides: [0, 0.5, 1, 1.5].map((turns) => ({
        roadBearing: turns * Math.PI,
        gateway: {
            x: 20 * Math.cos(turns * Math.PI),
            z: 20 * Math.sin(turns * Math.PI),
        },
    })),
    from: 0.25,
    to: 3.45,
    end: 19.75,
    height: 3.2,
};

/** A point `across` and `inward` of side `side`'s gateway. */
function at(side: number, across: number, inward: number) {
    const { gateway, roadBearing } = fort.sides[side];
    const outwardX = Math.cos(roadBearing);
    const outwardZ = Math.sin(roadBearing);
    return {
        x: gateway.x + across * outwardZ - inward * outwardX,
        z: gateway.z - across * outwardX - inward * outwardZ,
    };
}

describe("the walk under a defender's feet", () => {
    it("reads a point back into its side's frame", () => {
        const frame = readWallFrame(fort.sides[1], at(1, 6, 1.85));
        expect(frame.across).toBeCloseTo(6);
        expect(frame.inward).toBeCloseTo(1.85);
    });

    it.each([
        ["the walk's middle", 0, 6, 1.85, { side: 0, across: 6 }],
        ["another side's walk", 2, -9, 3, { side: 2, across: -9 }],
        ["the yard inside the walk", 0, 6, 5, null],
        ["outside the wall", 0, 6, -1, null],
        ["past the walk's end", 3, 20.5, 1.85, null],
    ])("finds %s", (_, side, across, inward, spot) => {
        const found = findWalkSpot(fort, at(side, across, inward));
        if (spot === null) expect(found).toBeNull();
        else {
            expect(found?.side).toBe(spot.side);
            expect(found?.across).toBeCloseTo(spot.across);
        }
    });
});

describe("the marked stretch", () => {
    const half = wardenBrand.stretchMetres / 2;

    it("centres on the defender it marks", () => {
        expect(readStretch(fort, { side: 1, across: 4 })).toEqual({
            side: 1,
            across: 4,
            half,
        });
    });

    it("lies whole on a walk shorter than itself", () => {
        const short = { ...fort, end: 2 };
        expect(readStretch(short, { side: 1, across: 0 })).toEqual({
            side: 1,
            across: 0,
            half: 2,
        });
    });

    it.each([
        ["on the planks", 5.2, true],
        ["stepping down a stair", 4.5, true],
        ["at a jump's height", 6.1, true],
        ["in the yard under them", 2, false],
        ["on a roof over them", 7.5, false],
    ])("counts feet %s", (_, y, isOn) => {
        expect(isOnDeck(y, 5.2)).toBe(isOn);
    });

    it("lies whole on the walk by a corner", () => {
        expect(readStretch(fort, { side: 1, across: -19 }).across).toBe(
            -(fort.end - half),
        );
    });

    it.each([
        ["its middle", 1, 4, 1.85, true],
        ["its far end", 1, 4 + half - 0.05, 1.85, true],
        ["a step past its end", 1, 4 + half + 0.3, 1.85, false],
        ["the yard below its inner edge", 1, 4, 4, false],
        ["the same span on another side", 3, 4, 1.85, false],
    ])("holds a defender at %s: %s", (_, side, across, inward, isOn) => {
        const stretch = readStretch(fort, { side: 1, across: 4 });
        expect(isOnStretch(fort, stretch, at(side, across, inward))).toBe(isOn);
    });
});

describe("the brand's timing", () => {
    it.each([
        ["a short flight, held to the warning", 4, wardenBrand.warnSeconds],
        [
            "a long flight, at the brand's speed",
            30,
            wardenBrand.releaseSeconds + 30 / wardenBrand.speed,
        ],
    ])("lands %s", (_, metres, seconds) => {
        expect(readBrandLandsAfter(metres)).toBeCloseTo(seconds);
    });

    it("leaves a defender 2 s to step off when the mark reaches the page 350 ms late, the step takes 100 ms to the room and two ticks to move them", () => {
        for (const metres of [0, 1, 5, 10, 20, 40])
            expect(
                readBrandLandsAfter(metres) - 0.35 - 0.1 - 2 / 20,
            ).toBeGreaterThanOrEqual(2);
    });

    it.each([
        ["at the throw's start", 0, 0],
        ["at the release", 1.6, 1.6],
        ["at its last frame", 2.19, 2.19],
        ["past the clip's end", 2.2, null],
        ["before the throw", -0.1, null],
    ])("plays the throw clip %s", (_, seconds, clip) => {
        expect(readThrowClipSeconds(seconds)).toBe(clip);
    });
});

describe("the gaps the Warden throws in", () => {
    it.each([
        ["the second gap since its last", 2, 30, 0, false],
        ["the third gap", 3, 30, 0, true],
        ["a later gap it could not throw in", 5, 30, 0, true],
        ["the third gap within a stage's first 5 s", 3, 34.5, 30, false],
        ["while it kneels", 3, 30, -1, false],
    ])("throws in %s: %s", (_, gaps, nowSeconds, standsAtSeconds, isDue) => {
        expect(isBrandGap({ gaps, nowSeconds, standsAtSeconds })).toBe(isDue);
    });

    const windUp = pineBossStrike.windUpSeconds;
    it.each([
        ["a throw that ends as the turn back must start", 0, 0, true],
        ["one whose turn there pushes it past", 0.1, 0, false],
        ["one whose turn back pushes it past", 0, 0.1, false],
    ])("fits %s", (_, turnSeconds, extra, isFit) => {
        const dueAtSeconds = 10 + wardenBrand.clipSeconds + 0.8 + windUp;
        expect(
            isBrandFit({
                nowSeconds: 10,
                dueAtSeconds,
                turnSeconds,
                returnSeconds: 0.8 + extra,
            }),
        ).toBe(isFit);
    });
});
