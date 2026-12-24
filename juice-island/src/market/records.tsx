import { Entity } from "@spawnite/engine";
import {
    createQuery,
    defineSave,
    defineTrait,
    findEntity,
    readField,
    readTrait,
    setTrait,
} from "@spawnite/engine/core";
import { juicerySaves } from "../juice/stations";
import { JuiceryTrait } from "../juice/upgrades";
import {
    isBuilt,
    marketFactor,
    MarketSite,
    MarketTrait,
    isConstructionValid,
    type Market,
} from "./market";
import { readTreeCapacity, trees } from "./goods";
import { readDisplayCapacity, readUpgrade, Upgrade } from "./hut";

interface OldJuicery {
    level: number;
}

/** What the island bought before the market, kept for a later version to
 * read, and the credit its level is still owed. */
const LevelCreditTrait = defineTrait(
    "islandLevelCredit",
    { ...JuiceryTrait.schema, bonus: 0 },
    {
        types: {
            level: "uint8",
            goalCount: "uint32",
            rampHarvests: "uint8",
            bonus: "uint8",
        },
    },
);
export const marketQuery = createQuery(MarketTrait);

export function MarketRecords() {
    return (
        <>
            <Entity key="treasury" traits={[MarketTrait()]} />
            <Entity key="juicery" traits={[LevelCreditTrait()]} />
        </>
    );
}

function isPlayable(market: Market) {
    if (!isConstructionValid(market)) return false;
    if (
        !isBuilt(market, MarketSite.Freezer) &&
        (market.freezerFruit ||
            market.frozenPops ||
            market.shelfPops ||
            market.popSales)
    )
        return false;
    for (const upgrade of Object.values(Upgrade)) {
        const track = readUpgrade(market, upgrade);
        if (
            track.current === undefined ||
            (track.paid && track.paid >= track.price)
        )
            return false;
    }
    // A full crew can leave more stock than one returning player can grow.
    const capacity = 4 * marketFactor(4);
    const full = { ...market, capacity };
    const tree = readTreeCapacity(full);
    const display = readDisplayCapacity(full);
    const picker = isBuilt(market, MarketSite.Picker);
    for (const { site, fruit, tray } of trees) {
        const planted = isBuilt(market, site);
        if (market[tray] > (picker && planted ? capacity : 0)) return false;
        if (market[fruit] > (planted ? tree : 0)) return false;
    }
    if (!market.orangeTrees && (market.shelfOranges || market.orangeSales))
        return false;
    return (
        market.slots === (isBuilt(market, MarketSite.Basket) ? 5 : 3) &&
        market.shelfOranges <= display &&
        market.shelfFruit <= display &&
        market.shelfBottles <= display &&
        market.shelfPops <= display &&
        market.frozenPops <= capacity &&
        market.freezerFruit <= capacity &&
        market.hopper <= capacity &&
        market.spout <= capacity
    );
}

// Keep the two places a version 50 island wrote. A new market starts
// with the old balance. The crew can still pick up the opening pile.
export const marketSaves = {
    treasury: defineSave({
        scopes: ["world"],
        each: MarketTrait,
        version: 2,
        migrations: {
            2: ({ coins }: Pick<Market, "coins">) => ({
                coins: Number.isSafeInteger(coins) && coins >= 0 ? coins : 0,
            }),
        },
        onEntityRestore({ writer, entity }) {
            const market = readTrait(entity, MarketTrait);
            if (market && !isPlayable(market)) {
                console.warn(
                    "Juice Island could not read the saved market. Starting a fresh island.",
                );
                setTrait(writer, entity, MarketTrait, MarketTrait.schema);
            }
        },
        // A new room has its own clock, visitors, queue and sales window.
        exclude: [
            "players",
            "capacity",
            "fruitBuyers",
            "juiceBuyers",
            "popBuyers",
            "orangeBuyers",
            "popAtSeconds",
            "rate",
            "lastMinute",
            "packingAtSeconds",
            "packingRemainingSeconds",
            "bottleAtSeconds",
        ],
    }),
    juicery: defineSave({
        scopes: ["world"],
        each: LevelCreditTrait,
        version: 9,
        migrations: {
            ...juicerySaves.migrations,
            9: (saved: OldJuicery) => ({
                ...saved,
                bonus:
                    Number.isInteger(saved.level) &&
                    saved.level >= 1 &&
                    saved.level <= 6
                        ? (saved.level - 1) * 30
                        : 0,
            }),
        },
        // All records have loaded by this hook. Consume the credit before
        // even a checkpoint that precedes the first tick.
        onEntityRestore({ writer, world, entity }) {
            const bonus = readField(entity, LevelCreditTrait, "bonus");
            if (!bonus) return;
            const ledger = findEntity(world, marketQuery);
            if (!ledger) return;
            const coins = readField(ledger, MarketTrait, "coins") ?? 0;
            setTrait(writer, ledger, MarketTrait, { coins: coins + bonus });
            setTrait(writer, entity, LevelCreditTrait, { bonus: 0 });
        },
    }),
};
