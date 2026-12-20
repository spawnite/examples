import {
    createQuery,
    defineEvent,
    defineTrait,
    emitEvent,
    findCharacter,
    findEntity,
    findTimeOfDay,
    findWalletHolder,
    measureLength,
    readCoins,
    setTrait,
    spendCoins,
    TransformTrait,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import { FieldAct } from "../kits/diorama-village";
import { settleKeptMaps } from "./keptRun";
import { isCraftStreetBuilt } from "./craftStreet";
import { jobHours } from "./days";
import { isActing, playFieldAct, refusePress } from "./plot";
import {
    findNextStep,
    listStepGoods,
    readUpgradeStep,
    Shop,
    Upgrade,
    upgradeRules,
    UpgradesTrait,
} from "./upgrades";

//  The craft street's shops: a counter at each shop's door where the
//  player buys the next step of what the shop sells, while its keeper
//  keeps the job villagers' hours, as Stardew Valley's Pierre keeps his.

/** On a shop's counter on the craft street: which. */
export const ShopTrait = defineTrait("shop", { shop: Shop.Cooper });

const shops = createQuery(ShopTrait);

/** A step of an upgrade bought, on the shop that sold it. */
export const UpgradeBoughtEvent = defineEvent(
    "upgradeBought",
    () => ({
        upgrade: Upgrade.Larder as Upgrade,
        step: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** Why a purchase was turned away. */
export enum PurchaseRefusal {
    NoCharacter = "no-character",
    StreetShut = "street-shut",
    ShopShut = "shop-shut",
    TooFar = "too-far",
    /** The card showed a step since bought, by an earlier press of it. */
    StaleOffer = "stale-offer",
    BoughtOut = "bought-out",
    ShortCoins = "short-coins",
    /** The bag holds less of a good the step takes than it asks. */
    ShortGoods = "short-goods",
}

/** Metres from a shop's counter a buyer stands within to buy. */
export const shopReach = 2.6;

/** Whether the shops keep their hours now: their keepers' working hours,
 *  6:30 to 21:00 with an hour at noon. */
export function isShopOpen(world: World) {
    const hour = findTimeOfDay(world) ?? 0;
    return (
        (hour >= jobHours.start && hour < jobHours.noon) ||
        (hour >= jobHours.afterNoon && hour < jobHours.end)
    );
}

/** The hour the shops open next, from `hour`. */
export const readShopOpening = (hour: number) =>
    hour >= jobHours.noon && hour < jobHours.afterNoon
        ? jobHours.afterNoon
        : jobHours.start;

/** `shop`'s counter on `world`, or undefined where no shop stands. */
export const findShop = (world: World, shop: Shop) =>
    findEntity(world, shops, (entity) => entity.get(ShopTrait)?.shop === shop);

/** What `buyUpgrade` takes: who buys, what, and the steps of it bought
 *  when the buyer's card showed its offer. */
export interface BuyUpgradeOptions {
    buyer: Entity;
    upgrade: Upgrade;
    /** Steps of `upgrade` bought as the card showed it, so a second press
     *  before the first lands buys nothing rather than the dearer next
     *  step the card never showed. */
    bought: number;
}

/** Buys the next step of `upgrade` for `buyer` at its shop's counter:
 *  the street open, the shop in its hours, the buyer within reach of it,
 *  the step the card showed still the next, and the buyer's wallet and
 *  bag covering its price in coins and goods. Returns the refusal, or null once bought. A short wallet shakes
 *  the counter's prompt and pulses the coins, as every short press does. */
export function buyUpgrade(
    step: AuthoritativeStep,
    { buyer, upgrade, bought }: BuyUpgradeOptions,
): PurchaseRefusal | null {
    const counter = findShop(step.world, upgradeRules[upgrade].shop);
    if (!counter || !isCraftStreetBuilt(step.world))
        return PurchaseRefusal.StreetShut;
    if (!isShopOpen(step.world)) return PurchaseRefusal.ShopShut;
    const at = buyer.get(TransformTrait)?.position;
    const shopAt = counter.get(TransformTrait)?.position;
    if (
        !at ||
        !shopAt ||
        measureLength(at.x - shopAt.x, at.z - shopAt.z) > shopReach
    )
        return PurchaseRefusal.TooFar;
    if (readUpgradeStep(step.world, upgrade) !== bought)
        return PurchaseRefusal.StaleOffer;
    const next = findNextStep(step.world, upgrade);
    if (!next) return PurchaseRefusal.BoughtOut;
    const goods = listStepGoods(next);
    //  Read before the coins are spent, so a short bag leaves both whole.
    if (goods.some(({ item, count }) => countItem(buyer, item) < count)) {
        refusePress(step, counter, buyer, 0);
        return PurchaseRefusal.ShortGoods;
    }
    if (!spendCoins(step, findWalletHolder(step.world, buyer), next.coins)) {
        refusePress(step, counter, buyer, next.coins);
        return PurchaseRefusal.ShortCoins;
    }
    for (const { item, count } of goods)
        removeItem(step, buyer, { item, count });
    //  Every map the player left runs to now under the rates it had, so
    //  what the player buys speeds no work done before it.
    settleKeptMaps(step);
    setTrait(step, step.world, UpgradesTrait, {
        steps: {
            ...step.world.get(UpgradesTrait)?.steps,
            [upgrade]: bought + 1,
        },
    });
    //  A click buys at once; the hand-over plays where the body is free.
    if (!isActing(step.world, buyer))
        playFieldAct(step, buyer, counter, FieldAct.HandOver);
    emitEvent(
        step,
        UpgradeBoughtEvent,
        { upgrade, step: bought + 1, by: buyer },
        { entity: counter },
    );
    return null;
}

/** Whether `player`'s wallet and bag cover the next step of `upgrade`,
 *  which a card reads to light its price. */
export function canAfford(world: World, player: Entity, upgrade: Upgrade) {
    const next = findNextStep(world, upgrade);
    const character = findCharacter(world, player);
    return (
        !!next &&
        !!character &&
        readCoins(findWalletHolder(world, character)) >= next.coins &&
        listStepGoods(next).every(
            ({ item, count }) => countItem(character, item) >= count,
        )
    );
}
