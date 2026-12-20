import {
    addTrait,
    defineBehaviour,
    Entity,
    Interact,
    InteractPrompt,
    RunContext,
    useAuthorityEffect,
    useBehaviour,
    useCharacter,
    useEntity,
    useEvent,
    useTrait,
    useWorld,
    useWorldRead,
    Views,
    type Position,
} from "@spawnite/engine";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { useState } from "react";
import { create } from "zustand";
import { farm } from "./farm.plugin";
import {
    FieldAct,
    launchPickups,
    measureFieldAct,
} from "../kits/diorama-village";
import { nameItemCount, type FarmItem, isFarmItem } from "./items";
import { coinName, farmPickups } from "./Pickups";
import {
    findSale,
    ItemsSoldEvent,
    StallKeeperTrait,
    StallTrait,
    isFarmHeld,
    tradeRules,
} from "./plot";
import { TradeCard } from "./TradeCard";
import { farmPressPromptClass, readFarmPromptHeight } from "./prompt";
import { readPromptImage } from "./countLooks";

export const StallBehaviour = defineBehaviour({
    name: "stall",
    trait: StallTrait,
    plugin: farm().name,
    runsOn: RunContext.Server,
    source: "src/farm/SellingStall.tsx",
    description:
        "A market stall's counter: a press there sells all the presser carries of the dearest item it buys, at the item's price, but the wheat of the mill's first grind until the mill stands.",
});

/** The HUD's count running down as a sale is made: the item and how
 *  many were sold, the page's seconds it began, and how many are still
 *  counted, which a frame writes. */
interface Sale {
    item: string;
    count: number;
    startedAt: number;
}

export const useSale = create<{ sale: Sale | null; left: number }>()(() => ({
    sale: null,
    left: 0,
}));

/** Seconds a sale's count runs down over, the most coins it throws, which
 *  share the sale's coins between them, and the seconds between two. */
export const saleBeats = {
    rundownSeconds: 0.9,
    mostCoins: 12,
    coinSeconds: 0.06,
};

/** What `SellingStall` takes. */
export interface SellingStallProps {
    /** The counter's front edge, where the player stands to sell. */
    position: Position;
}

/** A stall's counter a player sells crops and bread at: its prompt shows
 *  while the player carries any, and a sale throws its coins from the
 *  counter into the character. */
export function SellingStall({ position }: SellingStallProps) {
    return (
        <Entity name="stall counter" position={position}>
            <StallCounter position={position} />
        </Entity>
    );
}

/** Where the goods rest: metres over the counter's foot its top stands,
 *  and west along it toward the keeper's end, clear of the farmer's back
 *  from the camera. */
const counterTop = 1.05;
const goodsWest = 0.9;

/** Seconds from a press to the farmer's hand over the counter. */
const handSeconds = measureFieldAct(FieldAct.HandOver).contactSeconds;

/** A sale whose goods rest on the counter, keyed by its count. */
interface CounterGoods {
    item: FarmItem;
    count: number;
}

function StallCounter({ position }: SellingStallProps) {
    useBehaviour(StallBehaviour, {});
    //  The character's own bag, which the step writes, so the prompt
    //  stands wherever the press is taken, a headless scene included.
    const world = useWorld();
    const character = useCharacter();
    const isBagged = useTrait(character, InventoryTrait) !== undefined;
    //  Read here too, so the prompt shows as the farm opens, once the
    //  last enemy falls and the hoe is taken, to a player who already
    //  carries the harvest.
    const isHeld = useWorldRead(isFarmHeld);
    const sale =
        character && isBagged && !isHeld ? findSale(world, character) : null;
    const [goods, setGoods] = useState<CounterGoods | null>(null);
    const [x, y, z] = position;
    useEvent(
        ItemsSoldEvent,
        ({ record: { item, count, coins, by } }) => {
            if (by !== character || !isFarmItem(item)) return;
            useSale.setState({
                sale: { item, count, startedAt: performance.now() / 1000 },
            });
            //  The goods leave the farmer's held-out hands for the
            //  counter at the contact, rest there a beat, and the keeper's
            //  coins come back over it.
            setGoods((last) => ({ item, count: (last?.count ?? 0) + 1 }));
            launchPickups(farmPickups[coinName], {
                total: coins,
                most: saleBeats.mostCoins,
                from: [x - goodsWest, y + counterTop, z],
                stepSeconds: saleBeats.coinSeconds,
                delaySeconds: tradeRules.coinSeconds,
            });
        },
        { entity: useEntity() },
    );
    return (
        <>
            {sale && (
                <>
                    <Interact
                        prompt={`Sell ${nameItemCount(sale.item, sale.count)}`}
                        radius={1.6}
                    />
                    <InteractPrompt
                        className={farmPressPromptClass}
                        image={readPromptImage(coinName)}
                        promptHeight={readFarmPromptHeight(1.6)}
                    />
                </>
            )}
            {goods && (
                <Views>
                    <TradeCard
                        key={goods.count}
                        item={goods.item}
                        at={[-goodsWest, counterTop + 0.2, 0]}
                        showSeconds={handSeconds}
                        hideSeconds={tradeRules.coinSeconds}
                    />
                </Views>
            )}
        </>
    );
}

/** Makes the character it stands in, such as an `Npc`, the keeper who
 *  hands back the coins for a sale at the nearest stall:
 *  `<Npc name="Marigold"><StallKeeper /></Npc>`. */
export function StallKeeper() {
    const entity = useEntity();
    useAuthorityEffect(
        (authority) => {
            if (!entity.has(StallKeeperTrait))
                addTrait(authority, entity, StallKeeperTrait);
        },
        [entity],
    );
    return null;
}
