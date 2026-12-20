// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { openLitHomeNight } from "./litHomeNight";

//  A home night beside a player's lamp on every point of its spawn band:
//  its creatures still come out, at the point farthest from its
//  defender, rather than waiting through the wave until the dawn holds the
//  night with no fight.

vi.setConfig({ testTimeout: 120_000 });

describe("a home night beside players' lights", () => {
    it("brings its creatures out with every point of its band lit by a lamp", async () => {
        const { night, countOut } = await openLitHomeNight();
        let most = 0;
        for (let second = 0; second < 10; second++) {
            night.step(1);
            most = Math.max(most, countOut());
        }
        expect(most).toBeGreaterThan(0);
    });
});
