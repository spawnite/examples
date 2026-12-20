import {
    createQuery,
    defineSave,
    defineTrait,
    readEach,
    Reach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    cacheGuardCount,
    readCacheGuardFalls,
    readCacheWindowStart,
    readNextCacheSeconds,
} from "./cache";

//  A site's record and its chest's rule. A camp's chest stands from its
//  clear to its guards' return, and a fort's and the Heart's from its
//  guardian's fall to its return. Each opens once for each player the
//  fight credited, with no daily lock. The PvP zone's cache is shared:
//  the first opener of its half hour takes it, its draws rolled from the
//  seed its record keeps for that half hour. What each pays is `pay.ts`.

/** A player's opening of the cache, at a Unix second. */
export interface LandmarkOpening {
    player: string;
    atSeconds: number;
}

/** What the cache keeps on the room alone: its id, who took it last, and
 *  the seed of its half hour's draws, so a refused claim or a restart
 *  never rolls them again. */
export interface LandmarkRecord {
    id: string;
    openings: readonly LandmarkOpening[];
    /** The Unix second the half hour `seed` rolls began, -1 for none. */
    windowSeconds: number;
    seed: number;
    /** The Unix second each cache guard fell, by slot, or -1. */
    cacheGuardFalls?: readonly number[];
}

/** The cache's room-only record, on an entity independent of the chest. */
export const LandmarkTrait = defineTrait(
    "landmark",
    (): LandmarkRecord => ({
        id: "",
        openings: [],
        windowSeconds: -1,
        seed: 0,
        cacheGuardFalls: [],
    }),
    {
        reach: Reach.Authority,
        types: { windowSeconds: "float64", seed: "uint32" },
    },
);

const landmarkRecords = createQuery(LandmarkTrait);

/** The saved holder for the cache of `id`, or null. */
export function findLandmarkRecord(world: World, id: string): Entity | null {
    let holder: Entity | null = null;
    readEach(world, landmarkRecords, ([record], entity) => {
        if (record.id === id) holder = entity;
    });
    return holder;
}

/** The cache's record in the world's, so a restart keeps who took it this
 *  half hour and its draws' seed. A fort's chest saved before it stood on
 *  its clear comes back with its record, and the chests system destroys
 *  it (`chest.ts`). The game lists it on `defineGame`'s `worldSaves`,
 *  under `landmarks`. */
export const landmarkSave = defineSave({
    scopes: ["world"],
    each: LandmarkTrait,
    version: 2,
    migrations: {
        //  Version 1 kept each group's roll of ammunition, which a chest no
        //  longer gives.
        2: ({ rolls: _rolls, ...fields }: { rolls: unknown }) => fields,
    },
});

/** Why a site's chest gave nothing. */
export enum ChestRefusal {
    /** The bag has no room for what it gives. */
    BagFull = "bag-full",
    /** Another player took the cache this half hour. */
    CacheTaken = "cache-taken",
    /** The cache's pack still has a guard to defeat. */
    CacheGuarded = "cache-guarded",
    /** The fight at a camp's chest credited the player nothing. */
    NoCredit = "no-credit",
    /** The player took a share of this clear's camp chest already. */
    OpenedThisClear = "opened-this-clear",
}

/** The cache rule's answer: a refusal with the half hour it stands again,
 *  or the record after the take. */
export type CacheJudgement =
    | { refusal: ChestRefusal.CacheTaken; opensAtSeconds: number }
    | { refusal: ChestRefusal.CacheGuarded }
    | { record: LandmarkRecord };

/** Judges one opening of the PvP zone's cache: the first opener of a half
 *  hour takes it whole, and the record keeps that opener alone. */
export function judgeCacheOpening(
    record: LandmarkRecord,
    opening: { player: string; nowSeconds: number },
): CacheJudgement {
    const start = readCacheWindowStart(opening.nowSeconds);
    if (record.openings.some((each) => each.atSeconds >= start))
        return {
            refusal: ChestRefusal.CacheTaken,
            opensAtSeconds: readNextCacheSeconds(opening.nowSeconds),
        };
    if (
        readCacheGuardFalls(record.cacheGuardFalls, opening.nowSeconds).filter(
            (fall) => fall >= 0,
        ).length < cacheGuardCount
    )
        return { refusal: ChestRefusal.CacheGuarded };
    return {
        record: {
            ...record,
            openings: [
                { player: opening.player, atSeconds: opening.nowSeconds },
            ],
        },
    };
}

/** What a camp's or a fort's chest keeps for its rule: who the fight
 *  credited, and who opened it this clear. */
export interface CampChestRecord {
    credited: readonly string[];
    opened: readonly string[];
}

/** The camp chest rule's answer: a refusal, or who opened it after the
 *  take. */
export type CampChestJudgement =
    | { refusal: ChestRefusal.NoCredit | ChestRefusal.OpenedThisClear }
    | { opened: string[] };

/** Judges one opening of a camp's or a fort's chest by `player`: once for
 *  each player the fight credited, with no daily lock. */
export function judgeCampChestOpening(
    record: CampChestRecord,
    player: string,
): CampChestJudgement {
    if (!record.credited.includes(player))
        return { refusal: ChestRefusal.NoCredit };
    if (record.opened.includes(player))
        return { refusal: ChestRefusal.OpenedThisClear };
    return { opened: [...record.opened, player] };
}
