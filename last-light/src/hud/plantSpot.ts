import {
    castRay,
    measureLength,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import {
    findGroundRefusal,
    flattestNormalY,
    isInsideStop,
    listCrowdedLanterns,
    plantReach,
    readPostGround,
} from "../lantern/claims";
import { readLanternLights } from "../lantern/lantern";
import { isSurveyedMap, listFreeSpots } from "../lantern/roomPack";
import type { MapPoint } from "../map/mapMarks";
import { readGroundHeight } from "../night/ground";

//  The planting step's spot: the nearest open ground, a suggestion the
//  step marks, since a lantern may stand anywhere the plant tool takes it.
//  Where none lies within the search, the nearest of the valley's free
//  surveyed spots, so a nearly full valley still points somewhere.

/** Metres round the player the spot is looked for in, and between two
 *  rings and two samples of one. */
const searchRadius = 200;
const sampleMetres = 8;
/** Metres nearer than the held spot another must lie to take its place,
 *  so the mark never swaps between two spots a step apart. */
const holdMetres = 40;

/** What `choosePlantSpot` reads. */
export interface ChoosePlantSpotOptions {
    from: MapPoint;
    /** The spot the step marks now, or null. */
    held: MapPoint | null;
    /** Whether a lantern may stand there, or undefined where the ground
     *  is not read yet, as on a page before its ground's body is built. */
    isOpen: (point: MapPoint) => boolean | undefined;
    /** Metres round `from` within which an unread point means no spot:
     *  the plant reach, where an unread surface is ground not read yet.
     *  The feet alone where left out. */
    unreadReach?: number;
    /** The valley's free surveyed spots, read only where the search finds
     *  no open ground. None where left out. */
    readFarSpots?: () => readonly MapPoint[];
}

/** Where `readSamples` reads: `radius` metres round the point, the ring
 *  at `radius` too where `isThrough`, from the first ring at or past
 *  `startRing` metres. */
interface SampleReach {
    radius: number;
    isThrough?: boolean;
    startRing?: number;
}

/** Each sample point in rings round `from`, the nearest ring first, out
 *  to the reach's radius, or through it where it says so. */
function* readSamples(
    from: MapPoint,
    { radius, isThrough = false, startRing = 0 }: SampleReach,
) {
    for (
        let ring =
            Math.ceil(Math.max(startRing, 0) / sampleMetres) * sampleMetres;
        isThrough ? ring <= radius : ring < radius;
        ring += sampleMetres
    ) {
        const samples = Math.max(
            Math.ceil((2 * Math.PI * ring) / sampleMetres),
            1,
        );
        for (let sample = 0; sample < samples; sample++) {
            const turn = (2 * Math.PI * sample) / samples;
            yield {
                x: from.x + Math.sin(turn) * ring,
                z: from.z + Math.cos(turn) * ring,
            };
        }
    }
}

/** The nearest open point in rings round `from`, under the reach's
 *  radius and from its start ring, or null where none is. */
function findNearestOpen(
    from: MapPoint,
    { isOpen, ...reach }: SampleReach & Pick<ChoosePlantSpotOptions, "isOpen">,
): MapPoint | null {
    for (const point of readSamples(from, reach))
        if (isOpen(point)) return point;
    return null;
}

/** The nearest of `spots` under `radius` metres from `from` that is
 *  open, or null where none is. */
function findNearestFree(
    from: MapPoint,
    spots: readonly MapPoint[],
    {
        radius,
        isOpen,
    }: { radius: number; isOpen: ChoosePlantSpotOptions["isOpen"] },
): MapPoint | null {
    const nearest = spots
        .map((spot) => ({
            spot,
            metres: measureLength(spot.x - from.x, spot.z - from.z),
        }))
        .filter(({ metres }) => metres < radius)
        .sort((one, other) => one.metres - other.metres);
    for (const { spot } of nearest) if (isOpen(spot)) return spot;
    return null;
}

/** The spot the planting step marks: the held one while it is open and
 *  none lies much nearer, else the nearest open ground within the search,
 *  else the nearest free surveyed spot, or null. A held spot past the
 *  search holds only while it is still a free surveyed spot, and a much
 *  nearer open spot takes its place before the survey is read. Null too
 *  while any point within `unreadReach` is unread, so no spot chosen
 *  before the near ground is read is marked or held. */
export function choosePlantSpot({
    from,
    held,
    isOpen,
    unreadReach = 0,
    readFarSpots = () => [],
}: ChoosePlantSpotOptions): MapPoint | null {
    for (const point of readSamples(from, {
        radius: unreadReach,
        isThrough: true,
    }))
        if (isOpen(point) === undefined) return null;
    //  The search from `startRing` out, the rings inside it and the free
    //  spots already read where given.
    const search = (startRing = 0, spots?: readonly MapPoint[]) =>
        findNearestOpen(from, { radius: searchRadius, startRing, isOpen }) ??
        findNearestFree(from, spots ?? readFarSpots(), {
            radius: Infinity,
            isOpen,
        });
    if (!held) return search();
    const metres = measureLength(held.x - from.x, held.z - from.z);
    const nearer = metres - holdMetres;
    if (metres <= searchRadius)
        return isOpen(held)
            ? (findNearestOpen(from, { radius: nearer, isOpen }) ?? held)
            : search();
    const covered = Math.min(nearer, searchRadius);
    const closer = findNearestOpen(from, { radius: covered, isOpen });
    if (closer) return closer;
    const spots = readFarSpots();
    const isFree = spots.some(({ x, z }) => x === held.x && z === held.z);
    if (!isFree || !isOpen(held)) return search(covered, spots);
    return findNearestFree(from, spots, { radius: nearer, isOpen }) ?? held;
}

/** Metres over and under the ground a surface is looked for, as the plant
 *  tool's own ray looks. */
const surfaceSearch = 200;
const rayFrom = new Vector3();
const down = new Vector3(0, -1, 0);

/** Where the player stands, as a surface is read from. */
export interface Feet extends MapPoint {
    y: number;
}

/** Whether the plant tool would take the surface at `x`, `z` from `feet`: a
 *  boulder's side over level ground it would not. Within its reach, no
 *  surface is ground the page has not read yet, and answers undefined.
 *  Past it, where the page may hold no surface yet, only a steep one says
 *  no, and the rest is read again as the player nears. */
function isPlantable(
    world: World,
    { x, z }: MapPoint,
    feet: Feet,
    character: Entity | undefined,
) {
    const metres = measureLength(feet.x - x, feet.z - z);
    const isNear = metres <= plantReach;
    const fromY = isNear ? feet.y : readGroundHeight(world, x, z);
    rayFrom.set(x, fromY + surfaceSearch, z);
    const hit = castRay(world, {
        from: rayFrom,
        direction: down,
        maxDistance: surfaceSearch * 2,
        ...(character && { ignore: [character] }),
    });
    if (!hit) return isNear ? undefined : true;
    return (
        hit.normal.y >= flattestNormalY &&
        (!isNear || Math.hypot(metres, feet.y - hit.point.y) <= plantReach)
    );
}

/** The spot on `world` for the player of `playerId` at `from`, by the plant
 *  tool's own rules of the ground and of every other land, past the search
 *  among the valley's free surveyed spots, which every page can read since
 *  every lantern is sent to it. */
export function readPlantSpot(
    world: World,
    playerId: string,
    from: Feet,
    held: MapPoint | null,
    character?: Entity,
): MapPoint | null {
    const ground = readPostGround(world);
    const lights = readLanternLights(world);
    let farSpots: readonly MapPoint[] | undefined;
    return choosePlantSpot({
        from,
        held,
        unreadReach: plantReach,
        //  Read once a call, and only where the search finds none.
        readFarSpots: () =>
            (farSpots ??= isSurveyedMap ? listFreeSpots(world) : []),
        isOpen: (point) => {
            //  Within reach the surface is read first, so a placement rule
            //  that refuses the near ground, such as the keep-out round the
            //  spawn, never hides ground the page has not read yet. Past
            //  the map's edge no ground comes, so the rules answer there.
            const isNear =
                isInsideStop(point.x, point.z) &&
                measureLength(point.x - from.x, point.z - from.z) <= plantReach;
            const surface = isNear
                ? isPlantable(world, point, from, character)
                : null;
            if (surface === undefined) return undefined;
            return (
                findGroundRefusal(point.x, point.z, ground) === null &&
                listCrowdedLanterns(lights, playerId, point.x, point.z)
                    .length === 0 &&
                (surface ?? isPlantable(world, point, from, character))
            );
        },
    });
}
