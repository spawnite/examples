// @vitest-environment node
import { holdTestTempo } from "./tempo";
import { describe, expect, it } from "vitest";
import { GateRootVariant, gateRootVariants } from "../../src/combat/gateRoot";
import {
    damageNumberTuning,
    readHeadHeight,
    readNumberFrame,
    readNumberShift,
    readNumberSide,
    showOnBoard,
    stepBoard,
    type BoardNumber,
} from "../../src/combat/damageNumbers";

holdTestTempo();

const frame = { rise: 0, scale: 1, opacity: 1 };

describe("a damage number's motion", () => {
    it("pops, settles, rises from the start and fades after a hold", () => {
        const { seconds, settleSeconds, popScale, peakSeconds, holdShare } =
            damageNumberTuning;
        expect(readNumberFrame(peakSeconds, frame).scale).toBeCloseTo(popScale);
        expect(popScale).toBeGreaterThan(1);
        expect(readNumberFrame(settleSeconds, frame).scale).toBe(1);
        const early = { ...readNumberFrame(0.1, frame) };
        const held = { ...readNumberFrame(seconds * holdShare, frame) };
        expect(early.rise).toBeGreaterThan(0);
        expect(held.rise).toBeGreaterThan(early.rise);
        expect(held.opacity).toBe(1);
        const late = { ...readNumberFrame(seconds * 0.95, frame) };
        expect(late.rise).toBeGreaterThan(held.rise);
        expect(late.opacity).toBeGreaterThan(0);
        expect(late.opacity).toBeLessThan(1);
        expect(readNumberFrame(seconds, frame).opacity).toBe(0);
    });

    it("shrinks a little as it fades", () => {
        const { seconds, holdShare, fadeScale } = damageNumberTuning;
        expect(readNumberFrame(seconds * holdShare, frame).scale).toBe(1);
        const midFade = readNumberFrame(
            (seconds * (holdShare + 1)) / 2,
            frame,
        ).scale;
        expect(midFade).toBeLessThan(1);
        expect(midFade).toBeGreaterThan(fadeScale);
        expect(readNumberFrame(seconds, frame).scale).toBeCloseTo(fadeScale);
        expect(fadeScale).toBeGreaterThan(0.75);
    });

    it("stands a little to one side, varied from one number to the next", () => {
        const { sideLines } = damageNumberTuning;
        const sides = [0, 1, 2, 3, 4, 5].map(readNumberSide);
        for (const side of sides)
            expect(Math.abs(side)).toBeLessThanOrEqual(sideLines);
        for (let index = 1; index < sides.length; index++)
            expect(Math.abs(sides[index] - sides[index - 1])).toBeGreaterThan(
                sideLines / 4,
            );
    });

    it("keeps its size with Reduce effects on", () => {
        const { peakSeconds } = damageNumberTuning;
        expect(readNumberFrame(peakSeconds, frame, true).scale).toBe(1);
    });
});

describe("numbers on one target", () => {
    it("show one at a time, a new hit's taking the older one's place", () => {
        const board: BoardNumber<string>[] = [];
        showOnBoard(board, { target: "root", shownSeconds: 0, sizeScale: 1 });
        const evicted = showOnBoard(board, {
            target: "root",
            shownSeconds: 0.12,
            sizeScale: 1,
        });
        expect(board.map((number) => number.shownSeconds)).toEqual([0.12]);
        expect(evicted.map((number) => number.shownSeconds)).toEqual([0]);
    });

    it("rise a short way and are gone within half a second", () => {
        const { seconds, riseLines } = damageNumberTuning;
        expect(seconds).toBeLessThanOrEqual(0.5);
        expect(readNumberFrame(0, frame).rise).toBe(0);
        expect(readNumberFrame(seconds, frame).rise).toBeCloseTo(riseLines);
        expect(riseLines).toBeLessThanOrEqual(1);
    });

    it("keep each target's number apart", () => {
        const board: BoardNumber<string>[] = [];
        showOnBoard(board, { target: "a", shownSeconds: 0, sizeScale: 1 });
        showOnBoard(board, { target: "b", shownSeconds: 0.05, sizeScale: 1 });
        expect(board.map((number) => number.target)).toEqual(["a", "b"]);
    });
});

describe("the board", () => {
    it("drops numbers whose time ended, and answers them", () => {
        const board: BoardNumber<string>[] = [];
        showOnBoard(board, { target: "a", shownSeconds: 0, sizeScale: 1 });
        const ended = stepBoard(board, {
            now: damageNumberTuning.seconds + 0.01,
        });
        expect(board).toHaveLength(0);
        expect(ended).toHaveLength(1);
    });

    it("fades the oldest early past the cap", () => {
        const board: BoardNumber<number>[] = [];
        const evicted: BoardNumber<number>[] = [];
        for (let hit = 0; hit < damageNumberTuning.cap + 3; hit++)
            evicted.push(
                ...showOnBoard(board, {
                    target: hit,
                    shownSeconds: hit * 0.01,
                    sizeScale: 1,
                }),
            );
        expect(board).toHaveLength(damageNumberTuning.cap);
        expect(evicted.map((number) => number.shownSeconds)).toEqual([
            0, 0.01, 0.02,
        ]);
    });
});

describe("a number's start", () => {
    it("stands over each Gate Root kind's own head", () => {
        const plain = readHeadHeight({ variant: GateRootVariant.Plain });
        const rootling = readHeadHeight({ variant: GateRootVariant.Rootling });
        expect(rootling).toBeCloseTo(
            plain * gateRootVariants[GateRootVariant.Rootling].scale,
        );
        expect(readHeadHeight(undefined)).toBe(plain);
    });
});

describe("a damage number beside the other fighter", () => {
    const right = { x: 1, y: 0, z: 0 };
    const { faceClearance, textClearance } = damageNumberTuning;
    //  Metres a screen pixel covers at the number: 1.5 cm, so a clearance
    //  of half a face and half a popped number.
    const metresPerPixel = 0.015;
    const clear = faceClearance + textClearance * metresPerPixel;
    const shiftOf = (
        at: { x: number; y: number; z: number },
        other: { x: number; y: number; z: number },
        lean: number,
        turned = right,
    ) => readNumberShift(at, other, { right: turned, lean, metresPerPixel });

    it("moves aside from the other fighter it lines up with on screen", () => {
        //  The other stands straight behind, 1 m north: the number goes to
        //  the side its own drift already leans.
        const at = { x: 2, y: 0, z: 3 };
        const behind = { x: 2, y: 0, z: 2 };
        expect(shiftOf(at, behind, 0.2).shift).toBeCloseTo(clear);
        expect(shiftOf(at, behind, -0.2).shift).toBeCloseTo(-clear);
    });

    it("moves away from the side the other fighter stands on", () => {
        const at = { x: 2, y: 0, z: 3 };
        const leftOf = { x: 1.6, y: 0, z: 2 };
        const rightOf = { x: 2.4, y: 0, z: 2 };
        expect(shiftOf(at, leftOf, -1).shift).toBeCloseTo(clear - 0.4);
        expect(shiftOf(at, rightOf, 1).shift).toBeCloseTo(-(clear - 0.4));
    });

    it("stays put where the other fighter stands clear across the screen", () => {
        const at = { x: 2, y: 0, z: 3 };
        expect(shiftOf(at, { x: 2 + clear + 0.1, y: 0, z: 3 }, 1).shift).toBe(
            0,
        );
    });

    it("keeps its drift leaning away from the other fighter, near or far", () => {
        //  A drift toward the other would carry the number back over its
        //  face after the shift.
        const at = { x: 2, y: 0, z: 3 };
        expect(shiftOf(at, { x: 2 + clear + 0.1, y: 0, z: 3 }, 1).away).toBe(
            -1,
        );
        expect(shiftOf(at, { x: 1.6, y: 0, z: 2 }, -1).away).toBe(1);
    });

    it("clears the number's own width in pixels, wider where a pixel covers more", () => {
        //  On a small screen or zoomed out, the same number covers more of
        //  the world, so it stands farther off.
        const at = { x: 2, y: 0, z: 3 };
        const behind = { x: 2, y: 0, z: 2 };
        const near = readNumberShift(at, behind, {
            right,
            lean: 1,
            metresPerPixel: 0.01,
        });
        const far = readNumberShift(at, behind, {
            right,
            lean: 1,
            metresPerPixel: 0.03,
        });
        expect(far.shift - near.shift).toBeCloseTo(textClearance * 0.02);
    });

    it("measures across the screen by the camera's right, not the map's x", () => {
        //  A camera turned to look west: its right is north, -z.
        const turned = { x: 0, y: 0, z: -1 };
        const at = { x: 2, y: 0, z: 3 };
        //  1 m east of the number, straight behind it on this screen.
        const behind = { x: 3, y: 0, z: 3 };
        expect(shiftOf(at, behind, 1, turned).shift).toBeCloseTo(clear);
        //  0.4 m north, so on this screen 0.4 m to the right.
        const rightOf = { x: 2, y: 0, z: 2.6 };
        expect(shiftOf(at, rightOf, 1, turned).shift).toBeCloseTo(
            -(clear - 0.4),
        );
    });
});
