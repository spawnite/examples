import { useFrame } from "@react-three/fiber";
import {
    ActivationRefusal,
    addOrSetTrait,
    CharacterCapsuleTrait,
    CharacterTrait,
    addTrait,
    DevWorldTrait,
    characterMovementSettings,
    cosine,
    createQuery,
    defineSystem,
    definePlugin,
    defineTrait,
    DownedTrait,
    dumpKey,
    editTrait,
    findGroundHeight,
    findNearestTarget,
    findPath,
    findTimeOfDay,
    hasTrait,
    InactiveTrait,
    MachinePausedTrait,
    measureLength,
    MovementTrait,
    NavMeshTrait,
    NpcEvent,
    NpcMachineTrait,
    NpcTrait,
    Phase,
    playClip,
    quaternionToYaw,
    randomInt,
    randomRange,
    Reach,
    readEach,
    readEvents,
    readTrait,
    readSecondsSince,
    readSecondsUntil,
    readGameSecondsAfter,
    removeTrait,
    RoutineActionRequestedEvent,
    routines,
    setActive,
    setTrait,
    teleport,
    setWalkTarget,
    sine,
    startTurn,
    stopClip,
    SuspendedTrait,
    TalkingTrait,
    TransformTrait,
    TurnTrait,
    useAuthorityEffect,
    useDevtools,
    useEntity,
    usePixelTexture,
    useTrait,
    useWorld,
    Views,
    WalkTargetTrait,
    warnInDevelopment,
    yawToQuaternion,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type EntityAuthority,
    type ReadEachCallback,
    type RoutePoint,
    type Routine,
    type Routines,
    type TraitRecord,
    type WikiKind,
    type World,
    type RoutinesBuilder,
} from "@spawnite/engine";
import { characters as characterBodies } from "@spawnite/engine/characters";
import { npcs } from "@spawnite/engine/npcs";
import { isWorkerIdle, WorkerTrait } from "@spawnite/engine/orders";
import { useEffect, useMemo, useRef } from "react";
import {
    DoubleSide,
    MathUtils,
    Quaternion,
    Vector3,
    type Mesh,
    type Vector3Like,
} from "three";
import { AppearanceTrait } from "./appearance";
import {
    comeOutRetrySeconds,
    ComeOutPoint,
    CrossingMove,
    DoorPhase,
    DoorRefusal,
    doorShutDelaySeconds,
    doorSwingSeconds,
    DoorTrait,
    doorwayStepSeconds,
    findCrossingHouse,
    checkHouseDoors,
    findDoorwayEntity,
    isSharedDoor,
    openDoorLeaf,
    readComeOutPoint,
    readComeOutPoints,
    readCrossingMove,
    readDoorOpening,
    readDoorShoulder,
    readDoorwayPoint,
    readEntranceY,
    readPhaseSeconds,
    setDoorPhase,
    shutDoorLeaf,
    shoulderOffset,
    shoulderWaitSeconds,
} from "./doors";
import {
    describeSchedule,
    exitPrefix,
    findSchedule,
    readScheduledStop,
    wrapTurn,
    type Doorway,
    type Place,
    type Schedule,
    type ScheduledStop,
} from "./schedule";
import { findExit, findExitByName } from "./exits";
import { useMovingInDoor } from "./residences";
import {
    CritterKind,
    featherCard,
    readCoatRamp,
    readCritterCoat,
} from "./painters/critters";

//  Luminati's villagers and hens, rebuilt from the study's numbers of
//  2026-10-20. Unity and Unreal drive such a crowd with a state machine
//  over a navmesh and a perception radius, and Roblox's NPC kits wander
//  in a home radius; here a routine decides, and these systems answer its
//  steps and send it events, through the engine's public routines alone.

/** A point of a yard on the ground, `[x, z]`. */
export type YardPoint = readonly [x: number, z: number];

/** Where a flock of hens may walk: a pen about its middle, `min` and
 *  `max` in metres from `center` as a fenced yard's pen measures, or a
 *  ring of `radius` round it. */
export type HenYard = HenPen | HenRing;

/** A rectangular yard, its corners in metres from its middle. */
export interface HenPen {
    center: YardPoint;
    min: YardPoint;
    max: YardPoint;
}

/** A round yard. */
export interface HenRing {
    center: YardPoint;
    radius: number;
}

//  The study's numbers.
const glanceRadius = 2.4;
const postFaceRadius = 2.2;
const postDrift = 0.15;
//  A post's glance: every 2.5 to 6 s it turns to a rolled facing within
//  110 degrees of the way its post faces, and at least 30 degrees from
//  where it faces now, so each turn reads as a look round, never a
//  twitch, and it never stands with its back to its post for long.
const postGlanceHalfArcRadians = (110 * Math.PI) / 180;
const minPostGlanceRadians = (30 * Math.PI) / 180;
//  The time a glance that takes none is given, less than a step, so the
//  steer makes it on the next step, or once a clip that locks movement
//  ends, as the engine's own turn on the spot does.
const heldGlanceSeconds = 1e-3;
const wanderPicks = 6;
const wanderNearest = 0.4;
const yieldRadius = 1;
//  Metres either side of a walk's line a player stands on its path: a
//  body's width.
const yieldWidth = 0.5;
const resumeSeconds = [1.2, 2.5] as const;
const henWalk = [0.4, 1.4] as const;
const henPicks = 12;
const fleeRadius = 1.7;
const fleeSpeed = 3.4;
const fleeSeconds = [0.5, 0.8] as const;
//  The cosine of the half a radian off a player past which a villager
//  turns to it again.
const lookingCosine = 0.8776;
//  Metres past the flight's end the walk aims, so the walk runs its whole
//  time and the flight's clock, not the arrival, ends it.
const fleeOvershoot = 0.6;
//  The shortest flight worth running; a hen cornered closer stands.
const shortestFlight = 0.4;
//  Radians from straight away a flight tries, nearest first.
const fleeTurns = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, Math.PI];

/** The steps a routine asks of these systems by name. */
enum TownsfolkAction {
    Stay = "stay",
    Go = "go",
    Arrive = "arrive",
    Lost = "lost",
    Glance = "glance",
    HenWalk = "hen-walk",
    HenFlee = "hen-flee",
    ChaseHen = "chase-hen",
    WorkFetch = "work-fetch",
    WorkAct = "work-act",
    WorkReturn = "work-return",
}

/** The townsfolk's routines by name, which the systems read back. */
enum TownsfolkRoutine {
    Stay = "stay",
    Go = "go",
    Enter = "enter",
    Inside = "inside",
    Look = "look",
    Lost = "lost",
    Stray = "stray",
    Peck = "peck",
    Flee = "flee",
    Chase = "chase",
    Breathe = "breathe",
    Work = "work",
    WorkLost = "work-lost",
}

/** The events these systems send the routines. */
enum TownsfolkEvent {
    Look = "look",
    Go = "go",
    Enter = "enter",
    Inside = "inside",
    Flee = "flee",
    Work = "work",
    Rest = "rest",
}

const yardFields = {
    centerX: 0,
    centerZ: 0,
    minX: 0,
    minZ: 0,
    maxX: 0,
    maxZ: 0,
    radius: 0,
};

/** Why a villager stands where it does against its schedule's stop, as
 *  the dump and `readVillagerDay` give it. */
export enum StopReason {
    /** At its stop, or, with no schedule, at home. */
    Arrived = "arrived",
    /** On its way to its stop. */
    Walking = "walking",
    /** Held by a conversation or by its game, by a player on its path
     *  where no walk round reaches, or by a player on its door's step. */
    LateHeld = "late-held",
    /** Finishing an order's stage before it goes. */
    LateOrder = "late-order",
    /** Its walk gave up three times, or no house on the map names its
     *  stop's door, so it keeps the stop where it stands until the next
     *  one; or nothing lies under its door's step to come out onto. */
    LateBlocked = "late-blocked",
    /** Called to its game's gathering. */
    Gathering = "gathering",
}

/** A villager's home, or its schedule's stop now, the post it keeps there
 *  and the yaw it faces, how far it wanders, and when its routine may go
 *  on after a talk. A wander of 0 keeps the post. A villager with a
 *  schedule also holds the schedule's name, its key, its stop and that
 *  stop's span of hours, whether it has arrived and why not, and the
 *  walk the kit starts for it. */
export const VillagerTrait = defineTrait("villager", {
    homeX: 0,
    homeZ: 0,
    postX: 0,
    postZ: 0,
    postYawRadians: 0,
    wander: 0,
    resumeAtSeconds: 0,
    wasTalking: false,
    schedule: "",
    key: "",
    stopIndex: -1,
    place: "",
    stopStartHour: 0,
    nextStopAtHour: 0,
    isAtScheduledStop: false,
    reason: StopReason.Arrived,
    //  The stop the walk under way is for, so an arrival for a stop the
    //  clock has since left reads as late.
    walkStopIndex: -1,
    //  A `go` the schedule owes the routine, sent once its owner allows.
    isGoDue: false,
    //  When the routine asked for its walk, -1 for none: the oldest of
    //  those asked starts first, eight a step.
    walkAskedAtSeconds: -1,
    //  The game second before which the walk waits, a retry's back-off.
    walkAfterSeconds: 0,
    retries: 0,
    //  The scene it stands on, as its `Villager` names it, or empty for a
    //  villager whose schedule names no scene.
    scene: "",
    //  The door it went in by, while it is indoors, out of play.
    insideDoor: "",
    //  The door it went in by with its step and facing, kept by
    //  `setVillagerSchedule` as the day switches under it, until it has
    //  come out by it; empty otherwise.
    keptDoor: "",
    keptDoorX: 0,
    keptDoorY: 0,
    keptDoorZ: 0,
    keptDoorFacingRadians: 0,
    //  Why its door last refused it, a `DoorRefusal` or the engine's
    //  `ActivationRefusal`, or empty.
    doorRefusal: "",
    //  The game second before which it waits at its door's shoulder, or
    //  indoors, before it tries the door again.
    doorRetryAtSeconds: 0,
    //  Whether its last walk went to its door's shoulder.
    isAtShoulder: false,
    //  The game second before which `callOut` keeps it out of its house,
    //  and the seconds a call waits to keep it out once it is out, -1 for
    //  none.
    calledOutUntilSeconds: 0,
    callOutPendingSeconds: -1,
    //  The game second a player began to hold it, on its path or on its
    //  door's step, -1 for none: past 3 s it walks round, or comes out
    //  by the door's shoulder.
    playerHeldSinceSeconds: -1,
    //  The point beside a player on its path that its walk goes round by.
    isDetouring: false,
    detourX: 0,
    detourZ: 0,
});

/** A hen's yard, its walking speed, and where and until when it flees. */
export const HenTrait = defineTrait("hen", {
    ...yardFields,
    isFleeing: false,
    walkSpeed: 0,
    fleeX: 0,
    fleeZ: 0,
    fleeAtSeconds: 0,
});

//  A place that works shows it through the one who works it, so a
//  villager here works a loop of a few seconds while its game says its
//  place works: it walks its path, carrying where the loop carries, plays its
//  act at the far end and again back at the near, and goes back to its
//  wander or its post once the work stops.
/** A villager's work: the place it works at, by the game's own name,
 *  whether that place works now, the act its body plays at each end of
 *  its path, and the path, the same point twice for one that works where
 *  it stands, and whether it carries along it. */
export const WorkTrait = defineTrait("work", {
    place: "",
    isWorking: false,
    act: "",
    fromX: 0,
    fromZ: 0,
    toX: 0,
    toZ: 0,
    carries: false,
    isCarrying: false,
});

/** On a worker, the play its loop's last act started, as `playClip`
 *  numbers it, which the loop's end stops alone. The room's rule reads it
 *  and no page draws it, so it reaches none. */
const WorkActTrait = defineTrait(
    "workAct",
    { play: 0 },
    { reach: Reach.Authority },
);

//  Stardew Valley's festivals and Animal Crossing's island evaluation
//  call the villagers to one place for the moment, then let them go.
/** On a villager its game calls to a gathering, such as a cheer: the
 *  point on the ground it walks to, and the act its body plays there in
 *  place of its work's, until the game takes the trait away. A villager
 *  with a `Work` keeps it and goes back to it after. */
export const GatheringTrait = defineTrait("gathering", {
    x: 0,
    z: 0,
    act: "",
});

/** Whether `npc` keeps its work loop now: its place works, and a
 *  villager with a schedule has arrived at its stop there, or its game
 *  called it to a gathering, which the loop walks to instead. */
function isAtWorkLoop(npc: Entity) {
    if (npc.has(GatheringTrait)) return true;
    const work = npc.get(WorkTrait);
    if (!work?.isWorking) return false;
    const villager = npc.get(VillagerTrait);
    return (
        !villager?.schedule ||
        (villager.isAtScheduledStop && villager.place === work.place)
    );
}

/** A villager who chases the hens of its yard, as Gildhaven's Nim does. */
export const HenChaserTrait = defineTrait("henChaser", yardFields);

/** A work loop: out along its path, its act at the far end, back, and
 *  its act again, with a breath after each act, until a rest sends it to
 *  its stop. An event's routine answers its own events alone, so the
 *  rest is the loop's. */
const buildWork = (work: Routine) =>
    work
        .on(TownsfolkEvent.Rest, TownsfolkRoutine.Go)
        .on(NpcEvent.Stuck, TownsfolkRoutine.WorkLost)
        .do(TownsfolkAction.WorkFetch)
        .walkToTarget()
        .do(TownsfolkAction.WorkAct)
        .wait({ between: [1.2, 2.2] })
        .do(TownsfolkAction.WorkReturn)
        .walkToTarget()
        .do(TownsfolkAction.WorkAct)
        .wait({ between: [1.2, 2.2] });

//  The breath a work loop takes after a walk that gave up, before it
//  starts again: long enough that an end no route reaches is not asked
//  for every step.
const workRetrySeconds = [1.5, 2.5] as const;

//  The study's pause between a post's looks round, every 2.5 to 6 s, and
//  between a stroll's walks, which waited up to 6.5 s while the two were
//  apart.
const stayPauseSeconds = [2.5, 6] as const;
//  Past the leaf's swing and the drawn step, a crossing has taken its
//  villager in or cancelled; an `enter` that hears neither by a second
//  after, as when its house is destroyed, goes back to `stay`.
const enterGiveUpSeconds = doorSwingSeconds + doorwayStepSeconds + 1;

//  Within this of its door's step, a villager may take its door: a walk's
//  own arrival radius, 0.35 m, and a little.
const stepReach = 0.5;

/** A villager's day's routines, before their start, named `name`. The
 *  routines are the one executor: the schedule system only decides which
 *  stop a villager keeps, and sends `go` as the stop changes, as Unreal's
 *  StateTree decides and its controller moves. `stay` is reached by
 *  `then` alone, so the orders plugin reads a villager there as idle. */
const buildDay = (name: string) =>
    routines(name)
        //  At its stop: a stroll within its `wander`, or a post that looks
        //  round, and a walk back to its post once pushed off it.
        .routine(TownsfolkRoutine.Stay, (stay) =>
            stay
                .wait({ between: stayPauseSeconds })
                .do(TownsfolkAction.Stay)
                .walkToTarget()
                .do(TownsfolkAction.Glance),
        )
        //  Waits out its retry's back-off, which the walk's answer holds,
        //  then walks to the stop it keeps now.
        .routine(TownsfolkRoutine.Lost, (lost) =>
            lost.do(TownsfolkAction.Lost).then(TownsfolkRoutine.Go),
        )
        //  An event's routine takes no builder-level event, so its own
        //  give-up goes to `lost` rather than on to `arrive`.
        .routine(TownsfolkRoutine.Go, (go) =>
            go
                .on(NpcEvent.Stuck, TownsfolkRoutine.Lost)
                //  A place that starts to work, or a gathering, takes the
                //  villager from its walk, as they rank above its stop.
                .on(TownsfolkEvent.Work, TownsfolkRoutine.Work)
                .do(TownsfolkAction.Go)
                .walkToTarget()
                .do(TownsfolkAction.Arrive)
                .then(TownsfolkRoutine.Stay),
        )
        //  Its own wait counts only the step between two looks, so a post
        //  never turns away from a player who stays.
        .routine(TownsfolkRoutine.Look, (look) =>
            look.face().wait(0.4).resume(),
        )
        .routine(TownsfolkRoutine.Work, buildWork)
        //  A work walk that gives up, as on an end no route reaches,
        //  breathes where it stands and starts its loop again, rather than
        //  playing its act in the air short of the end. The place's own
        //  work stopping takes it to its stop meanwhile.
        .routine(TownsfolkRoutine.WorkLost, (lost) =>
            lost
                .on(TownsfolkEvent.Rest, TownsfolkRoutine.Go)
                .wait({ between: workRetrySeconds })
                .then(TownsfolkRoutine.Work),
        )
        //  Stands at its door's step while the leaf opens and its drawing
        //  steps into the doorway. The door's system takes it in, sending
        //  `inside`, or cancels, sending `go`, and a gathering takes it
        //  before the commit; the wait is a floor for a house gone
        //  meanwhile.
        .routine(TownsfolkRoutine.Enter, (enter) =>
            enter
                .on(TownsfolkEvent.Inside, TownsfolkRoutine.Inside)
                .on(TownsfolkEvent.Go, TownsfolkRoutine.Go)
                .on(TownsfolkEvent.Work, TownsfolkRoutine.Work)
                .wait(enterGiveUpSeconds)
                .then(TownsfolkRoutine.Stay),
        )
        //  Out of play, its machine held, until the door's system brings
        //  it out and sends `go`.
        .routine(TownsfolkRoutine.Inside, (inside) =>
            inside
                .on(TownsfolkEvent.Go, TownsfolkRoutine.Go)
                .wait(60)
                .then(TownsfolkRoutine.Inside),
        )
        .on(TownsfolkEvent.Look, TownsfolkRoutine.Look)
        .on(TownsfolkEvent.Go, TownsfolkRoutine.Go)
        .on(TownsfolkEvent.Enter, TownsfolkRoutine.Enter)
        .on(TownsfolkEvent.Inside, TownsfolkRoutine.Inside)
        //  A stroll that gives up pauses and picks again, as the walk to a
        //  stop's own give-up goes to `lost` and its retries.
        .routine(TownsfolkRoutine.Stray, (stray) =>
            stray.do(TownsfolkAction.Glance).then(TownsfolkRoutine.Stay),
        )
        .on(TownsfolkEvent.Work, TownsfolkRoutine.Work)
        .on(NpcEvent.Stuck, TownsfolkRoutine.Stray);

/** A villager's day: it strolls near its stop, or keeps a post there and
 *  looks round every 2.5 to 6 s, faces a player who comes near, walks to
 *  its next stop as its schedule's clock says, and works its place's loop
 *  while the place works. With no schedule, its stop is its home all day. */
export const dayRoutines = buildDay("diorama-day").start(TownsfolkRoutine.Stay);

/** `dayRoutines` named `name`, with what `extend` adds before their start,
 *  such as `takeOrders` for a villager a player hires:
 *  `extendDayRoutines("hand", (builder) => takeOrders(builder, { reach: 0.6 }))`.
 *  An order's end returns the villager to `stay`. */
export const extendDayRoutines = (
    name: string,
    extend: (builder: RoutinesBuilder) => RoutinesBuilder,
) => extend(buildDay(name)).start(TownsfolkRoutine.Stay);

/** Pecks, then walks 0.4 to 1.4 m in its yard and pauses; scatters on a
 *  threat, and starts over once its flight ends. */
export const henRoutines = routines("diorama-hen")
    .routine(TownsfolkRoutine.Peck, (peck) =>
        peck
            .wait({ between: [0.6, 2] })
            .do(TownsfolkAction.HenWalk)
            .walkToTarget()
            .wait({ between: [1.2, 4] }),
    )
    .routine(TownsfolkRoutine.Flee, (flee) =>
        flee
            .do(TownsfolkAction.HenFlee)
            .walkToTarget()
            .then(TownsfolkRoutine.Peck),
    )
    .routine(TownsfolkRoutine.Lost, (lost) =>
        lost.do(TownsfolkAction.HenWalk).resume(),
    )
    .on(TownsfolkEvent.Flee, TownsfolkRoutine.Flee)
    .on(NpcEvent.Stuck, TownsfolkRoutine.Lost)
    .start(TownsfolkRoutine.Peck);

/** Runs after a hen of its yard, and catches its breath between. */
export const henChaserRoutines = routines("diorama-hen-chaser")
    .routine(TownsfolkRoutine.Chase, (chase) =>
        chase
            .wait({ between: [1.5, 4] })
            .do(TownsfolkAction.ChaseHen)
            .walkToTarget({ reach: 0.5, repathDistance: 0.5 }),
    )
    .routine(TownsfolkRoutine.Breathe, (breathe) =>
        breathe.wait(1).then(TownsfolkRoutine.Chase),
    )
    .on(NpcEvent.Stuck, TownsfolkRoutine.Breathe)
    .start(TownsfolkRoutine.Chase);

/** Runs `write` on the entity it stands in once, and again as `key`,
 *  its record by value, changes: a placement writes a new one each render. */
function useTownsfolkTrait(
    key: string,
    write: (authority: EntityAuthority, entity: Entity) => void,
) {
    const entity = useEntity();
    useAuthorityEffect(
        //  Set in place, with no cleanup, as `Appearance` does.
        (authority) => {
            write(authority, entity);
        },
        //  `write` closes over the record `key` names.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [entity, key],
    );
}

function flattenYard(yard: HenYard) {
    const [centerX, centerZ] = yard.center;
    if ("radius" in yard)
        return { ...yardFields, centerX, centerZ, radius: yard.radius };
    return {
        centerX,
        centerZ,
        minX: yard.min[0],
        minZ: yard.min[1],
        maxX: yard.max[0],
        maxZ: yard.max[1],
        radius: 0,
    };
}

//  A villager with nothing to do strolls near home, as Animal Crossing's
//  and Stardew Valley's do, rather than standing at a post: a post is a
//  game's choice for one who must keep a place, such as a stall's keeper.
/** Metres from home a villager wanders when its game names no `wander`. */
export const defaultWander = 1.2;

/** Whether a villager of `wander` metres wanders rather than keeping a
 *  post: the one reading routine selection and attendance share. */
export const isWandering = (wander: number) => wander > 0;

/** What `Villager` takes for one who keeps home all day: where it
 *  lives, and how far it wanders. */
export interface HomeVillagerProps {
    home: Position;
    /** Metres from home it wanders, 0.6 to 2 in Millbrook; 0 keeps its post
     *  at home.
     *  @defaultValue `defaultWander` */
    wander?: number;
    schedule?: never;
    villagerKey?: never;
    scene?: never;
}

/** What `Villager` takes for one who keeps a schedule. */
export interface ScheduledVillagerProps {
    schedule: Schedule;
    /** The key that seeds its lateness at each boundary, so two villagers
     *  who share a name and a schedule set off apart.
     *  @defaultValue the NPC's name */
    villagerKey?: string;
    /** The scene it stands in, which a schedule over places on two
     *  scenes needs: kit systems cannot read the scene they run in. */
    scene?: string;
    home?: never;
    wander?: never;
}

/** What `Villager` takes: a home, or a schedule. */
export type VillagerProps = HomeVillagerProps | ScheduledVillagerProps;

/** Makes the NPC it stands in a villager, for `dayRoutines`: one who keeps
 *  home, `<Npc routines={dayRoutines}><Villager home={at} wander={0} /></Npc>`,
 *  or one who keeps a schedule, `<Villager schedule={wrenDay} />`, placed
 *  at its stop now as it mounts. */
export function Villager(props: VillagerProps) {
    const world = useWorld();
    const { schedule, villagerKey, scene } = props;
    const movingInDoor = useMovingInDoor();
    const [x, , z] = props.home ?? [0, 0, 0];
    const wander = props.wander ?? defaultWander;
    const key = schedule
        ? `${schedule.name}:${villagerKey ?? ""}`
        : JSON.stringify({ x, z, wander });
    useTownsfolkTrait(key, (authority, entity) => {
        //  The post faces the way the NPC spawned, kept over a change of
        //  home, when it may stand turned.
        const rotation = entity.get(TransformTrait)?.rotation;
        const postYawRadians =
            entity.get(VillagerTrait)?.postYawRadians ??
            (rotation ? quaternionToYaw(rotation) : 0);
        const kept = entity.get(VillagerTrait);
        addOrSetTrait(authority, entity, VillagerTrait, {
            homeX: x,
            homeZ: z,
            postX: x,
            postZ: z,
            wander: schedule ? 0 : wander,
            resumeAtSeconds: kept?.resumeAtSeconds ?? 0,
            wasTalking: kept?.wasTalking ?? false,
            postYawRadians,
            schedule: schedule?.name ?? "",
            key: villagerKey ?? entity.get(NpcTrait)?.name ?? "",
            scene: schedule ? requireVillagerScene(world, schedule, scene) : "",
            stopIndex: -1,
            place: "",
            stopStartHour: 0,
            nextStopAtHour: 0,
            isAtScheduledStop: false,
            reason: StopReason.Arrived,
            walkStopIndex: -1,
            isGoDue: false,
            walkAskedAtSeconds: -1,
            walkAfterSeconds: 0,
            retries: 0,
            //  Kept, so one indoors comes out by the door it went in by.
            insideDoor: kept?.insideDoor ?? "",
            keptDoor: kept?.keptDoor ?? "",
            keptDoorX: kept?.keptDoorX ?? 0,
            keptDoorY: kept?.keptDoorY ?? 0,
            keptDoorZ: kept?.keptDoorZ ?? 0,
            keptDoorFacingRadians: kept?.keptDoorFacingRadians ?? 0,
            doorRefusal: "",
            doorRetryAtSeconds: 0,
            isAtShoulder: false,
            calledOutUntilSeconds: 0,
            callOutPendingSeconds: -1,
            playerHeldSinceSeconds: -1,
            isDetouring: false,
            detourX: 0,
            detourZ: 0,
        });
        if (schedule)
            placeAtStop(world, authority, entity, { schedule, movingInDoor });
    });
    return schedule ? (
        <Views>
            <ScheduleWiki />
        </Views>
    ) : null;
}

/** The scene a villager keeping `schedule` stands on: `scene`, which a
 *  schedule over places on scenes needs, with an exit from it to each of
 *  their scenes. Throws in a development world where either lacks,
 *  naming the fix; a deployed one logs it and keeps each place it cannot
 *  reach on the villager's own scene. */
function requireVillagerScene(
    world: World,
    schedule: Schedule,
    scene: string | undefined,
) {
    const named = schedule.stops.find(({ place }) => place.scene)?.place;
    if (!named) return scene ?? "";
    if (!scene) {
        refuseVillagerScene(
            world,
            `The villager keeping the schedule "${schedule.name}" names no scene, and its place "${named.name}" stands on the scene "${named.scene}": give it the scene it stands in, <Villager schedule={...} scene="${named.scene}" />.`,
        );
        return "";
    }
    for (const { place } of schedule.stops)
        if (
            place.scene &&
            place.scene !== scene &&
            !findExit(scene, place.scene)
        )
            refuseVillagerScene(
                world,
                `The villager keeping the schedule "${schedule.name}" stands on the scene "${scene}", and no exit joins "${scene}" to "${place.scene}", where its place "${place.name}" stands: declare the pair with defineExits, one end on each scene. A villager walks through no scene between.`,
            );
    return scene;
}

/** Throws `message` in a development world; a deployed one logs it, and
 *  the villager keeps the stop it cannot reach where it stands. */
function refuseVillagerScene(world: World, message: string) {
    if (world.has(DevWorldTrait)) throw new Error(message);
    console.error(message);
}

/** The devtools' Wiki tab's schedules, each filed under its NPC, with
 *  each stop by its hour and what the villager does there. */
export const scheduleWikiKind: WikiKind = {
    name: "schedule",
    description:
        "A villager's day in the diorama village kit: a place from each hour, which the villager walks between by the day clock.",
    page: "/engine/graphics/diorama-village/villagers/#a-villagers-day",
    list: (world) =>
        world.query(VillagerTrait, NpcTrait).flatMap((entity) => {
            const villager = entity.get(VillagerTrait);
            const schedule = villager && findSchedule(villager.schedule);
            const npc = entity.get(NpcTrait);
            if (!schedule || !npc) return [];
            const work = entity.get(WorkTrait)?.place;
            return [
                {
                    kind: "schedule",
                    //  By the entity's dump key, unique where two NPCs share
                    //  a name or a `villagerKey`; its parent names the NPC.
                    name: `${schedule.name} (${dumpKey(world, entity)})`,
                    //  The stops alone: the entry's name names the schedule.
                    description: describeSchedule(schedule, {
                        work: work ? schedule.places[work] : undefined,
                    }).slice(schedule.name.length + 2),
                    links: [],
                    usedBy: [],
                    parent: { kind: "npc", name: npc.name },
                },
            ];
        }),
};

//  The scheduled villagers on the page, and the registration they share,
//  which the last of them to unmount forgets.
let scheduleWikiUsers = 0;
let forgetScheduleWiki: (() => void) | undefined;

/** Lists the schedules in the devtools' Wiki tab while a villager that
 *  keeps one stands on the page. */
function ScheduleWiki() {
    useEffect(() => {
        scheduleWikiUsers += 1;
        forgetScheduleWiki ??= useDevtools
            .getState()
            .registerWikiKind(scheduleWikiKind);
        return () => {
            scheduleWikiUsers -= 1;
            if (scheduleWikiUsers > 0) return;
            forgetScheduleWiki?.();
            forgetScheduleWiki = undefined;
        };
    }, []);
    return null;
}

//  A map that mounts places each villager at its stop now, before the
//  first step draws it, as Stardew Valley's warps and the research's Coral
//  Island fix do, so nothing about the day is saved.
/** What `placeAtStop` takes: the villager's schedule, and the door of the
 *  home it moves into now, if it does. */
interface PlaceAtStopOptions {
    schedule: Schedule;
    movingInDoor: Doorway | undefined;
}

/** Stands `npc` at `schedule`'s stop at the hour now, at its place's
 *  facing, as having arrived; one whose stop is behind a door is indoors,
 *  and the door's system takes it out of play on the first step, before
 *  a frame draws it. One moving in while the page watches stands behind
 *  its new home's door instead, and comes out by it once its stop lies
 *  elsewhere, so it never shows at a stop it did not walk to. With no
 *  clock yet, the schedule's system sends it on its first step instead. */
function placeAtStop(
    world: World,
    authority: EntityAuthority,
    npc: Entity,
    { schedule, movingInDoor }: PlaceAtStopOptions,
) {
    const villager = npc.get(VillagerTrait);
    const hour = findTimeOfDay(world);
    const position = npc.get(TransformTrait)?.position;
    if (!villager || hour === undefined || !position) return;
    const stop = readScheduledStop(schedule, hour, { villager: villager.key });
    //  A stop on another scene stands at this map's exit to it, behind it;
    //  one no exit reaches keeps it where it spawned, late.
    const local = toLocalPlace(stop.place, villager.scene);
    const place = local ?? readStandInPlace(stop.place, position);
    const insideDoor = movingInDoor ?? place.door;
    const [x, , z] = movingInDoor?.step ?? place.at;
    //  The body's height over the ground it stands on, kept over the move.
    const lift = position.y - (findGroundHeight(world, position) ?? position.y);
    const ground = findGroundHeight(world, { x, z }) ?? place.at[1];
    const yaw = movingInDoor ? movingInDoor.facingRadians : place.facingRadians;
    const isAtStop =
        !!local && (!movingInDoor || place.door?.name === movingInDoor.name);
    teleport(authority, npc, {
        position: { x, y: ground + Math.max(lift, 0), z },
        ...(yaw !== undefined && { rotation: yawToQuaternion(yaw, mountTurn) }),
        keepVelocity: false,
    });
    addOrSetTrait(authority, npc, VillagerTrait, {
        ...villager,
        ...readStopFields(stop, place, villager.postYawRadians),
        postX: x,
        postZ: z,
        isAtScheduledStop: isAtStop,
        reason: !local
            ? StopReason.LateBlocked
            : isAtStop
              ? StopReason.Arrived
              : StopReason.Walking,
        doorRefusal: local ? villager.doorRefusal : DoorRefusal.NoExit,
        walkStopIndex: stop.index,
        insideDoor: insideDoor?.name ?? villager.insideDoor,
    });
}

const mountTurn = new Quaternion();

/** The fields of `VillagerTrait` that say which stop a villager keeps. */
function readStopFields(
    stop: ScheduledStop,
    place: LocalPlace,
    postYawRadians: number,
) {
    const [x, , z] = place.at;
    return {
        stopIndex: stop.index,
        place: place.name,
        stopStartHour: stop.startHour,
        nextStopAtHour: stop.nextHour,
        homeX: x,
        homeZ: z,
        wander: place.wander,
        postYawRadians: place.facingRadians ?? postYawRadians,
    };
}

/** What `Hen` and `HenChaser` take: the yard. */
export interface HenProps {
    yard: HenYard;
}

/** Makes the NPC it stands in a hen of `yard`, for `henRoutines`, which
 *  drops a feather or two as it scatters. */
export function Hen({ yard }: HenProps) {
    const record = {
        ...flattenYard(yard),
        isFleeing: false,
        walkSpeed: 0,
        fleeX: 0,
        fleeZ: 0,
        fleeAtSeconds: 0,
    };
    useTownsfolkTrait(JSON.stringify(record), (authority, entity) =>
        addOrSetTrait(authority, entity, HenTrait, record),
    );
    return (
        <Views>
            <HenFeathers />
        </Views>
    );
}

//  A feather's flight: up off the back for a moment, then a slow fall
//  that sways side to side, as a down feather drifts, over 1.6 s.
const feather = {
    seconds: 1.6,
    size: 0.5,
    rise: 0.9,
    fall: 0.55,
    sway: 0.18,
    swayHertz: 1.4,
    from: 0.45,
};

/** A feather in the air: when it fell, where from, and its drift. */
interface LooseFeather {
    seconds: number;
    x: number;
    y: number;
    z: number;
    driftX: number;
    driftZ: number;
    phase: number;
}

/** The two feathers a scatter can throw, which each scatter reuses. */
const featherSlots = 2;

/** The feathers a hen drops as it scatters: one, or two on every other
 *  scatter, from its back, in its coat's colour. An Npc draws its
 *  children at the scene's root, so the cards stand in the world. */
function HenFeathers() {
    const world = useWorld();
    const hen = useEntity();
    const isFleeing = useTrait(hen, HenTrait)?.isFleeing ?? false;
    const appearance = useTrait(hen, AppearanceTrait);
    const { map } = usePixelTexture(featherCard);
    const coat = useMemo(() => {
        if (appearance?.kind !== CritterKind.Chicken) return "#ffffff";
        const ramp = readCoatRamp(
            readCritterCoat({
                kind: CritterKind.Chicken,
                seed: appearance.seed,
            }),
        );
        return ramp[4] ?? "#ffffff";
    }, [appearance?.kind, appearance?.seed]);
    const feathersRef = useRef<(LooseFeather | null)[]>([null, null]);
    const scattersRef = useRef(0);
    const cardsRef = useRef<(Mesh | null)[]>([]);
    const isChicken = appearance?.kind === CritterKind.Chicken;
    useEffect(() => {
        //  The cow walks the hens' routine too, and drops no feathers.
        if (!isFleeing || !isChicken) return;
        const at = readTrait(hen, TransformTrait)?.position;
        if (!at) return;
        scattersRef.current += 1;
        const count = scattersRef.current % 2 === 0 ? 2 : 1;
        for (let slot = 0; slot < count; slot += 1) {
            const angle = scattersRef.current * 2.4 + slot * 2.1;
            feathersRef.current[slot] = {
                seconds: 0,
                x: at.x,
                y: at.y,
                z: at.z,
                driftX: Math.cos(angle) * 0.25,
                driftZ: Math.sin(angle) * 0.25,
                phase: slot * 1.7,
            };
        }
    }, [isFleeing, isChicken, hen]);
    useFrame(({ camera }, deltaSeconds) => {
        feathersRef.current.forEach((loose, slot) => {
            const card = cardsRef.current[slot];
            if (!card) return;
            card.visible = loose !== null && loose.seconds < feather.seconds;
            if (!loose || !card.visible) return;
            loose.seconds += deltaSeconds;
            const time = loose.seconds;
            const ground =
                findGroundHeight(world, { x: loose.x, z: loose.z }) ?? loose.y;
            //  A short throw up off the hen's back, then the drift down.
            const height = Math.max(
                0.04,
                feather.from +
                    feather.rise * time * Math.exp(-4 * time) -
                    feather.fall * Math.max(0, time - 0.25),
            );
            const sway =
                Math.sin(time * feather.swayHertz * Math.PI * 2 + loose.phase) *
                feather.sway;
            card.position.set(
                loose.x + loose.driftX * time + sway,
                ground + height,
                loose.z + loose.driftZ * time,
            );
            card.quaternion.copy(camera.quaternion);
            card.rotateZ(sway * 3);
        });
    });
    return Array.from({ length: featherSlots }, (_, slot) => (
        <mesh
            key={slot}
            ref={(mesh) => {
                cardsRef.current[slot] = mesh;
            }}
            scale={feather.size}
            visible={false}
        >
            <planeGeometry />
            <meshLambertMaterial
                map={map}
                color={coat}
                alphaTest={0.5}
                side={DoubleSide}
                emissive={coat}
                emissiveIntensity={0.35}
                emissiveMap={map}
            />
        </mesh>
    ));
}

/** Makes the NPC it stands in chase the hens of `yard`, for
 *  `henChaserRoutines`. */
export function HenChaser({ yard }: HenProps) {
    const record = flattenYard(yard);
    useTownsfolkTrait(JSON.stringify(record), (authority, entity) =>
        addOrSetTrait(authority, entity, HenChaserTrait, record),
    );
    return null;
}

/** Where a work loop walks between, on the ground. */
export interface WorkPath {
    from: Position;
    to: Position;
}

/** What `Work` takes: the place it works at, the act at each end of its
 *  path, and the path, which a villager that works where it stands
 *  leaves out. */
export interface WorkProps {
    /** Where it works: a `Place` of its schedule, or the game's name for
     *  it. The name is the one the game's own rule reads to say whether it
     *  works now, as `setWorking` writes it. A villager with a schedule
     *  works only while it keeps its stop there. */
    place: Place | string;
    /** A clip its sheet draws, played at each end of every lap for as long
     *  as its place works, such as `"hand-over"` to set a load down and
     *  take the next. A crouch to the ground, such as `"stoop"`, reads on
     *  such a loop as picking something up over and over. */
    act: string;
    /** Where its loop walks between, on the ground; left out, its home. */
    path?: WorkPath;
    /** Carries from `from` to `to`, as the miller a sack.
     *  @defaultValue `false` */
    carries?: boolean;
}

/** Puts the villager it stands in to a work loop while its place works:
 *  `<Npc routines={dayRoutines}><Villager home={at} wander={1.2} /><Work place="bakery" act="hand-over" path={{ from, to }} carries /></Npc>`.
 *  Its routines must be `dayRoutines`, or built by `extendDayRoutines`,
 *  which hold the loop. */
export function Work({ place: where, act, path, carries = false }: WorkProps) {
    const place = typeof where === "string" ? where : where.name;
    const entity = useEntity();
    const villager = useTrait(entity, VillagerTrait);
    const home: Position | undefined = villager && [
        villager.homeX,
        0,
        villager.homeZ,
    ];
    const [from, to] = path ? [path.from, path.to] : [home, home];
    const record = from &&
        to && {
            place,
            act,
            fromX: from[0],
            fromZ: from[2],
            toX: to[0],
            toZ: to[2],
            carries,
        };
    useTownsfolkTrait(JSON.stringify(record ?? null), (authority, npc) => {
        if (!record) return;
        const work = npc.get(WorkTrait);
        addOrSetTrait(authority, npc, WorkTrait, {
            ...record,
            isWorking: work?.isWorking ?? false,
            isCarrying: work?.isCarrying ?? false,
        });
    });
    return null;
}

/** Says whether `npc`'s place works now, which puts it to its loop or
 *  back to its routine on the next step. */
export function setWorking(
    step: AuthoritativeStep,
    npc: Entity,
    isWorking: boolean,
) {
    if (npc.get(WorkTrait)?.isWorking === isWorking) return;
    setTrait(step, npc, WorkTrait, { isWorking });
}

/** Whether `villager`'s schedule keeps it at `place` now, arrived there
 *  or not; false with no schedule. */
export function isScheduledAtPlace(villager: Entity, place: Place) {
    const record = villager.get(VillagerTrait);
    return !!record && findScheduledPlace(record) === place;
}

/** Whether `villager` keeps its schedule's stop at `place` now and has
 *  arrived there, as a job reads before it gives the villager work; false
 *  with no schedule. */
export const isAtScheduledStop = (villager: Entity, place: Place) =>
    isScheduledAtPlace(villager, place) &&
    !!villager.get(VillagerTrait)?.isAtScheduledStop;

/** Where a villager stands in its day, as `readVillagerDay` gives it. */
export interface VillagerDay {
    /** The schedule's name. */
    schedule: string;
    /** The stop it keeps now, by its place in the schedule's list. */
    stopIndex: number;
    /** The stop's place's name. */
    place: string;
    isAtScheduledStop: boolean;
    /** The hour its next stop starts, its lateness included. */
    nextStopAtHour: number;
    reason: StopReason;
    /** The scene its stop stands on now, by the clock; empty for a
     *  schedule that names no scene. Whether this map's copy is in play
     *  is `InactiveTrait`'s: just past a boundary it may still walk to
     *  the exit. */
    scene: string;
}

/** Where `villager` stands in its day and why, for a test or a tool, as
 *  the dump's `VillagerTrait` holds it; undefined with no schedule. */
export function readVillagerDay(villager: Entity): VillagerDay | undefined {
    const record = villager.get(VillagerTrait);
    if (!record?.schedule) return undefined;
    const {
        schedule,
        stopIndex,
        place,
        isAtScheduledStop,
        nextStopAtHour,
        reason,
    } = record;
    return {
        schedule,
        stopIndex,
        place,
        isAtScheduledStop,
        nextStopAtHour,
        reason,
        scene: findScheduledPlace(record)?.scene ?? record.scene,
    };
}

/** Whether `character` carries its work's load now, which its walk shows. */
export const isCarryingWork = (character: Entity) =>
    character.get(WorkTrait)?.isCarrying ?? false;

const villagers = /*#__PURE__*/ createQuery(VillagerTrait, NpcTrait);
const hens = /*#__PURE__*/ createQuery(HenTrait, NpcTrait, TransformTrait);
const chasers = /*#__PURE__*/ createQuery(HenChaserTrait, TransformTrait);
const workers = /*#__PURE__*/ createQuery(WorkTrait, NpcTrait);
const houses = /*#__PURE__*/ createQuery(DoorTrait);

//  Scratch, written in place each step.
const pathFrom = new Vector3();
const pathTo = new Vector3();
const pick = new Vector3();
const away = new Vector3();
const flight = new Vector3();

type YardRecord = typeof yardFields;

function isInYard(yard: YardRecord, x: number, z: number) {
    const dx = x - yard.centerX;
    const dz = z - yard.centerZ;
    if (yard.radius > 0) return measureLength(dx, dz) <= yard.radius;
    return (
        dx >= yard.minX && dx <= yard.maxX && dz >= yard.minZ && dz <= yard.maxZ
    );
}

/** What `measureYardRun` takes: where a run starts, and its way, a unit
 *  vector on the ground. */
interface YardRunOptions {
    x: number;
    z: number;
    way: Vector3Like;
}

/** Metres a run from (x, z) along `way` keeps inside the yard, 0 from a
 *  point outside it. */
function measureYardRun(yard: YardRecord, { x, z, way }: YardRunOptions) {
    if (!isInYard(yard, x, z)) return 0;
    const dx = x - yard.centerX;
    const dz = z - yard.centerZ;
    if (yard.radius > 0) {
        const along = dx * way.x + dz * way.z;
        const inside = dx * dx + dz * dz - yard.radius * yard.radius;
        return -along + Math.sqrt(Math.max(0, along * along - inside));
    }
    return Math.min(
        measureToEdge(dx, way.x, yard.minX, yard.maxX),
        measureToEdge(dz, way.z, yard.minZ, yard.maxZ),
    );
}

/** Metres from `offset` along one axis at `rate` a metre to the nearer of
 *  `min` and `max` it runs toward. */
function measureToEdge(offset: number, rate: number, min: number, max: number) {
    if (rate > 0) return (max - offset) / rate;
    if (rate < 0) return (min - offset) / rate;
    return Infinity;
}

function isSameYard(first: YardRecord, second: YardRecord) {
    return (
        Math.abs(first.centerX - second.centerX) < 0.01 &&
        Math.abs(first.centerZ - second.centerZ) < 0.01
    );
}

function isWalking(npc: Entity) {
    const target = npc.get(WalkTargetTrait);
    return !!target && (target.point !== null || target.entity !== null);
}

//  How much longer than the line a path may run: a flight runs straight
//  rather than round an obstacle, and a stroll never takes the long way
//  round, which its walk's timeout, twice the line's time, would end.
const straightDetour = 1.1;
const strollDetour = 1.8;

/** What `isWalkable` takes: where the walk starts and ends, and how many
 *  times the line's length its path may run. */
interface WalkableOptions {
    from: Vector3Like;
    x: number;
    z: number;
    maxDetour: number;
}

/** Whether a walk runs whole along the navmesh, no more than `maxDetour`
 *  times the line's length; true before the navmesh lands, where the walk
 *  itself is refused. */
function isWalkable(
    step: AuthoritativeStep,
    { from, x, z, maxDetour }: WalkableOptions,
) {
    const handle = step.world
        .queryFirst(NavMeshTrait)
        ?.get(NavMeshTrait)?.handle;
    if (!handle) return true;
    //  On the ground at both ends: a character's transform stands at its
    //  body's middle, which the navmesh's search would snap elsewhere.
    pathFrom.set(from.x, findGroundHeight(step.world, from) ?? from.y, from.z);
    pathTo.set(x, findGroundHeight(step.world, { x, z }) ?? from.y, z);
    const route = findPath(handle, { from: pathFrom, to: pathTo });
    if (route.refusal || route.partial) return false;
    let length = 0;
    let previous: Vector3Like = pathFrom;
    for (const corner of route.corners) {
        length += measureLength(corner.x - previous.x, corner.z - previous.z);
        previous = corner;
    }
    return length <= maxDetour * measureLength(x - from.x, z - from.z) + 0.05;
}

/** What `walkToBest` takes: how many points it draws, and how many times
 *  the line's length a pick's path may run. */
interface WalkToBestOptions {
    picks: number;
    maxDetour: number;
}

/** Sends `npc` to the best of `picks` points `draw` gives, null for no
 *  pick: the walkable one farthest from where it stands, so a walk never
 *  ends where it starts. With none, it walks nowhere, its step ends, and
 *  this answers false. */
function walkToBest(
    step: AuthoritativeStep,
    npc: Entity,
    { picks, maxDetour }: WalkToBestOptions,
    draw: (out: Vector3) => Vector3 | null,
): boolean {
    const from = npc.get(TransformTrait)?.position;
    if (!from) return false;
    let bestX = from.x;
    let bestZ = from.z;
    let bestDistance = -1;
    for (let index = 0; index < picks; index += 1) {
        const point = draw(pick);
        if (!point) continue;
        const distance = measureLength(point.x - from.x, point.z - from.z);
        if (
            distance <= bestDistance ||
            !isWalkable(step, {
                from,
                x: point.x,
                z: point.z,
                maxDetour,
            })
        )
            continue;
        bestX = point.x;
        bestZ = point.z;
        bestDistance = distance;
    }
    setWalkTarget(step, npc, [bestX, bestZ]);
    return bestDistance >= 0;
}

/** What `pickAround` takes. */
interface AroundOptions {
    x: number;
    z: number;
    radius: number;
}

/** A point `radius` metres at a seeded angle round (x, z). */
function pickAround(
    step: AuthoritativeStep,
    out: Vector3,
    { x, z, radius }: AroundOptions,
) {
    const angle = randomRange(step, 0, Math.PI * 2);
    return out.set(x + cosine(angle) * radius, 0, z + sine(angle) * radius);
}

/** Sends `npc` on a stroll round its home, or all the way home where it
 *  stands past its wander and no stroll is short enough to take. */
function answerWander(step: AuthoritativeStep, npc: Entity) {
    const villager = npc.get(VillagerTrait);
    const position = npc.get(TransformTrait)?.position;
    if (!villager || !position) return;
    const { homeX, homeZ } = villager;
    const radius = Math.max(villager.wander, wanderNearest);
    const isStrolling = walkToBest(
        step,
        npc,
        { picks: wanderPicks, maxDetour: strollDetour },
        (out) =>
            pickAround(step, out, {
                x: homeX,
                z: homeZ,
                radius: randomRange(step, wanderNearest, radius),
            }),
    );
    if (
        !isStrolling &&
        measureLength(position.x - homeX, position.z - homeZ) > radius
    )
        setWalkTarget(step, npc, [homeX, homeZ]);
}

function answerHenWalk(step: AuthoritativeStep, npc: Entity) {
    const hen = npc.get(HenTrait);
    const position = npc.get(TransformTrait)?.position;
    if (!hen || !position) return;
    const { x, z } = position;
    //  A hen walks round its yard's fences as it always has.
    walkToBest(step, npc, { picks: henPicks, maxDetour: Infinity }, (out) => {
        pickAround(step, out, {
            x,
            z,
            radius: randomRange(step, henWalk[0], henWalk[1]),
        });
        return isInYard(hen, out.x, out.z) ? out : null;
    });
}

/** Sends `npc` after a seeded hen of its yard. */
function answerChaseHen(step: AuthoritativeStep, npc: Entity) {
    const chaser = npc.get(HenChaserTrait);
    if (!chaser) return;
    let count = 0;
    readEach(step.world, hens, ([hen]) => {
        if (isSameYard(hen, chaser)) count += 1;
    });
    //  None to chase: a walk to where it stands ends, and the routine waits.
    if (count === 0) {
        const position = npc.get(TransformTrait)?.position;
        if (position) setWalkTarget(step, npc, [position.x, position.z]);
        return;
    }
    let chosen = randomInt(step, 0, count - 1);
    readEach(step.world, hens, ([hen], entity) => {
        if (!isSameYard(hen, chaser) || chosen-- !== 0) return;
        setWalkTarget(step, npc, entity);
    });
}

//  Written in place for each glance.
const glanceTarget = new Quaternion();

/** Turns a villager at its post to a facing rolled from the world's
 *  random: within `postGlanceHalfArcRadians` of its post's yaw, and at least
 *  `minPostGlanceRadians` from where it faces, in one roll over the two
 *  stretches of the arc either side of it. */
function answerGlance(step: AuthoritativeStep, npc: Entity) {
    const villager = npc.get(VillagerTrait);
    const rotation = npc.get(TransformTrait)?.rotation;
    if (!villager || !rotation || !npc.has(TurnTrait)) return;
    const yaw = quaternionToYaw(rotation);
    const now = MathUtils.clamp(
        wrapTurn(yaw - villager.postYawRadians),
        -postGlanceHalfArcRadians,
        postGlanceHalfArcRadians,
    );
    const below = Math.max(
        0,
        now - minPostGlanceRadians + postGlanceHalfArcRadians,
    );
    const above = Math.max(
        0,
        postGlanceHalfArcRadians - now - minPostGlanceRadians,
    );
    const roll = randomRange(step, 0, below + above);
    const offset =
        roll < below
            ? -postGlanceHalfArcRadians + roll
            : now + minPostGlanceRadians + (roll - below);
    const target = villager.postYawRadians + offset;
    yawToQuaternion(target, glanceTarget);
    //  Timed by the turn the body makes from where it faces, the short
    //  way round, which differs from the roll's where it stood past the
    //  arc, as after a player turned it.
    const { standTurnRate, maxTurnSeconds } =
        npc.get(MovementTrait) ?? characterMovementSettings;
    const seconds = Math.min(
        Math.abs(wrapTurn(target - yaw)) / standTurnRate,
        maxTurnSeconds,
    );
    startTurn(
        editTrait(step, npc, TurnTrait),
        rotation,
        glanceTarget,
        Math.max(seconds, heldGlanceSeconds),
    );
}

/** Sends a worker along its path, out to its far end or back, carrying
 *  on the way out where its work carries. */
function answerWorkWalk(step: AuthoritativeStep, npc: Entity, isOut: boolean) {
    const work = npc.get(WorkTrait);
    if (!work) return;
    const gathering = npc.get(GatheringTrait);
    if (gathering) {
        if (work.isCarrying)
            setTrait(step, npc, WorkTrait, { isCarrying: false });
        setWalkTarget(step, npc, [gathering.x, gathering.z]);
        return;
    }
    const isCarrying = isOut && work.carries;
    if (work.isCarrying !== isCarrying)
        setTrait(step, npc, WorkTrait, { isCarrying });
    setWalkTarget(
        step,
        npc,
        isOut ? [work.toX, work.toZ] : [work.fromX, work.fromZ],
    );
}

/** The ends a work loop walks between. */
type WorkEnds = Pick<
    TraitRecord<typeof WorkTrait>,
    "fromX" | "fromZ" | "toX" | "toZ"
>;

/** Metres from a loop's end within which its act plays: past a walk's
 *  arrival, which ends about 0.35 m short on the navmesh. */
const actReach = 1;

//  Written in place for each act.
const workFacing = new Quaternion();

/** Radians within which a worker already faces its post's yaw. */
const workFacingTolerance = 1e-3;

/** Turns a villager whose work loop stands in place, both its ends one
 *  point, to its post's yaw before its act: its walk there, from wherever
 *  its day came, leaves it facing the way it came. A loop between two
 *  points faces along its walk. The rotation alone, as the engine's
 *  routines make a turn that takes no time, so a push under way keeps. */
function faceWorkInPlace(step: AuthoritativeStep, npc: Entity, work: WorkEnds) {
    const villager = npc.get(VillagerTrait);
    const rotation = npc.get(TransformTrait)?.rotation;
    if (
        !villager ||
        !rotation ||
        work.fromX !== work.toX ||
        work.fromZ !== work.toZ
    )
        return;
    const away = wrapTurn(quaternionToYaw(rotation) - villager.postYawRadians);
    const isFacing = Math.abs(away) < workFacingTolerance;
    const isTurning = (npc.get(TurnTrait)?.turnSecondsLeft ?? 0) > 0;
    //  Facing its post with no turn under way, it holds still; a turn away
    //  under way ends here too, or it would turn through the act.
    if (isFacing && !isTurning) return;
    yawToQuaternion(villager.postYawRadians, workFacing);
    if (!isFacing)
        editTrait(step, npc, TransformTrait).rotation.copy(workFacing);
    if (!npc.has(TurnTrait)) return;
    const turn = editTrait(step, npc, TurnTrait);
    turn.target.copy(workFacing);
    turn.turnSecondsLeft = 0;
    turn.turns += 1;
}

const isNear = (at: Pick<Vector3Like, "x" | "z">, x: number, z: number) =>
    Math.hypot(at.x - x, at.z - z) < actReach;

/** Whether `npc` stands at an end its loop leads to now: its gathering,
 *  or either end of its work's path. A walk the loop turned on the tick
 *  it arrived acts at neither, and walks on to the right one. */
function isAtLoopEnd(npc: Entity, work: WorkEnds) {
    const at = npc.get(TransformTrait)?.position;
    if (!at) return false;
    const gathering = npc.get(GatheringTrait);
    if (gathering) return isNear(at, gathering.x, gathering.z);
    return isNear(at, work.fromX, work.fromZ) || isNear(at, work.toX, work.toZ);
}

/** Whether `npc`, called to a gathering, has ended its walk at its point,
 *  where its act plays, so a game can hold its moment until the crowd
 *  stands. One still walking within reach, or held there by a
 *  conversation, has not. */
export function isAtGathering(npc: Entity) {
    const gathering = npc.get(GatheringTrait);
    const at = npc.get(TransformTrait)?.position;
    return (
        !!gathering &&
        !!at &&
        !isWalking(npc) &&
        isNear(at, gathering.x, gathering.z)
    );
}

/** Turns a work walk under way where a gathering starts, moves or ends,
 *  so the act at its end plays where the loop now leads: to the gathering,
 *  or back to the work's far end. */
function turnWorkWalk(step: AuthoritativeStep, npc: Entity, work: WorkEnds) {
    const point = npc.get(WalkTargetTrait)?.point;
    if (!point) return;
    const x = point[0];
    const z = point[point.length - 1];
    const gathering = npc.get(GatheringTrait);
    if (gathering) {
        if (x !== gathering.x || z !== gathering.z)
            setWalkTarget(step, npc, [gathering.x, gathering.z]);
    } else if (
        (x !== work.toX || z !== work.toZ) &&
        (x !== work.fromX || z !== work.fromZ)
    )
        setWalkTarget(step, npc, [work.toX, work.toZ]);
}

/** Puts each worker to its loop as its place starts to work, and back to
 *  its wander or its post as it stops. */
function startWork(step: AuthoritativeStep) {
    readEach(step.world, workers, ([work, npc], entity) => {
        const isAtWork = npc.routine === TownsfolkRoutine.Work;
        //  The breath after a refused walk is the loop's too, so work
        //  that stops during it sends the villager to its stop rather than
        //  back to the loop.
        const isInLoop = isAtWork || npc.routine === TownsfolkRoutine.WorkLost;
        const isWorking = isAtWorkLoop(entity);
        if (isWorking && isAtWork) turnWorkWalk(step, entity, work);
        //  The loop's own act under way ends with it, whether or not the
        //  body can walk off yet or a talk holds its routine; a play
        //  another system started since keeps.
        const actPlay = entity.get(WorkActTrait)?.play;
        if (!isWorking && actPlay !== undefined) {
            stopClip(step, entity, { play: actPlay });
            removeTrait(step, entity, WorkActTrait);
        }
        if (isWorking === isInLoop || entity.has(TalkingTrait)) return;
        if (!isWorking && work.isCarrying)
            setTrait(step, entity, WorkTrait, { isCarrying: false });
        sendRoutineEvent(
            step,
            entity,
            isWorking ? TownsfolkEvent.Work : TownsfolkEvent.Rest,
        );
    });
}

type VillagerRecord = TraitRecord<typeof VillagerTrait>;

/** Whether `villager` strolls at its stop now: its place has a `wander`,
 *  and it has arrived there, or keeps home with no schedule. One late
 *  keeps a post where it stands. */
const isStrolling = (villager: VillagerRecord) =>
    isWandering(villager.wander) &&
    (!villager.schedule || villager.isAtScheduledStop);

/** Sends a villager at its stop on a stroll near it, or back to its post,
 *  which ends at once where it stands there. One pushed off its post goes
 *  back by `go`, as `attend` sends it, so its walk takes its turn among
 *  the eight a step. */
function answerStay(step: AuthoritativeStep, npc: Entity) {
    const villager = npc.get(VillagerTrait);
    const position = npc.get(TransformTrait)?.position;
    if (!villager || !position) return;
    if (isStrolling(villager)) answerWander(step, npc);
    else if (
        measureLength(
            position.x - villager.postX,
            position.z - villager.postZ,
        ) > postDrift
    )
        sendRoutineEvent(step, npc, TownsfolkEvent.Go);
    else setWalkTarget(step, npc, [villager.postX, villager.postZ]);
}

//  The study's arrival check: within a metre of the stop's point on the
//  ground, past the walk's own arrival radius.
const arriveReach = 1;
//  A blocked walk's three retries, these many seconds apart, as the
//  research's Graveyard Keeper misses a post when it never tries again.
const retrySeconds = [2, 4, 8] as const;
//  Every walk to a stop the kit starts shares this budget a step, so a
//  shared hour, a jump of the clock or a released hold starts at most
//  eight path searches in one step.
const maxWalkStartsPerStep = 8;

/** The place of the stop `villager` keeps now, or undefined. */
function findScheduledPlace(villager: VillagerRecord) {
    return findSchedule(villager.schedule)?.stops[villager.stopIndex]?.place;
}

/** `villager`'s stop's place as the map it stands on holds it: one on
 *  another scene reads as behind this scene's exit to it. */
function findStopPlace(villager: VillagerRecord) {
    const place = findScheduledPlace(villager);
    return place && toLocalPlace(place, villager.scene);
}

/** A place as one scene's map holds it, its door an exit's or a house's. */
interface LocalPlace extends Omit<Place, "door"> {
    readonly door: Doorway | undefined;
}

//  Each place on another scene as it reads on each scene, with the exit
//  it was read through, so a step makes no object and a hot reload of
//  the exits reads anew.
const localPlaces = new WeakMap<
    Place,
    Map<string, { exit: Doorway; place: LocalPlace }>
>();

/** `place` as `scene`'s map holds it: itself where it stands on `scene`
 *  or names no scene, and otherwise a place at `scene`'s exit to its
 *  scene, behind it, as a place behind a door stands at the door's step,
 *  facing it. Undefined for a place no exit reaches, which a development
 *  world refuses as the villager mounts. */
function toLocalPlace(place: Place, scene: string): LocalPlace | undefined {
    if (!place.scene || place.scene === scene) return place;
    const exit = scene ? findExit(scene, place.scene) : undefined;
    if (!exit) return undefined;
    let byScene = localPlaces.get(place);
    if (!byScene) {
        byScene = new Map();
        localPlaces.set(place, byScene);
    }
    const kept = byScene.get(scene);
    if (kept?.exit === exit) return kept.place;
    const local: LocalPlace = {
        name: place.name,
        at: exit.step,
        facingRadians: wrapTurn(exit.facingRadians + Math.PI),
        wander: 0,
        door: exit,
        scene: place.scene,
    };
    byScene.set(scene, { exit, place: local });
    return local;
}

/** A place where `at` stands, for a stop no exit reaches: the villager
 *  keeps it where it stands, late, rather than walk to a point on another
 *  map. */
function readStandInPlace(place: Place, at: Vector3Like): LocalPlace {
    return {
        name: place.name,
        at: [at.x, at.y, at.z],
        facingRadians: undefined,
        wander: 0,
        door: undefined,
        scene: place.scene,
    };
}

/** Whether `villager` keeps its stop where it stands, late: its walk ran
 *  out of retries, or no house on the map names its stop's door. */
const isBlocked = (villager: VillagerRecord) =>
    villager.retries > retrySeconds.length ||
    villager.doorRefusal === DoorRefusal.NoHouse ||
    villager.doorRefusal === DoorRefusal.SharedDoor ||
    villager.doorRefusal === DoorRefusal.NoExit;

/** Marks a villager whose walk ended at its stop as arrived, its post
 *  where it stands. One whose walk was for an earlier stop walks again,
 *  and one out of retries keeps the stop where it stands, late. One at
 *  its door's step, or its shoulder, has arrived only once it is in, so
 *  its door's system takes it from here. A walk round a player goes on
 *  to its stop. */
function answerArrive(step: AuthoritativeStep, npc: Entity) {
    const villager = npc.get(VillagerTrait);
    const position = npc.get(TransformTrait)?.position;
    if (!villager || !position) return;
    //  A walk round that reached its side step goes on to the stop; one
    //  out of retries ends as a walk to the stop does.
    if (villager.isDetouring) {
        const isSpent = villager.retries > retrySeconds.length;
        setTrait(step, npc, VillagerTrait, {
            isDetouring: false,
            ...(!isSpent && { isGoDue: true }),
        });
        if (!isSpent) return;
    }
    const settled = { postX: position.x, postZ: position.z };
    const isNear =
        measureLength(
            position.x - villager.homeX,
            position.z - villager.homeZ,
        ) <= arriveReach;
    if (!villager.schedule) {
        //  Home: the walk ends within its arrival radius, so the post is
        //  where it stands, or it would drift for ever.
        setTrait(step, npc, VillagerTrait, { ...settled, retries: 0 });
        return;
    }
    const isForStop = villager.walkStopIndex === villager.stopIndex;
    //  A walk that ends where it stands, out of retries, is no arrival,
    //  however near the stop it gave up.
    if (isForStop && isBlocked(villager)) {
        setTrait(step, npc, VillagerTrait, {
            ...settled,
            reason: StopReason.LateBlocked,
        });
        return;
    }
    if (isForStop && isNear) {
        const isAtDoor = !!findStopPlace(villager)?.door;
        setTrait(step, npc, VillagerTrait, {
            ...settled,
            isAtScheduledStop: !isAtDoor,
            reason: isAtDoor ? StopReason.Walking : StopReason.Arrived,
            retries: 0,
        });
        return;
    }
    setTrait(step, npc, VillagerTrait, { isGoDue: true });
}

/** Holds the walk a blocked villager tries again for its retry's
 *  back-off: 2, 4 and 8 s. Past the third it keeps the stop where it
 *  stands, marked late, until its next stop. */
function answerLost(step: AuthoritativeStep, npc: Entity) {
    const villager = npc.get(VillagerTrait);
    if (!villager) return;
    const retries = villager.retries + 1;
    const wait = retrySeconds[retries - 1] ?? 0;
    setTrait(step, npc, VillagerTrait, {
        retries,
        walkAfterSeconds: readGameSecondsAfter(step, wait),
    });
}

//  Scratch, written in place each step.
const waitingWalks: Entity[] = [];

/** When a walk asked for falls due: once asked, and past its back-off. */
const readWalkDueSeconds = (npc: Entity) => {
    const villager = npc.get(VillagerTrait);
    return villager
        ? Math.max(villager.walkAskedAtSeconds, villager.walkAfterSeconds)
        : 0;
};

const compareWalkDue = (first: Entity, second: Entity) =>
    readWalkDueSeconds(first) - readWalkDueSeconds(second);

/** Whether the walk `villager`'s routine asks for goes to its door's
 *  shoulder, to wait there while the door is busy or its step blocked. */
const isShoulderWalk = (step: AuthoritativeStep, villager: VillagerRecord) =>
    !!findStopPlace(villager)?.door &&
    readSecondsUntil(step, villager.doorRetryAtSeconds) > 0;

/** Where the walk `villager`'s routine asked for goes: round a player on
 *  its path, to its door's shoulder to wait, to its stop, or, out of
 *  retries, where it stands, so its walk ends there. */
function readWalkPoint(
    step: AuthoritativeStep,
    villager: VillagerRecord,
    position: Vector3Like,
): RoutePoint {
    if (villager.retries > retrySeconds.length) return [position.x, position.z];
    if (villager.isDetouring) return [villager.detourX, villager.detourZ];
    const door = findStopPlace(villager)?.door;
    if (door && isShoulderWalk(step, villager)) return readDoorShoulder(door);
    return [villager.homeX, villager.homeZ];
}

/** Starts the walks the villagers' routines asked for, to the stop each
 *  keeps now, eight a step, oldest due first. A walk a player stands in
 *  the way of stays asked for, held, until `holdVillagers` lets it go on
 *  through them, so a crowd let go at once still starts eight a step. */
function startWalks(step: AuthoritativeStep) {
    waitingWalks.length = 0;
    readEach(step.world, villagers, ([villager], entity) => {
        //  A talk, a hold or a suspension keeps its walk asked for, so it takes its turn
        //  among the eight once the villager can act.
        if (
            villager.walkAskedAtSeconds >= 0 &&
            readSecondsUntil(step, villager.walkAfterSeconds) <= 0 &&
            !entity.has(TalkingTrait) &&
            !entity.has(MachinePausedTrait) &&
            !hasTrait(entity, SuspendedTrait)
        )
            waitingWalks.push(entity);
    });
    waitingWalks.sort(compareWalkDue);
    let started = 0;
    for (const npc of waitingWalks) {
        if (started >= maxWalkStartsPerStep) break;
        const villager = npc.get(VillagerTrait);
        //  A gathering, a place at work or an order took the villager
        //  from its walk while it waited: its next `go` asks again.
        if (npc.get(NpcTrait)?.routine !== TownsfolkRoutine.Go) {
            setTrait(step, npc, VillagerTrait, { walkAskedAtSeconds: -1 });
            continue;
        }
        const position = npc.get(TransformTrait)?.position;
        if (!villager || !position) continue;
        const point = readWalkPoint(step, villager, position);
        if (
            !isGoingPast(step, npc, villager) &&
            isPathBlocked(step, npc, point)
        )
            continue;
        started += 1;
        setWalkTarget(step, npc, point);
        setTrait(step, npc, VillagerTrait, {
            walkAskedAtSeconds: -1,
            walkStopIndex: villager.stopIndex,
            isGoDue: false,
            isAtShoulder:
                !villager.isDetouring && isShoulderWalk(step, villager),
        });
    }
    waitingWalks.length = 0;
}

/** Whether `hour` lies inside `villager`'s stop's span of hours, round
 *  the clock; a schedule of one stop spans the day. */
function isInStop(villager: VillagerRecord, hour: number) {
    const { stopStartHour: start, nextStopAtHour: end } = villager;
    if (start === end) return true;
    return start < end
        ? hour >= start && hour < end
        : hour >= start || hour < end;
}

/** Why a scheduled villager who has not arrived stands where it does. */
function readLateReason(
    npc: Entity,
    villager: VillagerRecord,
    routine: string,
) {
    if (npc.has(TalkingTrait) || npc.has(MachinePausedTrait))
        return StopReason.LateHeld;
    if (npc.has(GatheringTrait)) return StopReason.Gathering;
    //  Indoors, bound out, or at its door's step, bound in.
    if (
        villager.doorRefusal === ActivationRefusal.NoFloor ||
        villager.doorRefusal === DoorRefusal.NoExit
    )
        return StopReason.LateBlocked;
    if (
        villager.doorRefusal === ActivationRefusal.Occupied ||
        villager.doorRefusal === ActivationRefusal.PhysicsLoading ||
        villager.doorRefusal === DoorRefusal.StepBlocked
    )
        return StopReason.LateHeld;
    if (villager.insideDoor) return StopReason.Walking;
    if (!dayRoutineNames.has(routine)) return StopReason.LateOrder;
    //  On its way, a walk asked for or under way, it is walking; a blocked
    //  stop reads late once its walk has ended.
    const isOnItsWay =
        villager.isGoDue ||
        routine === TownsfolkRoutine.Go ||
        routine === TownsfolkRoutine.Lost;
    if (!isOnItsWay && isBlocked(villager)) return StopReason.LateBlocked;
    return StopReason.Walking;
}

//  An order's routines are the ones a game adds, such as `takeOrders`'s.
const dayRoutineNames = new Set<string>(Object.values(TownsfolkRoutine));

/** Keeps each scheduled villager's stop by the day clock: where the hour
 *  leaves its stop, writes the new one as not arrived and owes the
 *  routine a `go`, sent once its owner, a talk, a hold, an order or a
 *  gathering, lets it go. A walk under way for an earlier stop turns to
 *  the new one. A jump of the clock resolves to the stop at the new hour. */
function keepSchedules(step: AuthoritativeStep) {
    //  Read once a step, and only where a villager keeps a schedule, so a
    //  world of two clocks and no schedule never asks which clock.
    //  ponytail: one clock a world; a schedule names its Landscape's
    //  ground once a game holds two clocks and a scheduled villager.
    let hour: number | undefined;
    readEach(step.world, villagers, ([villager, npc], entity) => {
        if (!villager.schedule) return;
        const schedule = findSchedule(villager.schedule);
        hour ??= findTimeOfDay(step.world);
        if (!schedule || hour === undefined) return;
        let record = villager;
        if (record.stopIndex < 0 || !isInStop(record, hour)) {
            const stop = readScheduledStop(schedule, hour, {
                villager: record.key,
            });
            const isNewStop = stop.index !== record.stopIndex;
            const local = toLocalPlace(stop.place, record.scene);
            const position = entity.get(TransformTrait)?.position;
            const place =
                local ??
                (position && readStandInPlace(stop.place, position)) ??
                stop.place;
            //  Indoors, a next stop behind the same door keeps it in, and
            //  one away on another scene stays away while its next stop
            //  is on a third, behind this map's exit to that one.
            const isStillIn =
                !!record.insideDoor &&
                ((!!place.door && isInsideDoor(record, place.door)) ||
                    (isExitDoor(record.insideDoor) &&
                        !!place.door &&
                        isExitDoor(place.door.name) &&
                        hasTrait(entity, InactiveTrait)));
            setTrait(step, entity, VillagerTrait, {
                ...readStopFields(stop, place, record.postYawRadians),
                ...(isStillIn && place.door && { insideDoor: place.door.name }),
                ...(isNewStop && {
                    isAtScheduledStop: isStillIn,
                    isGoDue: !isStillIn,
                    retries: 0,
                    reason: isStillIn ? StopReason.Arrived : StopReason.Walking,
                    doorRefusal: "",
                    doorRetryAtSeconds: 0,
                    isAtShoulder: false,
                    isDetouring: false,
                    playerHeldSinceSeconds: -1,
                }),
                //  A stop no exit reaches, as after a hot reload of the
                //  exits: kept where it stands, late.
                ...(!local && {
                    isAtScheduledStop: false,
                    isGoDue: false,
                    reason: StopReason.LateBlocked,
                    doorRefusal: DoorRefusal.NoExit,
                }),
            });
            record = entity.get(VillagerTrait) ?? record;
        }
        if (record.isGoDue) sendGo(step, entity, record, npc.routine);
        const reason = record.isAtScheduledStop
            ? StopReason.Arrived
            : readLateReason(entity, record, npc.routine);
        if (reason !== record.reason)
            setTrait(step, entity, VillagerTrait, { reason });
    });
}

/** Sends a villager the `go` its schedule owes it where its owner allows:
 *  at its stop's `stay`, free of a talk and a hold. A walk under way for
 *  an earlier stop turns to the new one at once. */
function sendGo(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
    routine: string,
) {
    //  Indoors, its door's system brings it out and sends the `go`.
    if (
        villager.insideDoor ||
        npc.has(TalkingTrait) ||
        npc.has(MachinePausedTrait)
    )
        return;
    if (routine === TownsfolkRoutine.Go && isWalking(npc)) {
        //  Stands and asks again, so the new walk takes its place among
        //  the eight a step that start.
        setWalkTarget(step, npc, null);
        setTrait(step, npc, VillagerTrait, {
            walkAskedAtSeconds: readGameSecondsAfter(step, 0),
            isGoDue: false,
        });
        return;
    }
    if (routine === TownsfolkRoutine.Stay)
        sendRoutineEvent(step, npc, TownsfolkEvent.Go);
}

/** Answers the steps the townsfolk's routines ask for by name. */
function answerActions(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(
        step,
        RoutineActionRequestedEvent,
    )) {
        if (!entity) continue;
        switch (record.name) {
            case TownsfolkAction.Stay:
                answerStay(step, entity);
                break;
            case TownsfolkAction.Go:
                //  Started by `startWalks`, eight a step, oldest due first.
                if (entity.has(VillagerTrait))
                    setTrait(step, entity, VillagerTrait, {
                        walkAskedAtSeconds: readGameSecondsAfter(step, 0),
                    });
                break;
            case TownsfolkAction.Arrive:
                answerArrive(step, entity);
                break;
            case TownsfolkAction.Lost:
                answerLost(step, entity);
                break;
            case TownsfolkAction.Glance: {
                const villager = entity.get(VillagerTrait);
                if (villager && !isStrolling(villager))
                    answerGlance(step, entity);
                break;
            }
            case TownsfolkAction.HenWalk:
                answerHenWalk(step, entity);
                break;
            case TownsfolkAction.HenFlee: {
                const hen = entity.get(HenTrait);
                if (hen) setWalkTarget(step, entity, [hen.fleeX, hen.fleeZ]);
                break;
            }
            case TownsfolkAction.ChaseHen:
                answerChaseHen(step, entity);
                break;
            case TownsfolkAction.WorkFetch:
            case TownsfolkAction.WorkReturn:
                answerWorkWalk(
                    step,
                    entity,
                    record.name === TownsfolkAction.WorkFetch,
                );
                break;
            case TownsfolkAction.WorkAct: {
                const work = entity.get(WorkTrait);
                if (!work) break;
                if (work.isCarrying)
                    setTrait(step, entity, WorkTrait, { isCarrying: false });
                //  An act queued before its loop ended, as at a shift's
                //  close, plays nothing.
                if (!isAtWorkLoop(entity) || !isAtLoopEnd(entity, work)) break;
                const gathering = entity.get(GatheringTrait);
                if (!gathering) faceWorkInPlace(step, entity, work);
                const act = gathering?.act ?? work.act;
                if (!act) break;
                //  It stops as the body steers, so a loop that ends
                //  mid-act walks off rather than sliding the act along.
                addOrSetTrait(step, entity, WorkActTrait, {
                    play: playClip(step, entity, act, { stopOnMove: true }),
                });
                break;
            }
        }
    }
}

/** Sends `event` to the routines `npc` runs, through its own machine. */
function sendRoutineEvent(
    step: AuthoritativeStep,
    npc: Entity,
    event: TownsfolkEvent,
) {
    npc.get(NpcMachineTrait)?.compiled?.machine.send(step, npc, event);
}

/** Whether `npc` faces within half a radian of `point`, or turns toward
 *  it still. */
function isLookingAt(npc: Entity, point: Vector3Like) {
    if ((npc.get(TurnTrait)?.turnSecondsLeft ?? 0) > 0) return true;
    const transform = npc.get(TransformTrait);
    if (!transform) return true;
    const { position } = transform;
    //  A character faces -z unturned.
    away.set(0, 0, -1).applyQuaternion(transform.rotation).setY(0).normalize();
    pick.set(point.x - position.x, 0, point.z - position.z).normalize();
    return away.dot(pick) > lookingCosine;
}

/** Sends a standing villager to look at a player near it, a post's
 *  villager home once it is pushed off its post, and one whose walk at its
 *  stop lost its target on that walk again after the shortest pause. */
function attend(step: AuthoritativeStep) {
    readEach(step.world, villagers, ([villager, npc], entity) => {
        const position = entity.get(TransformTrait)?.position;
        //  A walk asked for keeps its routine, waiting its turn to start.
        if (
            !position ||
            villager.insideDoor ||
            entity.has(TalkingTrait) ||
            isWalking(entity) ||
            villager.walkAskedAtSeconds >= 0
        )
            return;
        //  At work, or bound for it, it keeps to its loop, which walks it
        //  off its post: a look's routine would hold the work's event.
        if (npc.routine === TownsfolkRoutine.Work || isAtWorkLoop(entity))
            return;
        const isPost = !isStrolling(villager);
        if (
            isPost &&
            npc.routine === TownsfolkRoutine.Stay &&
            measureLength(
                position.x - villager.postX,
                position.z - villager.postZ,
            ) > postDrift
        ) {
            sendRoutineEvent(step, entity, TownsfolkEvent.Go);
            return;
        }
        // ponytail: an order's end clears the walk target the interrupted
        // routine was walking to, and `stay` picks its point before that
        // walk alone. The orders plugin putting the target back, or running
        // the step that picked it again, would lift this.
        if (
            npc.routine === TownsfolkRoutine.Stay &&
            npc.step.startsWith("walkToTarget") &&
            readSecondsSince(step, npc.stepAtSeconds) >= stayPauseSeconds[0]
        ) {
            answerStay(step, entity);
            return;
        }
        const nearest = findNearestTarget(step.world, entity, { level: true });
        const player = nearest?.entity.get(TransformTrait)?.position;
        const reach = isPost ? postFaceRadius : glanceRadius;
        if (!nearest || !player || nearest.distance > reach) return;
        //  A post's villager looks for as long as the player stays.
        if (!isPost && isLookingAt(entity, player)) return;
        sendRoutineEvent(step, entity, TownsfolkEvent.Look);
    });
}

/** Whether a player stands within a metre ahead of `npc` on the line to
 *  `target`, a body's width either side of it: by default its walk's, or
 *  the walk asked for that has not started. A walk to a gathering never
 *  waits: the player who sets it off often stands in its way, as at the
 *  counter of a sale that finishes a village. */
function isPathBlocked(
    step: AuthoritativeStep,
    npc: Entity,
    target = readPathTarget(step, npc),
) {
    if (npc.has(GatheringTrait)) return false;
    const position = npc.get(TransformTrait)?.position;
    if (!target || !position) return false;
    const nearest = findNearestTarget(step.world, npc, { level: true });
    const player = nearest?.entity.get(TransformTrait)?.position;
    if (!nearest || !player || nearest.distance > yieldRadius) return false;
    const [x, z] = target.length === 2 ? target : [target[0], target[2]];
    const length = measureLength(x - position.x, z - position.z);
    if (length === 0) return false;
    const wayX = (x - position.x) / length;
    const wayZ = (z - position.z) / length;
    const toX = player.x - position.x;
    const toZ = player.z - position.z;
    const along = toX * wayX + toZ * wayZ;
    const aside = Math.abs(toX * wayZ - toZ * wayX);
    return along > 0 && along <= length && aside <= yieldWidth;
}

/** The point `npc` walks to, or the one the walk it asked for will. */
function readPathTarget(
    step: AuthoritativeStep,
    npc: Entity,
): RoutePoint | undefined {
    const point = npc.get(WalkTargetTrait)?.point;
    if (point) return point;
    const villager = npc.get(VillagerTrait);
    const position = npc.get(TransformTrait)?.position;
    if (!villager || !position || villager.walkAskedAtSeconds < 0) return;
    return readWalkPoint(step, villager, position);
}

/** Holds each villager's routine while a player stands on its path, and
 *  for 1.2 to 2.5 s after a talk ends, as Luminati's villagers linger.
 *  A walk to a stop held 3 s walks round the player by the path's
 *  shoulder where that is walkable, and waits, late-held, where not. Any
 *  other walk held 3 s, such as an order's, whose way is not the kit's to
 *  turn, goes on through the player. */
function holdVillagers(step: AuthoritativeStep) {
    readEach(step.world, villagers, ([villager, npc], entity) => {
        const isTalking = entity.has(TalkingTrait);
        let { resumeAtSeconds } = villager;
        if (villager.wasTalking !== isTalking) {
            if (!isTalking)
                resumeAtSeconds = readGameSecondsAfter(
                    step,
                    randomRange(step, resumeSeconds[0], resumeSeconds[1]),
                );
            setTrait(step, entity, VillagerTrait, {
                wasTalking: isTalking,
                resumeAtSeconds,
            });
        }
        const isLingering = readSecondsUntil(step, resumeAtSeconds) > 0;
        endPassing(step, entity);
        const isPathHeld =
            !isTalking && !isLingering && isPathBlocked(step, entity);
        //  Indoors, the hold's time is the door step's, which the door's
        //  system keeps.
        if (
            !isPathHeld &&
            villager.playerHeldSinceSeconds >= 0 &&
            !villager.insideDoor
        )
            setTrait(step, entity, VillagerTrait, {
                playerHeldSinceSeconds: -1,
            });
        const isHeld =
            !isTalking &&
            (isLingering ||
                (isPathHeld &&
                    !(isWalkToStop(villager, npc.routine)
                        ? walkRound(step, entity, villager)
                        : walkPast(step, entity, villager))));
        if (isHeld === entity.has(MachinePausedTrait)) return;
        if (isHeld) addTrait(step, entity, MachinePausedTrait);
        else removeTrait(step, entity, MachinePausedTrait);
    });
}

/** Whether a villager in `routine` is on its way to its schedule's stop,
 *  which goes round a player in its way. Any other walk goes through. */
const isWalkToStop = (villager: VillagerRecord, routine: string) =>
    !!villager.schedule && routine === TownsfolkRoutine.Go;

/** Whether a player has held `villager`'s walk for its 3 s. */
const hasWaitedForPlayer = (
    step: AuthoritativeStep,
    { playerHeldSinceSeconds }: VillagerRecord,
) =>
    playerHeldSinceSeconds >= 0 &&
    readGameSecondsAfter(step, 0) - playerHeldSinceSeconds >=
        shoulderWaitSeconds;

/** Counts how long `npc` has waited for a player on its path. True once
 *  that is 3 s, so its hold lifts and it goes on. */
function waitForPlayer(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
) {
    if (villager.playerHeldSinceSeconds < 0)
        setTrait(step, npc, VillagerTrait, {
            playerHeldSinceSeconds: readGameSecondsAfter(step, 0),
        });
    return hasWaitedForPlayer(step, villager);
}

/** On a villager walking on through a player who stood in its way 3 s:
 *  its capsule leaves out the players' layer. */
const PassingPlayerTrait = defineTrait("villagerPassingPlayer");
const passingMask = { except: [characterBodies.collisionLayers.players] };

/** Whether `npc` goes on though a player stands in its way: it has waited
 *  its 3 s, or passes them already. The hold and the queue of walks both
 *  read it, so a walk let go also starts. Never on a walk to a stop. */
const isGoingPast = (
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
) =>
    !isWalkToStop(villager, npc.get(NpcTrait)?.routine ?? "") &&
    (npc.has(PassingPlayerTrait) || hasWaitedForPlayer(step, villager));

/** Sends `npc` on through a player who has held its walk 3 s. True once it
 *  goes. The two pass without touching, since bodies that meet part by
 *  moving the player, off the station they stand at. */
function walkPast(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
) {
    if (!isGoingPast(step, npc, villager)) {
        waitForPlayer(step, npc, villager);
        return false;
    }
    //  A villager whose game gave it a mask of its own keeps it.
    if (npc.get(CharacterCapsuleTrait)?.collisionMask === null) {
        setTrait(step, npc, CharacterCapsuleTrait, {
            collisionMask: passingMask,
        });
        addTrait(step, npc, PassingPlayerTrait);
    }
    return true;
}

/** Has `npc` meet players again once none stands within `yieldRadius` of
 *  it, clear of both bodies, after it walked on through one. */
function endPassing(step: AuthoritativeStep, npc: Entity) {
    if (!npc.has(PassingPlayerTrait)) return;
    const nearest = findNearestTarget(step.world, npc, { level: true });
    if (nearest && nearest.distance <= yieldRadius) return;
    setTrait(step, npc, CharacterCapsuleTrait, { collisionMask: null });
    removeTrait(step, npc, PassingPlayerTrait);
}

/** Turns `npc`'s walk to its stop round a player who has held it 3 s: a
 *  side step `shoulderOffset` metres off the path, away from the player
 *  where the navmesh reaches it and to the player's side where not, then
 *  on to the stop beside it. True once the walk turned, so the hold lifts;
 *  a shoulder out of reach is tried again each second. */
function walkRound(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
) {
    if (!waitForPlayer(step, npc, villager)) return false;
    const now = readGameSecondsAfter(step, 0);
    const position = npc.get(TransformTrait)?.position;
    const target = readPathTarget(step, npc);
    const player = findNearestTarget(step.world, npc, {
        level: true,
    })?.entity.get(TransformTrait)?.position;
    if (!position || !target || !player) return false;
    const [x, z] = target.length === 2 ? target : [target[0], target[2]];
    const length = measureLength(x - position.x, z - position.z);
    if (length === 0) return false;
    const wayX = (x - position.x) / length;
    const wayZ = (z - position.z) / length;
    const toX = player.x - position.x;
    const toZ = player.z - position.z;
    //  The player's side of the path, by the cross of the way and the
    //  player: the walk goes round the other first, then the player's.
    const away = toX * wayZ - toZ * wayX >= 0 ? -1 : 1;
    let detourX = 0;
    let detourZ = 0;
    //  A side step off the path where it stands, so the walk on from there
    //  runs beside the path, the player at its side rather than ahead.
    const isReachable = [away, -away].some((side) => {
        detourX = position.x + side * wayZ * shoulderOffset;
        detourZ = position.z - side * wayX * shoulderOffset;
        //  The walk on from the shoulder is a walk to the stop like any
        //  other, with its retries, so only the way to it is searched.
        return isWalkable(step, {
            from: position,
            x: detourX,
            z: detourZ,
            maxDetour: strollDetour,
        });
    });
    if (!isReachable) {
        //  Tried again a second on, so a held crowd searches no path a step.
        setTrait(step, npc, VillagerTrait, {
            playerHeldSinceSeconds: now - shoulderWaitSeconds + 1,
        });
        return false;
    }
    //  Asked again, its age kept, so it takes its turn among the eight.
    setWalkTarget(step, npc, null);
    setTrait(step, npc, VillagerTrait, {
        isDetouring: true,
        detourX,
        detourZ,
        walkAskedAtSeconds:
            villager.walkAskedAtSeconds >= 0
                ? villager.walkAskedAtSeconds
                : villager.playerHeldSinceSeconds,
        playerHeldSinceSeconds: -1,
    });
    return true;
}

/** The threat nearest `hen` within its flight radius, a player's
 *  character or a chaser, or undefined. */
function findThreat(
    step: AuthoritativeStep,
    hen: Entity,
    position: Vector3Like,
): Vector3Like | undefined {
    const nearest = findNearestTarget(step.world, hen, { level: true });
    const player =
        nearest && nearest.distance <= fleeRadius
            ? nearest.entity.get(TransformTrait)?.position
            : undefined;
    threatSearch.from = position;
    threatSearch.threat = player;
    threatSearch.distance = player && nearest ? nearest.distance : fleeRadius;
    readEach(step.world, chasers, noteChaser);
    const { threat } = threatSearch;
    threatSearch.from = undefined;
    threatSearch.threat = undefined;
    return threat;
}

/** What `findThreat`'s search over the chasers holds, at module scope so
 *  the step makes no closure per hen. */
const threatSearch: ThreatSearch = {
    from: undefined,
    threat: undefined,
    distance: 0,
};

/** Where a threat search stands: the hen's place, the nearest threat so
 *  far and its distance. */
interface ThreatSearch {
    from: Vector3Like | undefined;
    threat: Vector3Like | undefined;
    distance: number;
}

//  The nearest chaser's place: a copy, since the pass's record ends with
//  its visit.
const chaserAt = new Vector3();

const noteChaser: ReadEachCallback<
    [typeof HenChaserTrait, typeof TransformTrait]
> = ([, transform]) => {
    const { from } = threatSearch;
    if (!from) return;
    const distance = measureLength(
        transform.position.x - from.x,
        transform.position.z - from.z,
    );
    if (distance > threatSearch.distance) return;
    threatSearch.threat = chaserAt.copy(transform.position);
    threatSearch.distance = distance;
};

/** Sends each hen scattering from a threat within 1.7 m, at 3.4 m/s for
 *  0.5 to 0.8 s: away from the threat, or the nearest turn from it that
 *  keeps the hen in its yard on ground it can run. Ends each flight on its
 *  clock, and gives the hen back its walk. */
function scatterHens(step: AuthoritativeStep) {
    readEach(step.world, hens, ([hen, npc, transform], entity) => {
        const { position } = transform;
        if (npc.routine === TownsfolkRoutine.Flee) {
            if (readSecondsUntil(step, hen.fleeAtSeconds) > 0) return;
            //  The flight's clock ran out: a walk to where it stands ends.
            setWalkTarget(step, entity, [position.x, position.z]);
            return;
        }
        if (hen.isFleeing) {
            setTrait(step, entity, MovementTrait, { speed: hen.walkSpeed });
            setTrait(step, entity, HenTrait, { isFleeing: false });
        }
        const threat = findThreat(step, entity, position);
        if (!threat) return;
        const seconds = randomRange(step, fleeSeconds[0], fleeSeconds[1]);
        const reach = fleeSpeed * seconds;
        pick.set(position.x - threat.x, 0, position.z - threat.z);
        if (pick.lengthSq() === 0) pick.set(1, 0, 0);
        pick.normalize();
        //  The longest run, up to the whole flight, that stays in the yard
        //  on ground the hen can run straight.
        let run = 0;
        let room = 0;
        for (const turn of fleeTurns) {
            const cos = cosine(turn);
            const sin = sine(turn);
            away.set(
                pick.x * cos - pick.z * sin,
                0,
                pick.x * sin + pick.z * cos,
            );
            const inYard = measureYardRun(hen, {
                x: position.x,
                z: position.z,
                way: away,
            });
            const length = Math.min(reach, inYard);
            if (length <= run || length < shortestFlight) continue;
            const x = position.x + away.x * length;
            const z = position.z + away.z * length;
            if (
                !isWalkable(step, {
                    from: position,
                    x,
                    z,
                    maxDetour: straightDetour,
                })
            )
                continue;
            run = length;
            room = inYard;
            flight.copy(away);
            if (run >= reach) break;
        }
        if (run < shortestFlight) return;
        //  Past the run's end where the yard has room, so the clock ends it.
        const ahead = Math.min(run + fleeOvershoot, room);
        const fleeX = position.x + flight.x * ahead;
        const fleeZ = position.z + flight.z * ahead;
        setTrait(step, entity, HenTrait, {
            isFleeing: true,
            walkSpeed: entity.get(MovementTrait)?.speed ?? 0,
            fleeX,
            fleeZ,
            fleeAtSeconds: readGameSecondsAfter(step, (seconds * run) / reach),
        });
        setTrait(step, entity, MovementTrait, { speed: fleeSpeed });
        //  At once, so the walk it was on never runs at the flight's speed.
        setWalkTarget(step, entity, [fleeX, fleeZ]);
        sendRoutineEvent(step, entity, TownsfolkEvent.Flee);
    });
}

/** Sends a chaser after another hen once the hen it ran for is gone, and
 *  ends its walk where none is left, so its routine waits and tries again. */
function rechase(step: AuthoritativeStep) {
    readEach(step.world, chasers, (_traits, entity) => {
        const routineStep = entity.get(NpcTrait)?.step ?? "";
        if (!routineStep.startsWith("walkToTarget")) return;
        const target = entity.get(WalkTargetTrait);
        if (target?.point || target?.entity?.isAlive()) return;
        answerChaseHen(step, entity);
    });
}

//  A character this near a villager at its door's step stands on the step:
//  two capsules of 0.3 m and a hand's width between.
//  ponytail: two of the engine's 0.35 m NPC capsules touching stand 0.7 m
//  apart, at this edge, so an NPC pressed beside the villager can miss
//  it; a probe sized by each capsule would catch it, once the shoulder's
//  wait stands farther off than its 0.8 m.
const stepClearRadius = 0.7;
//  A body this far above or below a door's step stands on another level,
//  such as a floor upstairs, and leaves the step clear.
const stepClearHeight = 1.2;
//  The height over a door's step a returning villager's floor search
//  starts from, above the house's stone step.
const comeOutLift = 1;
/** The seconds `callOut` keeps a villager out of its house, so its game
 *  can give it an order once it stands on the step. */
export const callOutSeconds = 10;
/** The longest window `callOut` takes, 86,400 seconds of simulation, a
 *  real day of play and many of a schedule's days: a longer window is
 *  more likely a slip of units, such as milliseconds for seconds, than
 *  one a game means, and a game that keeps a villager out for good gives
 *  it no stop behind a door. */
export const maxCallOutSeconds = 24 * 60 * 60;

const characters = /*#__PURE__*/ createQuery(CharacterTrait, TransformTrait);
//  What `isStepOccupied` reads, so its callback makes no closure a call.
const occupiedProbe = { x: 0, y: 0, z: 0, self: null as Entity | null };
let isProbeOccupied = false;
const probeBody: ReadEachCallback<
    [typeof CharacterTrait, typeof TransformTrait]
> = ([, transform], body) => {
    if (body === occupiedProbe.self || hasTrait(body, InactiveTrait)) return;
    const { x, y, z } = transform.position;
    if (
        Math.abs(y - occupiedProbe.y) <= stepClearHeight &&
        measureLength(x - occupiedProbe.x, z - occupiedProbe.z) <=
            stepClearRadius
    )
        isProbeOccupied = true;
};

/** Whether a character in play other than `self`, a player's or an
 *  NPC's, stands within `stepClearRadius` of `point` on its level, so a
 *  villager coming out by it would walk into them. */
function isStepOccupied(
    step: AuthoritativeStep,
    self: Entity,
    [x, y, z]: Position,
) {
    occupiedProbe.x = x;
    occupiedProbe.y = y;
    occupiedProbe.z = z;
    occupiedProbe.self = self;
    isProbeOccupied = false;
    readEach(step.world, characters, probeBody);
    occupiedProbe.self = null;
    return isProbeOccupied;
}

//  Where `bringOut` probes the step, written in place.
const exitProbe: [number, number, number] = [0, 0, 0];
//  Where `isDoorStepTaken` probes, written in place.
const stepProbe: [number, number, number] = [0, 0, 0];

/** Whether another character in play, a player's or an NPC's, stands
 *  within `stepClearRadius` of `npc` at its door's step, on its level, so
 *  it waits rather than step in past them: the probe a villager coming
 *  out reads, so a body on a floor above leaves the step clear. */
function isDoorStepTaken(step: AuthoritativeStep, npc: Entity) {
    const position = npc.get(TransformTrait)?.position;
    if (!position) return false;
    stepProbe[0] = position.x;
    stepProbe[1] = position.y;
    stepProbe[2] = position.z;
    return isStepOccupied(step, npc, stepProbe);
}

/** The door `villager` kept through a switch of its day while it stood
 *  behind it, when it goes by `doorName`, else the door by that name among
 *  its schedule's places, or the exit by that name on the scene it stands
 *  on, or undefined. The kept door comes first, since the new day's places
 *  may name another map's door under the same key. */
function findScheduleDoor(
    villager: VillagerRecord,
    doorName: string,
): Doorway | undefined {
    if (doorName && villager.keptDoor === doorName) {
        keptDoorway.name = doorName;
        keptDoorway.step[0] = villager.keptDoorX;
        keptDoorway.step[1] = villager.keptDoorY;
        keptDoorway.step[2] = villager.keptDoorZ;
        keptDoorway.facingRadians = villager.keptDoorFacingRadians;
        return keptDoorway;
    }
    const places = findSchedule(villager.schedule)?.places;
    if (!places) return undefined;
    for (const key in places)
        if (places[key]?.door?.name === doorName) return places[key].door;
    const exit = findExitByName(doorName);
    return exit?.from === villager.scene ? exit : undefined;
}

/** Whether `door` is the door `villager` stands behind: the same name,
 *  and, behind a door kept through a switch of its day, the same step, so
 *  another map's door under the same key does not hold it in. */
function isInsideDoor(villager: VillagerRecord, door: Doorway) {
    if (door.name !== villager.insideDoor) return false;
    if (villager.keptDoor !== door.name) return true;
    return (
        door.step[0] === villager.keptDoorX &&
        door.step[1] === villager.keptDoorY &&
        door.step[2] === villager.keptDoorZ
    );
}

//  The door `findScheduleDoor` reads off a villager's kept fields, written
//  before each read.
const keptDoorway = {
    name: "",
    step: [0, 0, 0] as [number, number, number],
    facingRadians: 0,
};

/** Whether the door named `doorName` is an exit to another scene, by
 *  the prefix no house's door may take, so a crossing held by an exit a
 *  hot reload has since dropped still reads as one. */
const isExitDoor = (doorName: string) => doorName.startsWith(exitPrefix);

/** The door `villager` went in by, from its schedule's places, else the
 *  one it kept through a switch of its day, or undefined. */
const findInsideDoor = (villager: VillagerRecord) =>
    findScheduleDoor(villager, villager.insideDoor);

/** Whether a `callOut` keeps `villager` out now, or waits to bring it out. */
const isCalledOut = (step: AuthoritativeStep, villager: VillagerRecord) =>
    villager.callOutPendingSeconds >= 0 ||
    readSecondsUntil(step, villager.calledOutUntilSeconds) > 0;

/** Whether an indoor `villager` should come out now: its stop has left
 *  its house, `callOut` called it, or its game calls it to a gathering.
 *  One behind an exit, on another scene, comes back only by its stop:
 *  neither a call nor a gathering reaches another map. */
function isBoundOut(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
) {
    const stopDoor = findStopPlace(villager)?.door;
    return (
        !stopDoor ||
        !isInsideDoor(villager, stopDoor) ||
        (!isExitDoor(villager.insideDoor) &&
            (isCalledOut(step, villager) || npc.has(GatheringTrait)))
    );
}

/** Ends `house`'s crossing uncommitted: the leaf swings shut from where
 *  it stands, and the door frees. */
function cancelCrossing(step: AuthoritativeStep, house: Entity) {
    setTrait(step, house, DoorTrait, { villager: null, stopIndex: -1 });
    setDoorPhase(step, house, DoorPhase.Free);
    shutDoorLeaf(step, house);
}

/** Runs each house's crossing by its phase, as `readCrossingMove` reads
 *  it: once the leaf stands open it commits, its villager's drawing
 *  stepping into the doorway or out of it onto the step, or cancels where
 *  the villager's stop has changed, something else took it, it stands off
 *  the step or a player stands there; the step done, it takes the villager
 *  out of play or hands it back to its day; and 0.4 s on the leaf swings
 *  shut and the door frees. */
function runCrossings(step: AuthoritativeStep) {
    readEach(step.world, houses, ([door], house) => {
        const villager = door.villager;
        if (!villager) {
            //  Its villager was destroyed mid-crossing.
            if (door.phase !== DoorPhase.Free) cancelCrossing(step, house);
            return;
        }
        const move = readCrossingMove({
            phase: door.phase,
            phaseSeconds: readPhaseSeconds(house),
            opening: readDoorOpening(house),
            //  A crossing in holds until its villager leaves play; one out
            //  commits as its villager is back.
            isBroken: door.isGoingIn
                ? door.phase !== DoorPhase.Shutting &&
                  readEntryBreak(step, villager, door) !== null
                : door.phase === DoorPhase.Opening &&
                  !isStillBoundOut(step, villager, door),
        });
        switch (move) {
            case CrossingMove.Commit:
                if (door.isGoingIn)
                    setDoorPhase(step, house, DoorPhase.Stepping);
                else commitComingOut(step, house, villager);
                break;
            case CrossingMove.Cancel:
                if (door.isGoingIn) cancelGoingIn(step, house, villager, door);
                else cancelCrossing(step, house);
                break;
            case CrossingMove.Finish:
                if (door.isGoingIn) finishGoingIn(step, house, villager);
                else finishCrossing(step, house, villager);
                break;
            case CrossingMove.Wait:
                break;
            case CrossingMove.Free:
                setTrait(step, house, DoorTrait, {
                    villager: null,
                    stopIndex: -1,
                });
                setDoorPhase(step, house, DoorPhase.Free);
                break;
        }
    });
}

/** How a crossing in ended uncommitted. */
enum EntryBreak {
    StopLeft = "stop-left",
    Taken = "taken",
    OffStep = "off-step",
    StepTaken = "step-taken",
}

/** Whether `position` stands at `door`'s step, within `stepReach` of it
 *  and on its level, not on a bridge or a floor above or below it. */
function isAtDoorStep(
    step: AuthoritativeStep,
    position: Vector3Like,
    door: Doorway,
) {
    return (
        measureLength(position.x - door.step[0], position.z - door.step[2]) <=
            stepReach &&
        Math.abs(position.y - readEntranceY(step.world, door)) <=
            stepClearHeight
    );
}

/** Why `npc`'s crossing in must end before it leaves play, or null where
 *  it may go on: its stop has left the house, something else holds it or
 *  it is down, it stands off the step, or another character stands on
 *  the step. */
function readEntryBreak(
    step: AuthoritativeStep,
    npc: Entity,
    door: TraitRecord<typeof DoorTrait>,
) {
    const villager = npc.get(VillagerTrait);
    const stopDoor = villager && findStopPlace(villager)?.door;
    const position = npc.get(TransformTrait)?.position;
    if (
        !villager ||
        !stopDoor ||
        !position ||
        villager.stopIndex !== door.stopIndex ||
        stopDoor.name !== door.door ||
        isCalledOut(step, villager)
    )
        return EntryBreak.StopLeft;
    if (
        npc.get(NpcTrait)?.routine !== TownsfolkRoutine.Enter ||
        npc.has(TalkingTrait) ||
        npc.has(MachinePausedTrait) ||
        npc.has(GatheringTrait) ||
        npc.has(DownedTrait)
    )
        return EntryBreak.Taken;
    //  Pushed off the step while the leaf opened: it walks back first.
    if (!isAtDoorStep(step, position, stopDoor)) return EntryBreak.OffStep;
    if (isDoorStepTaken(step, npc)) return EntryBreak.StepTaken;
    return null;
}

/** Ends `npc`'s crossing in uncommitted, and sends it on: to the
 *  shoulder for a player on the step, or to what holds it now. */
function cancelGoingIn(
    step: AuthoritativeStep,
    house: Entity,
    npc: Entity,
    door: TraitRecord<typeof DoorTrait>,
) {
    const reason = readEntryBreak(step, npc, door);
    cancelCrossing(step, house);
    if (reason === EntryBreak.StepTaken)
        setTrait(step, npc, VillagerTrait, {
            doorRetryAtSeconds: readGameSecondsAfter(step, shoulderWaitSeconds),
            doorRefusal: DoorRefusal.StepBlocked,
        });
    leaveEnter(step, npc);
}

/** Takes `npc` out of play on its step, its drawing in the doorway, and
 *  starts its leaf's shut; an engine that refuses, as for a character a
 *  player controls, cancels the crossing. */
function finishGoingIn(step: AuthoritativeStep, house: Entity, npc: Entity) {
    const door = house.get(DoorTrait);
    if (!door || setActive(step, npc, false).refusal) {
        cancelCrossing(step, house);
        leaveEnter(step, npc);
        return;
    }
    setTrait(step, npc, VillagerTrait, {
        insideDoor: door.door,
        isAtScheduledStop: true,
        reason: StopReason.Arrived,
        isGoDue: false,
        doorRefusal: "",
        isAtShoulder: false,
    });
    sendRoutineEvent(step, npc, TownsfolkEvent.Inside);
    setDoorPhase(step, house, DoorPhase.Shutting);
    shutDoorLeaf(step, house, doorShutDelaySeconds);
}

/** Hands `npc`, back on its step, to its day, and starts its leaf's
 *  shut. */
function finishCrossing(step: AuthoritativeStep, house: Entity, npc: Entity) {
    sendRoutineEvent(step, npc, TownsfolkEvent.Go);
    setDoorPhase(step, house, DoorPhase.Shutting);
    shutDoorLeaf(step, house, doorShutDelaySeconds);
}

/** Sends a villager still in `enter` on by `go`, to the shoulder or its
 *  stop. */
function leaveEnter(step: AuthoritativeStep, npc: Entity) {
    if (npc.get(NpcTrait)?.routine !== TownsfolkRoutine.Enter) return;
    setTrait(step, npc, VillagerTrait, { isGoDue: false });
    sendRoutineEvent(step, npc, TownsfolkEvent.Go);
}

/** Whether `npc` holds `door`'s crossing in, short of leaving play. */
function isEntering(world: World, npc: Entity, door: string) {
    const crossing = findDoorwayEntity(world, door)?.get(DoorTrait);
    return (
        crossing?.villager === npc &&
        crossing.isGoingIn &&
        (crossing.phase === DoorPhase.Opening ||
            crossing.phase === DoorPhase.Stepping)
    );
}

//  Where a returning villager is tried, in order, written in place.
const returnAt = { x: 0, y: 0, z: 0 };

/** Brings `npc` back at `[x, z]`, facing out of `door`, and answers the
 *  refusal, or null once it is back. */
function tryReturnAt(
    step: AuthoritativeStep,
    npc: Entity,
    door: Doorway,
    [x, z]: readonly [number, number],
) {
    returnAt.x = x;
    returnAt.z = z;
    //  From the entrance's level, so a step on a deck over the ground
    //  returns the villager onto the deck.
    returnAt.y = readEntranceY(step.world, door, [x, z]) + comeOutLift;
    return setActive(step, npc, true, {
        position: returnAt,
        facingRadians: door.facingRadians,
    }).refusal;
}

/** Brings `npc` out of `door`: on its step, else, where a character has
 *  stood on the step 3 s, by the points `readComeOutPoints` orders. A refusal keeps it
 *  indoors, and it tries again a second on. Undefined `door`, as after a
 *  hot reload, brings it back where it stood. The point it came out at,
 *  or null while it stays in. */
function bringOut(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
    door: Doorway | undefined,
): ComeOutPoint | null {
    let cameOutAt = ComeOutPoint.Step;
    if (!door) {
        //  ponytail: a schedule that no longer names the door it went in
        //  by, as after a hot reload, brings it out where it stood.
        if (setActive(step, npc, true).refusal) return null;
    } else {
        const now = readGameSecondsAfter(step, 0);
        //  An exit has no side way in: it waits for its step.
        const isHeldLong =
            !isExitDoor(door.name) &&
            villager.playerHeldSinceSeconds >= 0 &&
            now - villager.playerHeldSinceSeconds >= shoulderWaitSeconds;
        //  The step probed on the entrance's level, as the return lands.
        exitProbe[0] = door.step[0];
        exitProbe[1] = readEntranceY(step.world, door);
        exitProbe[2] = door.step[2];
        const isStepClear = !isStepOccupied(step, npc, exitProbe);
        let refusal: ActivationRefusal | null = ActivationRefusal.Occupied;
        for (const at of readComeOutPoints({ isStepClear, isHeldLong })) {
            refusal = tryReturnAt(step, npc, door, readComeOutPoint(door, at));
            if (!refusal) {
                cameOutAt = at;
                break;
            }
        }
        if (refusal) {
            setTrait(step, npc, VillagerTrait, {
                doorRefusal: refusal,
                doorRetryAtSeconds: readGameSecondsAfter(
                    step,
                    comeOutRetrySeconds,
                ),
                //  Held only while a character keeps the step, so a clear
                //  probe starts the 3 s afresh for the next one.
                playerHeldSinceSeconds: isStepClear
                    ? -1
                    : villager.playerHeldSinceSeconds < 0
                      ? now
                      : villager.playerHeldSinceSeconds,
            });
            return null;
        }
    }
    //  A call's window waits until the villager stands at the step, free
    //  to take an order, which `approachDoor` reads. One out by the
    //  shoulder, past a character on the step, waits there the shoulder's
    //  time, so a stop still behind its door does not walk it into them.
    setTrait(step, npc, VillagerTrait, {
        insideDoor: "",
        keptDoor: "",
        doorRefusal: "",
        doorRetryAtSeconds:
            cameOutAt !== ComeOutPoint.Step
                ? readGameSecondsAfter(step, shoulderWaitSeconds)
                : 0,
        isAtScheduledStop: false,
        isGoDue: false,
        isAtShoulder: false,
        playerHeldSinceSeconds: -1,
    });
    return cameOutAt;
}

/** Whether `npc` still comes out by the door `door` holds for it. */
function isStillBoundOut(
    step: AuthoritativeStep,
    npc: Entity,
    door: TraitRecord<typeof DoorTrait>,
) {
    const villager = npc.get(VillagerTrait);
    return (
        !!villager &&
        villager.insideDoor === door.door &&
        isBoundOut(step, npc, villager)
    );
}

/** Brings `npc` out by `house`'s open door: on the step, its drawing
 *  stepping out of the doorway, or by the shoulder, which hands it to its
 *  day at once; a refusal ends the crossing, and it stays in. */
function commitComingOut(step: AuthoritativeStep, house: Entity, npc: Entity) {
    const villager = npc.get(VillagerTrait);
    const at =
        villager && bringOut(step, npc, villager, findInsideDoor(villager));
    if (!at) return cancelCrossing(step, house);
    if (at === ComeOutPoint.Step) setDoorPhase(step, house, DoorPhase.Stepping);
    else finishCrossing(step, house, npc);
}

/** Keeps each scheduled villager's way through its door: one indoors and
 *  bound out reserves its door and opens it, and one that keeps a stop
 *  behind a door and stands at its step reserves it and goes in, or waits
 *  at the step's shoulder while the door is busy or a player stands on
 *  the step. A map that mounts with a villager indoors takes it out of
 *  play on its first step. */
function keepDoors(step: AuthoritativeStep) {
    readEach(step.world, villagers, ([villager, npc], entity) => {
        if (!villager.schedule) return;
        if (villager.insideDoor) keepIndoors(step, entity, villager);
        else if (npc.routine === TownsfolkRoutine.Enter) {
            //  A crossing a call, a jump of the clock or a destroyed house
            //  ended: its wait at the step ends with it.
            const door = findStopPlace(villager)?.door;
            if (!door || !isEntering(step.world, entity, door.name))
                leaveEnter(step, entity);
        } else if (npc.routine === TownsfolkRoutine.Inside) {
            //  Back in play with no crossing to hand it to its day, as when
            //  its house went mid-step: it goes on now.
            if (!findCrossingHouse(step.world, entity))
                sendRoutineEvent(step, entity, TownsfolkEvent.Go);
        } else approachDoor(step, entity, villager, npc.routine);
    });
    runCrossings(step);
}

/** What `reserveDoor` takes. */
interface ReserveDoorOptions {
    door: Doorway;
    isGoingIn: boolean;
    stopIndex: number;
}

/** Reserves `house`'s door for `npc` and opens its leaf from where it
 *  stands. */
function reserveDoor(
    step: AuthoritativeStep,
    house: Entity,
    npc: Entity,
    { door, isGoingIn, stopIndex }: ReserveDoorOptions,
) {
    setTrait(step, house, DoorTrait, {
        villager: npc,
        isGoingIn,
        stopIndex,
        doorwayX: readDoorwayPoint(door)[0],
        doorwayZ: readDoorwayPoint(door)[1],
    });
    setDoorPhase(step, house, DoorPhase.Opening);
    openDoorLeaf(step, house);
}

function keepIndoors(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
) {
    const house = findDoorwayEntity(step.world, villager.insideDoor);
    const crossing = house?.get(DoorTrait);
    const isOwnCrossing = crossing?.villager === npc;
    if (!hasTrait(npc, InactiveTrait)) {
        //  Mounted indoors: out of play before a frame draws it.
        //  Its routine waits in `inside`, so it is busy as it comes out.
        if (!isOwnCrossing) {
            sendRoutineEvent(step, npc, TownsfolkEvent.Inside);
            setActive(step, npc, false);
        }
        return;
    }
    if (!isBoundOut(step, npc, villager)) {
        if (villager.doorRefusal || villager.playerHeldSinceSeconds >= 0)
            setTrait(step, npc, VillagerTrait, {
                doorRefusal: "",
                playerHeldSinceSeconds: -1,
            });
        return;
    }
    if (readSecondsUntil(step, villager.doorRetryAtSeconds) > 0) return;
    const door = findInsideDoor(villager);
    //  An exit this map places no end of, or one no declaration names
    //  any more: it stays on the far scene.
    if (isExitDoor(villager.insideDoor) && (!house || !door)) {
        if (villager.doorRefusal !== DoorRefusal.NoExit)
            setTrait(step, npc, VillagerTrait, {
                isAtScheduledStop: false,
                doorRefusal: DoorRefusal.NoExit,
                doorRetryAtSeconds: readGameSecondsAfter(
                    step,
                    comeOutRetrySeconds,
                ),
            });
        return;
    }
    if (!house || !crossing || !door) {
        if (bringOut(step, npc, villager, door))
            sendRoutineEvent(step, npc, TownsfolkEvent.Go);
        return;
    }
    if (isOwnCrossing) {
        //  Called out on the step it went in on: the leaf, still open,
        //  lets it out again.
        if (crossing.isGoingIn && crossing.phase === DoorPhase.Shutting) {
            setTrait(step, house, DoorTrait, {
                isGoingIn: false,
                stopIndex: villager.stopIndex,
            });
            setDoorPhase(step, house, DoorPhase.Opening);
            openDoorLeaf(step, house);
        }
        return;
    }
    //  Two entities that name its door would let it out of whichever the
    //  query finds first, so it stays in until one goes. A crossing it
    //  already holds, above, finishes first.
    if (isSharedDoor(step.world, villager.insideDoor)) {
        if (villager.doorRefusal !== DoorRefusal.SharedDoor)
            setTrait(step, npc, VillagerTrait, {
                doorRefusal: DoorRefusal.SharedDoor,
            });
        return;
    }
    if (crossing.villager) {
        if (villager.doorRefusal !== DoorRefusal.Busy)
            setTrait(step, npc, VillagerTrait, {
                doorRefusal: DoorRefusal.Busy,
            });
        return;
    }
    reserveDoor(step, house, npc, {
        door,
        isGoingIn: false,
        stopIndex: villager.stopIndex,
    });
}

/** Whether `npc`, called out, may take an order now, so its call's
 *  window starts: in play, settled in `stay` with no walk owed, and, as a
 *  worker, idle as the orders plugin reads it, or, with no `WorkerTrait`,
 *  free of a talk, a hold, interest culling and being down. */
function isReadyForCall(
    npc: Entity,
    villager: VillagerRecord,
    routine: string,
) {
    if (
        routine !== TownsfolkRoutine.Stay ||
        villager.isGoDue ||
        villager.walkAskedAtSeconds >= 0 ||
        hasTrait(npc, InactiveTrait)
    )
        return false;
    if (npc.has(WorkerTrait)) return isWorkerIdle(npc);
    return (
        !npc.has(TalkingTrait) &&
        !npc.has(MachinePausedTrait) &&
        !hasTrait(npc, SuspendedTrait) &&
        !npc.has(DownedTrait)
    );
}

function approachDoor(
    step: AuthoritativeStep,
    npc: Entity,
    villager: VillagerRecord,
    routine: string,
) {
    const door = findStopPlace(villager)?.door;
    const position = npc.get(TransformTrait)?.position;
    //  Free to take an order: the call's window starts. A call made while
    //  an order holds it waits for the order's end.
    if (
        villager.callOutPendingSeconds >= 0 &&
        isReadyForCall(npc, villager, routine)
    ) {
        setTrait(step, npc, VillagerTrait, {
            callOutPendingSeconds: -1,
            calledOutUntilSeconds: Math.max(
                villager.calledOutUntilSeconds,
                readGameSecondsAfter(step, villager.callOutPendingSeconds),
            ),
        });
        return;
    }
    if (
        !door ||
        !position ||
        routine !== TownsfolkRoutine.Stay ||
        villager.isGoDue ||
        villager.walkAskedAtSeconds >= 0 ||
        villager.retries > retrySeconds.length ||
        npc.has(TalkingTrait) ||
        npc.has(MachinePausedTrait) ||
        npc.has(GatheringTrait) ||
        isCalledOut(step, villager)
    )
        return;
    const isWaiting = readSecondsUntil(step, villager.doorRetryAtSeconds) > 0;
    //  To the shoulder to wait, back to the step once the wait is over,
    //  or to the step from wherever an order or a push left it.
    if (
        villager.isAtShoulder !== isWaiting ||
        (!isWaiting && !isAtDoorStep(step, position, door))
    ) {
        setTrait(step, npc, VillagerTrait, { isGoDue: true });
        return;
    }
    if (isWaiting) return;
    const house = findDoorwayEntity(step.world, door.name);
    //  Two entities that name one door would take the villager through
    //  whichever the query finds first, so it waits outside for one.
    const isShared = !!house && isSharedDoor(step.world, door.name);
    if (!house || isShared) {
        const isExit = isExitDoor(door.name);
        const refusal = isShared
            ? DoorRefusal.SharedDoor
            : isExit
              ? DoorRefusal.NoExit
              : DoorRefusal.NoHouse;
        if (villager.doorRefusal !== refusal) {
            warnInDevelopment(
                npc,
                isShared
                    ? `The villager "${villager.key}" keeps a stop behind the door "${door.name}", which two houses or workshops on the map name: give each its own door in defineDoors.`
                    : isExit
                      ? `The villager "${villager.key}" keeps a stop on another scene, through the exit "${door.name}", which this scene places no end of: give this scene <Exit exit={...} /> with that pair's end for the scene "${villager.scene}".`
                      : `The villager "${villager.key}" keeps a stop behind the door "${door.name}", which no house or workshop on the map names: give the house's Residence or the workshop's Workshop door={doors.${door.name}}, or its map entry the field doorName "${door.name}".`,
            );
            setTrait(step, npc, VillagerTrait, { doorRefusal: refusal });
        }
        return;
    }
    const crossing = house.get(DoorTrait);
    const refusal =
        crossing?.villager && crossing.villager !== npc
            ? DoorRefusal.Busy
            : isDoorStepTaken(step, npc)
              ? DoorRefusal.StepBlocked
              : null;
    if (refusal) {
        setTrait(step, npc, VillagerTrait, {
            doorRefusal: refusal,
            doorRetryAtSeconds: readGameSecondsAfter(step, shoulderWaitSeconds),
            isGoDue: true,
        });
        return;
    }
    reserveDoor(step, house, npc, {
        door,
        isGoingIn: true,
        stopIndex: villager.stopIndex,
    });
    setTrait(step, npc, VillagerTrait, { doorRefusal: "" });
    //  Faces the door while its leaf opens and its drawing steps in.
    teleport(step, npc, {
        rotation: yawToQuaternion(door.facingRadians + Math.PI, mountTurn),
        keepVelocity: false,
    });
    sendRoutineEvent(step, npc, TownsfolkEvent.Enter);
}

/** Why `callOut` left a villager where it was. */
export enum CallOutRefusal {
    /** The entity keeps no schedule, so it has no house to come out of. */
    NotScheduled = "not-scheduled",
    /** It is out, and its stop is not behind a door. */
    Outside = "outside",
    /** `seconds` is no finite number from 0 up to `maxCallOutSeconds`. */
    InvalidSeconds = "invalid-seconds",
    /** Another scene holds it, or its stop stands on one: a call reaches
     *  no other map. */
    Elsewhere = "elsewhere",
}

/** What `callOut` did. */
export interface CallOutResult {
    /** Why it left the villager as it was, or null where it called it. */
    refusal: CallOutRefusal | null;
}

/** What `callOut` takes. */
export interface CallOutOptions {
    /** How long it keeps the villager out once it stands outside.
     *  @defaultValue `callOutSeconds` */
    seconds?: number;
}

/** Brings `villager` out of its house before its hour, by the door it
 *  went in by, and keeps it out for `seconds` from the step it stands
 *  outside, so its game can give it an order once it stands on the step,
 *  as a player asks for a villager at night. The call holds through a
 *  busy door or a player on the step until the villager is out. An order
 *  it takes keeps it out for the order's life; then, its stop still
 *  behind the door, it goes back in. One on its way in, or at the step,
 *  stays out; a second call keeps it out the longer of the two. */
export function callOut(
    step: AuthoritativeStep,
    villager: Entity,
    { seconds = callOutSeconds }: CallOutOptions = {},
): CallOutResult {
    const record = villager.get(VillagerTrait);
    if (!record?.schedule) return { refusal: CallOutRefusal.NotScheduled };
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > maxCallOutSeconds)
        return { refusal: CallOutRefusal.InvalidSeconds };
    const door = record.insideDoor || findStopPlace(record)?.door?.name;
    if (door && isExitDoor(door)) return { refusal: CallOutRefusal.Elsewhere };
    if (!door) return { refusal: CallOutRefusal.Outside };
    setTrait(step, villager, VillagerTrait, {
        doorRetryAtSeconds: 0,
        doorRefusal: "",
        callOutPendingSeconds: Math.max(record.callOutPendingSeconds, seconds),
    });
    //  On its way in, still in play, the door's system ends the crossing on
    //  its next pass, as it reads the call, and the villager stays out.
    return { refusal: null };
}

/** Gives `villager` `schedule` for its day from now, as Stardew Valley
 *  picks a villager's day by what holds, such as a shop open: the next
 *  step reads its stop at the hour and the villager walks there as at any
 *  boundary, from where it stands, out by its door where it is indoors
 *  and the new stop is not behind it. A villager given the schedule it
 *  keeps is left as it was. An entity that keeps no schedule,
 *  and a schedule whose places stand on a scene no exit reaches from the
 *  villager's, throw in a development world, as `<Villager schedule>`
 *  does, and a deployed one logs it. Its `<Villager>` keeps the
 *  schedule its props give each time it mounts, so a game sets the day
 *  again from its own state after a load or a map's mount. */
export function setVillagerSchedule(
    step: AuthoritativeStep,
    villager: Entity,
    schedule: Schedule,
) {
    const record = villager.get(VillagerTrait);
    if (!record?.schedule) {
        const message = `setVillagerSchedule("${schedule.name}") was handed an entity that keeps no schedule: give it a <Villager schedule={...} /> first, or pass the villager's own entity.`;
        if (step.world.has(DevWorldTrait)) throw new Error(message);
        console.error(message);
        return;
    }
    if (record.schedule === schedule.name) return;
    //  Indoors, the door it went in by, read under the day it leaves, so it
    //  comes out by that door on its own map whatever the new day names.
    const door =
        record.insideDoor && !isExitDoor(record.insideDoor)
            ? findInsideDoor(record)
            : undefined;
    setTrait(step, villager, VillagerTrait, {
        schedule: schedule.name,
        keptDoor: door?.name ?? "",
        ...(door && {
            keptDoorX: door.step[0],
            keptDoorY: door.step[1],
            keptDoorZ: door.step[2],
            keptDoorFacingRadians: door.facingRadians,
        }),
        scene: requireVillagerScene(
            step.world,
            schedule,
            record.scene || undefined,
        ),
        //  No stop yet, so the schedules' step reads the new day's stop
        //  as a new one and sends the villager to it, and no read until
        //  then takes the old stop's arrival for the new day's.
        stopIndex: -1,
        isAtScheduledStop: false,
    });
}

/** What `routinesFor` takes: what the townsperson is, and its
 *  placement's yard. */
export interface RoutinesForOptions {
    isPerson: boolean;
    isHen: boolean;
    yard?: HenYard;
}

/** The routines a townsperson runs: a hen's, a hen chaser's or a
 *  villager's day; undefined for a critter that only stands. */
export function routinesFor({
    isPerson,
    isHen,
    yard,
}: RoutinesForOptions): Routines | undefined {
    if (isHen && yard) return henRoutines;
    if (!isPerson) return undefined;
    if (yard) return henChaserRoutines;
    return dayRoutines;
}

/** The village's people and hens at their routines. */
export const townsfolk = definePlugin(() => ({
    name: "townsfolk",
    description:
        "Villagers who keep a day of places by the clock, wander near each or keep a post and look at a player near them, work a loop while their place works, and hens that peck, wander and scatter.",
    //  Its systems answer the routine steps the NPCs' routines ask for.
    requires: [npcs],
    setup: checkHouseDoors,
    systems: [
        defineSystem({
            name: "schedule",
            phase: Phase.Rules,
            description:
                "Keeps each scheduled villager's stop by the day clock, and sends its routine to the next stop once a talk, a hold, an order or a gathering lets it go.",
            run: keepSchedules,
        }),
        defineSystem({
            name: "doors",
            phase: Phase.Rules,
            description:
                "Takes each scheduled villager in by its house's door at its stop's hour and out at the next, one crossing a door at a time, with a second villager waiting at the step's shoulder.",
            run: keepDoors,
        }),
        defineSystem({
            name: "actions",
            phase: Phase.Rules,
            description:
                "Answers the townsfolk's routine steps: a stroll's pick, a post's look round, an arrival at a stop, a blocked walk's back-off, a hen's walk and flight, a chase, and a work loop's walks and acts.",
            run: answerActions,
        }),
        defineSystem({
            name: "walks",
            phase: Phase.Rules,
            description:
                "Starts the walks to each villager's stop its routine asked for, eight a step, oldest due first, after a blocked walk's back-off.",
            run: startWalks,
        }),
        defineSystem({
            name: "attend",
            phase: Phase.Rules,
            description:
                "Turns a standing villager to a player near it, sends a post's villager back once pushed off its post, and starts a stroll an order cut short again.",
            run: attend,
        }),
        defineSystem({
            name: "hold",
            phase: Phase.Rules,
            description:
                "Holds a villager's routine while a player stands on its path, 3 s at most where it can go on, and for a moment after a talk.",
            run: holdVillagers,
        }),
        defineSystem({
            name: "work",
            phase: Phase.Rules,
            description:
                "Puts a villager to its work loop while its place works and it keeps its stop there, and back to its stop once it stops.",
            run: startWork,
        }),
        defineSystem({
            name: "rechase",
            phase: Phase.Rules,
            description:
                "Sends a chaser after another hen once its own is gone, and stops its walk where none is left.",
            run: rechase,
        }),
        defineSystem({
            name: "scatter",
            phase: Phase.Rules,
            description:
                "Sends a hen running from a player or a chaser within 1.7 m, and ends its flight on time.",
            run: scatterHens,
        }),
    ],
}))();

/** What `holdVillager` takes: the seconds it holds, and the point it
 *  turns to. */
export interface HoldVillagerOptions {
    seconds: number;
    faceTo: Vector3Like;
}

/** Stops `npc` where it stands, turned to `faceTo`, and holds its
 *  routine for `seconds`, as a villager stops to shake a player's hand;
 *  its routine then goes on, or a game gives it an order. */
export function holdVillager(
    step: AuthoritativeStep,
    npc: Entity,
    { seconds, faceTo }: HoldVillagerOptions,
) {
    const position = npc.get(TransformTrait)?.position;
    if (!npc.has(VillagerTrait) || !position) return;
    setTrait(step, npc, VillagerTrait, {
        resumeAtSeconds: readGameSecondsAfter(step, seconds),
    });
    if (!npc.has(MachinePausedTrait)) addTrait(step, npc, MachinePausedTrait);
    //  A character faces -z unturned: the turn from -z to the way to
    //  `faceTo` is the quaternion of their cross and one plus their dot,
    //  a half turn where the two point apart.
    const length = measureLength(faceTo.x - position.x, faceTo.z - position.z);
    const wayX = length > 0 ? (faceTo.x - position.x) / length : 0;
    const wayZ = length > 0 ? (faceTo.z - position.z) / length : -1;
    const w = 1 - wayZ;
    const size = Math.sqrt(wayX * wayX + w * w);
    teleport(step, npc, {
        rotation:
            size > 1e-6
                ? { x: 0, y: -wayX / size, z: 0, w: w / size }
                : { x: 0, y: 1, z: 0, w: 0 },
        keepVelocity: false,
    });
}
