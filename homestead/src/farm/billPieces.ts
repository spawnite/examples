import { useWallet } from "@spawnite/engine";
import { countStacks, useInventory } from "@spawnite/engine/inventory";
import { useShallow } from "zustand/shallow";
import type { GoalPiece } from "../kits/diorama-village";
import { followGood } from "./bookStore";
import { readPiece } from "./countLooks";
import { isFarmItem, type FarmItem } from "./items";
import { coinName } from "./Pickups";

/** A bill: its coins, and each good with how many, in any order a
 *  recipe or a stage's share lists them. */
export interface Bill {
    coins: number;
    items: Iterable<readonly [string, number]>;
}

/** `bill` as pieces in the book, each held against the need: the coins,
 *  then each good, whose press follows the book's trail to its page. */
export function useBillPieces({ coins: need, items }: Bill): GoalPiece[] {
    const coins = useWallet().coins;
    const goods = [...items].filter(
        (entry): entry is readonly [FarmItem, number] => isFarmItem(entry[0]),
    );
    const held = useInventory(
        useShallow(({ slots }) =>
            goods.map(([item]) => countStacks(slots, item)),
        ),
    );
    return [
        ...(need > 0 ? [readPiece(coinName, coins, need)] : []),
        ...goods.map(([item, count], index) => ({
            ...readPiece(item, held[index], count),
            onPress: () => followGood(item),
        })),
    ];
}
