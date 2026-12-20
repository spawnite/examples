// @vitest-environment node
import { describe, expect, it } from "vitest";
import { markWindow, PineEnd } from "../../src/pine/rules";
import {
    CacheShare,
    composePineCache,
    pineRings,
    readActivityShare,
    readFullEmbers,
    readLossShare,
    readOpenedRing,
} from "../../src/pine/pay";

/** A mask active in each of `windows`, from 0 at the first wave. */
const active = (...windows: number[]) =>
    windows.reduce((mask, window) => markWindow(mask, window), 0);

/** A held event's cache for a player of level 5, ring 2, active in
 *  `windows`. */
const heldCache = (
    windows: number,
    options: Partial<Parameters<typeof composePineCache>[0]> = {},
) =>
    composePineCache({
        end: PineEnd.Held,
        wavesDone: 3,
        level: 5,
        windows,
        isCounted: true,
        bossWindow: Infinity,
        ...options,
    });

describe("the full cache by the player's highest opened ring", () => {
    it("opens rings 1 to 4 at levels 1, 4, 7 and 10", () => {
        expect([1, 3, 4, 6, 7, 9, 10, 12].map(readOpenedRing)).toEqual([
            1, 1, 2, 2, 3, 3, 4, 4,
        ]);
    });

    it("pays 45, 90, 150 and 220 embers over the four rings, from one row", () => {
        expect(pineRings.map(({ embers }) => embers)).toEqual([
            45, 90, 150, 220,
        ]);
        expect([1, 4, 7, 10, 12].map(readFullEmbers)).toEqual([
            45, 90, 150, 220, 220,
        ]);
    });
});

describe("activity (N3-15, K-8)", () => {
    it("pays full at 4 windows, half at 2 or 3, nothing below", () => {
        const share = (windows: number) =>
            readActivityShare({ windows, isCounted: true, bossWindow: 99 });
        expect(share(active(0, 1, 2, 3))).toBe(1);
        expect(share(active(0, 5, 9, 14, 20))).toBe(1);
        expect(share(active(0, 1, 2))).toBe(0.5);
        expect(share(active(4, 6))).toBe(0.5);
        expect(share(active(3))).toBe(0);
        expect(share(0)).toBe(0);
    });

    it("pays nothing to a player not counted at settlement", () => {
        expect(
            readActivityShare({
                windows: active(0, 1, 2, 3),
                isCounted: false,
                bossWindow: 99,
            }),
        ).toBe(0);
    });

    it("pays a late joiner full when first counted before the boss (N3-22)", () => {
        expect(
            readActivityShare({
                windows: active(6, 7, 8, 9),
                isCounted: true,
                bossWindow: 6,
            }),
        ).toBe(1);
        expect(
            readActivityShare({
                windows: active(7, 8, 9, 10),
                isCounted: true,
                bossWindow: 6,
            }),
        ).toBe(0.5);
    });
});

describe("the cache", () => {
    it("pays the full cache of the player's ring on a win", () => {
        const cache = heldCache(active(0, 1, 2, 3));
        expect(cache.share).toBe(CacheShare.Full);
        expect(cache.embers).toBe(90);
    });

    it("pays half for 2 or 3 windows", () => {
        const cache = heldCache(active(0, 1));
        expect(cache.share).toBe(CacheShare.Half);
        expect(cache.embers).toBe(45);
    });

    it("rounds a share half up to a whole ember", () => {
        expect(heldCache(active(0, 1), { level: 1 }).embers).toBe(23);
        expect(
            heldCache(active(0, 1), {
                level: 1,
                end: PineEnd.Lost,
                wavesDone: 1,
            }).embers,
        ).toBe(5);
    });

    it("pays 20% a cleared wave on a loss, 60% at most (N3-13)", () => {
        expect([0, 1, 2, 3].map(readLossShare)).toEqual([0, 0.2, 0.4, 0.6]);
        expect(readLossShare(5)).toBe(0.6);
        const cache = heldCache(active(0, 1, 2, 3), {
            end: PineEnd.Lost,
            wavesDone: 2,
        });
        expect(cache.share).toBe(CacheShare.Loss);
        expect(cache.embers).toBe(36);
    });

    it("settles a restart as a loss, and a call-off pays nothing", () => {
        expect(
            heldCache(active(0, 1, 2, 3), {
                end: PineEnd.Restart,
                wavesDone: 1,
            }).embers,
        ).toBe(18);
        expect(
            heldCache(active(0, 1, 2, 3), { end: PineEnd.CalledOff }).embers,
        ).toBe(0);
    });

    it("names a loss before any cleared wave apart from too little activity", () => {
        const cache = heldCache(active(0, 1, 2, 3), {
            end: PineEnd.Lost,
            wavesDone: 0,
        });
        expect(cache.share).toBe(CacheShare.NoWaves);
        expect(cache.embers).toBe(0);
    });

    it("pays nobody below 2 windows", () => {
        const cache = heldCache(active(0));
        expect(cache.share).toBe(CacheShare.None);
        expect(cache.embers).toBe(0);
    });
});
