import {
    createQuery,
    readEach,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    transact,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findDormantHome, isKnownUnreadable } from "../home/dormant";
import valleySurvey from "../maps/plots/valley.plots.json";
import { isRoomScanDue } from "../rules/roomCadences";
import { GroupTrait } from "../group/group";
import { findGroundRefusal, readPostGround, strangerSpacing } from "./claims";
import { LanternTrait, readLanternLevel } from "./lantern";
import {
    findPackRefusal,
    noteRoomOpened,
    packHome,
    PackTrigger,
    readRoomPackFacts,
} from "./pack";
import {
    freeSpotFloor,
    freeSpotReserve,
    listFreeSpotsOf,
    listPackOrder,
    listSharedReleases,
    readSpotHolds,
    type GroundSpot,
    type PackCandidate,
} from "./packOrder";
import { gameMap } from "./valley";

//  The room's pack for room: after a planting that leaves fewer than
//  `freeSpotReserve` of the valley's surveyed spots free, it packs one
//  absent home in `listPackOrder`'s order, in the planting's step. A slow
//  pass does the same while the valley stays short, so the reserve comes
//  back as homes become eligible, and its first run is the pass the room
//  makes on opening a world. Homes stay planted by eye: the spots only
//  count the free ground. The survey holds one map's spots, so the room
//  packs for room only on that map.

/** The valley's surveyed spots, which `scripts/plots` writes. */
export const valleySpots: readonly GroundSpot[] = valleySurvey.spots;

/** Whether the rules read the map the survey was made for. */
export const isSurveyedMap = valleySurvey.map === gameMap;

//  For each world, the spots whose ground a lantern stands on, read once,
//  since the ground holds still.
const groundOn = new WeakMap<World, readonly GroundSpot[]>();

const posts = createQuery(LanternTrait, TransformTrait);

/** The valley's surveyed spots whose ground a lantern could stand on in
 *  `world`. */
function readGroundSpots(world: World): readonly GroundSpot[] {
    let spots = groundOn.get(world);
    if (!spots) {
        const ground = readPostGround(world);
        spots = valleySpots.filter(
            ({ x, z }) => findGroundRefusal(x, z, ground) === null,
        );
        groundOn.set(world, spots);
    }
    return spots;
}

/** A standing home's post. */
interface Post extends GroundSpot {
    home: Entity;
}

/** The post of each home standing in `world`. */
function listPosts(world: World): Post[] {
    const standing: Post[] = [];
    readEach(world, posts, ([record, transform], home) => {
        if (readLanternLevel(record) !== null)
            standing.push({
                home,
                x: transform.position.x,
                z: transform.position.z,
            });
    });
    return standing;
}

/** The valley's surveyed spots a stranger could plant on in `world` now:
 *  the ground's rule passes, and no standing home's post lies nearer than
 *  `strangerSpacing`. */
export function listFreeSpots(world: World): GroundSpot[] {
    return listFreeSpotsOf(
        readGroundSpots(world),
        listPosts(world),
        strangerSpacing,
    );
}

/** How many of the valley's surveyed spots are free in `world` now, as
 *  `listFreeSpots` reads them. */
export function readFreeSpots(world: World): number {
    return listFreeSpots(world).length;
}

//  The worlds whose valley the last pass left below the reserve, which the
//  slow pass reads again, and those of them it logged, once a crossing.
const shortOn = new WeakSet<World>();
const loggedShort = new WeakSet<World>();

/** What one pass for room did. */
export interface RoomPackResult {
    /** Free spots after the pass: Infinity on a map the survey was not
     *  made for. */
    free: number;
    /** The home it packed, or null: the first of `homes`. */
    packed: Entity | null;
    /** Every home it packed: one, or the homes that held one spot
     *  together. */
    homes: Entity[];
}

/** The homes of `world` the order weighs: each whose members are all out
 *  of the world. The room's guards are read only for those it tries. */
function listRoomPackCandidates(world: World): PackCandidate<Entity>[] {
    const present = new Set<string>(readPlayers(world).map(readPlayerId));
    const candidates: PackCandidate<Entity>[] = [];
    readEach(world, posts, ([record], home) => {
        const members = record.group?.get(GroupTrait)?.members;
        if (!members || members.some((member) => present.has(member))) return;
        const facts = readRoomPackFacts(world, home);
        if (facts) candidates.push(facts);
    });
    return candidates;
}

/** Marks `world`'s valley back at its reserve, so the slow pass rests
 *  and the next crossing logs again. */
function noteReserveBack(world: World) {
    shortOn.delete(world);
    loggedShort.delete(world);
}

/** Packs one absent home for room where `world` has fewer than
 *  `freeSpotReserve` free spots: the first of `listPackOrder` whose
 *  packing alone frees a spot and that the room's guards and the pack
 *  itself let go. With no spot free and none one home frees, the homes
 *  that hold a spot together pack as one, in `listSharedReleases`'s
 *  order. Under `freeSpotFloor` free with none to pack, it tries both
 *  again with a lit home waiting only the dry pack's graces, so a new
 *  player can always plant. Where none can, it logs the valley's state
 *  once a crossing.
 *  ponytail: a spot only several packs free waits for 0 free, since it
 *  spends several homes on one spot; weighing that cost against the
 *  reserve lifts it. */
export function packForRoom(step: AuthoritativeStep): RoomPackResult {
    const world = step.world;
    if (!isSurveyedMap) return { free: Infinity, packed: null, homes: [] };
    const nowSeconds = readUnixSeconds(step);
    noteRoomOpened(world, nowSeconds);
    const spots = readGroundSpots(world);
    const standing = listPosts(world);
    const holds = readSpotHolds(spots, standing, strangerSpacing);
    const free = holds.free.length;
    if (free >= freeSpotReserve) {
        noteReserveBack(world);
        return { free, packed: null, homes: [] };
    }
    shortOn.add(world);
    const candidates = listRoomPackCandidates(world);
    //  Every other home stands after this pass, whatever its guards, so a
    //  home frees ground only where it alone reaches a spot.
    const freeing = new Set([...holds.freeing].map(({ home }) => home));
    //  The homes whose pack threw this pass, which it tries no more.
    const failed = new Set<Entity>();
    const graces =
        free < freeSpotFloor
            ? [PackTrigger.Room, PackTrigger.RoomUnderFloor]
            : [PackTrigger.Room];
    for (const trigger of graces) {
        const order = listPackOrder(
            candidates,
            nowSeconds,
            trigger === PackTrigger.RoomUnderFloor,
        );
        const places = new Map(order.map((home, index) => [home, index]));
        //  Each home's guards read once a grace, and only for a home tried.
        const readiness = new Map<Entity, boolean>();
        const isReady = (home: Entity) => {
            if (failed.has(home) || !places.has(home)) return false;
            if (!readiness.has(home)) {
                const record = findDormantHome(world, home);
                readiness.set(
                    home,
                    !(record && isKnownUnreadable(world, record)) &&
                        !findPackRefusal(world, home, trigger),
                );
            }
            return readiness.get(home)!;
        };
        for (const home of order) {
            if (!freeing.has(home) || !isReady(home)) continue;
            const failing = tryPackHomes(step, [home], trigger);
            if (failing === null) return noteRoomPacked(world, [home]);
            failed.add(failing);
        }
        if (free > 0) continue;
        const sets = listSharedReleases(
            spots,
            standing,
            strangerSpacing,
            ({ home }) => (isReady(home) ? places.get(home)! : null),
        );
        for (const set of sets) {
            const homes = set.map(({ home }) => home);
            if (homes.some((home) => failed.has(home))) continue;
            const failing = tryPackHomes(step, homes, trigger);
            if (failing === null) return noteRoomPacked(world, homes);
            failed.add(failing);
        }
    }
    if (!loggedShort.has(world)) {
        loggedShort.add(world);
        console.info(
            `The valley has ${free} free spots, under its reserve of ${freeSpotReserve}, with ${countHomes(world)} homes and none to pack for room.`,
        );
    }
    return { free, packed: null, homes: [] };
}

/** What a pass that packed `homes` in `world` answers, the reserve noted
 *  back where they freed it. */
function noteRoomPacked(world: World, homes: Entity[]): RoomPackResult {
    const free = readFreeSpots(world);
    if (free >= freeSpotReserve) noteReserveBack(world);
    return { free, packed: homes[0], homes };
}

/** Packs `homes` for room by `trigger`, all or nothing. Answers null, or
 *  the home whose pack refused or threw, with the world as it was: the
 *  room tries the next rather than fail the planting's step. */
function tryPackHomes(
    step: AuthoritativeStep,
    homes: readonly Entity[],
    trigger: PackTrigger,
): Entity | null {
    let current = homes[0];
    const done = transact(step, () => {
        for (const home of homes) {
            current = home;
            const packed = packHome(step, home, trigger);
            if ("refusal" in packed)
                throw new Error(`a home refused its pack: ${packed.refusal}`);
        }
    });
    if (done.isApplied) return null;
    const why =
        done.error instanceof Error ? done.error.message : String(done.error);
    console.error(
        homes.length === 1
            ? `A pack for room failed, so the room tries the next home: ${why}`
            : `A pack for room of ${homes.length} homes that hold one spot failed, so none packed and the room tries the next: ${why}`,
    );
    return current;
}

/** How many homes stand in `world`. */
function countHomes(world: World): number {
    let count = 0;
    readEach(world, posts, () => {
        count++;
    });
    return count;
}

//  The worlds the room has made its opening pass on.
const opened = new WeakSet<World>();

/** The slow pass for room: the room's first step on a world, and each
 *  pass of its cadence after while the last pass left the valley short,
 *  so the reserve comes back as homes become eligible. A valley with room
 *  costs nothing but the check of its cadence. */
export function packHomesForRoom(step: AuthoritativeStep) {
    if (opened.has(step.world)) {
        if (!shortOn.has(step.world)) return;
        if (!isRoomScanDue(step, "packHomesForRoom")) return;
    }
    opened.add(step.world);
    packForRoom(step);
}
