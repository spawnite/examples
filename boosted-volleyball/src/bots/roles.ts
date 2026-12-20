import { defineTrait, Reach } from "@spawnite/engine/core";

//  A bot's place on the court and the skill it was given.

/** A half's sign along x: -1 for -x, 1 for +x. */
export function readHalfSign(value: number): -1 | 1 {
    return value < 0 ? -1 : 1;
}

/** A bot's place on its side. */
export enum BotRole {
    /** The person's teammate: it sets, and covers the back. */
    Partner = "partner",
    /** The returning pair's front bot, near the net. */
    Front = "front",
    /** The returning pair's back bot, deep. */
    Back = "back",
}

/** On a bot player: its role, its half and its skill. */
export const BotTrait = defineTrait(
    "courtBot",
    {
        role: BotRole.Front,
        /** Its half: below 0 for the -x half, above for +x. */
        sign: -1,
        /** Its skill from 0 to 1, or below 0 to follow its role's tuning
         *  slider, `botSkill` or `botPartnerSkill`. */
        skill: -1,
    },
    { reach: Reach.Authority },
);
