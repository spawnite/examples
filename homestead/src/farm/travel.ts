import {
    ControlledTrait,
    createQuery,
    findEntity,
    findGroundHeight,
    findNavMeshPoint,
    NavMeshPointRefusal,
    Not,
    readEach,
    readEvents,
    readGameSeconds,
    readGameSecondsAfter,
    readTriggerOccupants,
    setTrait,
    teleport,
    TransformTrait,
    TriggerEnteredEvent,
    InactiveTrait,
    InteractTrait,
    setActive,
    yawToQuaternion,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import {
    NightSleptEvent,
    SleepPhase,
    SleepTrait,
} from "../kits/diorama-village";
import { PlayerGateTrait } from "../kits/diorama-village/goalRoute";
import { GuideTrait, villageCheer } from "./guide";
import { isFarmHand, isJobOpen } from "./farmJob";
import { JobTrait, VillagerJobTrait } from "./jobs";
import {
    FarmMap,
    FarmMapTrait,
    isRoadOpen,
    isSignpostMap,
    LeftMapTrait,
    requireRoad,
    RoadGateTrait,
    RoadTrait,
    type Road,
} from "./maps";
import { placeGate } from "./RoadGate";
import { leaveMap, SavedLandTrait, type KeptMapLand } from "./save";
import { readClockHeldSeconds, SleptAtTrait } from "./sleep";
import { isMouthOpen } from "./mineDoors";
import { readMoveWay } from "../combat/swordplay";

/** The roads of the map whose scene stands. */
const standingRoads = createQuery(RoadTrait, Not(LeftMapTrait));

/** Game seconds after a map is claimed before its doors count who
 *  stands on them, past the engine's restore of a load's kept place. */
const doorSettleSeconds = 0.5;

/** The characters of the map whose scene stands. */
const standingCharacters = createQuery(ControlledTrait, Not(LeftMapTrait));

//  The engine's trigger counts no NPC today, so a
//  villager walking the road's exit is no player's walk on it; the check
//  keeps it so whatever the trigger counts.
/** Whether a player controls `entity`: the character a road takes. */
const isPlayers = (entity: Entity | null) =>
    !!entity?.get(ControlledTrait)?.controller;

/** Scratch for a door's landing's facing. */
const landingRotation = new Quaternion();

/** Arms each road no player's character stands on. A load whose save
 *  stood the farmer on a door's threshold stands them at its landing
 *  instead, once, facing away from the door, as the mine inside's design
 *  asks: the door then arms, and the farmer steps back onto it to leave.
 *  The save, not where the farmer walks after the load, says so. */
export function armRoads(step: AuthoritativeStep) {
    //  A load's character spawns after the roads, and the engine moves it
    //  to the place the save kept a few steps after: after a load, a door
    //  counts once a player's character stands and that has settled, so a
    //  load that stood the farmer on its threshold never finds it armed.
    //  An arrival by a road or a door stands the farmer off every door at
    //  once, so its doors count at once.
    const at = step.world.get(FarmMapTrait);
    const isLoaded = !at || at.from === null;
    const isSettled =
        !isLoaded ||
        (readGameSeconds(step.world) - (at?.arrivedAtSeconds ?? 0) >=
            doorSettleSeconds &&
            !!findEntity(step.world, standingCharacters, isPlayers));
    readEach(step.world, standingRoads, ([road], entity) => {
        if (road.isArmed) return;
        if (!road.isCounted) {
            if (road.door !== null && !isSettled) return;
            setTrait(step, entity, RoadTrait, { isCounted: true });
            if (road.door === null) return;
            if (at?.threshold === road.door) standAtLanding(step, road);
            //  A farmer the load stood off the door who walked onto it
            //  while it settled meant to go through, or, where it stands
            //  shut, through it at their first move once it opens.
            else if (
                isLoaded &&
                readTriggerOccupants(step.world, entity).some(isPlayers)
            ) {
                if (isRoadTaken(step.world, road)) takeRoad(step, road);
                else setTrait(step, entity, RoadTrait, { isArmed: true });
            }
            return;
        }
        if (!readTriggerOccupants(step.world, entity).some(isPlayers))
            setTrait(step, entity, RoadTrait, { isArmed: true });
    });
}

/** Stands the player's character at the landing of `road`'s door,
 *  facing away from it, and clears the load's threshold. */
function standAtLanding(
    step: AuthoritativeStep,
    road: Pick<Road, "from" | "to" | "door">,
) {
    const character = findEntity(step.world, standingCharacters, isPlayers);
    const { end } = requireRoad(road.from, road.to, road.door);
    const [x, y, z] = end.position;
    if (character)
        teleport(step, character, {
            position: { x, y, z },
            rotation: yawToQuaternion(end.facing, landingRotation),
            keepVelocity: false,
        });
    setTrait(step, step.world, FarmMapTrait, { threshold: null });
}

/** The map's road gate, while it stands shut. */
const shutGates = createQuery(
    RoadGateTrait,
    PlayerGateTrait,
    Not(LeftMapTrait),
);

/** Metres in from a shut gate that a character found past it stands, and
 *  the most it stands in where a tree or a rock fills the ground by the
 *  gate. */
const gateStandIn = 1;
const gateStandInMost = 4;
/** Metres apart the points tried between the two, and how far each may
 *  lie from the walkable floor. */
const standInSpacing = 0.5;
const standInSnap = 0.3;

/** A gate's line: its middle, and the way in from its road's end. */
interface GateLine {
    x: number;
    y: number;
    z: number;
    inX: number;
    inZ: number;
}

const gateLines = new Map<FarmMap, GateLine>();

/** The line of the gate on `map`'s road to `to`, read once a map. */
function readGateLine(map: FarmMap, to: FarmMap) {
    const known = gateLines.get(map);
    if (known) return known;
    const [x, y, z] = placeGate(map, to).middle;
    const [roadX, , roadZ] = requireRoad(map, to).position;
    const length = Math.hypot(x - roadX, z - roadZ);
    const line = {
        x,
        y,
        z,
        inX: (x - roadX) / length,
        inZ: (z - roadZ) / length,
    };
    gateLines.set(map, line);
    return line;
}

//  A shut gate stops a walk along its whole reach, but a load stands the
//  character where its save left it, and a save from before a gate
//  reached past its posts can leave one past it: the road shut ahead and
//  the map behind. Stardew Valley starts every load at the farmhouse's
//  bed instead.
//  Straight in, not onto the road: the farm's lane fence meets the gate,
//  so the road is on the fence's far side from a character in the lane.
/** Stands the player's character found past the map's shut gate,
 *  within its reach either side of the road, a step in from the gate
 *  straight across from where it stood, or on the road where no floor
 *  lies there. */
export function returnPastShutGate(step: AuthoritativeStep) {
    const { world } = step;
    const shut = world.queryFirst(shutGates);
    const gate = shut?.get(RoadGateTrait);
    const { reach } = shut?.get(PlayerGateTrait) ?? { reach: 0 };
    const character = findEntity(world, standingCharacters, isPlayers);
    const at = character?.get(TransformTrait)?.position;
    if (!gate || !character || !at) return;
    const { x, y, z, inX, inZ } = readGateLine(gate.from, gate.to);
    const inward = (at.x - x) * inX + (at.z - z) * inZ;
    const across = (at.x - x) * -inZ + (at.z - z) * inX;
    if (inward >= 0 || Math.abs(across) > reach) return;
    for (let out = gateStandIn; out <= gateStandInMost; out += standInSpacing) {
        standIn.set(
            at.x + inX * (out - inward),
            at.y,
            at.z + inZ * (out - inward),
        );
        standIn.y = findGroundHeight(world, standIn) ?? y;
        const { point, refusal } = findNavMeshPoint(world, standIn, {
            maxDistance: standInSnap,
            into: standIn,
        });
        //  A load's first steps, before the floor is baked: a later step
        //  stands the character back.
        if (refusal === NavMeshPointRefusal.NoNavMesh) return;
        if (!point) continue;
        teleport(step, character, { position: point, keepVelocity: false });
        return;
    }
    teleport(step, character, {
        position: { x: x + inX * gateStandIn, y, z: z + inZ * gateStandIn },
        keepVelocity: false,
    });
}

//  Where a character found past a shut gate is stood, written in place.
const standIn = new Vector3();

const workingHands = createQuery(VillagerJobTrait, JobTrait, Not(LeftMapTrait));

//  Stardew Valley opens the bus to the desert and the minecart once the
//  Community Center's rooms are done, and Hay Day opens a new area at a
//  level: a gate the player sees shut, with what opens it. The village
//  opens on what the farm's hand-over needs: both workshops standing and
//  Hazel on the standing job.
/** Whether the farm has earned the village: the mill and the bakery
 *  stand built and Hazel holds the standing job. */
export const isVillageEarned = (world: World) =>
    isJobOpen(world) && !!findEntity(world, workingHands, isFarmHand);

/** Opens the road to the village the step the farm earns it, and starts
 *  the villagers' cheer as the last of the three lands. */
export function openVillage(step: AuthoritativeStep) {
    const { world } = step;
    const at = world.get(FarmMapTrait);
    if (!at || at.opened.includes(FarmMap.Village)) return;
    if (!isVillageEarned(world)) return;
    setTrait(step, world, FarmMapTrait, {
        opened: [...at.opened, FarmMap.Village],
    });
    setTrait(step, world, GuideTrait, {
        cheerTo: FarmMap.Village,
        gatheredAtSeconds: null,
        cheerStartsAtSeconds: readGameSecondsAfter(
            step,
            villageCheer.leadSeconds,
        ),
    });
}

/** Whether `road` takes a character now: a road at a map's edge where
 *  it stands open, and a door of the mine where its mouth stands open, or
 *  on the way out, which is never shut. */
export const isRoadTaken = (
    world: World,
    { from, to, door }: Pick<Road, "from" | "to" | "door">,
) =>
    door === null
        ? isRoadOpen(world, from, to)
        : requireRoad(from, to, door).isWayBack || isMouthOpen(world, door);

/** The presses of a map left still in play. */
const leftPresses = createQuery(
    InteractTrait,
    LeftMapTrait,
    Not(InactiveTrait),
);

/** Scratch for the presses a step takes out, written before each read. */
const leftScratch: Entity[] = [];

/** Takes every press of a map left out of play, so a press or a swing
 *  the page sends before its scene unmounts changes nothing the save no
 *  longer reads, and a swing under way holds: on the step a road takes
 *  the player, and each step after for a playtest's jump. */
export function takeOutLeftPresses(step: AuthoritativeStep) {
    leftScratch.length = 0;
    readEach(step.world, leftPresses, (_, entity) => {
        leftScratch.push(entity);
    });
    for (const entity of leftScratch) setActive(step, entity, false);
    leftScratch.length = 0;
}

/** Takes the player to the map each armed road leads to as their
 *  character walks onto it, where the road is open; a villager on the
 *  road's exit takes nobody. */
export function takeRoads(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, TriggerEnteredEvent)) {
        const road = entity?.get(RoadTrait);
        if (
            road?.isArmed &&
            isPlayers(record.other) &&
            !entity?.has(LeftMapTrait)
        )
            takeRoad(step, road);
    }
    //  A player who walked onto a door while it stood shut, as one paying a
    //  mouth's boards from against them does, goes through once it opens
    //  and they move into it, so they first see the doorway they paid for.
    readEach(step.world, standingRoads, ([road], entity) => {
        if (
            road.isArmed &&
            road.door !== null &&
            isRoadTaken(step.world, road) &&
            readTriggerOccupants(step.world, entity).some(
                (occupant) =>
                    isPlayers(occupant) && isMovingThrough(occupant, road),
            )
        )
            takeRoad(step, road);
    });
}

//  The move the player holds, not the character's velocity: a farmer held
//  against the mouth's face moves nowhere, and a keyboard, a stick and a
//  pad all write the same move.
/** Whether the move the player holds on `character`, turned by the
 *  camera's heading as the movement turns it, points through `road`'s
 *  door: from its landing toward its threshold. */
function isMovingThrough(
    character: Entity | null,
    road: Pick<Road, "from" | "to" | "door">,
) {
    if (!character || !readMoveWay(character, moveWay)) return false;
    const { position, end } = requireRoad(road.from, road.to, road.door);
    const inX = position[0] - end.position[0];
    const inZ = position[2] - end.position[2];
    return moveWay.x * inX + moveWay.z * inZ > 0;
}

//  The way a held move walks, written in place each read.
const moveWay = { x: 0, z: 0 };

/** Takes the player along `road` where it stands open, and takes the
 *  map left's presses out of play on the same step. */
function takeRoad(
    step: AuthoritativeStep,
    road: Pick<Road, "from" | "to" | "door">,
) {
    if (
        isRoadTaken(step.world, road) &&
        leaveMap(step, step.world, { to: road.to, door: road.door })
    )
        takeOutLeftPresses(step);
}

/** Names `map`, whose scene mounts, the map the player stands on, and
 *  one they have stood on, before its land restores: a road named it already and its switch is done, and
 *  a scene opened by its address, as a dev page's ?scene= or `spawnite
 *  simulate --scene` opens one, claims it. */
export function claimMap(writer: Authority, world: World, map: FarmMap) {
    const at = world.get(FarmMapTrait);
    if (!at) return;
    if (isSignpostMap(map) && !at.visited.includes(map))
        setTrait(writer, world, FarmMapTrait, {
            visited: [...at.visited, map],
        });
    if (at.map !== map)
        setTrait(writer, world, FarmMapTrait, {
            map,
            from: null,
            requested: null,
            arrival: null,
            arrivedAtSeconds: readGameSeconds(world),
        });
    else if (at.requested !== null || at.arrival !== null)
        setTrait(writer, world, FarmMapTrait, {
            requested: null,
            arrival: null,
        });
}

/** Counts each night slept toward the time away of every map the player
 *  has left, so the map runs on through it when the player comes back. */
export function countNightsAway(step: AuthoritativeStep) {
    let seconds = 0;
    for (const { record } of readEvents(step, NightSleptEvent))
        seconds += record.skippedSeconds;
    addTimeAway(step, seconds);
}

/** Once a sleep's clock runs again, takes the seconds it held the clock,
 *  through the fall, the dark and the report, out of the time away of
 *  every map the player has left, so that time away holds only what the
 *  clock ran and a job's run starts at the hour the player left. Those
 *  maps' land loses the same seconds of growth, under a crop's minute. */
export function uncountClockHeld(step: AuthoritativeStep) {
    const phase = step.world.get(SleepTrait)?.phase;
    if (step.world.get(SleptAtTrait)?.clockHeldAtSeconds == null) return;
    if (phase !== SleepPhase.Waking && phase !== SleepPhase.Awake) return;
    addTimeAway(step, -readClockHeldSeconds(step.world));
    setTrait(step, step.world, SleptAtTrait, { clockHeldAtSeconds: null });
}

/** Adds `seconds`, fewer where negative, to the time away of every map
 *  the player has left. */
function addTimeAway(step: AuthoritativeStep, seconds: number) {
    const kept = step.world.get(SavedLandTrait);
    const here = step.world.get(FarmMapTrait)?.map;
    if (seconds === 0 || !kept) return;
    const maps: Partial<Record<FarmMap, KeptMapLand>> = {};
    for (const map of Object.values(FarmMap)) {
        const part = kept.maps[map];
        if (!part) continue;
        maps[map] = {
            ...part,
            leftAtSeconds:
                map === here || part.leftAtSeconds === null
                    ? part.leftAtSeconds
                    : part.leftAtSeconds - seconds,
        };
    }
    setTrait(step, step.world, SavedLandTrait, { maps });
}
