import {
    createQuery,
    readLocalPlayer,
    readPlayerId,
    readUnixSeconds,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findGroupHome, LanternTrait } from "../lantern/lantern";
import { findPlayerGroup } from "../group/group";
import {
    BellWaitTrait,
    findBellWait,
    isWaitOffered,
    type BellWaitStatus,
} from "./bellWait";
import { NightDifficulty } from "./difficulty";
import { isPineHoldingBells } from "./pineHold";
import { isBellHeld, isRunning, SiegeTrait } from "./siege";

//  A home's night as its pages read it before a start: the one fought at a
//  lantern, the ended one that still settles, the wait for a place, and the
//  bell's rest. Every line is provisional.

const siegeRecords = createQuery(SiegeTrait);

/** The night being fought at `lantern`, on its own dusk or the world's
 *  clock, or undefined. */
export function findRunningSiege(world: World, lantern: Entity) {
    return world
        .query(siegeRecords)
        .find(
            (siege) =>
                siege.get(SiegeTrait)?.lantern === lantern && isRunning(siege),
        );
}

/** Whether a night of `lantern` ended and still settles or draws its column
 *  back, which a start waits for. */
export function isNightSettling(world: World, lantern: Entity) {
    const nowSeconds = readUnixSeconds(world);
    return world.query(siegeRecords).some((siege) => {
        const record = siege.get(SiegeTrait);
        return (
            record?.lantern === lantern &&
            !isRunning(siege) &&
            (!record.isSettled || isBellHeld(record, nowSeconds))
        );
    });
}

/** The local player's group's home lantern, or null for a page with
 *  none. */
export function findLocalHome(world: World): Entity | null {
    const player = readLocalPlayer(world);
    const group = player && findPlayerGroup(world, readPlayerId(player));
    return (group && findGroupHome(world, group)) ?? null;
}

/** Whether `lantern` is a home lantern of another group than the local
 *  player's, such as the one whose night they help. */
export function isOtherHome(world: World, lantern: Entity | null): boolean {
    return !!lantern?.get(LanternTrait) && lantern !== findLocalHome(world);
}

/** Each difficulty's name. */
export const difficultyNames: Readonly<Record<NightDifficulty, string>> = {
    [NightDifficulty.Standard]: "Standard",
    [NightDifficulty.Hard]: "Hard",
    [NightDifficulty.Extreme]: "Extreme",
};

/** The home's wait for a place in the room, as its members see it, or null:
 *  the homes before it, the seconds left on a place held for it, 0 for
 *  none, whether an offer lapsed, and whether the Pine's fight holds it. */
export function readBellWait(
    world: World,
    lantern: Entity,
    billWait: BellWaitStatus | null = null,
) {
    const wait = findBellWait(world, lantern)?.get(BellWaitTrait) ?? billWait;
    if (!wait) return null;
    const nowSeconds = readUnixSeconds(world);
    return {
        ahead: wait.ahead,
        offeredSeconds: isWaitOffered(wait, nowSeconds)
            ? Math.max(Math.ceil(wait.offeredUntilSeconds - nowSeconds), 1)
            : 0,
        isMissed: wait.isMissed,
        isPineHeld: isPineHoldingBells(world),
    };
}
