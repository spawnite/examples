import {
    addOrSetTrait,
    CommandRefusal,
    createQuery,
    defineSave,
    findEntity,
    isPlayer,
    PlayerTrait,
    readEach,
    readPlayerId,
    readUnixSeconds,
    removeTrait,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type Tick,
    type World,
} from "@spawnite/engine/core";
import {
    PieceTrait,
    readPieceCount,
    readPlacement,
} from "@spawnite/engine/building";
import { z } from "@spawnite/schema";
import { GroupRosterTrait, GroupTrait } from "../group/group";
import { LanternTrait, readLanternLight } from "../lantern/lantern";
import { LanternPieceTrait, listLanternPieces } from "../lantern/save";
import { findRunningSiege, isNightSettling } from "../night/homeNight";
import {
    homePieceFloor,
    homePieceMost,
    markHomeAllowance,
    prepareHomeCounts,
    readAllowanceRevision,
    readHomeCount,
    readHomePieceScope,
    readValleyRoom,
    reserveMost,
    valleyPieceMost,
    type ValleyRoom,
} from "./allowance";
import {
    countSleepingPieces,
    DormantHomeTrait,
    dormantPieceMost,
    findDormantHome,
    foldPieces,
    dropWakeEntries,
    isKnownUnreadable,
    isRecordReadable,
    markRecordReadable,
    readWakeEntries,
    reportUnreadableHome,
    type WakeReadBudget,
    standPieces,
    type DormantPiece,
} from "./dormant";
import { homePieces, readHomeColliders } from "./kit";
import { readEntryPlaced, type PlacedPiece } from "./layout";
import { HomePiece, isHomePiece } from "./pieces";
import {
    sleepGraceSeconds,
    sleepingPieceMost,
    sleepPiecesPerStep,
    sleepStartRoom,
    sleepStopRoom,
    wakeChecksPerStep,
    wakePiecesPerStep,
    wakeReadsPerStep,
    wakeRetryReadsPerStep,
    wakeFaultMostSeconds,
    wakeFaultSeconds,
    wakeRetryChecksPerStep,
} from "./room";
import { setWakingHomes } from "./returning";
import {
    HomeFadeTrait,
    HomeGoneTrait,
    HomeHeldTrait,
    HomeReturnTrait,
    ReturnWait,
    SleepPassTrait,
    type DormantWaitCounts,
    type WaitKind,
} from "./traits";
import {
    createGroundProbe,
    hasGroupLargeKiln,
    isSupportRefusalLine,
    listHomePieces,
    readPlacedFromEntity,
} from "./rules";
import { orderWake, rankWakeOrder } from "./wake";
import {
    canWakePieceAt,
    readWakeCharacters,
    type WakeCharacter,
} from "./wakeClearance";

//  Which homes sleep, and when: one trigger with two marks. When the
//  valley's room falls under the start mark, the longest-absent homes
//  sleep one after another until it is back at the stop mark. A home with
//  a member in the world, inside its grace, in its night, or a scene's
//  fixture never sleeps.

/** The valley's room left for absent homes: its free pieces less the
 *  seats' reserve, which holds the margin for members who leave while
 *  their homes still stand. */
export function readSleepRoom(valley: ValleyRoom): number {
    return valley.free - valley.reserve;
}

/** Whether homes go to sleep this step at `room`: under the start mark,
 *  or under the stop mark while a pass that started is still freeing. */
export function isSleepDue(room: number, isPassOpen: boolean): boolean {
    return room < (isPassOpen ? sleepStopRoom : sleepStartRoom);
}

const presentMembers = new Set<string>();
const players = createQuery(PlayerTrait);

function fillPresentMembers(world: World) {
    presentMembers.clear();
    readEach(world, players, (_, player) => {
        if (isPlayer(player)) presentMembers.add(readPlayerId(player));
    });
}

/** The Unix second `lantern`'s home had no member in the world from, or
 *  null while one is in it, for a fixture, and for a lantern with no
 *  group. A group with no exit stamp, as after a restart, counts from
 *  `roomStartSeconds`. */
function readAbsentSinceSeconds(
    lantern: Entity,
    roomStartSeconds: number,
): number | null {
    const record = lantern.get(LanternTrait);
    if (!record?.group || record.planter === "") return null;
    const members = record.group.get(GroupTrait)?.members;
    const roster = record.group.get(GroupRosterTrait);
    if (!members || !roster) return null;
    if (members.some((member) => presentMembers.has(member))) return null;
    const left = Math.max(
        roster.cleanExitAtSeconds,
        roster.disconnectAtSeconds,
    );
    return left >= 0 ? left : roomStartSeconds;
}

/** A home that may sleep, with when its members left. */
export interface SleepCandidate {
    lantern: Entity;
    absentSinceSeconds: number;
}

/** The home that sleeps next among `candidates`: the longest absent, the
 *  lower entity id first where two left in the same second. */
export function pickNextSleeper(
    candidates: readonly SleepCandidate[],
): SleepCandidate | null {
    let next: SleepCandidate | null = null;
    for (const candidate of candidates)
        if (
            !next ||
            candidate.absentSinceSeconds < next.absentSinceSeconds ||
            (candidate.absentSinceSeconds === next.absentSinceSeconds &&
                candidate.lantern.id() < next.lantern.id())
        )
            next = candidate;
    return next;
}

/** What the room keeps of its sleep on a world: the second it started,
 *  which stands in for an exit no record stamped, and whether a pass that
 *  started is still freeing room. */
interface SleepState {
    roomStartSeconds: number;
    lastPressureRevision?: number;
    lastPressureSeconds: number;
    isWaitingForSleeper?: boolean;
    nextSleepingNoticeAt: number;
}

const sleepStates = new WeakMap<World, SleepState>();

function readSleepState(world: World, nowSeconds: number): SleepState {
    let state = sleepStates.get(world);
    if (!state) {
        state = {
            roomStartSeconds: nowSeconds,
            lastPressureSeconds: -Infinity,
            nextSleepingNoticeAt: sleepingPieceMost,
        };
        sleepStates.set(world, state);
    }
    return state;
}

const dormantHomes = createQuery(DormantHomeTrait);
const homeFades = createQuery(HomeFadeTrait);
const lanterns = createQuery(LanternTrait);
const candidates: SleepCandidate[] = [];

/** The pressure pass resumes at the same mark after a checkpoint. */
export const sleepPassSave = defineSave({
    scopes: ["world"],
    version: 1,
    schema: z.object({ isOpen: z.boolean() }),
    read: ({ world }) => ({
        isOpen: world.get(SleepPassTrait)?.isOpen ?? false,
    }),
    restore: ({ world, writer }, saved) =>
        addOrSetTrait(writer, world, SleepPassTrait, saved),
});

function setSleepPass(step: AuthoritativeStep, isOpen: boolean) {
    if ((step.world.get(SleepPassTrait)?.isOpen ?? false) !== isOpen)
        addOrSetTrait(step, step.world, SleepPassTrait, { isOpen });
}

/** Fold dependants before supports, keeping the standing prefix held
 *  even if the pass stops or a member returns between batches. */
function orderFold(
    world: World,
    lantern: Entity,
    pieces: readonly Entity[],
): Entity[] {
    const placed: PlacedPiece[] = [];
    const entities: Entity[] = [];
    const stored: Entity[] = [];
    for (const piece of pieces) {
        const record = readPlacedFromEntity(piece);
        if (record) {
            entities.push(piece);
            placed.push(record);
        } else if (piece.has(PieceTrait)) stored.push(piece);
    }
    const { order, unheld } = orderWake(
        placed,
        [],
        createGroundProbe(world),
        lantern.get(TransformTrait)!.position,
    );
    return [
        ...stored,
        ...unheld.map((index) => entities[index]),
        ...order.reverse().map((index) => entities[index]),
    ];
}

//  The order the folding home's pieces go in, kept across the steps of its
//  fold while its standing pieces stay the same, so a step orders nothing
//  again. One home folds at a time.
const foldPlans = new WeakMap<
    World,
    { lantern: Entity; order: Entity[]; foldedAt: Tick }
>();
//  The tick of the last step `sleepHomes` ran, so a plan lives only across
//  consecutive folds: a pause, for a reserve, a member back or the night,
//  orders the home again.
const sleptAt = new WeakMap<World, Tick>();

function readFoldPlan(
    step: AuthoritativeStep,
    lantern: Entity,
    pieces: readonly Entity[],
): Entity[] {
    const world = step.world;
    const kept = foldPlans.get(world);
    if (kept?.lantern === lantern) {
        const order = kept.order.filter((piece) => piece.isAlive());
        const planned = new Set(order);
        if (
            order.length === pieces.length &&
            pieces.every((piece) => planned.has(piece))
        ) {
            kept.order = order;
            kept.foldedAt = step.tick;
            return order;
        }
    }
    const order = orderFold(world, lantern, pieces);
    foldPlans.set(world, { lantern, order, foldedAt: step.tick });
    return order;
}

/** Whether a piece of `pieces` is away or held by its home's night, whose
 *  return restores what the night paused, such as a kiln's clock. */
function isHeldByNight(pieces: readonly Entity[]) {
    return pieces.some(
        (piece) => piece.has(HomeGoneTrait) || piece.has(HomeHeldTrait),
    );
}

/** Includes legacy pieces whose scope the count infers from the claim. */
function listFoldPieces(world: World, lantern: Entity): Entity[] {
    const pieces = listLanternPieces(world, lantern).filter((piece) =>
        piece.has(PieceTrait),
    );
    const light = readLanternLight(world, lantern);
    if (!light) return pieces;
    const { position, radius } = light;
    for (const { entity } of listHomePieces(
        world,
        position.x,
        position.z,
        radius,
    )) {
        if (entity.get(LanternPieceTrait)?.lantern) continue;
        const record = entity.get(PieceTrait);
        if (record && readHomePieceScope({ world, entity, record }) === lantern)
            pieces.push(entity);
    }
    return pieces;
}

/** Puts the next home to sleep, a batch a step, while the valley's room
 *  is short: the longest-absent home that may sleep, its standing pieces
 *  folded into its record. */
export function sleepHomes(step: AuthoritativeStep) {
    const world = step.world;
    const last = sleptAt.get(world);
    sleptAt.set(world, step.tick);
    if (foldPlans.get(world)?.foldedAt !== last) foldPlans.delete(world);
    prepareHomeCounts(step);
    const nowSeconds = readUnixSeconds(step);
    const state = readSleepState(world, nowSeconds);
    const isPassOpen = world.get(SleepPassTrait)?.isOpen ?? false;
    // The count alone proves there is room in the common case, without
    // walking lanterns, groups or seats.
    if (
        valleyPieceMost - readPieceCount(world) - reserveMost >=
        (isPassOpen ? sleepStopRoom : sleepStartRoom)
    ) {
        setSleepPass(step, false);
        return;
    }
    const revision = readAllowanceRevision(world);
    // A change can start a pass immediately. The once-a-second check
    // also catches a grace period expiring while nobody builds.
    if (
        (!isPassOpen || state.isWaitingForSleeper) &&
        revision !== undefined &&
        revision === state.lastPressureRevision &&
        nowSeconds < state.lastPressureSeconds + 1
    )
        return;
    state.lastPressureRevision = revision;
    state.lastPressureSeconds = nowSeconds;
    const room = readSleepRoom(readValleyRoom(world));
    const due = isSleepDue(room, isPassOpen);
    setSleepPass(step, due);
    if (!due) return;
    candidates.length = 0;
    fillPresentMembers(world);
    readEach(world, lanterns, ([light], lantern) => {
        if (
            !lantern.isAlive() ||
            light.pausedAtSeconds >= 0 ||
            readHomeCount(world, lantern) === 0
        )
            return;
        const since = readAbsentSinceSeconds(lantern, state.roomStartSeconds);
        if (
            since === null ||
            nowSeconds < since + sleepGraceSeconds ||
            nightHoldsWake(world, lantern)
        )
            return;
        candidates.push({ lantern, absentSinceSeconds: since });
    });
    let next = pickNextSleeper(candidates);
    let firstFold = false;
    let foldRoom = 0;
    let pieces: Entity[] = [];
    while (next) {
        const record = findDormantHome(world, next.lantern);
        const asleep = record?.get(DormantHomeTrait)?.pieces;
        const size = Array.isArray(asleep) ? asleep.length : 0;
        //  A full or unreadable record is passed over before any read.
        if (
            size < dormantPieceMost &&
            (!record ||
                (!isKnownUnreadable(world, record) &&
                    isRecordReadable(world, record)))
        ) {
            pieces = listFoldPieces(world, next.lantern);
            if (pieces.length > 0 && !isHeldByNight(pieces)) {
                foldRoom = dormantPieceMost - size;
                firstFold = !record;
                break;
            }
        }
        candidates.splice(candidates.indexOf(next), 1);
        next = pickNextSleeper(candidates);
    }
    state.isWaitingForSleeper = next === null;
    if (!next) return;
    const batch = readFoldPlan(step, next.lantern, pieces).slice(
        0,
        Math.min(sleepPiecesPerStep, foldRoom),
    );
    markRecordReadable(
        world,
        foldPieces(step, world, next.lantern, batch, nowSeconds),
    );
    if (firstFold)
        console.info(
            `A home went to sleep, its members away ${Math.round((nowSeconds - next.absentSinceSeconds) / 60)} min, with the valley's room at ${room}.`,
        );
    const sleeping = countSleepingPieces(world);
    if (sleeping < sleepingPieceMost)
        state.nextSleepingNoticeAt = sleepingPieceMost;
    else if (sleeping >= state.nextSleepingNoticeAt) {
        console.warn(
            `${sleeping} home pieces sleep, past the ${sleepingPieceMost} the valley plans for.`,
        );
        while (state.nextSleepingNoticeAt <= sleeping)
            state.nextSleepingNoticeAt *= 2;
    }
}

type WakePlacement = ReturnType<typeof readEntryPlaced>;
interface RankedWake {
    placed: WakePlacement[];
    order: number[];
}

const rankings = new WeakMap<readonly DormantPiece[], RankedWake>();

function rankWake(
    entries: readonly DormantPiece[],
    lantern: Entity,
): RankedWake {
    const cached = rankings.get(entries);
    if (cached) return cached;
    const placed = entries.map(readEntryPlaced);
    const from = lantern.get(TransformTrait)!.position;
    const ranked = { placed, order: rankWakeOrder(placed, from) };
    rankings.set(entries, ranked);
    return ranked;
}

function forEachReturningHome(
    world: World,
    visit: (record: Entity, lantern: Entity) => void,
) {
    let hasReadPresent = false;
    readEach(world, dormantHomes, ([kept], record) => {
        const lantern = kept.lantern;
        if (!lantern?.isAlive()) return;
        if (!hasReadPresent) {
            fillPresentMembers(world);
            hasReadPresent = true;
        }
        const group = lantern.get(LanternTrait)?.group;
        if (
            group
                ?.get(GroupTrait)
                ?.members.some((member) => presentMembers.has(member))
        )
            visit(record, lantern);
    });
}

function nightHoldsWake(world: World, lantern: Entity) {
    return (
        findRunningSiege(world, lantern) ||
        isNightSettling(world, lantern) ||
        findEntity(
            world,
            homeFades,
            (fade) => fade.get(HomeFadeTrait)?.lantern === lantern,
        )
    );
}

/** Reserve room for eligible returns before building and bell commands.
 *  A blocked home keeps the last wake verdict until its next turn. */
export function reserveReturningHomes(step: AuthoritativeStep) {
    const world = step.world;
    prepareHomeCounts(step);
    const rotation = readWakeRotation(world);
    rotation.admittedAt = step.tick;
    rotation.admitted.clear();
    waiting.clear();
    forEachReturningHome(world, (record, lantern) => {
        rotation.admitted.add(record);
        if (
            rotation.records.get(record)?.isHeld === false ||
            readHomeCount(world, lantern) >= homePieceMost ||
            nightHoldsWake(world, lantern)
        )
            return;
        waiting.add(lantern);
    });
    if (setWakingHomes(world, waiting)) markHomeAllowance(world);
}

/** Stands each sleeping home a member returned to, a few pieces a step,
 *  each once what holds it stands: its first pieces up to the floor the
 *  seats reserve, and the rest while the valley has room past its
 *  reserve. The building kit judges each piece just before it stands, as
 *  a system's placing with no player: a body in its space, a piece placed
 *  in its cells meanwhile, nothing to hold it up or a full world leaves it
 *  asleep, and the pack returns what never stands. */
export function wakeHomes(step: AuthoritativeStep) {
    const world = step.world;
    wakeCharacters = undefined;
    prepareHomeCounts(step);
    waiting.clear();
    returns.clear();
    for (const queue of wakeQueues) queue.length = 0;
    activeRecords.clear();
    const rotation = readWakeRotation(world);
    const hasAdmission = rotation.admittedAt === step.tick;
    const nowSeconds = readUnixSeconds(step);
    forEachReturningHome(world, (record, lantern) => {
        const count = readHomeCount(world, lantern);
        activeRecords.add(record);
        if (nightHoldsWake(world, lantern)) {
            rememberReturn(
                { lantern, record },
                {
                    reason:
                        lantern.get(HomeReturnTrait)?.reason ?? ReturnWait.None,
                    isHeld: false,
                    spent: 0,
                },
            );
            return;
        }
        if (hasAdmission && !rotation.admitted.has(record)) {
            // The next turn admits homes folded or joined during Rules.
            rememberReturn(
                { lantern, record },
                { reason: ReturnWait.None, isHeld: true, spent: 0 },
            );
            return;
        }
        let progress = rotation.records.get(record);
        if (!progress) {
            progress = { retry: false, isHeld: true };
            rotation.records.set(record, progress);
        }
        if (nowSeconds < (progress.faultUntilSeconds ?? 0)) {
            rememberReturn(
                { lantern, record },
                { reason: ReturnWait.Unreadable, isHeld: false, spent: 0 },
            );
            return;
        }
        const queue = progress.retry ? 2 : count < homePieceFloor ? 0 : 1;
        wakeQueues[queue].push({ record, lantern, progress });
    });
    for (const record of rotation.records.keys())
        if (!activeRecords.has(record)) {
            rotation.records.delete(record);
            dropWakeEntries(world, record);
        }
    if (wakeQueues.some((queue) => queue.length > 0)) {
        const retrying = wakeQueues[2].length > 0;
        const budget = {
            checks: wakeChecksPerStep - (retrying ? wakeRetryChecksPerStep : 0),
            pieces: wakePiecesPerStep,
            read: { entries: wakeReadsPerStep },
        };
        for (let index = 0; index < 2; index++)
            rotation.after[index] = wakeQueue({
                step,
                queue: wakeQueues[index],
                budget,
                after: rotation.after[index],
                floorOnly: index === 0,
                inspectOnly: false,
            });
        if (retrying)
            rotation.after[2] = wakeQueue({
                step,
                queue: wakeQueues[2],
                budget: {
                    checks: wakeRetryChecksPerStep,
                    pieces: 0,
                    read: { entries: wakeRetryReadsPerStep },
                },
                after: rotation.after[2],
                floorOnly: false,
                inspectOnly: true,
            });
    }
    wakeCharacters = undefined;
    if (setWakingHomes(world, waiting)) markHomeAllowance(world);
    writeReturns(step, returns);
}

//  The characters a wake step's clearance reads, read at its first check:
//  nothing moves a character between two checks of one step.
let wakeCharacters: WakeCharacter[] | undefined;

/** How many of a home's pieces wait to return, and why. */
interface Return {
    waiting: number;
    reason: ReturnWait;
}

interface WakeProgress {
    nextId?: number;
    retry: boolean;
    isHeld: boolean;
    /** Failures in a row, and the Unix second the home's next turn waits for. */
    faults?: number;
    faultUntilSeconds?: number;
    capacityWait?: { entries: readonly DormantPiece[]; reason: WaitKind };
}

interface WakeCandidate {
    record: Entity;
    lantern: Entity;
    progress: WakeProgress;
}

interface WakeRotation {
    after: number[];
    records: Map<Entity, WakeProgress>;
    admittedAt?: Tick;
    admitted: Set<Entity>;
}

const rotations = new WeakMap<World, WakeRotation>();

function readWakeRotation(world: World): WakeRotation {
    let rotation = rotations.get(world);
    if (!rotation) {
        rotation = {
            after: [-1, -1, -1],
            records: new Map(),
            admitted: new Set(),
        };
        rotations.set(world, rotation);
    }
    return rotation;
}

interface WakeResult {
    isHeld: boolean;
    reason: ReturnWait;
    spent: number;
    checked?: number;
    isClear?: boolean;
}

/** Publishes the waiting state for a home even when its turn has not
 *  come this tick. */
function rememberReturn(
    { record, lantern }: Pick<WakeCandidate, "record" | "lantern">,
    result: WakeResult,
) {
    if (!record.isAlive() || !lantern.isAlive()) return;
    if (result.isHeld) waiting.add(lantern);
    const pieces = record.get(DormantHomeTrait)?.pieces;
    const left = Array.isArray(pieces) ? pieces.length : 0;
    if (left > 0 || result.reason === ReturnWait.Unreadable)
        returns.set(lantern, { waiting: left, reason: result.reason });
}

/** Whether a wait for the valley's room holds the bell and every home
 *  past its floor: only until the home's first `homePieceFloor` pieces
 *  stand, since past them the wait lasts as long as other players stay. */
function isRoomWaitHeld(world: World, lantern: Entity): boolean {
    return readHomeCount(world, lantern) < homePieceFloor;
}

function queuedReturn(world: World, candidate: WakeCandidate): WakeResult {
    const previous = candidate.lantern.get(HomeReturnTrait)?.reason;
    const reason =
        previous === ReturnWait.Unreadable
            ? previous
            : readHomeCount(world, candidate.lantern) >= homePieceMost
              ? ReturnWait.HomeFull
              : readPieceCount(world) >= valleyPieceMost
                ? ReturnWait.Room
                : candidate.progress.retry &&
                    (previous === ReturnWait.InTheWay ||
                        previous === ReturnWait.Unheld)
                  ? previous
                  : ReturnWait.None;
    return {
        reason,
        spent: 0,
        isHeld:
            (reason === ReturnWait.Room &&
                isRoomWaitHeld(world, candidate.lantern)) ||
            (reason !== ReturnWait.Room &&
                reason !== ReturnWait.HomeFull &&
                reason !== ReturnWait.Unreadable &&
                candidate.progress.isHeld),
    };
}

interface WakeBudget {
    checks: number;
    pieces: number;
    read: WakeReadBudget;
}

interface WakeQueueRequest {
    step: AuthoritativeStep;
    queue: WakeCandidate[];
    budget: WakeBudget;
    after: number;
    floorOnly: boolean;
    inspectOnly: boolean;
}

/** Resumes after the last turn in the queue. Retry turns share a subset
 *  of the check budget so they leave room for viable placements. */
function wakeQueue({
    step,
    queue,
    budget,
    after,
    floorOnly,
    inspectOnly,
}: WakeQueueRequest) {
    queue.sort((left, right) => left.lantern.id() - right.lantern.id());
    const start = queue.findIndex(({ lantern }) => lantern.id() > after);
    for (let offset = 0; offset < queue.length; offset++) {
        const candidate =
            queue[((start < 0 ? 0 : start) + offset) % queue.length];
        const checks = Math.min(wakePiecesPerStep, budget.checks);
        if ((!inspectOnly && budget.pieces === 0) || checks === 0) {
            rememberReturn(candidate, queuedReturn(step.world, candidate));
            continue;
        }
        const most = floorOnly
            ? Math.min(
                  budget.pieces,
                  homePieceFloor - readHomeCount(step.world, candidate.lantern),
              )
            : budget.pieces;
        const entriesBefore = budget.read.entries;
        const result = wakeHome(step, {
            candidate,
            most,
            checks,
            read: budget.read,
            inspectOnly,
        });
        if (result.checked || budget.read.entries < entriesBefore)
            after = candidate.lantern.id();
        budget.pieces -= result.spent;
        budget.checks -= result.checked ?? 0;
        if (result.checked)
            candidate.progress.retry = result.spent === 0 && !result.isClear;
        candidate.progress.isHeld = result.isHeld;
        noteWakeFault(step, candidate.progress, result);
        rememberReturn(candidate, result);
    }
    return after;
}

/** Sits a home out after a failed wake, a failed read, placement, spawn
 *  or restore alike, and clears the count once a piece stands. */
function noteWakeFault(
    step: AuthoritativeStep,
    progress: WakeProgress,
    result: WakeResult,
) {
    if (result.reason !== ReturnWait.Unreadable) {
        if (result.spent > 0) progress.faults = 0;
        return;
    }
    const faults = (progress.faults ?? 0) + 1;
    progress.faults = faults;
    progress.faultUntilSeconds =
        readUnixSeconds(step) +
        Math.min(wakeFaultMostSeconds, wakeFaultSeconds * 2 ** (faults - 1));
}

const waiting = new Set<Entity>();
const returns = new Map<Entity, Return>();
const wakeQueues: WakeCandidate[][] = [[], [], []];
const activeRecords = new Set<Entity>();
const returnLanterns = createQuery(HomeReturnTrait);
const done: Entity[] = [];

/** Writes each lantern's waiting pieces where they changed, and takes the
 *  count off a lantern whose home has none left asleep. */
function writeReturns(step: AuthoritativeStep, returns: Map<Entity, Return>) {
    done.length = 0;
    readEach(step.world, returnLanterns, (_, lantern) => {
        if (!returns.has(lantern)) done.push(lantern);
    });
    for (const lantern of done) removeTrait(step, lantern, HomeReturnTrait);
    for (const [lantern, next] of returns) {
        const shown = lantern.get(HomeReturnTrait);
        if (shown?.waiting !== next.waiting || shown.reason !== next.reason)
            addOrSetTrait(step, lantern, HomeReturnTrait, next);
    }
}

/** The words for the pieces that waited, by reason, for the log. */
function describeWaits(counts: DormantWaitCounts): string {
    const words: Record<WaitKind, string> = {
        [ReturnWait.Room]: "for room",
        [ReturnWait.HomeFull]: "for their home's limit",
        [ReturnWait.InTheWay]: "for a body or a piece in its space",
        [ReturnWait.Unheld]: "for a support",
    };
    const parts: string[] = [];
    for (const kind of [
        ReturnWait.Room,
        ReturnWait.HomeFull,
        ReturnWait.InTheWay,
        ReturnWait.Unheld,
    ] as const)
        if (counts[kind] > 0) parts.push(`${counts[kind]} ${words[kind]}`);
    return parts.length > 0 ? `; pieces waited: ${parts.join(", ")}` : "";
}

interface WakeDiagnostics {
    record: Entity;
    lantern: Entity;
    prepared: readonly DormantPiece[];
    waited: Map<number, WaitKind>;
    kinds: Map<number, WaitKind>;
    finished: DormantWaitCounts;
}

/** Keeps IDs only for entries still asleep. Returned entries contribute
 *  their last reason to bounded counters until the home finishes. */
function writeWakeDiagnostics(
    step: AuthoritativeStep,
    { record, lantern, prepared, waited, kinds, finished }: WakeDiagnostics,
) {
    let changed = false;
    for (const [index, kind] of waited) {
        const id = prepared[index].id;
        if (kinds.get(id) !== kind) {
            kinds.set(id, kind);
            changed = true;
        }
    }
    if (!record.isAlive()) {
        for (const kind of kinds.values()) finished[kind]++;
        const stood = readHomeCount(step.world, lantern);
        console.info(
            `A home stood again, ${stood} ${stood === 1 ? "piece" : "pieces"}${describeWaits(finished)}.`,
        );
        return;
    }
    const current = record.get(DormantHomeTrait)!;
    if (!changed && current.pieces.length === prepared.length) return;
    const remaining = new Set(current.pieces.map((piece) => piece.id));
    for (const [id, kind] of kinds)
        if (!remaining.has(id)) {
            finished[kind]++;
            kinds.delete(id);
            changed = true;
        }
    if (!changed) return;
    setTrait(step, record, DormantHomeTrait, {
        ...current,
        pieces: [...current.pieces],
        waits: [...kinds].map(([pieceId, reason]) => ({ pieceId, reason })),
        finishedWaits: finished,
    });
    //  The same entries the wake read whole.
    markRecordReadable(step.world, record);
}

/** Stands the next batch of `record`'s home where a member returned to
 *  it. Answers whether it still has pieces to stand that only the room
 *  or the batch's size held back, and why its pieces wait. */
interface WakeHomeRequest {
    candidate: WakeCandidate;
    most: number;
    checks: number;
    read: WakeReadBudget;
    inspectOnly: boolean;
}

function wakeHome(
    step: AuthoritativeStep,
    { candidate, most: batch, checks, read, inspectOnly }: WakeHomeRequest,
): WakeResult {
    const world = step.world;
    const { record, lantern, progress } = candidate;
    const kept = record.get(DormantHomeTrait)!;
    const asleep: WakeResult = {
        isHeld: false,
        reason: ReturnWait.None,
        spent: 0,
    };
    const prepared = readWakeEntries(world, record, read, homePieceMost);
    if (prepared === undefined) return queuedReturn(world, candidate);
    if (prepared === null)
        return { isHeld: false, reason: ReturnWait.Unreadable, spent: 0 };
    const count = readHomeCount(world, lantern);
    const free = Math.max(0, valleyPieceMost - readPieceCount(world));
    const floor = Math.max(0, homePieceFloor - count);
    const room =
        free <= floor || count >= homePieceMost
            ? free
            : Math.min(
                  free,
                  floor + Math.max(0, free - readValleyRoom(world).reserve),
              );
    batch = Math.min(batch, homePieceMost - count);
    const most = Math.min(batch, room);
    const capacityReason =
        count >= homePieceMost
            ? ReturnWait.HomeFull
            : room === 0
              ? ReturnWait.Room
              : null;
    const capacityWait = progress.capacityWait;
    if (
        capacityReason &&
        capacityWait?.entries === prepared &&
        capacityWait.reason === capacityReason
    )
        return {
            isHeld:
                capacityReason === ReturnWait.Room &&
                isRoomWaitHeld(world, lantern),
            reason: capacityReason,
            spent: 0,
        };

    const kinds = new Map(
        kept.waits.map(({ pieceId, reason }) => [pieceId, reason]),
    );
    const finished = { ...kept.finishedWaits };
    const waited = new Map<number, WaitKind>();
    if (capacityReason) {
        const reason = capacityReason;
        const retired: number[] = [];
        for (const [index, entry] of prepared.entries())
            if (isHomePiece(entry.piece)) waited.set(index, reason);
            else retired.push(index);
        if (
            retired.length > 0 &&
            standPieces(step, world, record, retired, { most: 0, prepared })
                .isUnreadable
        )
            return { isHeld: false, reason: ReturnWait.Unreadable, spent: 0 };
        writeWakeDiagnostics(step, {
            record,
            lantern,
            prepared,
            waited,
            kinds,
            finished,
        });
        progress.capacityWait = { entries: prepared, reason };
        return record.isAlive()
            ? {
                  isHeld:
                      reason === ReturnWait.Room &&
                      isRoomWaitHeld(world, lantern),
                  reason,
                  spent: 0,
              }
            : asleep;
    }
    progress.capacityWait = undefined;
    // Rank the work once per prepared record and resume at the saved
    // cursor for this visit. The actual support check in the kit decides
    // which entries can stand. A refused piece comes round again even
    // when its blocker changed without an event.
    const { placed, order } = rankWake(prepared, lantern);
    const start = Math.max(
        0,
        order.findIndex((index) => prepared[index].id === progress.nextId),
    );
    const selected = Array.from(
        { length: Math.min(checks, order.length) },
        (_, offset) => order[(start + offset) % order.length],
    );
    const tried = new Set<number>();
    const group = lantern.get(LanternTrait)?.group;
    let hasLargeKiln: boolean | undefined;
    const canStand = (entry: DormantPiece, index: number) => {
        tried.add(index);
        const at = placed[index];
        if (!at) return true;
        if (at.piece === HomePiece.LargeKiln) {
            hasLargeKiln ??=
                group !== null &&
                group !== undefined &&
                hasGroupLargeKiln(world, group);
            if (hasLargeKiln) {
                waited.set(index, ReturnWait.InTheWay);
                return false;
            }
        }
        const placement = readPlacement(step, {
            player: null,
            piece: homePieces[at.piece],
            cell: at.cell,
            quarterTurns: at.quarterTurns,
            variant: at.variant,
        });
        if (!placement.refusal) {
            // ponytail: the building kit checks its slot for characters.
            // Remove this guard once it checks the solids against standing characters.
            // A migrated facing only tints the piece; it shares the kit boxes.
            if (
                !canWakePieceAt(
                    entry.pose,
                    readHomeColliders(at.piece),
                    entry.parts.homeDoors?.record,
                    (wakeCharacters ??= readWakeCharacters(world)),
                )
            ) {
                waited.set(index, ReturnWait.InTheWay);
                return false;
            }
            if (at.piece === HomePiece.LargeKiln) hasLargeKiln = true;
            return true;
        }
        const lacksSupport = isSupportRefusalLine(placement.detail);
        waited.set(
            index,
            placement.refusal === CommandRefusal.WorldFull
                ? ReturnWait.Room
                : lacksSupport
                  ? ReturnWait.Unheld
                  : ReturnWait.InTheWay,
        );
        return false;
    };
    if (inspectOnly) {
        for (const index of selected) {
            const entry = prepared[index];
            try {
                if (!canStand(entry, index)) continue;
            } catch {
                const version = entry.parts.pieces?.version ?? "unknown";
                reportUnreadableHome(
                    world,
                    record,
                    `placement inspection failed for pieces at version ${version}`,
                );
                return {
                    isHeld: false,
                    reason: ReturnWait.Unreadable,
                    spent: 0,
                    checked: tried.size,
                };
            }
            // The newly clear entry joins the ordinary queue next step,
            // with the same below-floor priority as every other home.
            progress.nextId = prepared[index].id;
            writeWakeDiagnostics(step, {
                record,
                lantern,
                prepared,
                waited,
                kinds,
                finished,
            });
            return {
                isHeld: true,
                reason: ReturnWait.None,
                spent: 0,
                checked: tried.size,
                isClear: true,
            };
        }
    }
    const { isStopped, isUnreadable, spent } = inspectOnly
        ? { isStopped: false, isUnreadable: false, spent: 0 }
        : standPieces(step, world, record, selected, {
              most,
              prepared,
              canStand,
          });
    const checked = tried.size;
    if (isUnreadable)
        return { isHeld: false, reason: ReturnWait.Unreadable, spent, checked };
    const traversed = isStopped ? checked : selected.length;
    progress.nextId =
        order.length > 0
            ? prepared[order[(start + traversed) % order.length]].id
            : undefined;
    const isHomeFull =
        record.isAlive() && readHomeCount(world, lantern) >= homePieceMost;
    if (isHomeFull)
        for (const index of prepared.keys())
            if (!tried.has(index)) waited.set(index, ReturnWait.HomeFull);
    //  A batch that used the last of the room leaves the rest waiting for
    //  room, whether or not it reached another entry first.
    const isRoomSpent = (isStopped && room < batch) || spent >= room;
    if (isRoomSpent)
        for (const index of prepared.keys())
            if (!tried.has(index)) waited.set(index, ReturnWait.Room);
    writeWakeDiagnostics(step, {
        record,
        lantern,
        prepared,
        waited,
        kinds,
        finished,
    });
    const left = record.isAlive()
        ? record.get(DormantHomeTrait)!.pieces.length
        : 0;
    const reasons = new Set(kinds.values());
    //  Stopped by the batch rather than the room, the rest is queued.
    const isQueued =
        !isRoomSpent && (left > kinds.size || (isStopped && room >= batch));
    return {
        spent,
        checked,
        isHeld:
            !isHomeFull &&
            (isQueued ||
                (reasons.has(ReturnWait.Room) &&
                    isRoomWaitHeld(world, lantern))),
        reason: isHomeFull
            ? ReturnWait.HomeFull
            : reasons.has(ReturnWait.InTheWay)
              ? ReturnWait.InTheWay
              : reasons.has(ReturnWait.Room)
                ? ReturnWait.Room
                : reasons.has(ReturnWait.Unheld)
                  ? ReturnWait.Unheld
                  : ReturnWait.None,
    };
}
