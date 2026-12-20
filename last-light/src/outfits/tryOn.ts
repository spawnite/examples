import { defineTrait } from "@spawnite/engine/core";

//  A creator's try-on of an outfit, for a play check on a page where
//  nothing can be bought: the room marks the outfit on the creator's
//  character, every page draws it there, and no ownership is written. Only the creator's own testing
//  command sets it, so a player's page never reaches it.

/** What a try-on puts on: an outfit, or the keeper's own coat, which
 *  takes the try-on off. */
export enum TryOnOutfit {
    Own = "own",
    PineWarden = "pineWarden",
    Trapper = "trapper",
}

/** The outfit a character tries on, in place of the one its player
 *  wears, for the character's life. */
export const TriedOnOutfitTrait = defineTrait("triedOnOutfit", () => ({
    outfit: TryOnOutfit.Own as TryOnOutfit,
}));

/** Why the room refuses a try-on. */
export enum TryOnRefusal {
    NoCharacter = "no-character",
}
