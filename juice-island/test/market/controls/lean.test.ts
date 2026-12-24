// @vitest-environment node
import { expect, it } from "vitest";
import { Vector3 } from "three";
import { createMarketLean } from "../../../src/market/controls/lean";

it("leans in the direction of the run then settles without moving the feet", () => {
    const pose = createMarketLean();
    const feet = new Vector3();
    const step = () => pose.advance({ feet, seconds: 1 / 60, cut: false });
    step();
    for (let frame = 1; frame <= 20; frame++) {
        feet.x = frame / 12;
        step();
    }
    const running = pose.offset.x;
    expect(running).toBeGreaterThan(0.05);
    step();
    expect(pose.offset.x).toBeGreaterThan(0);
    expect(pose.offset.x).toBeLessThan(running);
    for (let frame = 0; frame < 35; frame++) step();
    expect(pose.offset.x).toBeCloseTo(0);
    expect(feet.toArray()).toEqual([20 / 12, 0, 0]);
});
it("angles two passing shoulders apart while keeping the upper body within reach", () => {
    const first = createMarketLean();
    const second = createMarketLean();
    for (let frame = 0; frame < 12; frame++) {
        first.pass(0.15, 0);
        second.pass(-0.15, 0);
        first.advance({ feet: new Vector3(), seconds: 1 / 60, cut: false });
        second.advance({
            feet: new Vector3(0.15, 0, 0),
            seconds: 1 / 60,
            cut: false,
        });
    }
    expect(first.offset.x).toBeLessThan(-0.07);
    expect(second.offset.x).toBeGreaterThan(0.07);
    expect(first.offset.length()).toBeLessThanOrEqual(0.2);
    first.advance({ feet: new Vector3(12, 0, 0), seconds: 1 / 60, cut: true });
    expect(first.offset.length()).toBe(0);
});
