// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    freshStripClock,
    readStripLeftMs,
    stripMilliseconds,
    tickStripClock,
} from "../../src/hud/hintStrip";

//  The session's strip spends its seconds on active play alone.

describe("the strip's clock", () => {
    it("runs only while play is active and keeps what is left through a hold", () => {
        let clock = tickStripClock(freshStripClock, false, 0);
        expect(readStripLeftMs(clock, 50_000)).toBe(stripMilliseconds);

        clock = tickStripClock(clock, true, 1_000);
        expect(readStripLeftMs(clock, 4_000)).toBe(stripMilliseconds - 3_000);

        //  The menu opens at 4 s of play: the clock holds there.
        clock = tickStripClock(clock, false, 4_000);
        expect(readStripLeftMs(clock, 90_000)).toBe(stripMilliseconds - 3_000);

        clock = tickStripClock(clock, true, 90_000);
        const leftAt = 90_000 + stripMilliseconds - 3_000;
        expect(readStripLeftMs(clock, leftAt - 1)).toBe(1);
        expect(readStripLeftMs(clock, leftAt)).toBe(0);
    });

    it("returns the same clock when nothing changed, so no render follows", () => {
        const held = tickStripClock(freshStripClock, false, 10);
        expect(tickStripClock(held, false, 20)).toBe(held);
    });
});
