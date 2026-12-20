import { measureLength, readRequestedScene } from "@spawnite/engine/core";
import { MathUtils } from "three";
import { readSceneSetting } from "../scenes/sceneTime";

//  The valley as data: where the Pine stands on the map, the line round it
//  and the Deep's bands past it, the plaza and the roads. The design page's
//  map section sets the valley on the real terrain, a circle 1,200 m in
//  radius inside a square 2.4 km across, where the game starts. The forest
//  edge, 600 m across, keeps its own square, with the line and the bands
//  scaled to fit it (D5). Every rule reads its numbers from `gameValley`.

/** The design's distances on the real terrain, in metres: the line from
 *  the Pine, where bands 2, 3 and 4 start past it, so the four rings start
 *  600, 750, 900 and 1,050 m from the Pine, and where the wedge starts
 *  past it, 8 s at a sprint, so no road's end lies in the zone. */
export const designValley = {
    lineRadius: 600,
    bandStarts: [150, 300, 450],
    wedgeSetback: 50,
} as const;

/** The forest edge's spawn by the pool, facing 200 degrees down the slope. */
export const forestEdgeSpawn = {
    position: [0, 6, 0] as [number, number, number],
    facing: (200 * Math.PI) / 180,
};

/** Metres round a spawn point the engine stands a crowd's characters
 *  within, each at the nearest free place: the engine's default, named so
 *  the valley's spawn can keep its whole ring out of the Pine's dark. */
export const spawnRingRadius = 12;

/** Where a player's character stands as it spawns on the valley: 93 m
 *  from the Pine, 7.5 degrees east of south, in the stand past the plaza,
 *  facing straight away from the Pine. The Pine's dark reaches 74 m while
 *  its event runs, so a crowd's ring, `spawnRingRadius` round the point,
 *  stands 7 m clear of it and no join arrives in its fight. East of south,
 *  the south-east road, the first camp's, stays the road nearest it. The point is
 *  chosen by its first frame's clearance, which the arrival test holds:
 *  the camera's whole arm free, no trunk, rock or dead wood within 3 m,
 *  and 10 m open ahead. Provisional, on the play list for the first
 *  frame. */
export const valleySpawn = {
    position: [12.14, 6, 92.2] as [number, number, number],
    facing: (187.5 * Math.PI) / 180,
};

/** One map's valley. */
export interface Valley {
    /** Metres from the map's middle to each of its sides. */
    halfSize: number;
    /** Metres from the Pine to the world's edge where the map is a circle,
     *  inside its square: the dark closes over the last `borderWidth` of
     *  it and the character stops at it. Left out, the square is the edge. */
    radius?: number;
    /** The Pine's place on the ground, where the line is measured from. */
    pine: { readonly x: number; readonly z: number };
    /** Where a player's character arrives on the map, which no home's
     *  land, light or night's arena may reach. */
    spawn: { readonly x: number; readonly z: number };
    /** The share of the design's line and bands this map lays out. */
    scale: number;
    /** Metres round the Pine's trunk that no land may reach. Not scaled:
     *  the plaza holds people, not distance. */
    plazaRadius: number;
    /** Each road's bearing from the Pine, in radians from +x toward +z. */
    roadBearings: readonly number[];
    /** The wedge's two edges, the bearings from the Pine in radians from
     *  +x toward +z, the second a third of a turn on from the first: the
     *  dark between them, from the setback past the line outward, where
     *  player damage is on in a PvE world. */
    wedgeBearings: readonly [from: number, to: number];
}

/** The forest edge's valley, chosen against its ground (est., read from the
 *  map's heights on 2026-10-29). The Pine stands on the lake's south-east
 *  shore, 108 m from the spawn, so the plaza clears the spawn's home. At
 *  0.4 of the design the line is 240 m: the lake and the spawn's view down
 *  to it lie in the lit bowl, the line is 132 m from the spawn, and bands 1
 *  to 3 lie on dry ground to the south and west, band 4 in the corners.
 *  The roads leave the lake dry: north-north-east up its east shore,
 *  west-south-west along its south shore, south-south-west 35 m past the
 *  spawn, and east-south-east up the ridge. The wedge is a third of a
 *  turn, 75 to 195 degrees: its 195-degree edge in the dark on a road's
 *  bearing, so the road leads to its stones, with band 4's corner past
 *  it, the boss's grove's ground from 211 degrees, left outside. Its
 *  75-degree edge meets the map's side inside the line, so no dark lies
 *  along it, and its first 44 degrees hold no dark. */
export const forestEdgeValley: Valley = {
    halfSize: 300,
    pine: { x: 60, z: 90 },
    spawn: { x: forestEdgeSpawn.position[0], z: forestEdgeSpawn.position[2] },
    scale: 0.4,
    plazaRadius: 60,
    roadBearings: [70, 195, 255, 330].map(MathUtils.degToRad),
    wedgeBearings: [MathUtils.degToRad(75), MathUtils.degToRad(195)],
};

/** The valley at the design's own distances, a circle 1,200 m
 *  in radius on `maps/valley.json`, whose square is 2.4 km across: the
 *  Pine on a plaza at the map's middle, the lake west of it and a ridge
 *  east inside the line, and four roads on the diagonals, clear of both.
 *  The wedge spans 120 to 240 degrees, centred due west. Every road ends
 *  40 m past the line, short of the setback. */
export const designMapValley: Valley = {
    halfSize: 1200,
    radius: 1200,
    pine: { x: 0, z: 0 },
    spawn: { x: valleySpawn.position[0], z: valleySpawn.position[2] },
    scale: 1,
    plazaRadius: 60,
    roadBearings: [45, 135, 225, 315].map(MathUtils.degToRad),
    wedgeBearings: [MathUtils.degToRad(120), MathUtils.degToRad(240)],
};

/** Metres of the border inside a round map's edge, where the dark
 * thickens. Site clearings stay clear of this strip. */
export const borderWidth = 60;

/** Metres inside a round map's edge where its players' characters stop.
 *  The ground runs on past the stop for the day's smoke's whole reach and
 *  the play camera's behind a character who backs into it, so neither the
 *  ground's end nor what lies past it is in view. */
export const borderStopInset = 28;

/** Metres from the Pine where a player's character stops on `valley`'s
 *  circle, undefined on a square map, whose sides the engine walls. */
export function readStopRadius({ radius }: Valley): number | undefined {
    return radius === undefined ? undefined : radius - borderStopInset;
}

/** Whether `x`, `z` lies on `valley`'s map, `margin` metres in from its
 *  edge: inside its circle round the Pine where it has a radius, or inside
 *  its square. */
export function isOnValleyMap(
    valley: Valley,
    x: number,
    z: number,
    margin = 0,
): boolean {
    return valley.radius === undefined
        ? Math.max(Math.abs(x), Math.abs(z)) <= valley.halfSize - margin
        : measureLength(x - valley.pine.x, z - valley.pine.z) <=
              valley.radius - margin;
}

/** Whether a body may stand or spawn at `x`, `z` on `valley`'s map,
 *  `margin` metres in from where it may: clear of a round map's border, or
 *  anywhere on a square one. */
export function isClearOfValleyBorder(
    valley: Valley,
    x: number,
    z: number,
    margin = 0,
): boolean {
    return isOnValleyMap(
        valley,
        x,
        z,
        margin + (valley.radius === undefined ? 0 : borderWidth),
    );
}

/** Whether `x`, `z` lies inside `valley`'s circle less its border, or
 *  anywhere where its map is a square: for a list whose own ground sets
 *  the square's edge, such as the nodes on a map's ground. */
export function isClearOfRoundBorder(
    valley: Valley,
    x: number,
    z: number,
): boolean {
    return valley.radius === undefined || isClearOfValleyBorder(valley, x, z);
}

/** Each map that has a valley, by the map's file name under `src/maps`. */
export const mapValleys: Readonly<Record<string, Valley>> = {
    "forest-edge": forestEdgeValley,
    valley: designMapValley,
};

/** The map the game starts on, and the one the rules read where nothing
 *  names another. */
export const startMap = "valley";

/** The scenes that stand on the valley, by their kebab-case names: the
 *  valley's own, `game-map`, the room's scene that runs the map the rules
 *  read, and the art previews set on the valley's ground. */
const valleyScenes: ReadonlySet<string> = new Set([
    "valley",
    "game-map",
    "rock-preview",
]);

/** The map a scene stands on, by its kebab-case name: the valley for the
 *  valley's scenes and the forest edge for every other scene. */
function readSceneMap(scene: string): string {
    return valleyScenes.has(scene) ? "valley" : "forest-edge";
}

/** The scene the load runs, where it names one: a room's `ROOM_GAME` file,
 *  or the scene the page's address asks for, as the engine reads it to
 *  choose the page's first scene. Undefined where it runs the game's
 *  start. */
function readLoadScene(): string | undefined {
    if (typeof window === "undefined") {
        const file =
            typeof process === "undefined" ? undefined : process.env.ROOM_GAME;
        const name = file
            ?.split(/[\\/]/)
            .pop()
            ?.replace(/\.(tsx?|mjs|js)$/, "");
        //  The file's PascalCase name as the scene's kebab-case one.
        return name?.replace(/(?<!^)([A-Z])/g, "-$1").toLowerCase();
    }
    return readRequestedScene() ?? undefined;
}

/** The map whose valley the rules read, and that valley: the page's
 *  `?gameMap=` or a room's `SCENE_GAME_MAP`, and where neither names one,
 *  the map of the scene the load runs, the valley for the game's start. A
 *  name with no valley is refused with the names that have one. */
export function readGameValley(): { map: string; valley: Valley } {
    const asked = readSceneSetting("gameMap", "SCENE_GAME_MAP");
    const scene = readLoadScene();
    const map =
        asked?.value ?? (scene === undefined ? startMap : readSceneMap(scene));
    const valley = Object.hasOwn(mapValleys, map) ? mapValleys[map] : null;
    if (!valley)
        throw new Error(
            `${asked?.name} names no map with a valley; use ${Object.keys(mapValleys).join(", ")}.`,
        );
    return { map, valley };
}

//  ponytail: one valley a load, read as the page or the room starts, so
//  every rule keeps its module constants. A page that switches maps
//  without a reload needs the valley on the world instead; the game has
//  one map once the forest edge's scenes retire.
/** The valley every rule reads, and its map's name: one a load. */
export const { map: gameMap, valley: gameValley } = readGameValley();

/** Refuses a scene standing on `map` where the rules read another map's
 *  valley, on every world, naming the settings to add: a lantern or a node
 *  would stand by another map's line, and a page in a room would walk its
 *  character on another ground than the room's. */
export function requireGameMap(map: string): void {
    if (map !== gameMap)
        throw new Error(
            `${map}: the rules read the map ${gameMap}'s valley; open the page with ?gameMap=${map} and start the room with SCENE_GAME_MAP=${map}, such as spawnite play start --query gameMap=${map} --room-env SCENE_GAME_MAP=${map}.`,
        );
}
