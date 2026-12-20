import {
    defineTrait,
    Reach,
    type DeepReadonly,
    type TraitRecord,
} from "@spawnite/engine/core";
import type { PayTier } from "../landmarks/pay";
import type { RolledStack } from "./roll";

/** On the paid player's page alone. The home board can change before the
 *  page sees this event's pay, so the card keeps its own receipt. */
export const PineReceiptTrait = defineTrait(
    "pineReceipt",
    () => ({
        endedAtSeconds: -1,
        embers: 0,
        roll: [] as RolledStack[],
        waiting: [] as RolledStack[],
        rollTier: "" as PayTier | "",
    }),
    { reach: Reach.Owner, types: { endedAtSeconds: "float64" } },
);

export type PineReceipt = DeepReadonly<TraitRecord<typeof PineReceiptTrait>>;
