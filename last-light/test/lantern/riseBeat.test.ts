// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isRiseDue,
    readRiseSwell,
    riseLeadSeconds,
    riseSwellSeconds,
} from "../../src/lantern/riseBeat";

//  The beat a home gives as its lantern rises a level: when it starts on
//  a page, and the swell of the flame, its light and its glass after.

describe("the rise's beat", () => {
    it.each([
        ["the moment it rises", 0, false, false],
        ["before its lead is out", riseLeadSeconds - 0.01, false, false],
        ["once its lead is out", riseLeadSeconds, false, true],
        ["while a result waits", riseLeadSeconds, true, false],
        ["while one has waited a minute", 60, true, false],
        ["once one that waited a minute goes", 60, false, true],
    ])(
        "starts %s: %s s in, result %s, %s",
        (_when, seconds, isResult, isDue) => {
            expect(isRiseDue(100, 100 + seconds, isResult)).toBe(isDue);
        },
    );

    it("swells from nothing to its peak, holds, and settles to nothing in two seconds", () => {
        expect(riseSwellSeconds).toBe(2);
        expect(readRiseSwell(-1)).toBe(0);
        expect(readRiseSwell(0)).toBe(0);
        expect(readRiseSwell(0.25)).toBeGreaterThan(0.2);
        expect(readRiseSwell(0.5)).toBe(1);
        expect(readRiseSwell(0.7)).toBe(1);
        expect(readRiseSwell(1.4)).toBeGreaterThan(0);
        expect(readRiseSwell(1.4)).toBeLessThan(0.6);
        expect(readRiseSwell(riseSwellSeconds)).toBe(0);
        expect(readRiseSwell(9)).toBe(0);
    });

    it("never steps: no hundredth of a second moves it by a twentieth", () => {
        for (let at = -0.1; at < riseSwellSeconds + 0.1; at += 0.01)
            expect(
                Math.abs(readRiseSwell(at + 0.01) - readRiseSwell(at)),
                `at ${at.toFixed(2)} s`,
            ).toBeLessThan(0.05);
    });
});
