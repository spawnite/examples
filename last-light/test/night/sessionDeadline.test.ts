// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createSessionDeadline, SessionOutOfTime } from "./sessionDeadline";

//  The first session's deadline: the driver ends itself before the cli's
//  eval gives up, naming the step it stood in, so a run that stalls still
//  answers its log. The wall and game clocks are stubbed.

const clocks = () => {
    const now = { wall: 1000, game: 50 };
    return {
        now,
        deadline: createSessionDeadline({
            limitSeconds: 600,
            readWallSeconds: () => now.wall,
            readGameSeconds: () => now.game,
        }),
    };
};

describe("the first session's deadline", () => {
    it("passes while the limit holds", () => {
        const { now, deadline } = clocks();
        deadline.enter("plant: choosing the plot");
        now.wall += 599;
        expect(() => deadline.check()).not.toThrow();
    });

    it("ends the run past the limit, naming the step, its seconds and the clocks' pace", () => {
        const { now, deadline } = clocks();
        deadline.enter("plant: choosing the plot");
        now.wall += 100;
        now.game += 80;
        deadline.enter("first-build: gathering stone");
        now.wall += 520;
        now.game += 100;
        let thrown: unknown;
        try {
            deadline.check();
        } catch (error) {
            thrown = error;
        }
        expect(thrown).toBeInstanceOf(SessionOutOfTime);
        expect((thrown as Error).message).toBe(
            "out of time in first-build: gathering stone, 520 real s into the step; 620 real s and 180 game s since the start, 0.29 game s per real s",
        );
    });

    it("names the start where no step was entered", () => {
        const { now, deadline } = clocks();
        now.wall += 601;
        expect(() => deadline.check()).toThrow(
            "out of time in the start, 601 real s into the step",
        );
    });

    it("throws from a wait that ends past the limit", async () => {
        const { now, deadline } = clocks();
        deadline.enter("the first night");
        const waited = deadline.wait(0);
        now.wall += 700;
        await expect(waited).rejects.toBeInstanceOf(SessionOutOfTime);
    });

    it("rejects its expiry at the limit, naming the step, where a stalled await never pauses", async () => {
        vi.useFakeTimers();
        try {
            const { now, deadline } = clocks();
            deadline.enter("first-trip: clearing the camp's guards");
            let caught: unknown;
            void deadline.expire().catch((error: unknown) => {
                caught = error;
            });
            //  The wall and the timers move together, a second at a time.
            for (let second = 0; second < 600; second++) {
                now.wall += 1;
                await vi.advanceTimersByTimeAsync(1000);
            }
            //  At the limit itself the run still holds.
            expect(caught).toBeUndefined();
            now.wall += 1;
            await vi.advanceTimersByTimeAsync(1000);
            expect(caught).toBeInstanceOf(SessionOutOfTime);
            expect((caught as Error).message).toMatch(
                /^out of time in first-trip: clearing the camp's guards, 601 real s/,
            );
        } finally {
            vi.useRealTimers();
        }
    });

    it("rejects nothing once stopped", async () => {
        vi.useFakeTimers();
        try {
            const { now, deadline } = clocks();
            let isRejected = false;
            void deadline.expire().catch(() => {
                isRejected = true;
            });
            deadline.stop();
            now.wall += 601;
            await vi.advanceTimersByTimeAsync(600_000);
            expect(isRejected).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });
});
