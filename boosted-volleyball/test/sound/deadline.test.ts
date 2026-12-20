// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStartDeadline } from "../../src/sound/deadline";

//  The page's one deadline for the engines' loops: armed once as the
//  loading screen lifts, and seen alike by a car that mounts before it,
//  during the wait and after it.

describe("createStartDeadline", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it.each([
        { case: "mounted under the loading screen", joins: -1, runs: 2000 },
        { case: "mounted as the screen lifts", joins: 0, runs: 2000 },
        { case: "joined during the wait", joins: 1500, runs: 2000 },
        { case: "joined after the deadline", joins: 5000, runs: 5000 },
    ])("starts a car $case at $runs ms", ({ joins, runs }) => {
        const deadline = createStartDeadline(2);
        const ran: number[] = [];
        const join = () => deadline.wait(() => ran.push(Date.now() - start));
        const start = Date.now();
        if (joins < 0) join();
        deadline.arm();
        if (joins >= 0) {
            vi.advanceTimersByTime(joins);
            join();
        }
        vi.advanceTimersByTime(10_000);
        expect(ran).toEqual([runs]);
    });

    it("keeps its first deadline when armed again", () => {
        const deadline = createStartDeadline(2);
        const ran: number[] = [];
        const start = Date.now();
        deadline.arm();
        vi.advanceTimersByTime(1500);
        deadline.arm();
        deadline.wait(() => ran.push(Date.now() - start));
        vi.advanceTimersByTime(10_000);
        expect(ran).toEqual([2000]);
    });

    it("never starts a car let go before the deadline, as a remount's first mount", () => {
        const deadline = createStartDeadline(2);
        const ran: string[] = [];
        deadline.arm();
        const first = deadline.wait(() => ran.push("first"));
        vi.advanceTimersByTime(1000);
        first();
        deadline.wait(() => ran.push("second"));
        vi.advanceTimersByTime(10_000);
        expect(ran).toEqual(["second"]);
    });
});
