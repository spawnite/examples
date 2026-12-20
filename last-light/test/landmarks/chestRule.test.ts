// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    ChestRefusal,
    judgeCacheOpening,
    judgeCampChestOpening,
    type LandmarkRecord,
} from "../../src/landmarks/record";
import { cacheWindowSeconds } from "../../src/landmarks/cache";

//  A camp's and a fort's chest opens once for each player its fight
//  credited, with no daily lock. The PvP zone's cache is shared: the first
//  opener of its half hour takes it whole. What each pays is the pay
//  table's (`pay.test.ts`).

const now = 1_800_000_000;

describe("judgeCacheOpening", () => {
    const window = Math.floor(now / cacheWindowSeconds) * cacheWindowSeconds;
    const cache: LandmarkRecord = {
        id: "pvp-cache",
        openings: [],
        windowSeconds: -1,
        seed: 0,
        cacheGuardFalls: [window, window, window, window, window],
    };

    it("gives the first opener of its half hour the whole cache, and keeps that opener alone", () => {
        const judged = judgeCacheOpening(cache, {
            player: "ada",
            nowSeconds: now,
        });
        expect(judged).toEqual({
            record: {
                ...cache,
                openings: [{ player: "ada", atSeconds: now }],
            },
        });
    });

    it("refuses every later opener of the same half hour until the next", () => {
        const taken: LandmarkRecord = {
            ...cache,
            openings: [{ player: "ada", atSeconds: window + 5 }],
        };
        expect(
            judgeCacheOpening(taken, { player: "bo", nowSeconds: window + 60 }),
        ).toEqual({
            refusal: ChestRefusal.CacheTaken,
            opensAtSeconds: window + cacheWindowSeconds,
        });
        //  Its taker too.
        expect(
            judgeCacheOpening(taken, {
                player: "ada",
                nowSeconds: window + 60,
            }),
        ).toMatchObject({ refusal: ChestRefusal.CacheTaken });
        //  The next half hour arms another pack.
        expect(
            judgeCacheOpening(taken, {
                player: "bo",
                nowSeconds: window + cacheWindowSeconds,
            }),
        ).toEqual({ refusal: ChestRefusal.CacheGuarded });
    });
});

describe("a camp's or a fort's chest", () => {
    it("opens once for each credited player this clear, with no daily lock", () => {
        const chest = { credited: ["ada", "bo"], opened: ["ada"] };
        expect(judgeCampChestOpening(chest, "bo")).toEqual({
            opened: ["ada", "bo"],
        });
        expect(judgeCampChestOpening(chest, "ada")).toEqual({
            refusal: ChestRefusal.OpenedThisClear,
        });
        //  The rule never writes the chest it was given.
        expect(chest.opened).toEqual(["ada"]);
    });

    it("refuses a player with no credit from the fight", () => {
        expect(
            judgeCampChestOpening({ credited: ["ada"], opened: [] }, "cy"),
        ).toEqual({ refusal: ChestRefusal.NoCredit });
    });
});
