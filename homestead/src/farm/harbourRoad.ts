import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findEntity,
    findWalletHolder,
    InteractedEvent,
    Not,
    readEvents,
    readGameSecondsAfter,
    setTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addFarmCoins } from "./areaCoins";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import { FieldAct } from "../kits/diorama-village";
import { CartTrait } from "./cart";
import { GuideTrait, villageCheer } from "./guide";
import { FarmItem } from "./items";
import { isVillageJobHeld, VillagerJob } from "./jobs";
import { FarmMap, FarmMapTrait, isMapOpen, LeftMapTrait } from "./maps";
import { readBonusOrderCoins, specialRequestBonus } from "./orders";
import { isActing, ItemsSoldEvent, playFieldAct } from "./plot";

//  Stardew Valley's boat repair and Hay Day's dock repair open the next
//  area on goods the player gathers; Factorio and Anno 1800 gate a new
//  region on a supply line that has proved itself. The road to the
//  harbour takes both: the village runs itself, its bakery staffed and
//  its cart run once on its own, and the player fills one large order
//  from it.

/** The harbour merchant's large order, which opens the road: ten bread
 *  puddings, two of Elsie's batches, each from a loaf Tobin's cart
 *  brought, so the order proves the whole line; larger than any harbour
 *  request. It pays the stall's price and the special request's share
 *  over it, as
 *  `harbourOrderBonus` says. */
export const harbourOrder = {
    item: FarmItem.BreadPudding,
    count: 10,
} as const;

/** The share over the stall's price the order pays: a special
 *  request's, half again, kept apart so it tunes on its own. */
export const harbourOrderBonus = specialRequestBonus;

/** The coins the order pays: 480 at the stall and half again, 720. */
export const harbourOrderCoins = readBonusOrderCoins(
    { [harbourOrder.item]: harbourOrder.count },
    harbourOrderBonus,
);

/** Whether the village bakery has its baker: Elsie at work where the
 *  village stands, and its kept land's word for her job elsewhere. */
export const isBakeryStaffed = (world: World) =>
    isVillageJobHeld(world, VillagerJob.Bakery);

/** Whether Tobin's cart has unloaded into the larder: an unload is the
 *  only thing that counts a delivery, and a trip leaves only while he
 *  holds the job, so each one ran with no press of the player's. */
export const isFirstCartRunComplete = (world: World) =>
    (world.get(CartTrait)?.delivered ?? 0) > 0;

/** Whether the merchant offers the order: the road still shut, the
 *  bakery staffed and the cart run. */
export const isHarbourOrderOffered = (world: World) =>
    !isMapOpen(world, FarmMap.Harbour) &&
    isBakeryStaffed(world) &&
    isFirstCartRunComplete(world);

/** The order's goods `character`'s bag still lacks. */
export const readHarbourOrderShort = (character: Entity) =>
    Math.max(0, harbourOrder.count - countItem(character, harbourOrder.item));

/** On the merchant's press point by the gate, while the order is
 *  offered. */
export const HarbourOrderTrait = defineTrait("harbourOrder", {});

const orderPoints = createQuery(HarbourOrderTrait, Not(LeftMapTrait));

/** The merchant's press point on the map whose scene stands, while the
 *  order is offered. */
export const findHarbourOrderPoint = (world: World) =>
    findEntity(world, orderPoints);

/** A press on the order turned away: who pressed, and how many of its
 *  goods their bag lacked. */
export const HarbourOrderRefusedEvent = defineEvent(
    "harbourOrderRefused",
    () => ({ by: null as Entity | null, short: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

/** Opens the road to the harbour and starts its cheer on the village,
 *  which no crowd waits on. */
function openHarbour(step: AuthoritativeStep) {
    const at = step.world.get(FarmMapTrait);
    if (!at || at.opened.includes(FarmMap.Harbour)) return;
    setTrait(step, step.world, FarmMapTrait, {
        opened: [...at.opened, FarmMap.Harbour],
    });
    const startsAt = readGameSecondsAfter(step, villageCheer.leadSeconds);
    setTrait(step, step.world, GuideTrait, {
        cheerTo: FarmMap.Harbour,
        cheerStartsAtSeconds: startsAt,
        gatheredAtSeconds: startsAt,
    });
}

/** Answers each press on the merchant's order: a bag holding the whole
 *  order hands it over, is paid and opens the road; a bag short of it
 *  is turned away with how many it lacks. */
export function takeHarbourOrder(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (
            !entity?.has(HarbourOrderTrait) ||
            !presser ||
            isActing(step.world, presser) ||
            !isHarbourOrderOffered(step.world)
        )
            continue;
        const short = readHarbourOrderShort(presser);
        if (short > 0) {
            emitEvent(
                step,
                HarbourOrderRefusedEvent,
                { by: presser, short },
                { entity },
            );
            continue;
        }
        const count = removeItem(step, presser, {
            item: harbourOrder.item,
            count: harbourOrder.count,
        });
        addFarmCoins(
            step,
            findWalletHolder(step.world, presser),
            harbourOrderCoins,
            FarmMap.Village,
        );
        playFieldAct(step, presser, entity, FieldAct.HandOver);
        emitEvent(
            step,
            ItemsSoldEvent,
            {
                item: harbourOrder.item,
                count,
                coins: harbourOrderCoins,
                by: presser,
            },
            { entity },
        );
        openHarbour(step);
    }
}
