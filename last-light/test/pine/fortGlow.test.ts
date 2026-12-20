// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    cycleSeconds,
    dawnSeconds,
    duskSeconds,
    nightSeconds,
    readCycleClock,
    readLampShare,
} from "../../src/night/clock";
import { readFortGlow } from "../../src/pine/fortGlow";

//  The fort's glows, its lanterns' cores and its braziers' halos, fade in
//  with the lamps' share rather than switching on at a cutoff.

const duskStart = cycleSeconds - nightSeconds - duskSeconds;
const glowAt = (second: number) =>
    readFortGlow(readLampShare(readCycleClock(second)));

describe("a fort glow's strength", () => {
    it("is none at noon, rising at the dusk's start and whole by sunset", () => {
        expect(glowAt(600)).toBe(0);
        expect(glowAt(duskStart)).toBeGreaterThan(0.4);
        expect(glowAt(cycleSeconds - nightSeconds)).toBe(1);
        expect(glowAt(cycleSeconds - 1)).toBe(1);
    });

    it("comes in through the dusk and goes through the morning with no step", () => {
        for (const [from, to] of [
            [duskStart - 200, duskStart],
            [dawnSeconds, dawnSeconds + 200],
        ]) {
            let last = glowAt(from);
            for (let second = from + 0.5; second <= to; second += 0.5) {
                const glow = glowAt(second);
                //  A fade over 10 s or more, where a switch jumps by the
                //  whole glow.
                expect(Math.abs(glow - last), `second ${second}`).toBeLessThan(
                    0.1,
                );
                last = glow;
            }
        }
    });

    it("is none only where the lamps give none", () => {
        expect(readFortGlow(0)).toBe(0);
        expect(readFortGlow(0.01)).toBeGreaterThan(0);
        expect(readFortGlow(1)).toBe(1);
    });
});
