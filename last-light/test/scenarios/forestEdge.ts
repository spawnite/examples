import { defineScenario, QualityLevel, ScenarioDrive } from "@spawnite/engine";

//  Last Light's forest edge as the performance rounds read it, at 1440p
//  High: still at the spawn, the profile's walk from it, and the walk from
//  the stand at (20, 60) facing 129 degrees, where the stand scene spawns
//  the character.

//  Every scene here stands on the forest edge, and the page opens the
//  game's start before it, so its address names the map the rules read.
const forestEdgeMap = { query: "gameMap=forest-edge" } as const;

const forestEdge = {
    ...forestEdgeMap,
    scene: "forest-edge",
    level: QualityLevel.High,
    viewport: { width: 2560, height: 1440 },
} as const;

/** Still at the spawn, nobody playing. */
export const spawn = defineScenario(forestEdge);

/** The profile's walk from the spawn. */
export const walk = defineScenario({
    ...forestEdge,
    drive: ScenarioDrive.Walk,
});

/** The walk from the stand at (20, 60), facing 129 degrees, where the
 *  forest edge's stand scene spawns the character: a room places its
 *  players, so a scenario on Last Light places none. */
export const standWalk = defineScenario({
    ...forestEdge,
    scene: "forest-edge-stand",
    drive: ScenarioDrive.Walk,
});

/** The forest edge at the stand under a held noon, still, where the
 *  dressing and the static shade decide what a player sees: the hiding
 *  check's day stand. */
export const dayStand = defineScenario({
    ...forestEdgeMap,
    scene: "forest-edge-stand-noon",
    viewport: { width: 1280, height: 720 },
});

/** The night at the forest edge's spawn, held past the moon's crossing in
 *  the whole night, where the mask, the shading lights and the fog decide
 *  what a player sees: the hiding check's night edge. */
export const nightEdge = defineScenario({
    ...forestEdgeMap,
    scene: "night-held",
    viewport: { width: 1280, height: 720 },
});

/** The same spawn held half a minute into the night, in the twilight
 *  before the moon's crossing, where the sky still lights the slope: the
 *  hiding check's twilight edge. */
export const twilightEdge = defineScenario({
    ...forestEdgeMap,
    scene: "twilight-held",
    viewport: { width: 1280, height: 720 },
});

/** The forest edge from its spawn on a small page, the first session's
 *  whole loop for check 5: test/night/firstSession.page.ts fells, plants,
 *  builds and holds the first night from here. */
export const firstSession = defineScenario({
    ...forestEdgeMap,
    scene: "forest-edge",
    viewport: { width: 1280, height: 720 },
});

/** The Deep at night at the stand, among its glowing runs and dark trunks,
 *  held at the night's opening hour, where its look, its ground mist and
 *  the moon it keeps decide what a player sees: the hiding check's Deep. */
export const deepNight = defineScenario({
    ...forestEdgeMap,
    scene: "deep-held",
    viewport: { width: 1280, height: 720 },
});
