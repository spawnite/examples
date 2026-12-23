import type { Position, WaypointInput, World } from "@spawnite/engine/core";
import { GatherableKind } from "../../kits/diorama-village";
import { farmCrops } from "../crops";
import { jobDays } from "../days";
import { readFarmHours } from "../farmHours";
import { readSpotPromptItem, type GatherableSpot } from "../gathering";
import { FarmItem } from "../items";
import type { VillagerJob } from "../jobs";
import { readJobLayout } from "../jobLayouts";
import { FarmMap } from "../maps";
import { MineFindsTrait } from "../mineFinds";
import { readGeodeKey } from "../mineInside";
import { MineRoom } from "../mineRooms";
import { orchardRules, orchardSpots } from "../orchard";
import { isPlantedState } from "../plot";
import {
    quayRules,
    readQuayClockAt,
    readSettledQuay,
    readShipPhase,
    ShipPhase,
} from "../quay";
import { readStandingLand } from "../save";
import { standSpots } from "../stands";
import { readPlaceKey } from "../villagePatches";
import { woodlotTree } from "../woodlot";
import { geodeSpots, readRoomPoint } from "../../maps/mineInsidePlaces";

//  Stardew Valley's and Hay Day's maps show a place's goods where they
//  stand. One reader serves the world map's chips, which count them, and
//  its card's marks, which place them, for every map: the live tables of
//  the map the player stands on, the land kept of one they left, and the
//  map's own spots, every one whole, of one they have never stood on.

/** What a good on the map is, which picks its mark and its radius. */
export enum MapGoodKind {
    Crop = "crop",
    Fruit = "fruit",
    Tree = "tree",
    Rock = "rock",
    Vein = "vein",
    /** The mine interior's geode of the day, in one of its rooms. */
    Geode = "geode",
    Worker = "worker",
    Ship = "ship",
}

/** One good where it stands on its map, in the map's own metres. */
export interface MapGood {
    kind: MapGoodKind;
    /** The item it gives, or null for a worker, a ship or a geode. */
    item: FarmItem | null;
    x: number;
    /** Its height where its spot fixes one. */
    y?: number;
    z: number;
    /** Whether it can be taken now: a ripe crop. A growing crop is false,
     *  and only its mark shows it. */
    isReady: boolean;
    /** Metres within which a waypoint on it counts as reached. */
    arrivalRadius: number;
}

/** Each kind's waypoint radius: half the thing's footprint and a step,
 *  as `setWaypoint` asks of a thing with a body. A plot is about 4 m by
 *  3 m and the berth's ship about 10 m long. */
const arrivalRadii: Record<MapGoodKind, number> = {
    [MapGoodKind.Crop]: 3.5,
    [MapGoodKind.Fruit]: 2.5,
    [MapGoodKind.Tree]: 2.5,
    [MapGoodKind.Rock]: 2,
    [MapGoodKind.Vein]: 2,
    [MapGoodKind.Geode]: 2,
    [MapGoodKind.Worker]: 2.5,
    [MapGoodKind.Ship]: 6,
};

/** The order the chips count kinds in: what grows, what is cut or mined,
 *  then who works there. */
const kindOrder = Object.values(MapGoodKind);

/** The key the land keeps `spot` under on `map`: a named mine seam or
 *  node by its name, any other by its place, as the save writes it. */
function readSpotKey(map: FarmMap, { id, position: [x, , z] }: GatherableSpot) {
    if (!id) return readPlaceKey(x, z);
    return map === FarmMap.Mine ? `seam:${id}` : `node:${id}`;
}

/** What `spot` is on the map: a tree, a seam or crystal, or a rock. */
function readSpotKind(spot: GatherableSpot) {
    if (spot.kind === GatherableKind.Tree) return MapGoodKind.Tree;
    return spot.seam || spot.ore || spot.wallFace
        ? MapGoodKind.Vein
        : MapGoodKind.Rock;
}

/** The x and z a place key names. */
function readKeyPoint(key: string) {
    const [x, z] = key.split(",").map(Number);
    return { x, z };
}

const atPosition = ([x, y, z]: Position) => ({ x, y, z });

/** Every good on `map` as it stands now, in the map's own metres. */
export function readMapGoods(world: World, map: FarmMap): MapGood[] {
    const land = readStandingLand(world, map);
    const layout = readJobLayout(map);
    const goods: MapGood[] = [];
    const add = (
        kind: MapGoodKind,
        item: FarmItem | null,
        at: { x: number; y?: number; z: number },
        isReady = true,
    ) =>
        goods.push({
            kind,
            item,
            ...at,
            isReady,
            arrivalRadius: arrivalRadii[kind],
        });

    for (const { at, state, crop } of land.plots)
        if (isPlantedState(state))
            add(
                MapGoodKind.Crop,
                farmCrops[crop].item,
                readKeyPoint(at),
                state === "ripe",
            );

    const orchards = new Map(land.orchards.map((tree) => [tree.at, tree]));
    if (map === FarmMap.Village)
        for (const { item, position } of orchardSpots) {
            const fruit =
                orchards.get(readPlaceKey(position[0], position[2]))?.fruit ??
                orchardRules.fruit;
            if (fruit > 0) add(MapGoodKind.Fruit, item, atPosition(position));
        }

    const gatherables = new Map(
        land.gatherables.map((spot) => [spot.at, spot.state]),
    );
    for (const spot of standSpots[map] ?? []) {
        //  The farm's rules give its own items; the kit types them as names.
        const item = readSpotPromptItem(spot) as FarmItem | null;
        const state = gatherables.get(readSpotKey(map, spot)) ?? "whole";
        if (item && state === "whole")
            add(readSpotKind(spot), item, atPosition(spot.position));
    }
    //  A woodlot tree stands only once its seed has grown, so only its
    //  land's row places it.
    for (const key of layout?.spotKeys ?? [])
        if (gatherables.get(key) === "whole")
            add(
                MapGoodKind.Tree,
                woodlotTree.gives.item as FarmItem,
                readKeyPoint(key),
            );

    if (map === FarmMap.MineInside) {
        const finds = world.get(MineFindsTrait);
        for (const room of Object.values(MineRoom)) {
            const geode = finds?.geodes[room];
            const spot = geodeSpots[room].find(({ id }) => id === geode?.spot);
            const key =
                geode && `node:${readGeodeKey(room, geode.placedOnDay)}`;
            if (spot && key && (gatherables.get(key) ?? "whole") === "whole")
                //  Its find is rolled at its last swing, so it gives no
                //  one item to picture.
                add(
                    MapGoodKind.Geode,
                    null,
                    atPosition(readRoomPoint(room, spot.cell, spot.height)),
                );
        }
    }

    for (const { job, landMap, homeMap, at } of readWorkerHomes())
        if (map === homeMap) {
            const jobs =
                landMap === map
                    ? land.jobs
                    : readStandingLand(world, landMap).jobs;
            if (jobs[job]?.working)
                add(MapGoodKind.Worker, null, atPosition(at));
        }

    //  A map left behind keeps its quay as it stood, so its ship is moved
    //  to now as the harbour's own settling would move it.
    const hours = readFarmHours(world);
    const quay =
        land.quay &&
        land.quay.stage >= quayRules.buildStages &&
        readSettledQuay(land.quay, readQuayClockAt(world, hours));
    const ship = quay && quay.ship;
    if (
        ship &&
        layout?.berth &&
        readShipPhase(ship, hours) === ShipPhase.Berthed
    )
        add(MapGoodKind.Ship, null, atPosition(layout.berth));
    return goods;
}

/** A job's villager: the map whose land keeps whether they work, and the
 *  map and door step of their home. */
interface WorkerHome {
    job: VillagerJob;
    landMap: FarmMap;
    homeMap: FarmMap;
    at: Position;
}

let workerHomes: WorkerHome[] | undefined;

/** Every job's villager by their home's door, read once, since the job
 *  layouts are made at their first read. A worker shows at home, where a
 *  player meets them morning and evening, on whichever map that is: Isla
 *  works in the mine and lives on the harbour. */
function readWorkerHomes() {
    workerHomes ??= Object.values(FarmMap).flatMap((landMap) =>
        Object.entries(readJobLayout(landMap)?.villagers ?? {}).flatMap(
            ([key, villager]) => {
                const job = key as VillagerJob;
                const home = jobDays[job]?.stops.at(-1)?.place;
                const homeMap = (home?.scene as FarmMap | undefined) ?? landMap;
                const at = home?.at ?? villager?.home;
                return at ? [{ job, landMap, homeMap, at }] : [];
            },
        ),
    );
    return workerHomes;
}

/** One chip's count: a kind, its item where it gives one, and how many. */
export interface MapGoodCount {
    kind: MapGoodKind;
    item: FarmItem | null;
    count: number;
}

/** `goods` ready to take counted by their picture, in `kindOrder` and then the order
 *  each item first stands. */
export function countMapGoods(goods: readonly MapGood[]): MapGoodCount[] {
    const counts = new Map<string, MapGoodCount>();
    for (const { kind, item, isReady } of goods) {
        if (!isReady) continue;
        const key = `${kind}:${item}`;
        const counted = counts.get(key);
        if (counted) counted.count += 1;
        else counts.set(key, { kind, item, count: 1 });
    }
    return [...counts.values()].sort(
        (a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind),
    );
}

/** The waypoint a press on `good` sets: at its point and height on
 *  `map`, within its kind's radius. */
export const readGoodWaypoint = (
    map: FarmMap,
    { x, y, z, arrivalRadius }: MapGood,
): WaypointInput => ({
    area: map,
    x,
    ...(y !== undefined && { y }),
    z,
    arrivalRadius,
});
