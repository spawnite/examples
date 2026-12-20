// @vitest-environment node
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";
import { easeDrawnSteer } from "../../../src/views/car/drawnTurn";

//  The front wheels' steer is drawn eased toward the tick's, so a turn of
//  the wheel moves on every frame the screen draws. The car's own turn is
//  the engine's eased body, which the view's test covers.

describe("the front wheels' drawn steer", () => {
    it("eases toward the tick's steer on every frame, and reaches it within a few ticks", () => {
        const frameSeconds = 1 / 120;
        let steer = 0;
        const seen: number[] = [];
        for (let frame = 0; frame < 12; frame++) {
            steer = easeDrawnSteer(steer, 0.4, frameSeconds);
            seen.push(steer);
        }
        const moved = seen
            .slice(1)
            .every((value, index) => value > seen[index]);
        expect(moved).toBe(true);
        expect(seen[5]).toBeGreaterThan(0.4 * 0.9);
        expect(MathUtils.clamp(seen[seen.length - 1], 0, 0.4)).toBeCloseTo(
            0.4,
            2,
        );
    });

    it("stands at the tick's steer when it holds", () => {
        expect(easeDrawnSteer(0.3, 0.3, 1 / 120)).toBe(0.3);
    });
});
