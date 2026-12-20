import { create } from "zustand";

//  The first hour's step made at a crafting table, such as "Make charcoal
//  rounds", which the table's prompt names as the lantern's did. The
//  tracker writes it as its card's step changes, so the table's prompt
//  reads it without importing the card, which reaches the whole game.

/** The step's words, or null while the card leads with none made at a
 *  table. */
export const useTableHint = create<{ hint: string | null }>(() => ({
    hint: null,
}));
