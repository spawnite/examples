import type { RankTier } from "../../lobby/rankDisplay";

//  Where each rank's emblem file is: the sun rising over the sea a step
//  each tier, Unranked's night, the clouded sun of a rank that cannot
//  show, and the storm of a Ranked queue that is offline. The pictures
//  are public/assets/rank/, each with its catalog row.

/** A mark of the Rank page's own, which no player's badge takes. */
export enum RankMark {
    Offline = "offline",
}

/** What an emblem pictures: a tier, or one of the page's marks. */
export type EmblemName = RankTier | RankMark;

/** Which drawing of an emblem to serve: the full picture, or the small
 *  one drawn with fewer details to read at a line's height. */
export enum EmblemSize {
    Small = "small",
    Large = "large",
}

/** The emblem's file, which the game serves. */
export function readEmblemPath(
    tier: EmblemName,
    size: EmblemSize = EmblemSize.Large,
): string {
    return size === EmblemSize.Small
        ? `assets/rank/${tier}-small.webp`
        : `assets/rank/${tier}.webp`;
}
