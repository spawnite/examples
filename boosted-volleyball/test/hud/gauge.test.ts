// @vitest-environment node
import { describe, expect, it } from "vitest";
import { easeShare, GaugeState, readGaugeState } from "../../src/hud/gauge";

//  The meters' numbers: which state a bar's share shows, and how a bar
//  follows a value that the room steps.

describe("readGaugeState", () => {
    it.each([
        [1, GaugeState.Full],
        [0.9999, GaugeState.Normal],
        [0.5, GaugeState.Normal],
        [0.25, GaugeState.Normal],
        [0.2499, GaugeState.Low],
        [0.01, GaugeState.Low],
        [0, GaugeState.Empty],
        [-0.1, GaugeState.Empty],
        [1.2, GaugeState.Full],
    ])("reads a share of %s as %s", (share, state) => {
        expect(readGaugeState(share)).toBe(state);
    });
});

describe("easeShare", () => {
    it("follows a step of the bar within a tenth of a second", () => {
        let shown = 1;
        for (let frame = 0; frame < 6; frame += 1)
            shown = easeShare(shown, 0.5, 1 / 60);
        expect(shown).toBeLessThan(0.7);
        expect(shown).toBeGreaterThan(0.5);
        for (let frame = 0; frame < 24; frame += 1)
            shown = easeShare(shown, 0.5, 1 / 60);
        expect(shown).toBe(0.5);
    });

    it("never passes the bar", () => {
        expect(easeShare(0.2, 0.8, 5)).toBe(0.8);
        expect(easeShare(0.8, 0.2, 5)).toBe(0.2);
    });

    it("stands still when no time passed", () => {
        expect(easeShare(0.3, 0.9, 0)).toBe(0.3);
    });
});
