import { expect, it } from "vitest";
import {
    chopClip,
    chopLastClip,
    pickClip,
} from "../../src/gathering/resources";
import {
    isStandingForStroke,
    isStrokeMark,
    readLegsWarpShare,
    readStrokeLegs,
    strokeHeldSpeed,
    strokeMovingSpeed,
    strokeStillSpeed,
} from "../../src/woodsman/strokeLegs";

//  The reads of a stroke's two plays that need no world: when his legs
//  take the stroke and how far the warp turns him.
//  test/gathering/gather.test.ts plays the two plays on a world.

const standing = { isGrounded: true, isCrouched: false, groundSpeed: 0 };

it("gives a stroke his legs only while he stands on the ground, uncrouched, unsteered and slow", () => {
    expect(isStandingForStroke(standing, false, false)).toBe(true);
    expect(
        isStandingForStroke({ ...standing, isGrounded: false }, false, false),
    ).toBe(false);
    expect(
        isStandingForStroke({ ...standing, isCrouched: true }, false, false),
    ).toBe(false);
    //  A steer that moves him lets the legs go on its first move.
    expect(
        isStandingForStroke({ ...standing, groundSpeed: 0.42 }, true, true),
    ).toBe(false);
    expect(
        isStandingForStroke({ ...standing, groundSpeed: 4 }, false, false),
    ).toBe(false);
});

it("takes a steered body for standing only where its move held it still, as a wall or a rock does", () => {
    //  The steer and the ground speed are the same move's: a steer the
    //  move answered with no speed was held.
    expect(isStandingForStroke(standing, true, false)).toBe(true);
    expect(isStandingForStroke(standing, true, true)).toBe(true);
    //  A slow slide along a face, under the unsteered lines, is a walk.
    const sliding = { ...standing, groundSpeed: 0.12 };
    expect(sliding.groundSpeed).toBeGreaterThan(strokeHeldSpeed);
    expect(sliding.groundSpeed).toBeLessThan(strokeStillSpeed);
    expect(isStandingForStroke(sliding, true, false)).toBe(false);
    expect(isStandingForStroke(sliding, true, true)).toBe(false);
    expect(isStandingForStroke(sliding, false, false)).toBe(true);
});

it("reads a steered body's speed as the gait does, rounded as the room streams it, so the legs take a stroke where the gait stands him", () => {
    //  0.034 m/s streams as 0.03, where the gait stands him; 0.035 as 0.04.
    //  0.03496 is 0.035 at the dump's 4 places, then 0.04, where one
    //  rounding to 2 places would read 0.03.
    for (const [groundSpeed, isStanding] of [
        [0.034, true],
        [0.03494, true],
        [0.03496, false],
        [0.035, false],
    ] as const)
        for (const isHolding of [false, true])
            expect(
                isStandingForStroke(
                    { ...standing, groundSpeed },
                    true,
                    isHolding,
                ),
            ).toBe(isStanding);
});

it("keeps a little room each way at the speed line, so a body drifting at it holds or leaves the legs as it stood", () => {
    expect(strokeStillSpeed).toBeLessThan(strokeMovingSpeed);
    const between = (strokeStillSpeed + strokeMovingSpeed) / 2;
    const drifting = { ...standing, groundSpeed: between };
    //  Holding the legs, he keeps them; without them, he does not take them.
    expect(isStandingForStroke(drifting, false, true)).toBe(true);
    expect(isStandingForStroke(drifting, false, false)).toBe(false);
    expect(
        isStandingForStroke(
            { ...standing, groundSpeed: strokeMovingSpeed + 0.01 },
            false,
            true,
        ),
    ).toBe(false);
    expect(
        isStandingForStroke(
            { ...standing, groundSpeed: strokeStillSpeed - 0.01 },
            false,
            false,
        ),
    ).toBe(true);
});

it("turns and slides him toward the trunk by the share his legs hold of the stroke", () => {
    const legs = (weight: number, clip = chopClip) => ({ clip, weight });
    expect(readLegsWarpShare(0.8, legs(1))).toBeCloseTo(0.8);
    expect(readLegsWarpShare(0.8, legs(0.5))).toBeCloseTo(0.4);
    expect(readLegsWarpShare(0.8, legs(0))).toBe(0);
    expect(readLegsWarpShare(1, legs(1, pickClip))).toBe(1);
    //  No stroke on his whole body: his legs walk, and the warp holds none.
    expect(readLegsWarpShare(0.8, undefined)).toBe(0);
    expect(readLegsWarpShare(0.8, legs(1, "keeper-idle"))).toBe(0);
});

it("holds his legs' share of a stroke through the felling swap's fade into its last stroke, and lets it go at the stroke's end", () => {
    const whole = readStrokeLegs(null, { clip: chopClip, play: 4, weight: 1 });
    expect(whole?.weight).toBe(1);
    //  The room's last stroke takes the legs over, fading in from 0.
    const swapped = readStrokeLegs(whole, {
        clip: chopLastClip,
        play: 5,
        weight: 0.1,
    });
    expect(swapped?.weight).toBeCloseTo(1);
    const fading = readStrokeLegs(swapped, {
        clip: chopLastClip,
        play: 5,
        weight: 0.6,
    });
    expect(fading?.weight).toBeCloseTo(1);
    //  He walks off before the fade in ends: the legs fade out, and the
    //  hold falls with them from where it stood.
    const walking = readStrokeLegs(fading, {
        clip: chopLastClip,
        play: 5,
        weight: 0.3,
    });
    expect(walking?.weight).toBeCloseTo(0.5);
    expect(
        readStrokeLegs(walking, { clip: chopLastClip, play: 5, weight: 0 })
            ?.weight,
    ).toBe(0);
    //  Faded in, then out at the stroke's end: no carry is kept.
    const held = readStrokeLegs(fading, {
        clip: chopLastClip,
        play: 5,
        weight: 1,
    });
    const leaving = readStrokeLegs(held, {
        clip: chopLastClip,
        play: 5,
        weight: 0.4,
    });
    expect(leaving?.weight).toBeCloseTo(0.4);
    //  Another tool's stroke carries nothing over, and a walk holds none.
    expect(
        readStrokeLegs(whole, { clip: pickClip, play: 6, weight: 0.2 })?.weight,
    ).toBeCloseTo(0.2);
    expect(
        readStrokeLegs(whole, { clip: "keeper-idle", play: 6, weight: 1 }),
    ).toBeNull();
});

it("answers a stroke's mark from his upper body's play alone, so a standing stroke's two plays strike once", () => {
    const upper = { name: chopClip, plays: 12 };
    expect(isStrokeMark(upper, { play: 12 })).toBe(true);
    //  The same clip on his whole body, the legs' play.
    expect(isStrokeMark(upper, { play: 13 })).toBe(false);
    expect(isStrokeMark(undefined, { play: 12 })).toBe(false);
});
