// @vitest-environment node
import { Vector3 } from "three";
import { expect } from "vitest";
import {
    findGroundHeight,
    findPath,
    measureLength,
    NavMeshTrait,
    stepSeconds,
    type Position,
    type World,
} from "@spawnite/engine/core";
import {
    customerDays,
    hillPlaces,
    jobDays,
    jobPlaces,
} from "../../src/farm/days";
import { holdSeason } from "../seasonHold";
import { readStandingLand } from "../../src/farm/jobLand";
import { readJobLayout } from "../../src/farm/jobLayouts";
import {
    findBoxStand,
    findJobCrate,
    measureWalkSeconds,
    placeWorkshopStand,
    VillagerJob,
} from "../../src/farm/jobs";
import { findLarder, LarderKind } from "../../src/farm/larder";
import { FarmMap } from "../../src/farm/maps";
import { readPlaceKey } from "../../src/farm/villagePatches";
import { villagerJobs } from "../../src/farm/villagerJobs";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { woodlotPosition } from "../../src/farm/woodlot";
import { millPosition } from "../../src/maps/farmPlaces";
import { findExit } from "../../src/kits/diorama-village";
import { openHiredFarm } from "./cartYard";
import { openCustomers } from "./customersYard";
import { it, writePatchOpen, type Farmyard } from "./farmyard";
import { openRunningTown } from "./harbourYard";
import { openPreparedMiner } from "./minerYard";

//  A run through skipped time charges each walk between two of a map's
//  run places the metres src/farm/walkRoutes.json keeps for it, so a map,
//  a prop or a day's stop that bends a route fails here with the legs
//  that moved. Run this file alone with -u to measure them again. The
//  Christmas season stands solid pines and presents, so each map is
//  measured in it and out of it, with the season held each way, into a
//  table each, and a season's piece that shuts a leg fails here.

/** How far a route may run past its straight line before the table keeps
 *  it: the navmesh's snap at each end. */
const snapMetres = 0.3;

/** One place a run walks to or from: the point the run reads, and the
 *  point live play's villager walks to, beside a box the navmesh cuts
 *  out. */
interface RoutePlace {
    charged: Readonly<Position>;
    walked: Readonly<Position>;
}

const placeAt = (at: Readonly<Position>): RoutePlace => ({
    charged: [...at],
    walked: [...at],
});

/** Every place a run on `map` walks to or from, as `world` stands it:
 *  each job's crate, larder, workshop, till and berth, each plot's and
 *  woodlot spot's stand, each job's post, and each stop of its day and its
 *  customers' day, at the stop and its door step, or at the exit a stop
 *  on another scene reads as. */
function readRoutePlaces(world: World, map: FarmMap) {
    const land = readStandingLand(world);
    const places: RoutePlace[] = [];
    for (const job of Object.values(VillagerJob)) {
        if (villagerJobs[job].map !== map) continue;
        const crate = findJobCrate(world, job);
        const crateAt = land.findCratePlace(job);
        if (crate && crateAt)
            places.push({
                charged: [...crateAt],
                walked: findBoxStand(crate) ?? crateAt,
            });
        const post = jobPlaces[job];
        if (post) places.push(placeAt(post.at));
        for (const schedule of [jobDays[job], customerDays[job]])
            for (const { place } of schedule?.stops ?? []) {
                if (place.scene === undefined || place.scene === map) {
                    places.push(placeAt(place.at));
                    if (place.door) places.push(placeAt(place.door.step));
                    continue;
                }
                const exit = findExit(map, place.scene);
                if (exit) places.push(placeAt(exit.step));
            }
    }
    for (const kind of Object.values(LarderKind)) {
        const larder = findLarder(world, kind);
        const larderAt = land.findLarderPlace(kind);
        if (larder && larderAt)
            places.push({
                charged: [...larderAt],
                walked: findBoxStand(larder) ?? larderAt,
            });
    }
    for (const recipe of Object.keys(readJobLayout(map)?.workshops ?? {})) {
        const workshop = land.readWorkshop(recipe);
        //  Keyed by its press point, walked from where live play works it.
        if (workshop)
            places.push({
                charged: [...workshop.place],
                walked: placeWorkshopStand(workshop.place),
            });
    }
    const till = land.findTillPlace();
    if (till) places.push(placeAt(till));
    const berth = land.findBerthPlace();
    if (berth)
        places.push({ charged: [...berth], walked: harbourPlaces.berthSide });
    land.eachPlot(({ stand }) => places.push(placeAt(stand)));
    land.eachSpot(({ stand }) => places.push(placeAt(stand)));
    const byKey = new Map<string, RoutePlace>();
    for (const place of places)
        byKey.set(readPlaceKey(place.charged[0], place.charged[2]), place);
    return byKey;
}

/** The metres of the navmesh's route from `from` to `to`, on the ground
 *  at both ends. */
function measureRoute(
    world: World,
    from: Readonly<Position>,
    to: Readonly<Position>,
) {
    const handle = world.queryFirst(NavMeshTrait)?.get(NavMeshTrait)?.handle;
    if (!handle) throw new Error("the map has no navmesh");
    const [fromX, , fromZ] = from;
    const [toX, , toZ] = to;
    const route = findPath(handle, {
        from: new Vector3(
            fromX,
            findGroundHeight(world, { x: fromX, z: fromZ }) ?? from[1],
            fromZ,
        ),
        to: new Vector3(
            toX,
            findGroundHeight(world, { x: toX, z: toZ }) ?? to[1],
            toZ,
        ),
    });
    if (route.refusal || route.partial) return null;
    let metres = 0;
    const corners = route.corners ?? [];
    for (let index = 1; index < corners.length; index++)
        metres += measureLength(
            corners[index].x - corners[index - 1].x,
            corners[index].z - corners[index - 1].z,
        );
    return metres;
}

/** Each leg between two of `world`'s run places on `map` whose route runs
 *  past its straight line by more than the snap, by its two ends' place
 *  keys, its metres rounded up to the decimetre, and each leg the navmesh
 *  refused or left partial. */
function measureRoutes(world: World, map: FarmMap) {
    const places = readRoutePlaces(world, map);
    const routes: Record<string, number> = {};
    const unrouted: string[] = [];
    for (const [fromKey, from] of places)
        for (const [toKey, to] of places) {
            if (fromKey === toKey) continue;
            const leg = `${fromKey} ${toKey}`;
            const metres = measureRoute(world, from.walked, to.walked);
            if (metres === null) {
                unrouted.push(leg);
                continue;
            }
            const line = measureLength(
                to.charged[0] - from.charged[0],
                to.charged[2] - from.charged[2],
            );
            if (metres > line + snapMetres)
                routes[leg] = Math.ceil(metres * 10) / 10;
        }
    return { routes, unrouted };
}

/** What `measureMap` takes: the map and how its yard opens with every job
 *  of it working. */
interface MapYard {
    map: FarmMap;
    open: (
        scene: Parameters<typeof openHiredFarm>[0],
    ) => Promise<Pick<Farmyard, "farm">>;
}

//  Each map with every job's building standing and the locked plots no
//  job needs still fenced: a fence or a building only adds to a route.
const mapYards: readonly MapYard[] = [
    { map: FarmMap.Farm, open: openHiredFarm },
    {
        map: FarmMap.Village,
        open: async (scene) => {
            const { yard } = await openCustomers(scene, {});
            await writePatchOpen(yard, woodlotPosition);
            return yard;
        },
    },
    { map: FarmMap.Harbour, open: openRunningTown },
    { map: FarmMap.MineInside, open: openPreparedMiner },
];

/** Each state of the season: whether it is held on, the table it keeps,
 *  and the metres it keeps for one farm walk to the mill whose route a
 *  season's piece bends. */
const seasons = [
    {
        name: "out of the season",
        isChristmas: false,
        file: "../../src/farm/walkRoutes.json",
        millWalk: 42.2,
    },
    {
        name: "in the season",
        isChristmas: true,
        file: "../../src/farm/walkRoutesChristmas.json",
        millWalk: 45.5,
    },
];

it.for(seasons)(
    "keeps every map's routed walks $name as the navmesh routes them",
    { timeout: 240_000 },
    async ({ isChristmas, file }, { scene }) => {
        holdSeason(isChristmas);
        const table: Record<string, Record<string, number>> = {};
        for (const { map, open } of mapYards) {
            const yard = await open(scene);
            stepSeconds(yard.farm, 0.5);
            const { routes, unrouted } = measureRoutes(yard.farm.world, map);
            expect(unrouted, `the ${map}'s legs the navmesh refused`).toEqual(
                [],
            );
            table[map] = Object.fromEntries(
                Object.entries(routes).sort(([first], [second]) =>
                    first.localeCompare(second),
                ),
            );
            await yard.farm.unmount();
        }
        await expect(`${JSON.stringify(table, null, 4)}\n`).toMatchFileSnapshot(
            file,
        );
    },
);

it("charges Corin's walk from his door to the quay the metres its route runs", () => {
    const { door } = hillPlaces.corinHome;
    const from = door?.step ?? hillPlaces.corinHome.at;
    const to = hillPlaces.quay.at;
    const line = measureLength(to[0] - from[0], to[2] - from[2]);
    expect(measureWalkSeconds({ speed: 1, from, to })).toBeGreaterThan(
        line + snapMetres,
    );
});

it.for(seasons)(
    "charges a skipped walk $name its own season's route",
    ({ isChristmas, millWalk }) => {
        holdSeason(isChristmas);
        const from: Position = [-19.6, 1, -5.9];
        expect(measureWalkSeconds({ speed: 1, from, to: millPosition })).toBe(
            millWalk,
        );
    },
);
