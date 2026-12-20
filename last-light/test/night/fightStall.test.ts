// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFightStall } from "./fightStall";

//  The first session's read of a fight that fires nothing at a creature in
//  range: after 15 s it names the hand, the page's frames and the hand's
//  clock, and a hand's clock under a fifteenth of the session's ends the
//  run naming the page. The page's frames and the hand's clock are stubbed
//  marks.

const hand = {
    gun: "revolver",
    loaded: 0,
    isReloading: true,
    isAiming: false,
};

describe("a fight that fires nothing", () => {
    it("says nothing before 15 s", () => {
        const stall = readFightStall(
            { at: 50, frames: 100, pageSeconds: 30 },
            { at: 64, frames: 101, pageSeconds: 30.1 },
            hand,
        );
        expect(stall).toBeNull();
    });

    it("ends the run where the hand's clock barely moves, naming the page's frames and the clock", () => {
        const stall = readFightStall(
            { at: 50, frames: 100, pageSeconds: 30 },
            { at: 70, frames: 104, pageSeconds: 31 },
            hand,
        );
        expect(stall?.isStarved).toBe(true);
        expect(stall?.line).toBe(
            "the revolver fired nothing for 20 real s at a creature in range: revolver in hand, 0 loaded, reload under way, not aiming; the page ran 4 animation frames and its hand's clock moved 1.0 s",
        );
    });

    it("reads the hand's clock, not the page's animation frames, which run on where no frame draws", () => {
        const stall = readFightStall(
            { at: 50, frames: 100, pageSeconds: 30 },
            { at: 70, frames: 1300, pageSeconds: 30.5 },
            hand,
        );
        expect(stall?.isStarved).toBe(true);
    });

    it("ends the run where the hand's clock stops late in a long stall, whatever it moved before", () => {
        const stall = readFightStall(
            { at: 0, frames: 0, pageSeconds: 0 },
            { at: 250, frames: 900, pageSeconds: 20 },
            hand,
            { at: 234, frames: 880, pageSeconds: 20 },
        );
        expect(stall?.isStarved).toBe(true);
    });

    it("plays on where the hand's clock keeps time, as a stuck hand would show", () => {
        const stall = readFightStall(
            { at: 50, frames: 100, pageSeconds: 30 },
            { at: 66, frames: 580, pageSeconds: 33 },
            { ...hand, loaded: 6, isReloading: false, isAiming: true },
        );
        expect(stall?.isStarved).toBe(false);
        expect(stall?.line).toContain(
            "6 loaded, reload none, aiming; the page ran 480 animation frames and its hand's clock moved 3.0 s",
        );
    });
});
