import {
    CastEnd,
    CastEndedEvent,
    CastingTrait,
} from "@spawnite/engine/abilities";
import {
    addOrSetTrait,
    addTrait,
    Audience,
    characterMovementSettings,
    ChaseTrait,
    createQuery,
    defineTrait,
    destroy,
    editTrait,
    HealthTrait,
    LastHitTrait,
    MovementTrait,
    Reach,
    readEach,
    readEvents,
    readField,
    readGameSeconds,
    readRespawnCount,
    readSecondsUntil,
    readTeleportCount,
    readTickIndex,
    readTickRate,
    removeTrait,
    setTrait,
    spawn,
    TransformTrait,
    turnTowards,
    UpperBodyClipTrait,
    VelocityTrait,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
    type ReadonlyQuaternion,
    type ReadonlyVector3,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { recordedHitClipSeconds } from "../creatures/shadeHits";
import { isFlinching, isRecordedHitShown } from "../creatures/flinch";
import {
    commonBite,
    commonBiteDeep,
    isClawing,
    lungeAt,
    readWay,
    ShadeStrikeTrait,
} from "./claw";
import {
    CommonFeintTrait,
    CommonRingTrait,
    DeepNoticeHoldTrait,
    freeTurn,
    holdsTurn,
    isFeinting,
    isOnOpenSide,
    readTurnOpenAtSeconds,
    ShadeKind,
    ShadeTrait,
    TellClockTrait,
    turnSlots,
    type TellClock,
} from "./shades";
import { readNightKnobs } from "./knobs";
import { commonPlaces, commonPlant, readBeatSlots } from "./table";

//  A common's beat on a player, once the owner of its hunt (the Deep's, or
//  any other) names the player with `huntOnBeat`. The player's tell clock
//  hands out turns to bite, a few at once, the stagger apart and from
//  different sides: a common with a turn brakes in, plants, tells and
//  lunges at its release, and the rest hold places round the player that
//  keep moving, out past its brake. Turns go among every common hunting
//  the player, on the beat or not, so one whose owner steers its own chase
//  still takes its turn. Dishonored 2's melee slots, God of War's attack
//  tokens and Vermintide's and Darktide's slots ration a crowd's attacks
//  on one player the same way.

/** On a common whose hunt's owner hands its chase to the beat: the player
 *  it hunts, null while it hunts none. Every page reads it for the hunt,
 *  since a waiting common's chase names a place no page holds. */
export const CommonHuntTrait = defineTrait(
    "nightCommonHunt",
    { quarry: null as Entity | null },
    { entities: ["quarry"] },
);

/** On a common through its lunge's follow-through: the player it lunged
 *  at, the game seconds the hold ends at, and whether its chase turned it
 *  to its movement before, handed back after. The room's own, so the hold
 *  outlives a hunt that points the chase elsewhere, and a checkpoint. */
export const CommonLungeTrait = defineTrait(
    "nightCommonLunge",
    {
        quarry: null as Entity | null,
        untilAtSeconds: -1,
        orientToMovement: true,
    },
    { reach: Reach.Authority, entities: ["quarry"] },
);

/** The beat's one entry: `common` hunts `quarry`, a player's character
 *  with its tell clock, on the beat, which steers its chase from the
 *  next step, or hunts nobody on it with null, its chase its owner's
 *  again. The owner keeps calling `strikeAt` at the player each tick, as
 *  for any blow. */
export function huntOnBeat(
    writer: EntityAuthority,
    common: Entity,
    quarry: Entity | null,
) {
    const hunt = common.get(CommonHuntTrait);
    if (!hunt) {
        if (quarry) addTrait(writer, common, CommonHuntTrait, { quarry });
        return;
    }
    if (hunt.quarry !== quarry)
        setTrait(writer, common, CommonHuntTrait, { quarry });
}

//  ponytail: the engine's chase takes an entity alone, so each waiting
//  common's place is an unseen entity moved each step; a point destination
//  for the chase would let the creature pick the target point directly.
/** A point a waiting common walks to, and the common, so a point whose
 *  common is gone, or holds another, goes. The room's alone. */
export const CommonPlaceTrait = defineTrait(
    "nightCommonPlace",
    { owner: null as Entity | null },
    { reach: Reach.Authority, entities: ["owner"] },
);

/** Metres from its place a waiting common stops at. */
const placeReach = 0.2;
/** Metres a waiting common must move on its way to its place within
 *  `stuckSeconds`, or it turns and goes the other way round. */
const stuckMetres = 0.05;
const stuckSeconds = 0.2;
/** Metres a second a waiting common gains on its place for each metre past
 *  the sway's lead it stands from it: it closes on a place far off at its
 *  run and follows one ahead of it at the sway's pace. */
const placeCatchUp = 3;
/** Metres a second a waiting common gains for each metre it stands
 *  farther from its player than its place's ring and the sway's lead, so
 *  it keeps within a turn's reach of a player who jogs off: twice the
 *  place's own, which holds it about 5.25 m behind a jogger on the hold
 *  ring, short of the 5.5 m a turn reaches. */
const behindCatchUp = 2 * placeCatchUp;
/** Seconds ahead along its ring a waiting common's place leads it on its
 *  way to its slot, at the step's speed. */
const placeLeadSeconds = 0.5;
/** The least metres a second a braking common slows to, so it never
 *  creeps the last of its way in. */
const brakeLeastSpeed = 1.5;
/** Metres of arc between two neighbouring places on a ring. */
const placeGap = 1.5;
/** Metres along its ring a place sways either way about its spot, and the
 *  seconds of one sway there and back, at an even pace that turns at once,
 *  so a common that reached its place still moves. Two neighbours a
 *  `placeGap` apart, each swayed toward the other, still stand a body's
 *  width apart. */
const swayMetres = 0.35;
const swaySeconds = 2.4;
/** Metres the place leads its common in the sway's way, past `placeReach`,
 *  so the common walks behind it and never reaches it and stops. */
const swayLead = 0.4;
/** Metres a front common keeps from another of the front in its sway's
 *  way: it sways back the other way nearer than this. */
const swayClear = 0.9;

/** One waiting common's place: the player it waits on, its slot round
 *  the player, the way round it walks there, 1 or -1, or 0 for the
 *  nearer, and the point it walks to. */
interface Place {
    quarry: Entity;
    slot: number;
    way: number;
    point: Entity;
    /** Game seconds the common took it at. */
    heldAtSeconds: number;
}

/** On a waiting common: its place round its player, the slot, the unseen
 *  point it walks, and the game seconds it took the place. The room's own,
 *  so a checkpoint keeps each place with its point. */
export const CommonWaitTrait = defineTrait(
    "nightCommonWait",
    {
        quarry: null as Entity | null,
        slot: 0,
        way: 0,
        /** Where it stood at the last step, the metres its feet walked
         *  since it last made headway, and the game seconds it did. */
        x: 0,
        z: 0,
        walked: 0,
        movedAtSeconds: 0,
        /** Whether it stood on its place at the last step, and the game
         *  seconds it came onto it, -1 while on its way. */
        isThere: false,
        thereAtSeconds: -1,
        point: null as Entity | null,
        heldAtSeconds: 0,
    },
    { reach: Reach.Authority, entities: ["quarry", "point"] },
);

/** On a common whose turn lapsed untold: the game seconds it did, so the
 *  next turn goes to another that can tell first. The room's own. */
const CommonLapseTrait = defineTrait(
    "nightCommonLapse",
    { atSeconds: -1 },
    { reach: Reach.Authority },
);

/** `common`'s place, none where it holds none or its point is gone. Read
 *  field by field, as the beat reads it for each common several times a
 *  step and `get` copies the whole record each time. */
function readPlace(common: Entity): Place | undefined {
    const quarry = readField(common, CommonWaitTrait, "quarry");
    const point = quarry && readLivePoint(common);
    if (!quarry || !point) return undefined;
    return {
        quarry,
        slot: readField(common, CommonWaitTrait, "slot") ?? 0,
        way: readField(common, CommonWaitTrait, "way") ?? 0,
        point,
        heldAtSeconds: readField(common, CommonWaitTrait, "heldAtSeconds") ?? 0,
    };
}

/** The point of `common`'s wait record, null where it is gone. */
function readLivePoint(common: Entity) {
    const point = readField(common, CommonWaitTrait, "point");
    return point?.isAlive() ? point : null;
}

/** The player of `common`'s place, as `readPlace` reads it, with no record
 *  made. */
function readPlaceQuarry(common: Entity) {
    const quarry = readField(common, CommonWaitTrait, "quarry");
    return quarry && readLivePoint(common) ? quarry : null;
}

/** Metres across the ground from `common` to the place it waits on round
 *  its player, or undefined where it holds none. */
export function readPlaceGap(common: Entity) {
    const point = readField(common, CommonWaitTrait, "quarry")
        ? readLivePoint(common)?.get(TransformTrait)?.position
        : undefined;
    const at = common.get(TransformTrait)?.position;
    return point && at ? Math.hypot(point.x - at.x, point.z - at.z) : undefined;
}

/** The player `common` hunts: the one its beat holds it on, else its
 *  chase's target. What the hunt's owner reads as the player it hunts,
 *  since a waiting common's chase names its place. */
export function readCommonQuarry(common: Entity) {
    const quarry = common.get(CommonHuntTrait)?.quarry;
    if (quarry) return quarry;
    const target = common.get(ChaseTrait)?.target ?? null;
    if (target && !target.has(CommonPlaceTrait)) return target;
    return readPlaceQuarry(common);
}

/** Whether `common` hunts on the beat, its chase the beat's. */
const isOnBeat = (common: Entity) => !!common.get(CommonHuntTrait)?.quarry;

const commons = createQuery(ShadeTrait, ChaseTrait, TransformTrait);
const forward = new Vector3();
const toward = new Vector3();
const turn = new Quaternion();
const restFacing = new Vector3(0, 0, -1);

//  The commons on each player this step, gathered in place.
const onQuarry = new Map<Entity, Entity[]>();
const spareLists: Entity[][] = [];

/** Steps every common's beat on a player whose tell clock it reads: run
 *  after its hunt's owner and the light's pace, before anything that
 *  holds a creature still, such as a flinch, and the engine's chase and
 *  cast. */
export function stepCommonBeats(step: AuthoritativeStep) {
    gatherCommons(step);
    pressCount = 0;
    for (const [quarry, list] of onQuarry) {
        noteFeet(step, quarry);
        pickTurns(step, quarry, list);
        const clock = quarry.get(TellClockTrait);
        if (!clock) continue;
        gatherPressing(step, quarry, list, clock);
        holdPlaces(step, quarry, list, clock);
        for (const common of list) stepCommon(step, common, quarry, clock);
    }
    freeParkedTurns(step);
    sweepPlaces(step);
}

const clocks = createQuery(TellClockTrait);

/** Frees each untold turn on the clock of a player no common hunts this
 *  step, as when its holder turned to another before its tell. A tell
 *  under way keeps its turn until it ends. */
function freeParkedTurns(step: AuthoritativeStep) {
    readEach(step.world, clocks, ([clock], quarry) => {
        if (onQuarry.has(quarry)) return;
        for (const slot of turnSlots)
            if (
                clock[slot.turn]
                    ? clock[slot.tell] < 0
                    : clock[slot.at] >= 0 || clock[slot.tell] >= 0
            )
                freeTurn(step, quarry, slot);
    });
}

/** Gathers each living common whose hunt names a player with a tell
 *  clock, by that player. */
function gatherCommons(step: AuthoritativeStep) {
    for (const list of onQuarry.values()) {
        list.length = 0;
        spareLists.push(list);
    }
    onQuarry.clear();
    readEach(step.world, commons, ([shade, chase], entity) => {
        if (shade.kind !== ShadeKind.Shade) return;
        if ((entity.get(HealthTrait)?.current ?? 1) <= 0) return;
        let quarry = entity.get(CommonHuntTrait)?.quarry ?? chase.target;
        if (quarry?.has(CommonPlaceTrait)) quarry = readPlaceQuarry(entity);
        if (!quarry?.isAlive() || !quarry.has(TellClockTrait)) return;
        let list = onQuarry.get(quarry);
        if (!list) onQuarry.set(quarry, (list = spareLists.pop() ?? []));
        list.push(entity);
    });
}

/** On a player's character a common hunts: where its feet stood at the
 *  beat's last step and that step's number, its pace over the step
 *  before, and the teleports and respawns it had then. The room's own,
 *  so a checkpoint keeps it. */
export const QuarryFeetTrait = defineTrait(
    "nightQuarryFeet",
    {
        x: 0,
        z: 0,
        atSeconds: -1,
        atTick: -1,
        paceX: 0,
        paceZ: 0,
        teleports: 0,
        respawns: 0,
    },
    { reach: Reach.Authority },
);

/** Notes where `quarry` stands this step and its pace over the step
 *  before: what its feet moved, not what its movement asked, so a player
 *  pressing into a wall reads as standing. A teleport, a respawn, a span
 *  of no time, or a place noted before the step before, as when no common
 *  hunted the player for a while, reads as no pace. */
function noteFeet(step: AuthoritativeStep, quarry: Entity) {
    const at = quarry.get(TransformTrait)?.position;
    if (!at) return;
    const now = readGameSeconds(step);
    const tick = readTickIndex(step.tick);
    const teleports = readTeleportCount(quarry);
    const respawns = readRespawnCount(quarry);
    const seen = quarry.get(QuarryFeetTrait);
    const seconds = seen ? now - seen.atSeconds : 0;
    const isPaced =
        !!seen &&
        seen.atTick === tick - 1 &&
        seconds > 0 &&
        seen.teleports === teleports &&
        seen.respawns === respawns;
    addOrSetTrait(step, quarry, QuarryFeetTrait, {
        x: at.x,
        z: at.z,
        atSeconds: now,
        atTick: tick,
        paceX: isPaced ? (at.x - seen.x) / seconds : 0,
        paceZ: isPaced ? (at.z - seen.z) / seconds : 0,
        teleports,
        respawns,
    });
}

/** Metres a second `quarry` moves away from `from`, nothing where it
 *  stands or comes on, read on its current bearing. */
function readFleeingSpeed(quarry: Entity, from: { x: number; z: number }) {
    const at = quarry.get(TransformTrait)?.position;
    const feet = quarry.get(QuarryFeetTrait);
    if (!at || !feet) return 0;
    const away = Math.hypot(at.x - from.x, at.z - from.z);
    if (away <= 0) return 0;
    return Math.max(
        0,
        (feet.paceX * (at.x - from.x) + feet.paceZ * (at.z - from.z)) / away,
    );
}

/** Metres on the ground between two entities, Infinity where one has no
 *  place. */
function measureAway(from: Entity, to: Entity) {
    const a = from.get(TransformTrait)?.position;
    const b = to.get(TransformTrait)?.position;
    return a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity;
}

/** Whether `common` may take a turn: neither resting after its bite nor
 *  flinching. */
const isReady = (step: AuthoritativeStep, common: Entity) =>
    !isClawing(common) && !isFlinching(step, common);

//  The commons of the player `stepCommonBeats` is on that wait at their
//  plant this step.
const pressing: Entity[] = [];

/** The most of `list` that stand at their player at once: as many as may
 *  tell together and `commonPlaces.frontSpare` more, so the turns run on
 *  through the front's rests and a crowd never pins the player. */
function readFrontMost(step: AuthoritativeStep, list: readonly Entity[]) {
    const { beat } = readNightKnobs(step.world);
    let slots = 0;
    for (const common of list)
        slots = Math.max(
            slots,
            readBeatSlots(
                beat,
                readField(common, CommonRingTrait, "ring") ?? 1,
            ),
        );
    return slots + commonPlaces.frontSpare;
}

/** Whether `common` waits at `quarry` rather than on a place: it has
 *  bitten and stands within a turn's reach, or came nearer than a place. */
const isInFront = (common: Entity, quarry: Entity) =>
    isOnBeat(common) &&
    !common.has(CommonWaitTrait) &&
    !common.has(DeepNoticeHoldTrait) &&
    measureAway(common, quarry) <
        ((readField(common, ShadeStrikeTrait, "restEndAtSeconds") ?? -1) >= 0
            ? turnReach
            : commonPlaces.pressFrom);

/** Whether `common` holds a turn on `clock`, or tells. */
const isOnTurn = (clock: TellClock, common: Entity) =>
    holdsTurn(clock, common) || common.has(CastingTrait);

/** Gathers the commons of `list` that wait at their plant rather than on
 *  a place: those that have bitten, until the player leaves them behind, and
 *  those so near that a place would walk them away, the front's most in
 *  all. One already there keeps its spot until another stands
 *  `commonPlaces.frontKeep` nearer, so none walks off after its bite. */
function gatherPressing(
    step: AuthoritativeStep,
    quarry: Entity,
    list: Entity[],
    clock: TellClock,
) {
    pressing.length = 0;
    let most = readFrontMost(step, list);
    for (const common of list) {
        if (isOnTurn(clock, common)) most -= 1;
        else if (
            isInFront(common, quarry) ||
            (common.has(CommonWaitTrait) &&
                isOnBeat(common) &&
                measureAway(common, quarry) < commonPlaces.pressFrom)
        )
            pressing.push(common);
    }
    if (pressing.length <= most) return;
    //  Each rank measured once, not at each comparison of the sort.
    pressRanks.clear();
    for (const common of pressing)
        pressRanks.set(
            common,
            measureAway(common, quarry) -
                (common.has(CommonWaitTrait) ? 0 : commonPlaces.frontKeep),
        );
    pressing.sort(comparePressRanks);
    pressing.length = Math.max(0, most);
}

//  Each pressing common's rank for the sort, written in place.
const pressRanks = new Map<Entity, number>();

function comparePressRanks(a: Entity, b: Entity) {
    return (
        (pressRanks.get(a) ?? 0) - (pressRanks.get(b) ?? 0) || a.id() - b.id()
    );
}

/** Seconds after its release a common holds its way through its lunge:
 *  the shove's 90%. */
const lungeHoldSeconds = 0.3;

/** Seconds a common waits on its place before the clock's pick feints
 *  it. */
const feintAfterSeconds = 0.5;

/** Metres from its place's point within which a common counts as on its
 *  place for its feint: the sway's lead and a little more. */
const feintOnPlaceMetres = 1;

/** Seconds a common holds its turn without starting its tell before the
 *  turn passes on, as when its way in is blocked. */
const turnLapseSeconds = 3;

/** Metres from its player within which a common may be handed a turn:
 *  its hold ring's and a metre. One farther out runs to its place first,
 *  so it never holds a turn its run in outlasts, then turns back out. */
const turnReach = commonPlaces.holdRadius + 1;

/** Whether `common` may be handed a turn on `quarry`'s clock now, in
 *  place of `except`'s where one is named: it holds none, is ready and
 *  within the turn's reach, stands in front or finds room there, and, where
 *  its ring takes more than one turn, stands on an open side. */
function isEligible(
    step: AuthoritativeStep,
    quarry: Entity,
    clock: TellClock,
    common: Entity,
    isFrontFull: boolean,
    except: Entity | null = null,
) {
    if (holdsTurn(clock, common) || !isReady(step, common)) return false;
    if (common.has(CommonWaitTrait)) {
        if (isFrontFull) return false;
        //  A waiting common needs its whole feint before it closes.
        //  This tick's hit is known here, but its recoil is recorded
        //  after the pick. Leave the turn open until the recoil ends.
        const now = readGameSeconds(step);
        const justHit = readField(common, LastHitTrait, "atSeconds") === now;
        const recoil = readField(common, UpperBodyClipTrait, "atSeconds") ?? -1;
        const isRecoiling =
            recoil >= 0 &&
            readSecondsUntil(step, recoil + recordedHitClipSeconds) > 0;
        if ((justHit || isRecoiling) && willFeint(common, now)) return false;
    }
    if (measureAway(common, quarry) > turnReach) return false;
    const beat = readNightKnobs(step.world).beat;
    const slots = readBeatSlots(
        beat,
        readField(common, CommonRingTrait, "ring") ?? 1,
    );
    return (
        slots <= 1 ||
        isOnOpenSide(common, quarry, clock, beat.sideRadians, { except })
    );
}

/** Whether `common` lost a turn untold within the last lapse. */
function isLapsed(step: AuthoritativeStep, common: Entity) {
    const at = readField(common, CommonLapseTrait, "atSeconds") ?? -1;
    return at >= 0 && readGameSeconds(step) - at < turnLapseSeconds;
}

/** Whether `kept`, handed its turn in its notice's pause for want of
 *  another, now gives it to a common of `list` that could take it in its
 *  place and is not pausing, with room for it on its own ring's count. */
function isOutwaited(
    step: AuthoritativeStep,
    quarry: Entity,
    clock: TellClock,
    kept: Entity,
    list: readonly Entity[],
    isFrontFull: boolean,
) {
    if (!kept.has(DeepNoticeHoldTrait)) return false;
    const beat = readNightKnobs(step.world).beat;
    let others = 0;
    for (const { turn } of turnSlots)
        if (clock[turn] && clock[turn] !== kept) others++;
    for (const common of list)
        if (
            !common.has(DeepNoticeHoldTrait) &&
            others <
                readBeatSlots(
                    beat,
                    readField(common, CommonRingTrait, "ring") ?? 1,
                ) &&
            isEligible(step, quarry, clock, common, isFrontFull, kept)
        )
            return true;
    return false;
}

/** Hands out the turns on `quarry`'s clock among `list`, every common
 *  hunting the player, on the beat or not. It keeps each turn whose common
 *  tells, or runs in ready within its lapse, and frees the rest. Once the
 *  clock opens a turn, it gives it to the nearest ready common on an open
 *  side, which half-rears as it is chosen where it waited on its place. */
function pickTurns(step: AuthoritativeStep, quarry: Entity, list: Entity[]) {
    if (!quarry.has(TellClockTrait)) return;
    const now = readGameSeconds(step);
    const { sideRadians } = readNightKnobs(step.world).beat;
    //  With its front full, a common waiting on a place waits for room.
    const before = quarry.get(TellClockTrait);
    let front = 0;
    if (before)
        for (const common of list)
            if (isOnTurn(before, common) || isInFront(common, quarry)) front++;
    const isFrontFull = !!before && front >= readFrontMost(step, list);
    let held = 0;
    for (const slot of turnSlots) {
        const { turn, at, tell } = slot;
        //  As it stands, a turn freed before this one on the step gone.
        const seen = quarry.get(TellClockTrait);
        if (!seen) continue;
        const common = seen[turn];
        //  A slot whose common was destroyed since the clocks settled, as
        //  a siege's advance destroys one, frees with its times.
        if (!common) {
            if (seen[at] >= 0 || seen[tell] >= 0) freeTurn(step, quarry, slot);
            continue;
        }
        const isTelling = common.has(CastingTrait);
        const isLapsing =
            !isTelling && seen[tell] < 0 && now - seen[at] >= turnLapseSeconds;
        //  A common that came round beside a tell under way, as round a
        //  rock, gives its untold turn up rather than tell from that side.
        const isKept =
            list.includes(common) &&
            (isTelling ||
                (seen[tell] < 0 &&
                    isReady(step, common) &&
                    !isLapsing &&
                    !isOutwaited(
                        step,
                        quarry,
                        seen,
                        common,
                        list,
                        isFrontFull,
                    ) &&
                    isOnOpenSide(common, quarry, seen, sideRadians, {
                        isTellingOnly: true,
                    })));
        if (isKept) held += 1;
        else {
            freeTurn(step, quarry, slot);
            if (isLapsing && common.isAlive())
                addOrSetTrait(step, common, CommonLapseTrait, {
                    atSeconds: now,
                });
        }
    }
    const clock = quarry.get(TellClockTrait);
    if (
        !clock ||
        readSecondsUntil(
            step,
            readTurnOpenAtSeconds(clock, commonPlaces.feintSeconds),
        ) > 0
    )
        return;
    //  The nearest ready one, and one in its notice's pause only where no
    //  other is ready, so a common that has just noticed the player holds
    //  no pack's turn.
    const beat = readNightKnobs(step.world).beat;
    let next: Entity | null = null;
    let nearest = Infinity;
    //  The worse the rank, the later its pick: 0 waiting on a place with
    //  room in front, 1 ready, 2 its last turn lapsed untold, 3 in its
    //  notice's pause.
    let nextRank = 4;
    let nextSlots = 1;
    for (const common of list) {
        if (!isEligible(step, quarry, clock, common, isFrontFull)) continue;
        const slots = readBeatSlots(
            beat,
            readField(common, CommonRingTrait, "ring") ?? 1,
        );
        if (held >= slots) continue;
        const rank = common.has(DeepNoticeHoldTrait)
            ? 3
            : isLapsed(step, common)
              ? 2
              : common.has(CommonWaitTrait)
                ? 0
                : 1;
        const away = measureAway(common, quarry);
        if (rank < nextRank || (rank === nextRank && away < nearest)) {
            nearest = away;
            next = common;
            nextRank = rank;
            nextSlots = slots;
        }
    }
    const free = turnSlots.find(({ turn }) => !clock[turn]);
    if (!next || !free) return;
    setTrait(step, quarry, TellClockTrait, {
        [free.turn]: next,
        [free.at]: now,
        [free.tell]: -1,
        pickAtSeconds: now,
        slots: nextSlots,
        staggerSeconds: beat.staggerSeconds,
    });
    if (willFeint(next, now))
        addOrSetTrait(step, next, CommonFeintTrait, { atSeconds: now });
}

/** Keeps each waiting common of `list` on a place round `quarry`, the
 *  hold ring's first, the one waiting farthest out moving in as a nearer
 *  place frees. */
function holdPlaces(
    step: AuthoritativeStep,
    quarry: Entity,
    list: Entity[],
    clock: TellClock,
) {
    //  A new set each call: an old one emptied in place takes its new
    //  table in the old generation, which only a full collection frees.
    const taken = new Set<number>();
    for (const common of list) {
        const place = readPlace(common);
        if (!place) continue;
        if (
            holdsTurn(clock, common) ||
            pressing.includes(common) ||
            common.has(CastingTrait) ||
            place.quarry !== quarry ||
            !isOnBeat(common)
        )
            dropPlace(step, common);
        else taken.add(place.slot);
    }
    for (const common of list) {
        //  Through its lunge's follow-through it stands where the shove
        //  carries it, and takes its place after.
        if (
            holdsTurn(clock, common) ||
            pressing.includes(common) ||
            common.has(CastingTrait) ||
            common.has(CommonLungeTrait) ||
            common.has(DeepNoticeHoldTrait) ||
            !isOnBeat(common)
        )
            continue;
        const place = readPlace(common);
        if (place) {
            const nearer = readMoveInSlot(place.slot, taken);
            if (nearer >= 0) {
                taken.delete(place.slot);
                setTrait(step, common, CommonWaitTrait, {
                    slot: nearer,
                    way: 0,
                });
                taken.add(nearer);
            }
            continue;
        }
        const slot = readNearestSlot(common, quarry, taken);
        taken.add(slot);
        //  A point its checkpoint lost, or none: a new one.
        const lost = common.get(CommonWaitTrait)?.point;
        if (lost?.isAlive()) destroy(step, lost);
        addOrSetTrait(step, common, CommonWaitTrait, {
            quarry,
            slot,
            way: 0,
            x: 0,
            z: 0,
            walked: 0,
            movedAtSeconds: readGameSeconds(step),
            isThere: false,
            thereAtSeconds: -1,
            heldAtSeconds: readGameSeconds(step),
            point: spawn(step, {
                position: [0, 0, 0],
                traits: [CommonPlaceTrait({ owner: common })],
                visibility: Audience.Nobody,
            }),
        });
    }
}

/** The free slot round `quarry` nearest `common`'s own bearing, so
 *  commons coming in take the places on their own side and never walk
 *  across each other to theirs. */
function readNearestSlot(
    common: Entity,
    quarry: Entity,
    taken: ReadonlySet<number>,
) {
    const centre = quarry.get(TransformTrait);
    const from = common.get(TransformTrait)?.position;
    const bearing =
        centre && from
            ? Math.atan2(
                  from.z - centre.position.z,
                  from.x - centre.position.x,
              ) - readBackRadians(centre.rotation)
            : 0;
    return pickNearestSlot(taken, bearing);
}

/** The free slot nearest `bearing`, radians round from the player's
 *  back, among the slots up to one past those taken on either side, the
 *  nearest ring of them with a vacancy first, so the hold ring fills
 *  before a ring farther out takes anyone. */
//  ponytail: a late common takes the nearest of the next spread places,
//  so on a sparse ring it may walk round to one off its own side. A pick
//  from any free place sent a waiting one round the player and under its
//  plant in the beat's test. Crowd steering would let it
//  walk around the plant.
export function pickNearestSlot(taken: ReadonlySet<number>, bearing: number) {
    const count = taken.size + 2;
    for (let from = 0; from < count; from += placesRound) {
        const to = Math.min(from + placesRound, count);
        const slot = pickSlotBetween(from, to, taken, bearing);
        if (slot >= 0) return slot;
    }
    return -1;
}

/** The free slot from `from` up to `to` nearest `bearing`, -1 for none. */
function pickSlotBetween(
    from: number,
    to: number,
    taken: ReadonlySet<number>,
    bearing: number,
) {
    let nearest = -1;
    let least = Infinity;
    for (let slot = from; slot < to; slot++) {
        if (taken.has(slot)) continue;
        let turnBy = readSlotRadians(slot) - bearing;
        turnBy = Math.abs(Math.atan2(Math.sin(turnBy), Math.cos(turnBy)));
        if (turnBy < least) {
            least = turnBy;
            nearest = slot;
        }
    }
    return nearest;
}

/** The slot nearer in that a common waiting on `slot`, a ring past the
 *  hold ring, moves to once one frees, nearest its own bearing, or -1
 *  where it stays. */
export function readMoveInSlot(slot: number, taken: ReadonlySet<number>) {
    if (slot < placesRound) return -1;
    const nearer = pickNearestSlot(taken, readSlotRadians(slot));
    return readSlotRadius(nearer) < readSlotRadius(slot) ? nearer : -1;
}

/** Metres from the player `slot` stands, and the radians round from the
 *  player's back, for a test. */
export const readSlotPlace = (slot: number) => ({
    radius: readSlotRadius(slot),
    radians: readSlotRadians(slot),
});

/** Radians round the player from the world's x axis to the point behind
 *  the player's character facing `rotation`. */
function readBackRadians(rotation: ReadonlyQuaternion) {
    forward.copy(restFacing).applyQuaternion(rotation);
    return Math.atan2(-forward.z, -forward.x);
}

/** Drops `common`'s place, and its point. */
function dropPlace(step: AuthoritativeStep, common: Entity) {
    const point = common.get(CommonWaitTrait)?.point;
    if (point?.isAlive()) destroy(step, point);
    if (common.has(CommonWaitTrait)) removeTrait(step, common, CommonWaitTrait);
}

const waiting = createQuery(CommonWaitTrait);
/** The waiting commons whose place goes this step, dropped after the
 *  walk. */
const leaving: Entity[] = [];

/** Drops the place of each common no longer on its player's beat. */
function sweepPlaces(step: AuthoritativeStep) {
    readEach(step.world, waiting, ([wait], common) => {
        const quarry = wait.quarry;
        if (!quarry || !onQuarry.get(quarry)?.includes(common))
            leaving.push(common);
    });
    for (const common of leaving) dropPlace(step, common);
    leaving.length = 0;
    //  A point whose common was destroyed before this sweep, as a camp's
    //  eviction destroys it, or which its common no longer holds.
    readEach(step.world, points, ([{ owner }], point) => {
        if (!owner?.isAlive() || owner.get(CommonWaitTrait)?.point !== point)
            orphans.push(point);
    });
    for (const point of orphans) destroy(step, point);
    orphans.length = 0;
}

const points = createQuery(CommonPlaceTrait);
/** The points whose common is gone, destroyed after the walk. */
const orphans: Entity[] = [];

/** Places the hold ring holds round, a `placeGap` or more apart. Past
 *  them the next places stand a `placeGap` farther out, round again, so no
 *  two of any crowd share a place. */
const placesRound = Math.floor(
    (2 * Math.PI * commonPlaces.holdRadius) / placeGap,
);

/** Metres from the player `slot` stands. */
const readSlotRadius = (slot: number) =>
    commonPlaces.holdRadius + placeGap * Math.floor(slot / placesRound);

/** Each slot's radians round its ring from the player's back, each new
 *  slot as far round from those before it as any free spot: the back, the
 *  front, the sides, then between. The waiting commons so stand spread
 *  round the player, and a turn on an open side always finds one. */
const slotRadians = (() => {
    const apart = (a: number, b: number) => {
        const gap = Math.abs(a - b) % placesRound;
        return Math.min(gap, placesRound - gap);
    };
    const order = [0];
    while (order.length < placesRound) {
        let farthest = -1;
        let most = -1;
        for (let spot = 0; spot < placesRound; spot++) {
            if (order.includes(spot)) continue;
            const least = Math.min(...order.map((at) => apart(spot, at)));
            if (least > most) {
                most = least;
                farthest = spot;
            }
        }
        order.push(farthest);
    }
    return order.map((spot) => {
        const turn = (spot * 2 * Math.PI) / placesRound;
        return turn > Math.PI ? turn - 2 * Math.PI : turn;
    });
})();

/** Radians round its ring from the player's back `slot` stands. */
const readSlotRadians = (slot: number) => slotRadians[slot % placesRound] ?? 0;

/** Steps one common of `quarry`'s beat: through its tell, it stands facing
 *  the player; one holding a turn brakes in to its plant, standing through
 *  its feint; any other walks to its place. Writes the chase only where a
 *  field changes. */
function stepCommon(
    step: AuthoritativeStep,
    common: Entity,
    quarry: Entity,
    clock: TellClock,
) {
    //  By field, as `get` copies the whole chase, for each common each
    //  step.
    const run = readField(common, ChaseTrait, "speed");
    const from = common.get(TransformTrait)?.position;
    const to = quarry.get(TransformTrait);
    if (run === undefined || !from || !to) return;
    //  Every common hunting a player stands through its tell, off the beat
    //  too, as a siege's does until its night calls `huntOnBeat`.
    //  A flinch's hold keeps it, and a hit clip's.
    if (isFlinching(step, common) || isRecordedHitShown(step, common)) return;
    if (common.has(CastingTrait)) {
        //  The chase stands it: `pressTells` walks it on along the way it
        //  faces, which nothing turns again till its lunge is over.
        notePress(
            step,
            common,
            readField(common, CastingTrait, "releaseAtSeconds") ?? 0,
            to.position,
            run,
        );
        writeChase(
            step,
            common,
            quarry,
            readField(common, ChaseTrait, "reach") ?? 0,
            0,
        );
        return;
    }
    if (!isOnBeat(common)) return;
    //  Through its lunge's follow-through it stands, the shove alone
    //  carrying it, and walks out to its place after.
    if (common.has(CommonLungeTrait)) {
        writeChase(step, common, quarry, commonPlant.plantAt, 0);
        return;
    }
    const away = Math.hypot(to.position.x - from.x, to.position.z - from.z);
    if (holdsTurn(clock, common) || pressing.includes(common)) {
        const left = away - commonPlant.plantAt;
        const span = commonPlant.brakeFrom - commonPlant.plantAt;
        //  The brake slows its closing, on top of the player's own pace
        //  away, so a player jogging off is still caught.
        const fleeing = readFleeingSpeed(quarry, from);
        const speed = isFeinting(step, common)
            ? 0
            : left >= span
              ? run
              : Math.min(
                    run,
                    fleeing + Math.max(brakeLeastSpeed, (run * left) / span),
                    //  Its own move never takes it past its plant, so a
                    //  player who stops as it closes is never overrun.
                    Math.max(0, left) * readTickRate(step),
                );
        writeChase(step, common, quarry, commonPlant.plantAt, speed);
        if (speed === 0) faceQuarry(step, common, from, to.position);
        //  At its plant, before its tell and through its rest, it sways
        //  round its player as a waiting place does, so none stands close
        //  and still.
        if (left < swayLead && !isFeinting(step, common))
            noteSway(common, from, to.position, readSwayPhase(step, common));
        return;
    }
    const place = readPlace(common);
    if (!place) return;
    const radius = readSlotRadius(place.slot);
    const wait = common.get(CommonWaitTrait);
    let at = readPlacePoint(step, common, place, to, radius, place.way);
    //  On its way it keeps the way round it chose until it arrives, its
    //  slot changes or it is blocked, so a player turning to and fro never
    //  flips it. On its place it sways, the other way where blocked, until
    //  it leaves.
    const isChanged = wait !== undefined && wait.isThere !== at.isThere;
    const way = isChanged
        ? 0
        : place.way !== 0
          ? place.way
          : at.isThere
            ? 0
            : at.way;
    //  The path its feet walked, not how far it stands from where it
    //  last made headway, so a sway turning back counts its steps.
    const walked =
        (wait?.walked ?? 0) +
        (wait ? Math.hypot(from.x - wait.x, from.z - wait.z) : 1);
    const now = readGameSeconds(step);
    //  Its time on its place counts only while it stands within reach of
    //  its point as well as on its bearing, as `isReadyToFeint` reads it,
    //  so one walking straight in from far out on its own bearing counts
    //  none of that walk.
    const isOnPlace =
        at.isThere &&
        Math.hypot(at.x - from.x, at.z - from.z) <= feintOnPlaceMetres;
    const thereAtSeconds = !isOnPlace
        ? -1
        : wait && wait.thereAtSeconds >= 0
          ? wait.thereAtSeconds
          : now;
    if (walked > stuckMetres)
        setTrait(step, common, CommonWaitTrait, {
            x: from.x,
            z: from.z,
            walked: 0,
            movedAtSeconds: now,
            way,
            isThere: at.isThere,
            thereAtSeconds,
        });
    else if (wait && now - wait.movedAtSeconds >= stuckSeconds) {
        //  Its feet made no headway, as against a rock on the ring or in
        //  its sway: it goes the other way round, and keeps that way.
        const back = -(way !== 0 ? way : at.way || 1);
        setTrait(step, common, CommonWaitTrait, {
            x: from.x,
            z: from.z,
            walked: 0,
            way: back,
            movedAtSeconds: now,
            isThere: at.isThere,
            thereAtSeconds,
        });
        at = readPlacePoint(step, common, place, to, radius, back);
    } else
        setTrait(step, common, CommonWaitTrait, {
            x: from.x,
            z: from.z,
            walked,
            way,
            isThere: at.isThere,
            thereAtSeconds,
        });
    editTrait(step, place.point, TransformTrait).position.set(
        at.x,
        from.y,
        at.z,
    );
    const gap = Math.hypot(at.x - from.x, at.z - from.z);
    writeChase(
        step,
        common,
        place.point,
        placeReach,
        readWaitSpeed(measureAway(common, quarry), radius, gap, run),
    );
}

/** The speed a waiting common walks to its place at: the sway's pace on
 *  it, faster the farther its place is ahead of it, and faster again the
 *  farther it stands from its player past its ring, `radius`, so it
 *  closes on a player who jogs off. Each part grows smoothly, so one on a
 *  ring farther out sways at the sway's pace, and none jumps to its run at
 *  a line. */
export function readWaitSpeed(
    away: number,
    radius: number,
    gap: number,
    run: number,
) {
    const swaySpeed = (4 * swayMetres) / swaySeconds;
    return Math.min(
        run,
        swaySpeed +
            placeCatchUp * Math.max(0, gap - swayLead) +
            behindCatchUp * Math.max(0, away - radius - swayLead),
    );
}

function willFeint(common: Entity, now: number) {
    const place = readPlace(common);
    return (
        !!place &&
        isReadyToFeint(
            common.get(CommonWaitTrait),
            place.heldAtSeconds,
            readPlaceGap(common) ?? Infinity,
            now,
        )
    );
}

/** Whether a waiting common may feint as the clock picks it: it came
 *  onto its place `feintAfterSeconds` ago or more, since it took the
 *  place, and stands within `feintOnPlaceMetres` of its point, so none
 *  walking round to its place feints. */
export function isReadyToFeint(
    wait: { isThere: boolean; thereAtSeconds: number } | undefined,
    heldAtSeconds: number,
    gap: number,
    now: number,
) {
    if (!wait?.isThere || wait.thereAtSeconds < 0) return false;
    const since = Math.max(heldAtSeconds, wait.thereAtSeconds);
    return now - since >= feintAfterSeconds && gap <= feintOnPlaceMetres;
}

//  The common's bites by name, as the engine's cast events carry them.
const commonBites = new Set([commonBite.name, commonBiteDeep.name]);

/** Lunges each common on the beat whose bite the engine released, at its
 *  player: a bite cancelled by a flinch, a lost ability or anything else
 *  ends otherwise and never lunges, so a push-back is a cancelled common's
 *  only shove. Run it after the engine's cast, so the lunge starts on the
 *  release's own tick, the strike's first frame. */
export function lungeOnRelease(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, CastEndedEvent)) {
        if (record.end !== CastEnd.Released || !entity?.isAlive()) continue;
        if (!commonBites.has(record.ability)) continue;
        if (entity.get(ShadeTrait)?.kind !== ShadeKind.Shade) continue;
        //  Off the beat, the player its chase hunts.
        const chased = entity.get(ChaseTrait)?.target;
        const quarry =
            entity.get(CommonHuntTrait)?.quarry ??
            (chased?.has(TellClockTrait) ? chased : null);
        if (!quarry?.isAlive()) continue;
        if ((entity.get(HealthTrait)?.current ?? 1) <= 0) continue;
        lungeAt(step, entity, quarry);
        const held = entity.get(CommonLungeTrait);
        addOrSetTrait(step, entity, CommonLungeTrait, {
            quarry,
            untilAtSeconds: readGameSeconds(step) + lungeHoldSeconds,
            orientToMovement:
                held?.orientToMovement ??
                entity.get(ChaseTrait)?.orientToMovement ??
                true,
        });
    }
    holdLunges(step);
}

const lunges = createQuery(CommonLungeTrait, ChaseTrait);
/** The commons whose hold ends this step, handed back after the walk. */
const ended: Entity[] = [];

/** Holds each common through its lunge's follow-through on the way it
 *  lunged, its chase's turn to its movement held off, whatever hunts it
 *  now, and hands the turn back as the hold ends, so it never swivels
 *  mid-strike. */
function holdLunges(step: AuthoritativeStep) {
    readEach(step.world, lunges, ([hold, chase], common) => {
        if (readSecondsUntil(step, hold.untilAtSeconds) <= 0) {
            ended.push(common);
            return;
        }
        if (chase.orientToMovement)
            setTrait(step, common, ChaseTrait, { orientToMovement: false });
    });
    for (const common of ended) {
        const hold = common.get(CommonLungeTrait);
        const chase = common.get(ChaseTrait);
        if (hold && chase && chase.orientToMovement !== hold.orientToMovement)
            setTrait(step, common, ChaseTrait, {
                orientToMovement: hold.orientToMovement,
            });
        removeTrait(step, common, CommonLungeTrait);
    }
    ended.length = 0;
}

/** A telling common's walk this step: the way it faces, and how fast. */
interface TellPress {
    common: Entity;
    x: number;
    z: number;
    /** Whether it is a front common's sway, which a tell or a lunge
     *  stops, rather than a tell's walk. */
    isSway: boolean;
}
//  The walks `stepCommonBeats` noted, for `pressTells` on the same step,
//  pooled: the first `pressCount` are this step's.
const presses: TellPress[] = [];
let pressCount = 0;
const pressWay = new Vector3();

/** Notes a walk of `common` at `x`, `z` metres a second. */
function keepPress(common: Entity, x: number, z: number, isSway: boolean) {
    const press = (presses[pressCount++] ??= {
        common,
        x: 0,
        z: 0,
        isSway: false,
    });
    press.common = common;
    press.x = x;
    press.z = z;
    press.isSway = isSway;
}

/** Notes `common`'s walk through its tell: on along the way it faces, at
 *  `run` at the most, to keep its plant from `to`, and none in the coil. */
function notePress(
    step: AuthoritativeStep,
    common: Entity,
    releaseAtSeconds: number,
    to: ReadonlyVector3,
    run: number,
) {
    if (readSecondsUntil(step, releaseAtSeconds) <= commonPlant.coilSeconds)
        return;
    const transform = common.get(TransformTrait);
    if (!transform) return;
    const { position, rotation } = transform;
    const way = readWay(rotation, pressWay);
    const along = (to.x - position.x) * way.x + (to.z - position.z) * way.z;
    const speed = Math.min(
        run,
        (along - commonPlant.plantAt) * readTickRate(step),
    );
    if (speed > 0) keepPress(common, way.x * speed, way.z * speed, false);
}

/** Notes a front common's sway at `from` round its player at `centre`:
 *  along its circle at the waiting ring's pace, the way `phase` sets, or
 *  back the other way where another of the front stands `swayClear` ahead,
 *  and none where both ways are. No route is searched. */
function noteSway(
    common: Entity,
    from: ReadonlyVector3,
    centre: ReadonlyVector3,
    phase: number,
) {
    const dx = from.x - centre.x;
    const dz = from.z - centre.z;
    const away = Math.hypot(dx, dz);
    if (away === 0) return;
    const way = phase < 0.5 ? 1 : -1;
    const x = -dz / away;
    const z = dx / away;
    const ahead = isFrontAhead(common, from, x * way, z * way);
    if (ahead && isFrontAhead(common, from, -x * way, -z * way)) return;
    const speed = ((4 * swayMetres) / swaySeconds) * (ahead ? -way : way);
    keepPress(common, x * speed, z * speed, true);
}

/** Whether another common of the front stands within `swayClear` of
 *  `from` on the side `x`, `z` points to. */
function isFrontAhead(
    common: Entity,
    from: ReadonlyVector3,
    x: number,
    z: number,
) {
    for (const other of pressing) {
        if (other === common) continue;
        const at = other.get(TransformTrait)?.position;
        if (!at) continue;
        const ox = at.x - from.x;
        const oz = at.z - from.z;
        if (ox * ox + oz * oz < swayClear * swayClear && ox * x + oz * z > 0)
            return true;
    }
    return false;
}

/** Walks each telling common on along the way it faces, so a player who
 *  only backs away stays in reach of its bite, and sways each front common
 *  at its plant. Run it after the chase, which stood it. */
export function pressTells(step: AuthoritativeStep) {
    for (let index = 0; index < pressCount; index++) {
        const { common, x, z, isSway } = presses[index];
        if (!common.isAlive()) continue;
        if (isSway) {
            if (common.has(CastingTrait) || common.has(CommonLungeTrait))
                continue;
        } else if (!common.has(CastingTrait)) continue;
        const velocity = editTrait(step, common, VelocityTrait);
        velocity.x += x;
        velocity.z += z;
    }
    pressCount = 0;
}

/** Points `common`'s chase at `target` within `reach` at `speed`, with no
 *  approach slot, writing it only where a field changes. */
function writeChase(
    step: AuthoritativeStep,
    common: Entity,
    target: Entity,
    reach: number,
    speed: number,
) {
    const chase = common.get(ChaseTrait);
    if (
        chase &&
        chase.target === target &&
        chase.reach === reach &&
        chase.speed === speed &&
        !chase.approachSlots
    )
        return;
    setTrait(step, common, ChaseTrait, {
        target,
        reach,
        speed,
        approachSlots: false,
    });
}

const placePoint = { x: 0, z: 0, way: 0, isThere: false };

/** The point `place` stands at this step: on its ring round the player,
 *  from the common's own bearing a step's lead along the ring toward its
 *  slot behind the player, which sways to and fro at an even pace with
 *  the point a lead ahead in the sway's way, so it never rests. */
function readPlacePoint(
    step: AuthoritativeStep,
    common: Entity,
    place: Place,
    quarry: { position: ReadonlyVector3; rotation: ReadonlyQuaternion },
    radius: number,
    way: number,
) {
    const centre = quarry.position;
    const from = common.get(TransformTrait)?.position ?? centre;
    const back = readBackRadians(quarry.rotation);
    const phase = readSwayPhase(step, common);
    const isOut = phase < 0.5;
    const sway =
        (swayMetres / radius) * (isOut ? 4 * phase - 1 : 3 - 4 * phase);
    const lead = ((isOut ? 1 : -1) * swayLead) / radius;
    const wanted = back + readSlotRadians(place.slot) + sway + lead;
    const bearing = Math.atan2(from.z - centre.z, from.x - centre.x);
    let turnBy = wanted - bearing;
    turnBy = Math.atan2(Math.sin(turnBy), Math.cos(turnBy));
    //  A place about a half turn round goes the common's own way, so a
    //  player's slight turn never flips its way and stands it still.
    if (Math.abs(turnBy) > 0.9 * Math.PI)
        turnBy = (common.id() % 2 === 0 ? 1 : -1) * Math.abs(turnBy);
    const isThere = Math.abs(turnBy) < Math.abs(lead);
    //  One sent the other way round goes the long way.
    if (!isThere && way !== 0 && Math.sign(turnBy) !== way)
        turnBy -= Math.sign(turnBy) * 2 * Math.PI;
    //  One that stands on its place, or a little ahead of the sway, still
    //  walks the sway's way a lead behind its point, or the way it was
    //  sent where its sway was blocked.
    if (isThere) turnBy = way !== 0 ? way * Math.abs(lead) : lead;
    const most = (commonPlaces.stepSpeed * placeLeadSeconds) / radius;
    const angle = bearing + Math.max(-most, Math.min(most, turnBy));
    //  As far again outside the ring as the common stands inside it, so
    //  one that cuts across toward its place steers back out onto the ring
    //  rather than past the player's plant.
    const inside = radius - Math.hypot(from.x - centre.x, from.z - centre.z);
    const out = radius + Math.min(Math.max(inside, 0), swayLead);
    placePoint.x = centre.x + Math.cos(angle) * out;
    placePoint.z = centre.z + Math.sin(angle) * out;
    placePoint.way = Math.sign(turnBy);
    placePoint.isThere = isThere;
    return placePoint;
}

/** Where `common` stands in its sway, from 0 to 1: a triangle wave out
 *  its first half and back its second, each common at its own phase. */
const readSwayPhase = (step: AuthoritativeStep, common: Entity) =>
    (((readGameSeconds(step) / swaySeconds + common.id() * 0.618) % 1) + 1) % 1;

/** Turns `common` to face its player at its turn rate. */
function faceQuarry(
    step: AuthoritativeStep,
    common: Entity,
    from: ReadonlyVector3,
    to: ReadonlyVector3,
) {
    toward.set(to.x - from.x, 0, to.z - from.z);
    if (toward.lengthSq() === 0) return;
    turn.setFromUnitVectors(restFacing, toward.normalize());
    //  Faced already: no write, so the room streams no unchanged turn.
    const rotation = common.get(TransformTrait)?.rotation;
    if (rotation && rotation.angleTo(turn) < 1e-4) return;
    const turnRate =
        readField(common, MovementTrait, "turnRate") ??
        characterMovementSettings.turnRate;
    turnTowards(
        editTrait(step, common, TransformTrait).rotation,
        turn,
        turnRate * step.deltaSeconds,
    );
}
