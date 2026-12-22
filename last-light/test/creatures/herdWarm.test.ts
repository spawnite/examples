import { expect, it } from "vitest";
import {
    countHerdWarm,
    describeColdHerd,
    forgetHerdWarm,
    markHerdStage,
    readHerdWarm,
} from "../../src/creatures/herdWarm";
import { herdWarmSeconds } from "../../src/creatures/kinds";
import { ShadeKind } from "../../src/night/shades";

//  Why a first kind was still cold when the warm-up's bound tripped, by
//  how far its herd came: the three ways a warm-up can fail to end.

it("names a kind whose herd had not mounted, whose model had not loaded, and one that counted too little", () => {
    expect(describeColdHerd(ShadeKind.Breaker)).toBe("breaker had not mounted");

    markHerdStage(ShadeKind.Watcher, "loading");
    expect(describeColdHerd(ShadeKind.Watcher)).toBe(
        "watcher's model had not loaded",
    );

    markHerdStage(ShadeKind.Watcher, "mounted");
    expect(describeColdHerd(ShadeKind.Watcher)).toBe(
        "watcher mounted and drew no frame",
    );

    countHerdWarm(ShadeKind.Watcher, 0.02);
    countHerdWarm(ShadeKind.Watcher, 0.03);
    expect(readHerdWarm(ShadeKind.Watcher)).toEqual({
        stage: "mounted",
        frames: 2,
        seconds: 0.03,
    });
    expect(describeColdHerd(ShadeKind.Watcher)).toBe(
        `watcher counted 0.03 of ${herdWarmSeconds} s over 2 frames`,
    );
});

it("counts a herd that mounts again afresh, and forgets one that unmounts", () => {
    markHerdStage(ShadeKind.Shade, "mounted");
    countHerdWarm(ShadeKind.Shade, 2);
    //  The scene loads again: its replacement has drawn nothing yet.
    markHerdStage(ShadeKind.Shade, "mounted");
    expect(describeColdHerd(ShadeKind.Shade)).toBe(
        "shade mounted and drew no frame",
    );
    forgetHerdWarm(ShadeKind.Shade);
    expect(readHerdWarm(ShadeKind.Shade)).toBeUndefined();
});
