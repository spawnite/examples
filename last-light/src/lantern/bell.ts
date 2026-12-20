import { countItem } from "@spawnite/engine/inventory";
import type { Entity } from "@spawnite/engine/core";
import { GroupTrait, type GroupRecord } from "../group/group";
import { BenchItem } from "./bench";
import { type LanternRecord } from "./lantern";

//  The bell. It hangs on the group's home alone, so a group calls one
//  siege at a time. A member rings it with the night's own ring, B, at any
//  hour, and every ring brings its own dusk: the night's ring in
//  `src/night/orders.ts` judges the light, the rest and the day's holds,
//  calls a rise or a replay at the difficulty chosen, and the night's
//  siege starts from it. This file says whose bell it is and the first
//  night's gate: a group's first bell waits for the first hour's bandages.

/** Whether the player of `playerId` may ring `record`'s bell: at a home
 *  alone, any member of its group, or anyone at a lantern no player
 *  planted, such as the night's fixture. */
export function mayRingBell(
    record: Pick<LanternRecord, "planter" | "group">,
    playerId: string,
): boolean {
    if (record.planter === "") return true;
    return record.group?.get(GroupTrait)?.members.includes(playerId) ?? false;
}

/** Bandages a group's first bell waits for in the ringer's bag, the first
 *  hour's third step, since nothing else heals a player in the night's
 *  column. */
export const firstBellBandages = 2;

/** Whether `group`'s bell waits for `ringer`'s bandages: at level 1
 *  before the group's bell ever called a night, while the ringer's bag
 *  holds fewer than `firstBellBandages`. After a group has rung once, held
 *  or lost, no step locks the bell. */
export function isBellGated(
    group: Pick<GroupRecord, "level" | "hasRung">,
    ringer: Entity,
): boolean {
    return (
        group.level === 1 &&
        !group.hasRung &&
        countItem(ringer, BenchItem.Bandage) < firstBellBandages
    );
}
