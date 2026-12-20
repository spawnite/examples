import { type World } from "@spawnite/engine/core";
import {
    readLanternGroup,
    readLanternLights,
    type LanternLight,
} from "./lanterns";
import { LanternTrait } from "../lantern/lantern";
import { readBellClock, readBellNight } from "./night.plugin";
import type { nightCommands } from "./orders";
import { findSiege, isRunning } from "./siege";
import { findCard, findCircleLantern, NightCardTrait } from "./list";
import { GroupTrait } from "../group/group";

//  Which of the night's orders a phone shows a button for: each one that
//  could do something where the player stands now, as Roblox shows a
//  bound action's button only while it is bound. The lantern each order
//  reads is the one the room's orders pick, the nearest in reach, and the
//  room still judges each order; this only keeps a thumb's buttons to
//  what can act.

/** One of the night's orders, by its command's key. The lantern's window
 *  alone sets a night up, starts it, opens it, takes a helper off the card
 *  and stops a home's wait. */
export type NightOrder = Exclude<
    keyof typeof nightCommands,
    | "start"
    | "putIn"
    | "takeBack"
    | "pickNight"
    | "dismiss"
    | "stopWaiting"
    | "openNight"
>;

/** What `listTouchOrders` reads beside the world. */
export interface TouchOrdersOptions {
    /** The local player's feet. */
    feet: { x: number; z: number };
    /** The local player's id, which an ask to join reads. */
    account: string;
}

/** The orders a touch button shows for: ask to join where `isAskOpen`
 *  says. */
export function listTouchOrders(
    world: World,
    { feet, account }: TouchOrdersOptions,
): NightOrder[] {
    if (!readBellClock(world)) return [];
    const lights = readLanternLights(world);
    const night = readBellNight(world) ?? 0;
    return isAskOpen(world, lights, feet, account, night) ? ["enrol"] : [];
}

/** Whether an ask to join could put `account` on a card where `feet`
 *  stand: inside the circle of another home that has rung its first
 *  bell, whose night is open, not yet rung, and whose card does not hold
 *  the player yet. */
function isAskOpen(
    world: World,
    lights: readonly LanternLight[],
    feet: { x: number; z: number },
    account: string,
    night: number,
) {
    //  The nearest circle whose bell has yet to ring, as the room reads it.
    const lantern = findCircleLantern(
        lights.filter((each) => {
            const siege = findSiege(world, each.entity, night);
            return !siege || !isRunning(siege);
        }),
        feet,
    );
    if (!lantern || readLanternGroup(lantern.entity).includes(account))
        return false;
    const group = lantern.entity.get(LanternTrait)?.group?.get(GroupTrait);
    if (group?.hasRung === false) return false;
    //  Who a member took off stays on the room, which refuses their ask.
    const card = findCard(world, lantern.entity)?.get(NightCardTrait);
    return !!card?.isOpen && !card.helpers.includes(account);
}
