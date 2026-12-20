// @vitest-environment node
import { expect, it } from "vitest";
import {
    planRises,
    riseSeconds,
    setTurns,
    type QueuedRise,
    type Schedule,
} from "../../src/views/Rising";

//  The turns of the pieces an island level opens: after the land, nearest
//  the camera first, one after another, and all settled about 1.5 s after
//  the land however many the level opens.

/** Seconds after the land by which the last piece must have settled. */
const settledSeconds = 1.5;

it("starts a level's nearest piece first and the farthest last", () => {
    const { startsAt } = planRises({
        distances: new Map([
            ["pavilion", 40],
            ["dock", 10],
            ["press-0", 25],
        ]),
        now: 5,
        nextFreeAt: 0,
        isLevels: true,
    });
    expect([...startsAt.keys()]).toEqual(["dock", "press-0", "pavilion"]);
    expect(startsAt.get("dock")).toBeGreaterThan(5);
    expect(startsAt.get("dock")).toBeLessThan(startsAt.get("press-0")!);
    expect(startsAt.get("press-0")).toBeLessThan(startsAt.get("pavilion")!);
});

it("settles every piece of a level within a second and a half of its land", () => {
    for (const count of [1, 2, 5, 12]) {
        const { startsAt } = planRises({
            distances: new Map(
                Array.from({ length: count }, (_, index) => [
                    `${index}`,
                    index,
                ]),
            ),
            now: 5,
            nextFreeAt: 0,
            isLevels: true,
        });
        const last = Math.max(...startsAt.values());
        expect(last + riseSeconds).toBeLessThanOrEqual(5 + settledSeconds);
    }
});

it("raises a single purchase at once, after the pieces already queued", () => {
    const now = planRises({
        distances: new Map([["fence", 3]]),
        now: 5,
        nextFreeAt: 0,
        isLevels: false,
    });
    expect(now.startsAt.get("fence")).toBe(5);
    const queued = planRises({
        distances: new Map([["fence", 3]]),
        now: 5,
        nextFreeAt: 5.4,
        isLevels: false,
    });
    expect(queued.startsAt.get("fence")).toBe(5.4);
});

function queueRise(schedule: Schedule, group: string, isLevels: boolean) {
    const rise: QueuedRise = { group, distance: 5, queuedAt: 9.9, isLevels };
    schedule.queue.add(rise);
    return rise;
}

function createSchedule(): Schedule {
    return { queue: new Set(), nextFreeAt: 0, turns: new Map() };
}

it("starts a purchase at once on an idle island", () => {
    const schedule = createSchedule();
    const fence = queueRise(schedule, "fence", false);
    setTurns(schedule, 10);
    expect(fence.startsAt).toBe(10);
});

it("starts a purchase at once while a level's pieces wait their turns", () => {
    const schedule = createSchedule();
    const dock = queueRise(schedule, "dock", true);
    const fence = queueRise(schedule, "fence", false);
    setTurns(schedule, 10);
    expect(fence.startsAt).toBe(10);
    expect(dock.startsAt).toBeGreaterThan(10);
    const later = queueRise(schedule, "hut", false);
    later.queuedAt = 10.05;
    setTurns(schedule, 10.1);
    expect(later.startsAt).toBe(10.1);
});

it("starts purchases that land in one frame together", () => {
    const schedule = createSchedule();
    const press = queueRise(schedule, "press-1", false);
    const plot = queueRise(schedule, "plot", false);
    const dock = queueRise(schedule, "dock", true);
    setTurns(schedule, 10);
    expect(press.startsAt).toBe(10);
    expect(plot.startsAt).toBe(10);
    expect(dock.startsAt).toBeGreaterThan(10);
});

it("lets a part that mounts late join its structure's turn", () => {
    const schedule = createSchedule();
    const deck = queueRise(schedule, "dock", true);
    setTurns(schedule, 10);
    const crate = queueRise(schedule, "dock", true);
    crate.queuedAt = 10.1;
    setTurns(schedule, 10.15);
    expect(crate.startsAt).toBe(deck.startsAt);
    //  One that binds after the deck settled draws at full height at once,
    //  with no second rise.
    const barrel = queueRise(schedule, "dock", true);
    barrel.queuedAt = deck.startsAt! + riseSeconds + 0.01;
    setTurns(schedule, barrel.queuedAt + 0.04);
    expect(barrel.startsAt).toBe(deck.startsAt);
});
