import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    findEntity,
    findNavMeshPoint,
    findPath,
    GroundTrait,
    isNavMeshBuilt,
    measureLength,
    NavMeshPointRefusal,
    NavMeshReachability,
    NavMeshTrait,
    Reach,
    readField,
    readNavMeshReachability,
    setTrait,
    WalkRefusal,
    type AuthoritativeStep,
    type Entity,
    type WalkToResult,
    type World,
} from "@spawnite/engine/core";
import { Vector3, type Vector3Like } from "three";
import { spawnsPerStep } from "./table";

const grounds = createQuery(GroundTrait);
const navMeshes = createQuery(NavMeshTrait);

/** What a spawn point is to a shade coming out of the dark there. */
export enum SpawnCheck {
    /** Floor it can stand on, joined to where it walks. */
    Clear = "clear",
    /** No floor: inside a trunk or a rock, or under a rock's top. */
    Blocked = "blocked",
    /** Floor no route joins to where it walks, such as a shelf below a
     *  bank it cannot climb. */
    Unjoined = "unjoined",
    /** The step's spawn or route budget is spent. Read again next step. */
    Spent = "spent",
    /** The floor or its route needs navmesh tiles that are still unbuilt. */
    Unavailable = "unavailable",
}

/** Which of a spawn sample's two routes still needs a search. */
export enum SpawnRoute {
    WallFace = "wall-face",
    Lantern = "lantern",
}

/** A home spawn sample's progress through its two routes. */
export interface SpawnRouteProgress {
    /** The search still owed, or null to check both routes. */
    remaining: SpawnRoute | null;
    /** The last completed check of the other route found unbuilt tiles. */
    isOtherRouteUnavailable: boolean;
}

/** Metres a spawn point may lie from the navmesh's floor along the ground,
 *  and above or below it, and still be its own: farther, it stands inside
 *  what the navmesh cuts out, a trunk or a rock, or under a rock's top. */
const spawnSlack = 0.1;
const spawnRise = 0.5;
/** Metres round a spawn point the navmesh must stand built before a
 *  shade comes out there: the reach a shade notices a player within in the
 *  dark, so it can chase from where it stands (est.). */
export const spawnFloorReach = 8;
/** Metres from a lantern's foot, or the Pine's, its floor may lie: the
 *  navmesh cuts the post or the trunk out, and a walker's radius round it. */
export const lanternFloorReach = 3;
/** Route searches the night's spawns make in one step at most, across
 *  every lantern: a spawn the budget does not reach waits for the next. */
const spawnSearchesPerStep = 8;
//  The searches this step's spawns made, and the siege creatures their
//  checks let out, from the night's step's top.
let spawnSearches = 0;
let siegeSpawns = 0;
//  Written in place for each read.
const spawnPoint = new Vector3();
const snapped = new Vector3();
const lanternFoot = new Vector3();
const lanternFloor = new Vector3();
const wallFace = new Vector3();

//  ponytail: each lantern's wall face, remembered because the navmesh's
//  islands say a route from outside cannot reach the lantern but not where
//  it stops at the wall, which only a search that floods the outside floor
//  finds, 6 ms against a label read. A navmesh read of an island's
//  nearest point to another would end it.
/** Where a route from outside the lantern it is on last stopped at a wall
 *  face its siege took as joined, such as at a building a creature breaks:
 *  the room's own, kept on the world so a continue reads it as the room
 *  did. */
export const WallFaceTrait = defineTrait(
    "nightWallFace",
    { x: 0, y: 0, z: 0, isKnown: false },
    { reach: Reach.Authority },
);

/** Starts a step's spawn searches afresh: the night's step calls it first. */
export function startSpawnSearches() {
    spawnSearches = 0;
    siegeSpawns = 0;
}

/** The route searches the last step's spawns made, of the budget's
 *  `spawnSearchesPerStep`: what a step at a siege no route reaches pays. */
export function readSpawnSearches() {
    return spawnSearches;
}

/** What `x`, `z` is to a shade coming out of the dark there: floor on the
 *  ground, so not inside a trunk or under a rock, where a body spawned
 *  stands for good, and, where `to` names a lantern, joined to its foot by
 *  a route, as a creature that comes for it walks. A route that stops
 *  short joins it where `isEndJoined` takes the route's end, such as one
 *  at a building the creature breaks. Clear anywhere on a world with no
 *  navmesh. The floors' islands answer first, with no search; a route
 *  search, where they cannot, spends the step's budget. */
export function checkSpawn(
    world: World,
    x: number,
    z: number,
    to?: Readonly<Pick<Vector3Like, "x" | "z">>,
    isEndJoined?: (end: Readonly<Vector3Like>) => boolean,
): SpawnCheck {
    return readFloorCheck(world, { x, z, to, isEndJoined, isBudgeted: true });
}

/** Where a landing is checked, and what it must be joined to. */
export interface LandingOptions {
    x: number;
    z: number;
    /** The lantern a route from the landing must reach. */
    to: Readonly<Pick<Vector3Like, "x" | "z">>;
    /** Whether a route that stops short still joins, at its end. */
    isEndJoined?: (end: Readonly<Vector3Like>) => boolean;
}

/** What a siege's spawn point is checked for: a landing's, and the
 *  lantern entity whose wall face it reads and keeps. */
export interface SiegeSpawnOptions extends LandingOptions {
    lantern: Entity;
    /** Keeps a home's current sample across budget stops and lets it pass
     *  unbuilt tiles. */
    routeProgress?: SpawnRouteProgress;
}

/** What `x`, `z` is to a siege creature coming out of the dark there, as
 *  `checkSpawn` answers, and a route search spends the step's budget. A
 *  `Clear` answer lets one of the step's `spawnsPerStep` creatures out,
 *  and a check past them answers `Spent` until the next step. A home
 *  check with `routeProgress` also reports a loading tile or route separately.
 *  A spawn whose route reaches the wall face an earlier route stopped at is
 *  joined as that one was, which `step` keeps on the lantern. */
export function checkSiegeSpawn(
    step: AuthoritativeStep,
    options: SiegeSpawnOptions,
): SpawnCheck {
    if (siegeSpawns >= spawnsPerStep) return SpawnCheck.Spent;
    const check = readFloorCheck(step.world, {
        ...options,
        isBudgeted: true,
        step,
    });
    if (check === SpawnCheck.Clear) siegeSpawns++;
    return check;
}

/** What a point is to a creature a flare throws there, as `checkSpawn`
 *  answers for one coming out of the dark, but its route search spends
 *  none of the step's budget, so every creature a flare throws is checked
 *  on the step it lands: a flare comes twice a night, and one check on the
 *  forest edge takes 0.06 ms. Spent where the navmesh's tiles there are
 *  not built yet, or a long search was cut short. */
export function checkLanding(world: World, options: LandingOptions) {
    return readFloorCheck(world, { ...options, isBudgeted: false });
}

/** What `readFloorCheck` reads: a landing's, its lantern left out for a
 *  spawn joined to nothing, whether its route spends the budget, and the
 *  lantern entity and step that read and keep its wall face. */
interface FloorCheckOptions extends Omit<LandingOptions, "to"> {
    to?: LandingOptions["to"];
    isBudgeted: boolean;
    lantern?: Entity;
    step?: AuthoritativeStep;
    routeProgress?: SpawnRouteProgress;
}

/** `checkSpawn`'s and `checkLanding`'s answer, the route's search spent
 *  from the step's budget where `isBudgeted`. */
function readFloorCheck(
    world: World,
    {
        x,
        z,
        to,
        isEndJoined,
        isBudgeted,
        lantern,
        step,
        routeProgress,
    }: FloorCheckOptions,
): SpawnCheck {
    const unavailable = routeProgress
        ? SpawnCheck.Unavailable
        : SpawnCheck.Spent;
    const handle = findEntity(world, navMeshes)?.get(NavMeshTrait)?.handle;
    if (!handle) return SpawnCheck.Clear;
    spawnPoint.set(x, readGroundHeight(world, x, z), z);
    //  Only where the invokers built the ground round it, the players'
    //  tiles first: a spawn asks for no tile, so it never spends the step's
    //  build budget, and a shade never stands where it cannot walk off.
    if (!isNavMeshBuilt(world, spawnPoint, { maxDistance: spawnFloorReach }))
        return unavailable;
    const { point: floor, refusal } = findNavMeshPoint(world, spawnPoint, {
        into: snapped,
    });
    if (refusal === NavMeshPointRefusal.TilesNotBuilt) return unavailable;
    if (
        !floor ||
        measureLength(floor.x - x, floor.z - z) > spawnSlack ||
        Math.abs(floor.y - spawnPoint.y) > spawnRise
    )
        return SpawnCheck.Blocked;
    if (!to) return SpawnCheck.Clear;
    lanternFoot.set(to.x, readGroundHeight(world, to.x, to.z), to.z);
    const post = findNavMeshPoint(world, lanternFoot, {
        maxDistance: lanternFloorReach,
        into: lanternFloor,
    });
    if (post.refusal === NavMeshPointRefusal.TilesNotBuilt) return unavailable;
    const end = post.point;
    if (!end) return SpawnCheck.Unjoined;
    //  The floors' islands answer first, with no search: one island joins
    //  them, and a lantern no link reaches, with no end to take, is cut
    //  off. A face whose building is gone is forgotten as a whole route
    //  forgets it, so the trait a checkpoint keeps stays the same.
    const face = lantern?.get(WallFaceTrait);
    const reach = readNavMeshReachability(world, { from: floor, to: end });
    if (reach === NavMeshReachability.Reachable) {
        if (lantern && step && face?.isKnown && isEndJoined) {
            wallFace.set(face.x, face.y, face.z);
            if (!isEndJoined(wallFace))
                setTrait(step, lantern, WallFaceTrait, {
                    ...face,
                    isKnown: false,
                });
        }
        return SpawnCheck.Clear;
    }
    if (reach === NavMeshReachability.NoRoute && !isEndJoined)
        return SpawnCheck.Unjoined;
    //  A floor on the island of the wall face a route from outside stopped
    //  at is joined as that one was: the outside floor is one island, and
    //  the face is the nearest of it to the lantern. The face's building is
    //  read again each time, and a face no route reaches any longer, such
    //  as inside a ring built farther out, is searched past in full.
    let isFaceGone = false;
    let isFaceSearched = false;
    if (face?.isKnown && isEndJoined) {
        wallFace.set(face.x, face.y, face.z);
        if (!isEndJoined(wallFace)) isFaceGone = true;
        else {
            const toFace = readNavMeshReachability(world, {
                from: floor,
                to: wallFace,
            });
            if (toFace === NavMeshReachability.Reachable)
                return SpawnCheck.Clear;
            isFaceSearched = toFace !== NavMeshReachability.NoRoute;
        }
    }
    if (isBudgeted) {
        if (spawnSearches >= spawnSearchesPerStep) return SpawnCheck.Spent;
        spawnSearches++;
    }
    const remaining = routeProgress?.remaining;
    const previousCheck = routeProgress?.isOtherRouteUnavailable
        ? SpawnCheck.Unavailable
        : SpawnCheck.Unjoined;
    let faceCheck: SpawnCheck =
        remaining === SpawnRoute.Lantern ? previousCheck : SpawnCheck.Unjoined;
    if (isFaceSearched && remaining !== SpawnRoute.Lantern) {
        faceCheck = readRouteCheck(
            findPath(handle, { from: floor, to: wallFace }),
        );
        if (faceCheck === SpawnCheck.Clear) return faceCheck;
        if (!routeProgress && faceCheck === SpawnCheck.Unavailable)
            return SpawnCheck.Spent;
    }
    let lanternCheck: SpawnCheck =
        remaining === SpawnRoute.WallFace ? previousCheck : SpawnCheck.Unjoined;
    if (remaining !== SpawnRoute.WallFace || !isFaceSearched) {
        const route = findPath(handle, { from: floor, to: end });
        lanternCheck = readRouteCheck(route, isEndJoined);
        const last = route.corners?.at(-1);
        if (
            lantern &&
            step &&
            route.partial &&
            last &&
            lanternCheck === SpawnCheck.Clear
        )
            addOrSetTrait(step, lantern, WallFaceTrait, {
                x: last.x,
                y: last.y,
                z: last.z,
                isKnown: true,
            });
        //  Only a completed route can retire a face whose building is gone.
        else if (
            lantern &&
            step &&
            face &&
            isFaceGone &&
            (lanternCheck === SpawnCheck.Clear ||
                lanternCheck === SpawnCheck.Unjoined)
        )
            setTrait(step, lantern, WallFaceTrait, { ...face, isKnown: false });
    }
    if (!routeProgress)
        return lanternCheck === SpawnCheck.Unavailable
            ? SpawnCheck.Spent
            : lanternCheck;
    if (lanternCheck === SpawnCheck.Clear) return lanternCheck;
    const isFaceSpent = faceCheck === SpawnCheck.Spent;
    const isLanternSpent = lanternCheck === SpawnCheck.Spent;
    if (isFaceSpent || isLanternSpent) {
        //  The completed search has had its turn even when it answered
        //  that tiles were missing. The other gets the next tick.
        routeProgress.remaining =
            isFaceSpent === isLanternSpent
                ? null
                : isFaceSpent
                  ? SpawnRoute.WallFace
                  : SpawnRoute.Lantern;
        routeProgress.isOtherRouteUnavailable =
            (isFaceSpent ? lanternCheck : faceCheck) === SpawnCheck.Unavailable;
        return SpawnCheck.Spent;
    }
    return faceCheck === SpawnCheck.Unavailable ||
        lanternCheck === SpawnCheck.Unavailable
        ? SpawnCheck.Unavailable
        : SpawnCheck.Unjoined;
}

function readRouteCheck(
    route: WalkToResult,
    isEndJoined?: LandingOptions["isEndJoined"],
): SpawnCheck {
    if (route.isSearchLimited) return SpawnCheck.Spent;
    if (route.refusal === WalkRefusal.TilesNotBuilt)
        return SpawnCheck.Unavailable;
    if (route.refusal) return SpawnCheck.Unjoined;
    if (!route.partial) return SpawnCheck.Clear;
    const last = route.corners.at(-1);
    return last && isEndJoined?.(last) ? SpawnCheck.Clear : SpawnCheck.Unjoined;
}

/** The ground's height at `x`, `z`, where a shade comes out of the dark;
 *  0 with no Landscape. */
export function readGroundHeight(world: World, x: number, z: number) {
    const ground = findEntity(world, grounds);
    const surface = ground && readField(ground, GroundTrait, "surface");
    return surface ? surface.readHeightAt({ x, z }) : 0;
}

/** Whether the ground at `x`, `z` lies under the map's water. */
export function isUnderWaterAt(world: World, x: number, z: number) {
    const ground = findEntity(world, grounds);
    const surface = ground && readField(ground, GroundTrait, "surface");
    return surface ? surface.isUnderWaterAt({ x, z }) : false;
}
