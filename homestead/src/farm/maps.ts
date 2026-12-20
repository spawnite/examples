import { defineTrait, type World } from "@spawnite/engine/core";
import type { Position } from "@spawnite/engine";
import { gladePlaces } from "../maps/gladePlaces";
import { harbourPlaces } from "../maps/harbourPlaces";
import { mineInsidePlaces } from "../maps/mineInsidePlaces";
import { mineMouths, minePlaces } from "../maps/minePlaces";
import { villagePlaces } from "../maps/villagePlaces";
import { MineDoor, MineRoom, roomDoors } from "./mineRooms";
import { isSwordCrafted } from "./benchWeapons";
import { combatSwitches } from "./combat";
import { isDummyTrained } from "./dummyTraining";
import { isPostTrained } from "./postTraining";

//  Stardew Valley's farm, town and mines are locations the player walks
//  between at a map's edge, and each keeps its own state while the player
//  is elsewhere; Animal Crossing's island trips do the same over a boat's
//  ride. Each of the farm's maps is a scene of its own, by the map's name,
//  and a road at its edge leads to the next.

/** The farm's maps, each a scene of the same name: the home farm, the
 *  village a road leads to from it, the harbour market town a road leads
 *  to from the village, the mountain mine a road leads to from the
 *  harbour's craft street, the mine's inside behind its mouths, and the
 *  glade at the Thornwood's edge, where a new farm's player wakes and
 *  whose path leads to the farm. */
export enum FarmMap {
    Farm = "farm",
    Village = "village",
    Harbour = "harbour",
    Mine = "mine",
    MineInside = "mine-inside",
    Glade = "glade",
}

/** The maps a signpost stands on and takes the player to: every map
 *  outdoors but the glade, which the player leaves once. The mine's
 *  inside is reached through its mouths. */
export type SignpostMap = Exclude<FarmMap, FarmMap.MineInside | FarmMap.Glade>;

/** Whether `map` is outdoors, with a signpost. */
export const isSignpostMap = (map: FarmMap): map is SignpostMap =>
    map !== FarmMap.MineInside && map !== FarmMap.Glade;

/** The outdoor maps in the route's order, as a signpost lists them. */
export const signpostMaps = Object.values(FarmMap).filter(isSignpostMap);

/** Each map's name in a sentence, such as a lock's or an order's. */
export const mapNames: Record<FarmMap, string> = {
    [FarmMap.Farm]: "farm",
    [FarmMap.Village]: "village",
    [FarmMap.Harbour]: "harbour",
    [FarmMap.Mine]: "mine",
    [FarmMap.MineInside]: "mine",
    [FarmMap.Glade]: "glade",
};

/** Metres either side of its middle the walk reaches on a map whose file
 *  runs on past the ring that stops it. Only the road's mouth opens the
 *  ring, and the road takes the player there. A map left out is walked to
 *  its file's edges. */
export const walkedReaches: Partial<Record<FarmMap, { x: number; z: number }>> =
    {
        [FarmMap.Farm]: { x: 25, z: 17 },
        [FarmMap.Glade]: { x: 15, z: 12 },
    };

/** Each map's file under src/maps, which its scene's ground and ground
 *  marks read. */
export const mapFiles: Record<FarmMap, string> = {
    [FarmMap.Farm]: "homestead",
    [FarmMap.Village]: "village",
    [FarmMap.Harbour]: "harbour",
    [FarmMap.Mine]: "mine",
    [FarmMap.MineInside]: "mineInside",
    [FarmMap.Glade]: "glade",
};

//  Stardew Valley's mines and Minecraft's Nether draw their own light
//  while the game's clock runs on, and a Unity or Unreal interior lights
//  itself apart from the day's sun. Each map here follows the farm's
//  clock unless it names an hour of its own.
/** The hour each map shows, from 0 up to 24: its sun, its sky and what
 *  rises on their light, such as the glade's fireflies. The farm's clock
 *  keeps its own hour underneath, which the glade stands at the wake hour
 *  as `newFarm` holds it. A map with a shown hour hides the HUD's
 *  clock and keeps no door to sleep at, since either would name an hour
 *  the player cannot see. A map left out shows the clock's hour. */
export const mapShownHours: Partial<Record<FarmMap, number>> = {
    //  A new player learns the axe, the bench and the post here, so the
    //  glade stands in the morning rather than fall dark mid-lesson.
    //  9 over 7 and 11.5, from stills:
    //  its path and stump read clearest (chosen by the worker).
    [FarmMap.Glade]: 9,
};

/** On the world: the map the player stands on, or walks to once a road
 *  names it, the map they came from, and the game seconds they arrived
 *  at, from which each part of the land counts its time away. The maps
 *  the player has opened and stood on, which the save keeps. */
export const FarmMapTrait = defineTrait("farmMap", {
    map: FarmMap.Farm,
    from: null as FarmMap | null,
    /** The map a road named for the page to switch to, until it has. */
    requested: null as FarmMap | null,
    /** Where the character arrives on `map` where a jump named a place
     *  rather than a road, as Stardew Valley's warp names a tile, until
     *  the map's scene claims it. */
    arrival: (): RoadEnd | null => null,
    /** The mine's door the last crossing went through, in or out, which
     *  picks the end of its road; null after a road at a map's edge. */
    door: null as MineDoor | null,
    /** The mine's door whose threshold a load stood the farmer on, which
     *  that door moves them off once, to its landing; null otherwise. */
    threshold: null as MineDoor | null,
    arrivedAtSeconds: 0,
    opened: (): FarmMap[] => [],
    /** The outdoor maps the player has stood on, which a signpost takes
     *  them to. */
    visited: (): FarmMap[] => [],
});

/** Whether a road to `map` takes the player: the farm's always, and
 *  another map's once the player has opened it. */
export const isMapOpen = (world: World, map: FarmMap) =>
    map === FarmMap.Farm ||
    (world.get(FarmMapTrait)?.opened.includes(map) ?? false);

/** On each entity of a map the player has left, until its scene
 *  unmounts: the save has kept its part already, so a read passes it by. */
export const LeftMapTrait = defineTrait("leftMap", {});

/** On a road at a map's edge: the map it stands on, the map it leads to,
 *  and whether it takes a character that walks onto it. A road arms once
 *  no character stands on it, so a load that puts the character back on
 *  a road waits for the player to walk off and on again. */
export const RoadTrait = defineTrait("road", {
    from: FarmMap.Farm,
    to: FarmMap.Village,
    /** The mine's door it goes through, or null at a map's edge. */
    door: null as MineDoor | null,
    //  A trigger counts its first occupants a step after it stands, so a
    //  road reads them from its second step, and a door once the load's
    //  kept place has settled.
    isCounted: false,
    isArmed: false,
});

/** On a signpost: the press that opens its list of maps. */
export const SignpostTrait = defineTrait("signpost", {});

/** On a gate shut across a road: the map it stands on, which a new
 *  farm's reset can name another while its scene still stands, and the
 *  map the road leads to, which opens it. */
export const RoadGateTrait = defineTrait("roadGate", {
    from: FarmMap.Farm,
    to: FarmMap.Village,
});

/** Where the character stands and faces as it arrives on a map. */
export interface RoadEnd {
    position: Position;
    /** Radians about up, 0 facing north. */
    facing: number;
}

/** The ground direction `road` leads into its map from where the
 *  character walks onto it, as its end faces: east and south, of length
 *  1. An arrival may stand to one side of the road's line, clear of the
 *  villagers who come in by it, so its line is read from the facing. */
export const readRoadInward = ({ end }: Road): readonly [number, number] => [
    -Math.sin(end.facing),
    -Math.cos(end.facing),
];

/** A road at the edge of `from` that leads to `to`: where the character
 *  walks onto it, and where the character arrives on `from` coming back
 *  from `to`, a few steps in from the road and facing away from it. */
export interface Road {
    from: FarmMap;
    to: FarmMap;
    position: Position;
    end: RoadEnd;
    /** The mine's door it goes through, or null for a road at a map's
     *  edge, the one road between its two maps. */
    door: MineDoor | null;
    /** Whether the road leads back toward the farm: from the second map
     *  of its pair to the first, which stands open before the second. */
    isWayBack: boolean;
}

/** One end of a road between two maps: the map, where the character
 *  walks onto the road there, and where the character arrives there
 *  coming back by it. */
export interface RoadSide {
    map: FarmMap;
    position: Position;
    end: RoadEnd;
}

/** One road between two maps: its two ends, and the mine's door it goes
 *  through, where it is one. */
interface RoadPair {
    sides: readonly [RoadSide, RoadSide];
    door?: MineDoor;
}

/** A mouth's road: its threshold on the mountainside, where the
 *  character comes out before it, and its room's door inside, with the
 *  landing at the foot of the room's tunnel. */
const readMouthRoad = (room: MineRoom): RoadPair => {
    const door = roomDoors[room];
    const mouth = mineMouths[door];
    const inside = mineInsidePlaces.rooms[room];
    return {
        door,
        sides: [
            { map: FarmMap.Mine, position: mouth.threshold, end: mouth.end },
            {
                map: FarmMap.MineInside,
                position: inside.door,
                end: inside.landing,
            },
        ],
    };
};

/** Every road at a map's edge, each declared once with both its ends:
 *  the farm's at the south end of its path to the village's at its north
 *  edge, the village's east road, which bends south past the inn to the
 *  map's south edge, to the harbour's at its west, and the harbour's craft street north to
 *  the mine's road up from its south edge, and the farm's west edge, at
 *  the end of its path past the cottage, to the glade's path's north
 *  end, the road no player walks back down.
 *  A map with several exits takes part in several. */
const edgeRoads: readonly (readonly [RoadSide, RoadSide])[] = [
    [
        {
            map: FarmMap.Farm,
            position: [0, 1, 16.4],
            //  East of the path, off the way in a villager walks from the
            //  road's exit as the farmer arrives, past the signpost's press
            //  and its board's reach, so the board draws beside the
            //  farmer, and in frame of the village sign.
            end: { position: [4, 1.5, 13.2], facing: 0 },
        },
        {
            map: FarmMap.Village,
            position: villagePlaces.road,
            end: { position: villagePlaces.roadArrival, facing: Math.PI },
        },
    ],
    [
        {
            map: FarmMap.Village,
            position: villagePlaces.harbourRoad,
            end: {
                position: villagePlaces.harbourRoadArrival,
                facing: 0,
            },
        },
        {
            map: FarmMap.Harbour,
            position: harbourPlaces.road,
            end: { position: harbourPlaces.roadArrival, facing: -Math.PI / 2 },
        },
    ],
    [
        {
            map: FarmMap.Harbour,
            position: harbourPlaces.mineRoad,
            end: { position: harbourPlaces.mineRoadArrival, facing: Math.PI },
        },
        {
            map: FarmMap.Mine,
            position: minePlaces.road,
            end: { position: minePlaces.roadArrival, facing: 0 },
        },
    ],
    //  ponytail: the farm's side stands shut, since the glade never opens,
    //  so the glade is left once; a road back waits on what the glade
    //  keeps for a player who returns, such as its dummies.
    [
        {
            map: FarmMap.Farm,
            position: [-24.4, 1, -4],
            end: { position: [-21.5, 1.5, -4], facing: -Math.PI / 2 },
        },
        {
            map: FarmMap.Glade,
            position: gladePlaces.road,
            end: { position: gladePlaces.roadArrival, facing: Math.PI },
        },
    ],
];

/** Every road between two maps: those at the maps' edges, and each of
 *  the mine's three mouths to its own room inside. */
const roadPairs: readonly RoadPair[] = [
    ...edgeRoads.map((sides) => ({ sides })),
    readMouthRoad(MineRoom.Drift),
    readMouthRoad(MineRoom.Workings),
    readMouthRoad(MineRoom.Gallery),
];

/** Every road one way, both ways of each pair. */
export const roads: readonly Road[] = roadPairs.flatMap(
    ({ sides: [one, other], door = null }) => [
        {
            from: one.map,
            to: other.map,
            position: one.position,
            end: one.end,
            door,
            isWayBack: false,
        },
        {
            from: other.map,
            to: one.map,
            position: other.position,
            end: other.end,
            door,
            isWayBack: true,
        },
    ],
);

const isRoad = (
    road: Road,
    from: FarmMap,
    to: FarmMap,
    door: MineDoor | null,
) => road.from === from && road.to === to && road.door === door;

//  A road is found by the two maps it joins and its door, so two would
//  share the arrival of the first.
for (const [index, { from, to, door }] of roads.entries())
    if (roads.findIndex((road) => isRoad(road, from, to, door)) !== index)
        throw new Error(
            `Two roads join the ${from} and the ${to}${door ? ` through the ${door} door` : ""} in roadPairs in src/farm/maps.ts: keep one road between two maps, or one a door.`,
        );

/** The road that leads from `from` to `to`, through the mine's `door`
 *  where the two maps are the mine and its inside. Throws where none
 *  does. */
export function requireRoad(
    from: FarmMap,
    to: FarmMap,
    door: MineDoor | null = null,
) {
    const road = roads.find((each) => isRoad(each, from, to, door));
    if (!road)
        throw new Error(
            door === null &&
                roads.some((each) => isRoad(each, from, to, each.door))
                ? `The roads from the ${from} to the ${to} each go through a door of the mine: name the door.`
                : `No road leads from the ${from} to the ${to}${door ? ` through the ${door} door` : ""}: add the pair to roadPairs in src/farm/maps.ts.`,
        );
    return road;
}

/** Whether the roads between `one` and `other` go through the mine's
 *  doors: the mine's and its inside's. */
export const isDoorBetween = (one: FarmMap, other: FarmMap) =>
    roads.some(
        (road) => road.from === one && road.to === other && road.door !== null,
    );

/** The road into `room` from the mountainside, through its own door. */
export const requireRoomDoor = (room: MineRoom) =>
    requireRoad(FarmMap.Mine, FarmMap.MineInside, roomDoors[room]);

/** The way out of `room` onto the mountainside, through its own door. */
export const requireRoomWayOut = (room: MineRoom) =>
    requireRoad(FarmMap.MineInside, FarmMap.Mine, roomDoors[room]);

/** From `from`, the map the first road leads to on the fewest roads to
 *  each other map that roads join it to. */
function searchNextMaps(from: FarmMap) {
    const firstStep = new Map<FarmMap, FarmMap>();
    const queue = [from];
    for (const map of queue)
        for (const road of roads) {
            if (road.from !== map || road.to === from || firstStep.has(road.to))
                continue;
            firstStep.set(road.to, firstStep.get(map) ?? road.to);
            queue.push(road.to);
        }
    return firstStep;
}

//  The roads never change while the game runs, so each map's first legs
//  are searched once here and a step only reads them.
const nextMaps = new Map(
    Object.values(FarmMap).map((from) => [from, searchNextMaps(from)]),
);

/** The map the first road leads to on the fewest roads from `from` to
 *  `to`, or none where `from` is `to` or no roads join them: the village
 *  from the harbour on the way to the farm. */
export const findNextMap = (from: FarmMap, to: FarmMap) =>
    nextMaps.get(from)?.get(to);

/** The map whose chapter opens `map`'s road, the one before it on the
 *  route, or null for the farm and the glade, which stands before the
 *  route rather than on it. The mine's inside is the mine's on the
 *  route, as its chapter carries on there. */
export function findMapBefore(map: FarmMap) {
    const maps: readonly FarmMap[] = Object.values(FarmMap).filter(
        (each) => each !== FarmMap.MineInside && each !== FarmMap.Glade,
    );
    const outside = map === FarmMap.MineInside ? FarmMap.Mine : map;
    return maps[maps.indexOf(outside) - 1] ?? null;
}

/** Whether the glade's lesson is done: the sword made, the post's string
 *  landed and the dummy's opening cut, which the farm's lane asks for, so
 *  the glade's road north waits on it. The farm has no bench, and the road back is shut. */
export const isGladeLessonDone = (world: World) =>
    isSwordCrafted(world) &&
    (!combatSwitches.trainingPost ||
        (isPostTrained(world) && isDummyTrained(world)));

/** Whether the road from `from` to `to` takes a character: where `to` is
 *  open, or where the road leads back toward the farm. The way back is
 *  never shut, as Stardew Valley's and Animal Crossing's paths home never
 *  are, so a map opened by its address, as a dev page's ?scene= opens
 *  one, leads back too. The glade's road to the farm waits on its
 *  lesson. */
export const isRoadOpen = (world: World, from: FarmMap, to: FarmMap) =>
    from === FarmMap.Glade
        ? isGladeLessonDone(world)
        : isMapOpen(world, to) || requireRoad(from, to).isWayBack;

/** Where the player arrives on `map`: the place a jump named, else the
 *  end of the first road on the way back to the map they came from,
 *  through the door the crossing named, or null where they came by none,
 *  as at a load. */
export function readArrival(world: World, map: FarmMap): RoadEnd | null {
    const at = world.get(FarmMapTrait);
    if (!at || at.map !== map) return null;
    if (at.arrival) {
        //  The trait's record is read-only; the spawn takes its own copy.
        const [x, y, z] = at.arrival.position;
        return { position: [x, y, z], facing: at.arrival.facing };
    }
    if (at.from === null) return null;
    const next = findNextMap(map, at.from) ?? at.from;
    //  A door names the mine's road only between the mine and its inside.
    const door = isDoorBetween(map, next) ? at.door : null;
    return requireRoad(map, next, door).end;
}
