// @vitest-environment node
import { expect, it } from "vitest";
import {
    countWithinDay,
    isWithinDay,
    keepWithinDay,
    readFreedAtSeconds,
    readNextFreeAtSeconds,
    rollingDaySeconds,
} from "../../src/rules/rolling";

const hour = 3_600;
const now = 1_800_000_000;

it("counts a rolling day of 20 hours, a stamp exactly 20 hours old already out of it", () => {
    expect(rollingDaySeconds).toBe(20 * hour);
    expect(isWithinDay(now, now)).toBe(true);
    expect(isWithinDay(now - rollingDaySeconds + 1, now)).toBe(true);
    expect(isWithinDay(now - rollingDaySeconds, now)).toBe(false);
    expect(readFreedAtSeconds(now)).toBe(now + rollingDaySeconds);
});

it("counts a player's stamps in a world within the day, and no one else's", () => {
    const stamps = [
        { player: "ada", world: "valley", atSeconds: now - 19 * hour },
        { player: "ada", world: "valley", atSeconds: now - 20 * hour },
        { player: "ada", world: "pine", atSeconds: now - hour },
        { player: "bo", world: "valley", atSeconds: now - hour },
        { player: "ada", world: "valley", atSeconds: now },
    ];
    expect(
        countWithinDay(stamps, {
            player: "ada",
            world: "valley",
            nowSeconds: now,
        }),
    ).toBe(2);
    //  An ask that names no world counts the player's in every world.
    expect(countWithinDay(stamps, { player: "ada", nowSeconds: now })).toBe(3);
    expect(countWithinDay(stamps, { group: "g", nowSeconds: now })).toBe(0);
    expect(countWithinDay(stamps, { nowSeconds: now })).toBe(4);
});

it("says when the next use frees up: now under the limit, and the oldest stamp's 20 hours at it", () => {
    const ada = (hoursAgo: number) => ({
        player: "ada",
        atSeconds: now - hoursAgo * hour,
    });
    const ask = { player: "ada", nowSeconds: now };
    expect(readNextFreeAtSeconds([], ask)).toBe(now);
    expect(readNextFreeAtSeconds([ada(19)], ask)).toBe(now + hour);
    expect(readNextFreeAtSeconds([ada(20)], ask)).toBe(now);
    //  Three a day: the third use waits for the oldest of the three.
    const three = [ada(2), ada(15), ada(9)];
    expect(readNextFreeAtSeconds(three.slice(0, 2), ask, 3)).toBe(now);
    expect(readNextFreeAtSeconds(three, ask, 3)).toBe(now + 5 * hour);
    //  A cap of 0, or under 1, never frees.
    expect(readNextFreeAtSeconds([], ask, 0)).toBe(Infinity);
    expect(readNextFreeAtSeconds([ada(2)], ask, 0.5)).toBe(Infinity);
    expect(readNextFreeAtSeconds([ada(2)], ask, NaN)).toBe(Infinity);
    //  Four with a limit of three waits for the second oldest.
    expect(readNextFreeAtSeconds([...three, ada(12)], ask, 3)).toBe(
        now + 8 * hour,
    );
});

it("forgets the stamps past the day, keeping the rest as they were", () => {
    const kept = { group: "g", atSeconds: now - 20 * hour + 1, loot: 3 };
    expect(
        keepWithinDay(
            [{ group: "g", atSeconds: now - 20 * hour, loot: 1 }, kept],
            now,
        ),
    ).toEqual([kept]);
});
