/** Milliseconds from the verdict with the default Rules. The room
 *  owns the pauses up to the board. The page plays the rest from when
 *  that board opens, or from a late rating when the report takes longer. */
export const endTiming = {
    verdict: 0,
    skip: 1300,
    board: 3000,
    card: 3700,
    fill: 4100,
    full: 4700,
    emblem: 4900,
    ordinaryEnd: 5000,
    remainder: 5050,
    divisionEnd: 5600,
} as const;
