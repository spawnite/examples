import {
    cosine,
    defineTrait,
    findGroundHeight,
    readSecondsSince,
    readSecondsUntil,
    sine,
    type Entity,
    type PluginSetup,
    type World,
} from "@spawnite/engine";
import {
    createQuery,
    DevWorldTrait,
    findEntity,
    findEntityWorld,
    onTraitAdd,
    readGameSecondsAfter,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { useMemo } from "react";
import { MathUtils } from "three";
import { exitPrefix, isDeclaredDoor, type Doorway } from "./schedule";

//  A house's front door, which a villager goes in and comes out of: one
//  crossing at a time, reserved at the door's step and committed once its
//  leaf stands open, as the research's Skyrim report of a follower in a
//  doorway and Graveyard Keeper's missed posts warn. A house has no
//  inside: a villager who goes in leaves play until its schedule brings it
//  out. Its body never leaves the step: the door draws the villager's last
//  step into the doorway, or its first step out, as Unreal's Smart Objects
//  and Unity's off-mesh links hand that leg to the object's own motion.

/** Seconds the leaf takes to swing open, or shut. */
export const doorSwingSeconds = 0.3;
/** How far the leaf swings open, to 70 degrees, clear of the sign's arm,
 *  as the reference's doors stand ajar. */
export const doorLeafOpenRadians = (70 * Math.PI) / 180;

/** Which way a house's door leaf swings open, its `doorSwing` field.
 *  Inward by default, as Stardew Valley's and Animal Crossing's doors
 *  swing, so the leaf never sweeps the step a villager stands on. */
export enum DoorSwing {
    /** Out of the house, toward its step. */
    Outward = "outward",
    /** Into the house, away from its step. */
    Inward = "inward",
}

/** What `readLeafTurnRadians` takes: the side the leaf's hinge stands on,
 *  -1 on the door's left and 1 on its right, the way it swings, and how
 *  far open it stands, from 0 shut to 1 open. */
export interface LeafTurnOptions {
    side: -1 | 1;
    swing: DoorSwing;
    opening: number;
}

/** The turn about its hinge a door's leaf stands at. A leaf hinged on the
 *  left stands toward +x, so it swings out, toward +z, by a negative turn,
 *  and one on the right by a positive; an inward swing turns the other
 *  way. */
export function readLeafTurnRadians({ side, swing, opening }: LeafTurnOptions) {
    const way = swing === DoorSwing.Inward ? -1 : 1;
    return way * side * opening * doorLeafOpenRadians;
}
/** Seconds the leaf stands open after a crossing commits, before it
 *  swings shut and the door frees. */
export const doorShutDelaySeconds = 0.4;
/** Metres to one side of a door's step where a villager waits while the
 *  door is busy or its step is blocked, and the side a walk takes round a
 *  player on its path. */
export const shoulderOffset = 0.8;
/** Metres in from the step a villager's drawing steps into the doorway as
 *  it goes in, and steps out from as it comes out. */
export const doorwayDepth = 0.35;
/** Seconds the drawn step into the doorway, or out of it, takes: 0.35 m
 *  at a villager's walk. */
export const doorwayStepSeconds = 0.3;
/** Seconds a villager waits at the shoulder before it tries the door
 *  again, and the longest a player on its path holds its walk to a stop. */
export const shoulderWaitSeconds = 3;
/** Seconds between a villager's tries to come out of a door a player
 *  stands on, or whose step has no floor. */
export const comeOutRetrySeconds = 1;

/** Where a door's crossing stands. */
export enum DoorPhase {
    /** No crossing holds the door. */
    Free = "free",
    /** Reserved, its leaf swinging open, its villager on the step or
     *  indoors: the crossing can still cancel. */
    Opening = "opening",
    /** Committed, its villager's drawing stepping into the doorway, or out
     *  of it onto the step. */
    Stepping = "stepping",
    /** Done, its leaf about to swing shut and free the door. */
    Shutting = "shutting",
}

/** A house's door, by the name of the `defineDoors` handle it is, and the
 *  crossing that holds it now: the villager, whether it goes in or comes
 *  out, the stop it serves, the point in its doorway the villager's
 *  drawing steps to, its phase and the game second the phase began, which the door's system alone writes and
 *  every decision reads.
 *  Its leaf swings open from `openAtSeconds` while `isOpening`, and shut
 *  from `shutAtSeconds` otherwise, in game seconds, each moved back by
 *  what the swing it reverses had already done, for its look alone. A door
 *  with no villager is free. */
export const DoorTrait = defineTrait(
    "door",
    {
        door: "",
        villager: (): Entity | null => null,
        isGoingIn: false,
        stopIndex: -1,
        doorwayX: 0,
        doorwayZ: 0,
        phase: DoorPhase.Free,
        phaseAtSeconds: -1,
        isOpening: false,
        openAtSeconds: -1,
        shutAtSeconds: -1,
    },
    //  A destroyed villager nulls the field, so the crossing ends with it.
    { entities: ["villager"] },
);

/** Why a door refused a villager, as `VillagerTrait`'s `doorRefusal`
 *  holds it beside the engine's `ActivationRefusal`. */
export enum DoorRefusal {
    /** Another villager's crossing holds the door. */
    Busy = "door-busy",
    /** A player stands on the step. */
    StepBlocked = "step-blocked",
    /** No house on the map names the door. */
    NoHouse = "no-house",
    /** Two houses on the map name the door, so neither takes a crossing
     *  until one goes. */
    SharedDoor = "shared-door",
    /** The scene places no end of the exit to another scene. */
    NoExit = "no-exit",
}

const houses = /*#__PURE__*/ createQuery(DoorTrait);
//  The door `findDoorwayEntity` looks for, so its test makes no closure a call.
let soughtDoor = "";
const isSoughtDoor = (house: Entity) =>
    house.get(DoorTrait)?.door === soughtDoor;

/** The house entity whose door is `door`, or the exit's entity an
 *  `Exit` places, or undefined where nothing on the map names it. */
export function findDoorwayEntity(world: World, door: string) {
    if (!door) return undefined;
    // eslint-disable-next-line replay/module-state -- a scratch value, written before each read
    soughtDoor = door;
    return findEntity(world, houses, isSoughtDoor);
}

//  The first entity `isSharedDoor` found, which its second search skips.
let foundFirst: Entity | undefined;
const isSoughtSecond = (house: Entity) =>
    house !== foundFirst && isSoughtDoor(house);

/** Whether two entities on the map name `door`, so a crossing through it
 *  would take whichever the query finds first. */
export function isSharedDoor(world: World, door: string) {
    // eslint-disable-next-line replay/module-state -- a scratch value, written before each read
    foundFirst = findDoorwayEntity(world, door);
    if (!foundFirst) return false;
    const second = findEntity(world, houses, isSoughtSecond);
    // eslint-disable-next-line replay/module-state -- a scratch value, written before each read
    foundFirst = undefined;
    return !!second;
}

//  The worlds whose townsfolk refuse each house's door as it spawns, so a
//  house's view checks its own only in a game without them.
const checkedDoorWorlds = new WeakSet<World>();

/** Refuses a house's door no `defineDoors` call declares, such as a map
 *  entry's misspelt `doorName`, and a door a second house names too: in a
 *  development world it throws, naming the house, the door and the fix; a
 *  deployed one logs it and keeps running. An exit's end is its pair's
 *  own to check. */
function refuseHouseDoor(world: World, house: Entity) {
    const name = house.get(DoorTrait)?.door;
    if (!name || name.startsWith(exitPrefix)) return;
    const position = house.get(TransformTrait)?.position;
    const where = position
        ? `the house at (${position.x.toFixed(1)}, ${position.z.toFixed(1)})`
        : "a house";
    const problem = !isDeclaredDoor(name)
        ? `${where} names the door "${name}", which no defineDoors call declares: give its map entry's doorName a defineDoors key, or declare "${name}" in defineDoors.`
        : isSharedDoor(world, name)
          ? `${where} names the door "${name}", which another house on the map names too: give each house a door of its own in defineDoors.`
          : undefined;
    if (!problem) return;
    if (world.has(DevWorldTrait)) throw new Error(problem);
    console.error(problem);
}

/** `townsfolk`'s setup: refuses each house's door as it spawns, in the
 *  room and on the page. */
export const checkHouseDoors: PluginSetup = (world, writer) => {
    checkedDoorWorlds.add(world);
    return onTraitAdd(writer, DoorTrait, (house) =>
        refuseHouseDoor(world, house),
    );
};

//  ponytail: a game without townsfolk checks its doors on the page only,
//  as a house's view mounts, since a map object names no plugin its
//  entry needs; its room crosses no kit door, so nothing there reads one.
/** Refuses `house`'s door as its view mounts, in a game whose townsfolk
 *  did not refuse it as it spawned, such as a game that places the kit's
 *  houses and crosses their doors with systems of its own. */
export function useHouseDoorCheck(house: Entity | null | undefined) {
    useMemo(() => {
        const world = house && findEntityWorld(house);
        if (house && world && !checkedDoorWorlds.has(world))
            refuseHouseDoor(world, house);
    }, [house]);
}

/** The point `shoulderOffset` metres to the door's right as one faces
 *  out from it: where a villager waits beside its step. */
export function readDoorShoulder({ step, facingRadians }: Doorway) {
    //  A character faces -z unturned, so the way out at yaw `f` is
    //  (-sin f, -cos f), and its right is (cos f, -sin f).
    return [
        step[0] + cosine(facingRadians) * shoulderOffset,
        step[2] - sine(facingRadians) * shoulderOffset,
    ] as const;
}

/** How far `house`'s leaf stands open now, 0 shut to 1 open, for its
 *  look and its crossing. */
export function readDoorOpening(house: Entity) {
    const door = house.get(DoorTrait);
    if (!door) return 0;
    const left = readSecondsUntil(
        house,
        DoorTrait,
        (door.isOpening ? door.openAtSeconds : door.shutAtSeconds) +
            doorSwingSeconds,
    );
    const swung = MathUtils.clamp(1 - left / doorSwingSeconds, 0, 1);
    return door.isOpening ? swung : 1 - swung;
}

/** Swings `house`'s leaf open from where it stands, so a leaf still
 *  shutting turns back with no jump. */
export function openDoorLeaf(step: AuthoritativeStep, house: Entity) {
    const opening = readDoorOpening(house);
    setTrait(step, house, DoorTrait, {
        isOpening: true,
        openAtSeconds: readGameSecondsAfter(step, -opening * doorSwingSeconds),
    });
}

/** Swings `house`'s leaf shut from where it stands, or `afterSeconds`
 *  from now where it stands open. */
export function shutDoorLeaf(
    step: AuthoritativeStep,
    house: Entity,
    afterSeconds = 0,
) {
    const opening = readDoorOpening(house);
    setTrait(step, house, DoorTrait, {
        isOpening: false,
        shutAtSeconds: readGameSecondsAfter(
            step,
            afterSeconds - (1 - opening) * doorSwingSeconds,
        ),
    });
}

/** What a door's system does with a crossing on this step. */
export enum CrossingMove {
    Wait = "wait",
    /** Commits: its villager's drawing steps through the doorway. */
    Commit = "commit",
    /** Ends it uncommitted, and frees the door. */
    Cancel = "cancel",
    /** Takes its villager out of play, or hands it back to its day. */
    Finish = "finish",
    /** Frees the door as its leaf starts to swing shut. */
    Free = "free",
}

/** What `readCrossingMove` reads. */
export interface CrossingMoveOptions {
    phase: DoorPhase;
    /** Game seconds since the phase began. */
    phaseSeconds: number;
    /** How far the leaf stands open, 0 to 1. */
    opening: number;
    /** Whether a crossing in must end before its villager leaves play:
     *  its stop has left the house, something else holds it, it stands
     *  off the step, or a character stands there. Always false for a
     *  crossing out, which commits as its villager is back in play. */
    isBroken: boolean;
}

/** What a door's crossing does now, by its phase and the phase's own
 *  clock, never by where its villager stands or how its walk went: once
 *  the leaf stands open it commits, or cancels where it is broken;
 *  `doorwayStepSeconds` into the drawn step it finishes, or cancels where
 *  it broke meanwhile, so a villager leaves play only on a step that
 *  still holds; and `doorShutDelaySeconds` after that the door frees. */
export function readCrossingMove({
    phase,
    phaseSeconds,
    opening,
    isBroken,
}: CrossingMoveOptions): CrossingMove {
    switch (phase) {
        case DoorPhase.Opening:
            if (opening < 1) return CrossingMove.Wait;
            return isBroken ? CrossingMove.Cancel : CrossingMove.Commit;
        case DoorPhase.Stepping:
            if (isBroken) return CrossingMove.Cancel;
            return phaseSeconds < doorwayStepSeconds
                ? CrossingMove.Wait
                : CrossingMove.Finish;
        case DoorPhase.Shutting:
            return phaseSeconds < doorShutDelaySeconds
                ? CrossingMove.Wait
                : CrossingMove.Free;
        default:
            return CrossingMove.Wait;
    }
}

/** What `readDoorwayShare` reads. */
export type DoorwayShareOptions = Pick<
    CrossingMoveOptions,
    "phase" | "phaseSeconds"
> & { isGoingIn: boolean };

/** How far a crossing's villager is drawn from its body toward its
 *  doorway's point, 0 at the body to 1 in the doorway: from 0 to 1 over
 *  the drawn step in, from 1 to 0 over the step out, and 0 otherwise. */
export function readDoorwayShare({
    phase,
    phaseSeconds,
    isGoingIn,
}: DoorwayShareOptions) {
    if (phase !== DoorPhase.Stepping) return 0;
    const done = MathUtils.clamp(phaseSeconds / doorwayStepSeconds, 0, 1);
    return isGoingIn ? done : 1 - done;
}

/** The point `doorwayDepth` in from `door`'s step, toward its house, on
 *  the ground, where a villager's drawing steps to: a character faces -z
 *  unturned, so the way out at yaw `f` is (-sin f, -cos f). */
export function readDoorwayPoint({ step, facingRadians }: Doorway) {
    return [
        step[0] + sine(facingRadians) * doorwayDepth,
        step[2] + cosine(facingRadians) * doorwayDepth,
    ] as const;
}

/** Game seconds since `house`'s crossing entered its phase. */
export function readPhaseSeconds(house: Entity) {
    const door = house.get(DoorTrait);
    return door ? readSecondsSince(house, DoorTrait, door.phaseAtSeconds) : 0;
}

/** Moves `house`'s crossing to `phase` from now. */
export function setDoorPhase(
    step: AuthoritativeStep,
    house: Entity,
    phase: DoorPhase,
) {
    setTrait(step, house, DoorTrait, {
        phase,
        phaseAtSeconds: readGameSecondsAfter(step, 0),
    });
}

//  What `readDrawnDoorwayStep` looks for, so its test makes no closure a
//  call.
let soughtVillager: Entity | null = null;
const isSoughtVillager = (house: Entity) =>
    house.get(DoorTrait)?.villager === soughtVillager;

//  ponytail: the drawn step stands in for an off-navmesh link the walk
//  crosses by the link's own motion, as Unity's NavMeshLink and Godot's
//  NavigationLink3D give, which the engine's walk lacks; once the npcs
//  plugin has one, it moves the body through the doorway inside
//  `stepping`, and the doors' phases stay as they are.
/** Where `villager`'s drawing stands from its body at `from` now, on the
 *  ground, written into `out`: toward its crossing's doorway point as it
 *  steps in or out, wherever on the step the body stopped, and `[0, 0]`
 *  otherwise. True while its door draws it stepping through the doorway,
 *  so its look plays its walk though its body stands. Every page reads it
 *  from the replicated door, so a page that joins mid-crossing draws the
 *  same step. */
export function readDrawnDoorwayStep(
    world: World,
    villager: Entity,
    from: { x: number; z: number },
    out: [number, number],
) {
    out[0] = 0;
    out[1] = 0;
    const house = findCrossingHouse(world, villager);
    const door = house?.get(DoorTrait);
    if (!house || door?.phase !== DoorPhase.Stepping) return false;
    const share = readDoorwayShare({
        phase: door.phase,
        phaseSeconds: readPhaseSeconds(house),
        isGoingIn: door.isGoingIn,
    });
    out[0] = (door.doorwayX - from.x) * share;
    out[1] = (door.doorwayZ - from.z) * share;
    return true;
}

/** The house whose door's crossing holds `villager`, or undefined. */
export function findCrossingHouse(world: World, villager: Entity) {
    // eslint-disable-next-line replay/module-state -- a scratch value, written before each read
    soughtVillager = villager;
    const house = findEntity(world, houses, isSoughtVillager);
    // eslint-disable-next-line replay/module-state -- a scratch value, written before each read
    soughtVillager = null;
    return house;
}

//  Where `readEntranceY` reads the ground, written in place.
const entrance = { x: 0, z: 0 };

/** The height of the ground at `x`, `z` by `door`: the ground there, or
 *  the door's own step height where that stands higher, as a step on a
 *  deck over the ground does. */
export function readEntranceY(
    world: World,
    door: Doorway,
    [x, z]: readonly [number, number] = [door.step[0], door.step[2]],
) {
    entrance.x = x;
    entrance.z = z;
    return Math.max(
        findGroundHeight(world, entrance) ?? door.step[1],
        door.step[1],
    );
}

/** Where a villager coming out of its door stands back in play. */
export enum ComeOutPoint {
    Step = "step",
    RightShoulder = "right-shoulder",
    LeftShoulder = "left-shoulder",
}

/** What `readComeOutPoints` reads. */
export interface ComeOutPointsOptions {
    /** Whether no other character stands on the door's step. */
    isStepClear: boolean;
    /** Whether a character has kept the step `shoulderWaitSeconds`. */
    isHeldLong: boolean;
}

//  The orders `readComeOutPoints` answers, made once.
const clearComeOut = [ComeOutPoint.Step] as const;
const heldLongComeOut = [
    ComeOutPoint.RightShoulder,
    ComeOutPoint.LeftShoulder,
    ComeOutPoint.Step,
] as const;
const noComeOut = [] as const;

/** The points a villager coming out tries, in order: the step while it
 *  is clear, its drawing stepping out of the doorway onto it; once a
 *  character has kept the step 3 s, the right shoulder, the left, then
 *  the step itself, wherever the returning capsule meets no one; and
 *  none otherwise, so it waits indoors. Where all three are taken it
 *  stays in and tries again `comeOutRetrySeconds` on: the engine never
 *  brings a capsule back inside a character. */
export function readComeOutPoints({
    isStepClear,
    isHeldLong,
}: ComeOutPointsOptions): readonly ComeOutPoint[] {
    if (isStepClear) return clearComeOut;
    return isHeldLong ? heldLongComeOut : noComeOut;
}

/** Where on the ground `at` stands for `door`: its step, or the point
 *  `shoulderOffset` metres to either side of it as one faces out. */
export function readComeOutPoint(door: Doorway, at: ComeOutPoint) {
    if (at === ComeOutPoint.Step) return [door.step[0], door.step[2]] as const;
    const [rightX, rightZ] = readDoorShoulder(door);
    if (at === ComeOutPoint.RightShoulder) return [rightX, rightZ] as const;
    //  The left shoulder mirrors the right through the step.
    return [2 * door.step[0] - rightX, 2 * door.step[2] - rightZ] as const;
}
