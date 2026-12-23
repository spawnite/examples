import { frame } from "motion";
import { expect, it, vi } from "vitest";

const nextFrame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve));

/** A frame motion asks for, which resolves once it has drawn. */
const askMotionFrame = () =>
    new Promise<void>((resolve) => frame.render(() => resolve()));

//  jsdom's frame loop runs on whichever setInterval was there when its
//  first pending frame was asked for, and motion keeps the reference to
//  requestAnimationFrame it read at import.
it("runs a frame motion asked for under a fake setInterval, and every later frame, once real timers return", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const asked = askMotionFrame();
    vi.useRealTimers();

    await asked;
    await expect(nextFrame()).resolves.toBeTypeOf("number");
}, 5_000);

it("runs a frame asked for under a fake setInterval while a fake clock is installed again at once", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const asked = askMotionFrame();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.advanceTimersByTime(100);
    try {
        await asked;
        await expect(nextFrame()).resolves.toBeTypeOf("number");
    } finally {
        vi.useRealTimers();
    }
}, 5_000);
