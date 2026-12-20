import { defineScenario } from "@spawnite/engine";

//  Last Light's valley, the game's map, as the first hour's check reads it.

/** The valley from its spawn on a small page under the ward's setting,
 *  the first hour's loop: test/night/firstSession.page.ts plants, rings,
 *  holds, builds, takes the camp and rises to level 3 from here. */
export const firstHour = defineScenario({
    query: "gameMap=valley&ward=1",
    scene: "valley",
    viewport: { width: 1280, height: 720 },
});

/** The held first night at High, the moment a play check read at about
 *  30 frames a second: a home planted at the spawn, its bell rung, and the
 *  run recording once the first wave stands at the light's rim. */
export const nightHold = defineScenario({
    query: "gameMap=valley&ward=1",
    scene: "valley",
    prepare: "test/scenarios/prepare/nightHold.ts",
});

/** The Pine's siege at High: the keeper in its plaza, its bell rung and
 *  its first wave opened, the run recording once the wave is in view. */
export const pineSiege = defineScenario({
    query: "gameMap=valley&ward=1",
    scene: "valley",
    prepare: "test/scenarios/prepare/pineSiege.ts",
});

/** The valley's opening on the same built page as the two above, prepared
 *  by a script that takes no step: the row a prepared row compares with. */
export const valleyOpening = defineScenario({
    query: "gameMap=valley&ward=1",
    scene: "valley",
    prepare: "test/scenarios/prepare/opening.ts",
});
