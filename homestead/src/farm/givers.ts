import {
    CharacterPreset,
    defineCharacterSheet,
    type CharacterSheet,
} from "../kits/diorama-village/characters";
import type { AppearanceProps } from "../kits/diorama-village";
import { HarbourGiver, RequestGiver } from "./requests";

/** Each villager who pins a request, in the look the farm draws them in:
 *  the farm's stall keeper, miller and baker, and the harbour's stall
 *  keeper, innkeeper in an apron and harbourmaster in a guard's coat. */
export const giverLooks = {
    [RequestGiver.Marigold]: { kind: CharacterPreset.Villager, seed: 23 },
    [RequestGiver.Bram]: { kind: CharacterPreset.Miller, seed: 12 },
    [RequestGiver.Wren]: { kind: CharacterPreset.Baker, seed: 21 },
    [HarbourGiver.Perrin]: { kind: CharacterPreset.Villager, seed: 45 },
    [HarbourGiver.Odell]: { kind: CharacterPreset.Baker, seed: 47 },
    [HarbourGiver.Merrow]: { kind: CharacterPreset.Guard, seed: 53 },
} as const satisfies Record<RequestGiver | HarbourGiver, AppearanceProps>;

//  Each defined at its first card, so a giver no card shows yet loads no
//  sheet with the page: a sheet's file loads as it is declared.
const giverSheets = new Map<string, CharacterSheet>();

/** The sheet a request's `giver` is drawn from, whose face its card
 *  carries. Throws for a giver the farm draws no look for. */
export function requireGiverSheet(giver: string) {
    const found = giverSheets.get(giver);
    if (found) return found;
    const look = Object.entries(giverLooks).find(
        ([name]) => name === giver,
    )?.[1];
    if (!look)
        throw new Error(
            `No look for the request giver "${giver}": add one to giverLooks in src/farm/givers.ts.`,
        );
    const sheet = defineCharacterSheet({ preset: look.kind, seed: look.seed });
    giverSheets.set(giver, sheet);
    return sheet;
}
