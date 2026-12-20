// @vitest-environment node
import { expect, it } from "vitest";
import {
    isGrowRingShown,
    readGrowShare,
    readSaplingScale,
    readSecondsLeft,
} from "../../src/views/treeGrowth";

//  A young tree's grow timer, read from its planting stamp: the share of
//  it run, the sapling's size and the seconds left, the same on a page
//  that came mid-growth as on one that watched the planting.

const growth = { growStartedAtSeconds: 1000, growSeconds: 60 };

it("reads the share of the timer run from the planting stamp", () => {
    expect(readGrowShare({ ...growth, growthNowSeconds: 1000 })).toBe(0);
    expect(readGrowShare({ ...growth, growthNowSeconds: 1045 })).toBe(0.75);
    expect(readGrowShare({ ...growth, growthNowSeconds: 2000 })).toBe(1);
});

it("grows the sapling from under half its size to the bearing size", () => {
    const planted = readSaplingScale(0);
    const halfway = readSaplingScale(0.5);

    expect(planted).toBeLessThan(0.5);
    expect(halfway).toBeGreaterThan(planted);
    expect(halfway).toBeLessThan(1);
    expect(readSaplingScale(1)).toBe(1);
});

it("counts the seconds left at the growth clock's pace", () => {
    expect(
        readSecondsLeft({ ...growth, growthNowSeconds: 1045, pace: 1 }),
    ).toBe(15);
    //  The rain grows a tree half as fast again.
    expect(
        readSecondsLeft({ ...growth, growthNowSeconds: 1045, pace: 1.5 }),
    ).toBe(10);
    expect(
        readSecondsLeft({ ...growth, growthNowSeconds: 1059.2, pace: 1 }),
    ).toBe(1);
    expect(
        readSecondsLeft({ ...growth, growthNowSeconds: 1070, pace: 1 }),
    ).toBe(0);
});

it("times every empty tree's next fruit, its first and each after a pick", () => {
    const socket = { planted: true, growStartedAtSeconds: 1000 };
    //  After a pick, its next harvest runs from the last one's stamp.
    const picked = { ...socket, growStartedAtSeconds: 1060 };

    expect(isGrowRingShown(socket, 0)).toBe(true);
    expect(isGrowRingShown(picked, 0)).toBe(true);
    //  A tree holding fruit shows its pick, and the ring would cover it.
    expect(isGrowRingShown(picked, 3)).toBe(false);
    //  A tree the island opened with has no stamp, and bears at once.
    expect(isGrowRingShown({ ...socket, growStartedAtSeconds: 0 }, 0)).toBe(
        false,
    );
    expect(isGrowRingShown({ ...socket, planted: false }, 0)).toBe(false);
});
