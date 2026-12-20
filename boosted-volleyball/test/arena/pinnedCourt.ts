import { tuningDefaults } from "../../src/tuning/defaults";

/** The tuning record on the flat 64 by 36 m court with a 20 m roof and a
 *  3.5 m net wall, played with a 0.9 m ball at 5 m/s², whose coordinates
 *  the tests that import it name, such as a wall at x = 32, a corner
 *  wall's face along x + z = 42 or a feed that grazes the net's lip. A
 *  test of the curve sets its own radius. */
export const pinnedCourtTuning = {
    ...tuningDefaults,
    arenaLength: 64,
    arenaWidth: 36,
    roofHeight: 20,
    curveRadius: 0,
    netHeight: 3.5,
    ballRadius: 0.9,
    ballGravity: 5,
};
