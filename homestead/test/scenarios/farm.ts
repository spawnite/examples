import { defineScenario } from "@spawnite/engine";

//  Homestead's farm at its market stall, as the frame-rate rounds read it.
//  The season is pinned off, so a run on any date draws the same farm.

/** The stall at 16.6 h: the character before the counter, the stall
 *  cleared, at High on a 1920 by 1080 page. */
export const stall = defineScenario({
    query: "hold-hour=16.6&christmas=off",
    scene: "farm",
    prepare: "test/scenarios/prepare/stall.ts",
});

/** The same stall at 22 h, under the night's lights. */
export const stallNight = defineScenario({
    query: "hold-hour=22&christmas=off",
    scene: "farm",
    prepare: "test/scenarios/prepare/stall.ts",
});
