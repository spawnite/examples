//  The glade's small natural pieces, hand placed where a walk along the
//  path, to the dummies or to the bench never crosses them. They stand
//  here rather than among glade.json's props so that they merge into a
//  few draws, as the woods of gladeWoods.ts do.

/** A small heap on the grass: how many stones, mushrooms and fallen
 *  twigs lie within half a metre of its place. */
export interface DecorSpot {
    at: readonly [x: number, z: number];
    stones?: number;
    mushrooms?: number;
    twigs?: number;
}

export const gladeDecor = {
    spots: [
        { at: [-3.8, 8.5], mushrooms: 3, twigs: 1 },
        { at: [2.3, 8.9], stones: 3 },
        { at: [-4.2, 3.4], stones: 2, mushrooms: 2 },
        { at: [-5.6, 2.2], mushrooms: 4 },
        { at: [8.1, 4.7], mushrooms: 3, twigs: 1 },
        { at: [8.3, -2.3], stones: 2, twigs: 1 },
        { at: [-4.6, -7.2], stones: 3 },
        { at: [-3.3, -6.4], mushrooms: 2, twigs: 1 },
        { at: [-4.6, -5.6], mushrooms: 3 },
        { at: [4.6, -9.2], stones: 2, mushrooms: 2 },
        { at: [4.6, 9.6], mushrooms: 3 },
    ] satisfies DecorSpot[] as readonly DecorSpot[],
    /** The fallen log, its middle, its turn and its metres, left of where a new player
     *  wakes, with the first spot's mushrooms at its foot. It is solid. */
    log: { at: [-4.7, 7.7], yaw: 0.3, length: 1.9 },
    /** Single flowers left of the breaking dummy, where the meadow's own
     *  drifts grow none. */
    bluebells: [
        [2.1, 0.1],
        [2.5, -0.2],
        [2.9, 0.2],
        [3.2, -0.3],
        [2.7, 0.6],
        [3.4, 0.4],
    ],
    daisies: [
        [1.5, 1.3],
        [1.9, 1.6],
        [2.3, 1.3],
        [2.6, 1.7],
        [2, 1],
        [3, 1.4],
    ],
} as const;
