// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { NodeKind, Tool } from "../../src/gathering/resources";
import {
    chopBite,
    isChoppedTrunk,
    isStruckStone,
    isWithinSwingReach,
    pickBite,
    pickReachPastFace,
    readSwingTool,
    toolBites,
    measureChopWarp,
    placeBite,
    lastStrokeLetGoSeconds,
    readHeldWarpShare,
    swingReachPastBark,
    maxWarpSlide,
    maxWarpTurnRadians,
} from "../../src/gathering/bite";

/** The bite on a trunk of `barkRadius` whose axis stands `right` and
 *  `ahead` of the chopper, in his axes. */
function biteOn(right: number, ahead: number, barkRadius: number) {
    const away = Math.hypot(right, ahead);
    const share = (away - barkRadius) / away;
    return { right: right * share, ahead: ahead * share };
}

describe("measureChopWarp", () => {
    it("asks nothing where the bark stands where the clip's edge bites", () => {
        const warp = measureChopWarp(chopBite);
        expect(warp.turnRadians).toBeCloseTo(0);
        expect(warp.slide).toBeCloseTo(0);
    });

    it("turns toward a bite to the right and slides to one farther off", () => {
        //  A trunk with the shoulder aim on it: 0.5 m right of his facing
        //  line, its bark 1.2 m out.
        const bite = biteOn(0.5, 1.6, 0.5);
        const warp = measureChopWarp(bite);
        const clipAngle = Math.atan2(chopBite.right, chopBite.ahead);
        expect(warp.turnRadians).toBeCloseTo(
            Math.atan2(bite.right, bite.ahead) - clipAngle,
        );
        expect(warp.slide).toBeCloseTo(
            Math.hypot(bite.right, bite.ahead) -
                Math.hypot(chopBite.right, chopBite.ahead),
        );
        expect(warp.slide).toBeGreaterThan(0);
    });

    it("slides back for a trunk nearer than the edge", () => {
        expect(measureChopWarp(biteOn(0.3, 1.1, 0.5)).slide).toBeLessThan(0);
    });

    it("holds the slide and the turn to their bounds", () => {
        const far = measureChopWarp({ right: 0, ahead: 4 });
        expect(far.slide).toBe(maxWarpSlide);
        expect(far.turnRadians).toBeGreaterThanOrEqual(-maxWarpTurnRadians);
        const near = measureChopWarp({ right: 0.05, ahead: 0.05 });
        expect(near.slide).toBe(-maxWarpSlide);
        const behind = measureChopWarp({ right: 1, ahead: -1 });
        expect(Math.abs(behind.turnRadians)).toBe(maxWarpTurnRadians);
    });
});

describe("placeBite", () => {
    it("puts the bite on the bark toward the chopper, at the edge's height", () => {
        const out = new Vector3();
        placeBite(out, {
            trunk: { x: 2, z: 0 },
            barkRadius: 0.5,
            toward: { x: -1, z: 0 },
            height: 4,
        });
        expect(out.toArray()).toEqual([1.5, 4, 0]);
    });
});

describe("isWithinSwingReach", () => {
    const site = { x: 0, z: 0 };
    it("takes a swing from a stance within the reach past the bark", () => {
        expect(
            isWithinSwingReach(
                { x: 0.5 + swingReachPastBark - 0.01, z: 0 },
                site,
                0.5,
            ),
        ).toBe(true);
    });

    it("refuses a swing from past it, by the ground's distance alone", () => {
        expect(
            isWithinSwingReach(
                { x: 0, z: 0.5 + swingReachPastBark + 0.01 },
                site,
                0.5,
            ),
        ).toBe(false);
    });
});

describe("readHeldWarpShare", () => {
    it("eases in over the wind-up, holds through the bite and eases out from the let-go", () => {
        const share = (seconds: number) =>
            readHeldWarpShare(seconds, 0, lastStrokeLetGoSeconds);
        expect(share(0)).toBe(0);
        expect(share(0.47)).toBe(1);
        expect(share(0.63)).toBe(1);
        expect(share(1.2)).toBe(0);
        expect(share(0.2)).toBeGreaterThan(0);
        expect(share(0.2)).toBeLessThan(1);
        expect(share(0.9)).toBeGreaterThan(0);
        expect(share(0.9)).toBeLessThan(1);
    });

    it("holds to a later let-go and takes the share carried from the swing before", () => {
        expect(readHeldWarpShare(1.1, 0, 1.2)).toBe(1);
        expect(readHeldWarpShare(1.4, 0, 1.2)).toBeGreaterThan(0);
        expect(readHeldWarpShare(1.4, 0, 1.2)).toBeLessThan(1);
        expect(readHeldWarpShare(1.65, 0, 1.2)).toBe(0);
        //  A swing that follows on the same node starts where the last left
        //  him, whole or part way back.
        expect(readHeldWarpShare(0, 1, 1.2)).toBe(1);
        expect(readHeldWarpShare(0.2, 1, 1.2)).toBe(1);
        expect(readHeldWarpShare(0, 0.6, 1.2)).toBeCloseTo(0.6);
        expect(readHeldWarpShare(0.2, 0.6, 1.2)).toBeGreaterThan(0.6);
    });
});

describe("the pick's bite", () => {
    it("strikes a stone with the pick and a trunk with the hatchet", () => {
        for (const kind of [NodeKind.OreOutcrop, NodeKind.SulfurVein]) {
            expect(readSwingTool(kind)).toBe(Tool.Pick);
            expect(isStruckStone(kind)).toBe(true);
            expect(isChoppedTrunk(kind)).toBe(false);
        }
        for (const kind of [NodeKind.MarkedTree, NodeKind.Heartwood]) {
            expect(readSwingTool(kind)).toBe(Tool.Axe);
            expect(isStruckStone(kind)).toBe(false);
        }
        expect(toolBites).toEqual({
            [Tool.Axe]: chopBite,
            [Tool.Pick]: pickBite,
        });
    });

    it("strikes low into a boulder's face, under the chop's waist-high edge, ahead of his feet", () => {
        expect(pickBite.up).toBeLessThan(0.7);
        expect(pickBite.up).toBeLessThan(chopBite.up - 0.3);
        expect(pickBite.ahead).toBeGreaterThan(0.7);
    });

    it("asks no warp where the face stands where the pick's point strikes, and turns him toward a face off it", () => {
        const still = measureChopWarp(pickBite, pickBite);
        expect(still.turnRadians).toBeCloseTo(0);
        expect(still.slide).toBeCloseTo(0);
        const bite = biteOn(1, 1.6, 1);
        const warp = measureChopWarp(bite, pickBite);
        expect(warp.turnRadians).toBeCloseTo(
            Math.atan2(bite.right, bite.ahead) -
                Math.atan2(pickBite.right, pickBite.ahead),
        );
        expect(warp.slide).toBeCloseTo(
            Math.hypot(bite.right, bite.ahead) -
                Math.hypot(pickBite.right, pickBite.ahead),
        );
    });

    it("reaches past a stone's face by the pick's point and the warp's slide", () => {
        expect(pickReachPastFace).toBeCloseTo(
            Math.hypot(pickBite.right, pickBite.ahead) + maxWarpSlide,
        );
        const site = { x: 0, z: 0 };
        const face = 1.2;
        expect(
            isWithinSwingReach(
                { x: face + pickReachPastFace - 0.01, z: 0 },
                site,
                face,
                pickReachPastFace,
            ),
        ).toBe(true);
        expect(
            isWithinSwingReach(
                { x: 0, z: face + pickReachPastFace + 0.01 },
                site,
                face,
                pickReachPastFace,
            ),
        ).toBe(false);
    });
});
