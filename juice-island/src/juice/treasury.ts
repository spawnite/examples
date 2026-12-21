import {
    emitEvent,
    findEntity,
    readField,
    readUnixSeconds,
    setTrait,
    type Authority,
    type World,
} from "@spawnite/engine/core";
import {
    CargoRefusal,
    type CargoItem,
    type CargoTransferCheckContext,
} from "@spawnite/engine/carrying";
import { isGoldenAt } from "./golden";
import { IslandFeature } from "../land/levels";
import {
    goldenMultiplier,
    TreasuryTrait,
    type TreasuryReceipt,
    TreasuryReceiptEvent,
    OpeningStep,
    openingStepReward,
    openingStepFields,
    OpeningStepPaidEvent,
    treasuryQuery,
    findJuicery,
    readJuicery,
} from "./stations";
import { fruits } from "./recipes";
import { JuiceryTrait, type Juicery, isFeatureOpen } from "./upgrades";
import { readFruitKind } from "./hoppers";
import { FruitStandTrait } from "./stationUsers";

/** Pays the island `openingStepReward` into its treasury the first time
 *  it takes `opening`, and says so. */
export function payOpeningStep(
    writer: Authority,
    world: World,
    opening: OpeningStep,
) {
    const juicery = findJuicery(world);
    const held = readTreasury(world);
    const field = openingStepFields[opening];
    if (!juicery || !held || readField(juicery, JuiceryTrait, field) !== false)
        return;
    const paid: Partial<Juicery> = {};
    paid[field] = true;
    setTrait(writer, juicery, JuiceryTrait, paid);
    setTrait(writer, held.treasury, TreasuryTrait, {
        coins: held.coins + openingStepReward,
    });
    emitEvent(writer, OpeningStepPaidEvent, {
        opening,
        coins: openingStepReward,
    });
}

export function findTreasury(world: World) {
    return findEntity(world, treasuryQuery);
}

/** The coins in the island's treasury, or null before the room sends it. */
export function readCoins(world: World): number | null {
    const treasury = findTreasury(world);
    return (treasury && readField(treasury, TreasuryTrait, "coins")) ?? null;
}

/** The treasury and its coins, or null on an island with none. */
export function readTreasury(world: World) {
    const treasury = findTreasury(world);
    const coins = treasury && readField(treasury, TreasuryTrait, "coins");
    return treasury && coins !== undefined ? { treasury, coins } : null;
}

interface SaleItemOptions {
    cargo: string;
    price: number;
}

/** Keep a unit price only while every item sold for that price. */
export function addSaleItem(
    receipt: TreasuryReceipt,
    { cargo, price }: SaleItemOptions,
) {
    if (receipt.count === 0) {
        receipt.cargo = cargo;
        receipt.unit = price;
    }
    if (receipt.cargo !== cargo) receipt.cargo = "";
    if (!receipt.cargo || receipt.unit !== price) receipt.unit = 0;
    receipt.coins += price;
    receipt.count++;
}

interface CreditOptions {
    held: NonNullable<ReturnType<typeof readTreasury>>;
    receipt: TreasuryReceipt;
}

/** The same payment changes the balance and reaches every page, even
 *  when a purchase lands in the same update. */
export function creditTreasury(
    writer: Authority,
    { held, receipt }: CreditOptions,
) {
    setTrait(writer, held.treasury, TreasuryTrait, {
        coins: held.coins + receipt.coins,
    });
    if (receipt.coins > 0) emitEvent(writer, TreasuryReceiptEvent, receipt);
}

/** Whether the fruit stand buys fruit now: while the island's level
 *  keeps it open. */
export function isFruitStandOpen(world: World) {
    return isFeatureOpen(readJuicery(world), IslandFeature.FruitStand);
}

/** The fruit stand buys raw fruit, and leaves any other good where it
 *  is. */
export function checkAtFruitStand({ to, item }: CargoTransferCheckContext) {
    if (!to?.has(FruitStandTrait) || readFruitKind(item.cargo)) return null;
    return { refusal: CargoRefusal.Refused, detail: "The stand buys fruit." };
}

/** What the fruit stand pays for `item`: its fruit's stand price, ten
 *  times for a golden one; undefined for a good that is no fruit. */
export function calculateStandPrice(world: World, item: CargoItem) {
    const fruit = readFruitKind(item.cargo);
    if (!fruit) return undefined;
    const price = fruits[fruit].standPrice;
    return isGoldenAt(item, readUnixSeconds(world))
        ? price * goldenMultiplier
        : price;
}
