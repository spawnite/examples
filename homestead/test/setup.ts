import { lendSystemRecords } from "@spawnite/engine/testing";
import {
    clearTimeout as clearNodeTimeout,
    setTimeout as setNodeTimeout,
} from "node:timers";
import { beforeEach, vi } from "vitest";
import { holdSeason } from "./seasonHold";

//  Every world a test makes lends its systems' records, as `spawnite play`'s
//  room does, so a rule that uses a record after removing its trait throws
//  here rather than finishing on the old value, as a published room does.
lendSystemRecords();

//  The Christmas season stands solid pines and presents and bends routes,
//  so a test that read the machine's date would change its world each
//  December. Every test plays out of the season unless it asks, as
//  `seasonHold.ts` says.
beforeEach(() => {
    holdSeason(false);
});

//  A test that leaves fake timers on hands them to every later case of its
//  file, whose waits then never end. This runs after the case's own
//  cleanups, so one that restores them in its afterEach or onTestFinished
//  passes.
beforeEach(({ task, onTestFinished }) => {
    onTestFinished(() => {
        if (!vi.isFakeTimers()) return;
        vi.useRealTimers();
        throw new Error(
            `"${task.name}" left fake timers on. Call vi.useRealTimers() in the case or its afterEach.`,
        );
    });
});

//  jsdom draws its frames on whatever setInterval is global at the first
//  request while none waits, and keeps that timer while one does, so a frame
//  asked for under a fake setInterval leaves every later frame of the file
//  on a clock that stops once real timers return. These frames run on Node's
//  own timers, which fake timers never replace, as the engine's test setup
//  draws them. A test that steps frames fakes requestAnimationFrame itself.
//  Motion reads `requestAnimationFrame` at import, after this file runs.
if (typeof window !== "undefined") {
    const waiting = new Map<number, FrameRequestCallback>();
    let last = 0;
    let timer: ReturnType<typeof setNodeTimeout> | undefined;
    const draw = () => {
        timer = undefined;
        //  The file's page closed while a loop it left running waited.
        if (typeof globalThis.requestAnimationFrame !== "function") {
            waiting.clear();
            return;
        }
        const now = performance.now();
        //  The handles waiting as the frame starts: one asked for during it
        //  waits for the next, as in a browser.
        const errors: unknown[] = [];
        for (const handle of [...waiting.keys()]) {
            const callback = waiting.get(handle);
            if (!callback) continue;
            waiting.delete(handle);
            try {
                callback(now);
            } catch (error) {
                errors.push(error);
            }
        }
        if (errors.length > 0) throw errors[0];
    };
    window.requestAnimationFrame = (callback) => {
        waiting.set(++last, callback);
        //  Unreferenced, so a loop a file left running holds no worker open.
        timer ??= setNodeTimeout(draw, 1000 / 60).unref();
        return last;
    };
    window.cancelAnimationFrame = (handle) => {
        waiting.delete(handle);
        if (waiting.size > 0 || timer === undefined) return;
        clearNodeTimeout(timer);
        timer = undefined;
    };
}
