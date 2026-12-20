// @vitest-environment node
import { expect, it } from "vitest";
import { formatPlaytestActionName } from "@spawnite/devtools";
import { playtestActions } from "../../src/devtools/playtestActions";
import {
    holdPage,
    runSlowFrames,
    type HitchClock,
} from "../../src/devtools/hitch";

/** A page clock that moves a tenth of a millisecond each read, and
 *  draws each frame it is handed at once, as a page that does nothing
 *  else would. */
function createClock() {
    let now = 0;
    const frameStarts: number[] = [];
    const clock: HitchClock = {
        now: () => (now += 0.1),
        nextFrame: (frame) => {
            queueMicrotask(() => {
                frameStarts.push(now);
                frame();
            });
        },
    };
    return { clock, frameStarts, readNow: () => now };
}

it("holds the page for the long frame's whole length", () => {
    const { clock, readNow } = createClock();

    holdPage(400, clock);

    expect(readNow()).toBeGreaterThanOrEqual(400);
    expect(readNow()).toBeLessThan(401);
});

it("draws 5 frames a second for 3 s, each held to a fifth of a second", async () => {
    const { clock, frameStarts, readNow } = createClock();

    await runSlowFrames(3, 5, clock);

    expect(readNow()).toBeGreaterThanOrEqual(3000);
    //  Fifteen held frames, and the one that finds the stretch ended.
    expect(frameStarts).toHaveLength(16);
    //  Each but the last, which the stretch's end cuts short.
    for (let index = 1; index < 15; index++)
        expect(frameStarts[index] - frameStarts[index - 1]).toBeCloseTo(200, 0);
    expect(frameStarts[15] - frameStarts[14]).toBeLessThanOrEqual(201);
});

it("lists both hitches under the Hitch group of the Play tools", () => {
    const names = playtestActions.map(formatPlaytestActionName);

    expect(names).toContain("Hitch: one 400 ms frame");
    expect(names).toContain("Hitch: 3 s at 5 fps");
});
