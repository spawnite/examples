// @vitest-environment node
import { test } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { readLanternMark } from "../../src/creatures/ShadeHerd";
import { SiegeShadeTrait } from "../../src/night/siege";

//  The first component of a creature's `shadeState` record, which burns
//  its skin, coat and eyes in the lantern's green: the fast check that a
//  flame-biter's record carries it, beside the hue's own check in
//  test/creatures/ashenKinds.test.ts.

test("marks a flame-biter's record for the lantern's green, never a runner's, a common's or a dead one's", ({
    world,
}) => {
    const biter = world.spawn(SiegeShadeTrait({ isFlameBiter: true }));
    const runner = world.spawn(SiegeShadeTrait({ isRunner: true }));
    const common = world.spawn(SiegeShadeTrait());
    const loose = world.spawn();
    expect(readLanternMark(biter)).toBe(1);
    expect(readLanternMark(runner)).toBe(0);
    expect(readLanternMark(common)).toBe(0);
    expect(readLanternMark(loose)).toBe(0);
    biter.destroy();
    expect(readLanternMark(biter)).toBe(0);
});
