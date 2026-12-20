/** Milliseconds from the verdict with the default Rules. The room
 *  owns the pauses up to the board. The page plays the rest from when
 *  that board opens, or from a late rating when the report takes longer. */
export const endTiming = {
    verdict: 0,
    skip: 1300,
    board: 5000,
    card: 5700,
    fill: 6100,
    full: 6700,
    emblem: 6900,
    ordinaryEnd: 7000,
    remainder: 7050,
    divisionEnd: 7600,
} as const;
