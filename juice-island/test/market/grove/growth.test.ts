import { Object3D } from "three";
import { expect, it } from "vitest";
import { MarketSite } from "../../../src/market/market";
import {
    createStallGrowth,
    giftSeconds,
    grow,
    growthSeconds,
    jumps,
    lastCoinSeconds,
    readGrowth,
} from "../../../src/market/grove/growth";

it("waits for the last coin, then grows in jumps to its full height", () => {
    expect(readGrowth(0)).toBe(0);
    expect(readGrowth(lastCoinSeconds)).toBe(0);
    for (const [index, { height }] of jumps.entries()) {
        const next = jumps[index + 1];
        const rest = next
            ? lastCoinSeconds + next.atSeconds - 0.01
            : growthSeconds;
        expect(readGrowth(rest)).toBeCloseTo(height, 2);
    }
    // Still growing when a buyer at full speed is 8 m away.
    expect(growthSeconds).toBeGreaterThan(1.6);
    expect(readGrowth(growthSeconds - 0.4)).toBeLessThan(0.99);
    expect(readGrowth(Infinity)).toBe(1);
});

it("never sinks below ground or shoots far past its size", () => {
    let previous = 0;
    for (let seconds = 0; seconds < 2; seconds += 1 / 120) {
        const height = readGrowth(seconds);
        expect(height).toBeGreaterThanOrEqual(0);
        expect(height).toBeLessThan(1.15);
        // No jump cut between two frames.
        expect(Math.abs(height - previous)).toBeLessThan(0.12);
        previous = height;
    }
});

it("gives the first fruit from a crown that is already up", () => {
    expect(readGrowth(giftSeconds)).toBeGreaterThan(0.35);
});

it("hides a purchase until it stands clear of the paving", () => {
    const build = new Object3D();
    for (let seconds = 0; seconds < growthSeconds; seconds += 1 / 60) {
        grow(build, seconds);
        if (build.visible) expect(build.scale.y).toBeGreaterThan(0.1);
        if (seconds <= lastCoinSeconds) expect(build.visible).toBe(false);
        if (seconds > lastCoinSeconds + 0.05) expect(build.visible).toBe(true);
    }
    grow(build, growthSeconds);
    expect(build.scale.y).toBe(1);
});

it("grows what is bought while watching, not what already stood", () => {
    const read = createStallGrowth();
    expect(read(MarketSite.Shelf, true, 5)).toBe(1);
    expect(read(MarketSite.Rack, false, 5)).toBe(0);
    expect(read(MarketSite.Shelf, true, 6)).toBe(1);
    expect(read(MarketSite.Rack, true, 6)).toBe(0);
    expect(read(MarketSite.Rack, true, 6 + growthSeconds / 2)).toBeCloseTo(
        readGrowth(growthSeconds / 2),
    );
    expect(read(MarketSite.Rack, true, 6 + growthSeconds)).toBe(1);
});
