import {
    characterAdventurerScabbard,
    characterAdventurerScabbardDrawn,
    characterAdventurerSword,
    characterAdventurerWoodenScabbard,
    characterAdventurerWoodenScabbardDrawn,
    characterAdventurerWoodenSword,
} from "@spawnite/assets/sprites";

/** How far the player's sword is upgraded, which picks the look it is
 *  drawn in: wood first, silver later. */
export enum SwordTier {
    Wood = "wood",
    Silver = "silver",
}

/** One sword's pictures: the sword in the hand, the scabbard with it in,
 *  and the scabbard while it is drawn, with the plain slashes' shades. */
export interface SwordLook {
    sword: string;
    scabbard: string;
    scabbardDrawn: string;
    /** The slash's shade for each swing in turn while no combo is
     *  counted. */
    slashTints: readonly string[];
}

//  ponytail: every tier's sheet is baked from the same grip tables, so all
//  of them share the silver sheets' frame data, which Swordplay imports;
//  only the image differs. A tier drawn with other grips takes its own data.
/** Each tier's look. */
export const swordLooks: Record<SwordTier, SwordLook> = {
    [SwordTier.Wood]: {
        sword: characterAdventurerWoodenSword,
        scabbard: characterAdventurerWoodenScabbard,
        scabbardDrawn: characterAdventurerWoodenScabbardDrawn,
        //  Every cut one plain white, the combo's unpowered cream.
        slashTints: ["#fff4d6"],
    },
    [SwordTier.Silver]: {
        sword: characterAdventurerSword,
        scabbard: characterAdventurerScabbard,
        scabbardDrawn: characterAdventurerScabbardDrawn,
        //  The cream, a cold steel white and a warm straw, so a string
        //  with no combo behind it still reads as three blows.
        slashTints: ["#fff4d6", "#e6efff", "#ffe2b8"],
    },
};

//  The first sword is wood, and the silver sword is kept for a later
//  upgrade.
/** The tier the player's sword is drawn at. */
export const swordTier: SwordTier = SwordTier.Wood;

/** The look the player's sword is drawn in. */
export const swordLook = swordLooks[swordTier];
