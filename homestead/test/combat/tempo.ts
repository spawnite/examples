import { afterEach, beforeEach } from "vitest";
import { staffTuning } from "../../src/combat/staff";
import { swordTuning } from "../../src/combat/swordplay";

//  The combat tests' tick-exact timings and damage are the rows' drawn pace
//  and the casts' own numbers; swordTempo.test.ts and staff.test.ts read the
//  shipped tempo and damage. The farm's tests keep the shipped values, so
//  this is no setup file.
const shippedSwordTempo = swordTuning.tempo;
const shippedStaff = { ...staffTuning };

/** Holds the drawn pace and the casts' own damage for each case of the file
 *  that calls it, and puts the shipped ones back after. */
export function holdTestTempo() {
    beforeEach(() => {
        swordTuning.tempo = 1;
        staffTuning.tempo = 1;
        staffTuning.damageScale = 1;
    });
    afterEach(() => {
        swordTuning.tempo = shippedSwordTempo;
        Object.assign(staffTuning, shippedStaff);
    });
}
