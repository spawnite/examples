import {
    addTrait,
    CharacterTrait,
    ClipSlot,
    createQuery,
    definePlugin,
    defineSystem,
    editList,
    hasTrait,
    MachinePausedTrait,
    NpcMachineTrait,
    NpcTrait,
    Phase,
    playClip,
    readEach,
    readEvents,
    readField,
    readTrait,
    removeTrait,
    RoutineActionRequestedEvent,
    setTrait,
    setWalkTarget,
    stopClip,
    TransformTrait,
    WalkTargetTrait,
    UpperBodyClipTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    CarrierTrait,
    countCargo,
    findCargo,
    hasCargoRoom,
    readCargo,
} from "@spawnite/engine/carrying";
import type { Vector3Like } from "three";
import {
    countCounterCrates,
    CounterTrait,
    calculateFetchedBottles,
    findCounter,
    findPressPart,
    HandleTrait,
    readHelpers,
} from "../juice/stations";
import { bottleCrate } from "../juice/cargo";
import {
    isPressRunning,
    findPickerHopper,
    isHopperRefusing,
    readFruitKind,
    type PickerHopper,
} from "../juice/hoppers";
import {
    findPickX,
    hasMoreToLoad,
    isHelperIdle,
    isIslandPeopled,
} from "../juice/stationUsers";
import {
    IslandWorkerTrait,
    HelperJob,
    HopperSide,
    HelperTrait,
    pickerPlots,
} from "../workers/helpers";
import {
    BoatState,
    BoatTrait,
    castOff,
    countCrates,
    takeCrateBottles,
    findBoat,
    isCastOffDue,
    type Boat,
} from "../dock/boat";
import {
    eastHopperSpot,
    plateau,
    presses,
    westHopperSpot,
} from "../land/layout";
import {
    boatInEvent,
    boatOutEvent,
    BottlerRoutine,
    counterCrateTakenAction,
    counterFetchEvent,
    crateStackedAction,
    DeckhandRoutine,
    DockHandRoutine,
    dockHandName,
    farmerRestEvent,
    FarmerRoutine,
    farmerWorkEvent,
    handOverEvent,
    isCarrying,
    loadedEvent,
    PickerRoutine,
    PresserRoutine,
    readHaulEvent,
    restEvent,
    stackEvent,
    unloadedEvent,
    workEvent,
} from "../scenes/Islanders";

/** The clip that holds a basket by its handle, as a carrier holds its
 *  fruit, and the one that holds a crate at its sides, as an islander
 *  holds the crate its routine carries and a carrier its bottles. */
const carryClip = "carry";
const crateClip = "carry-crate";
const islanderQuery = /*#__PURE__*/ createQuery(NpcTrait);
const carrierQuery = /*#__PURE__*/ createQuery(CharacterTrait, CarrierTrait);
const helperQuery = /*#__PURE__*/ createQuery(HelperTrait, NpcTrait);
const islandWorkerQuery = /*#__PURE__*/ createQuery(
    IslandWorkerTrait,
    NpcTrait,
);

/** Plays `clip` on `entity`'s arms while it holds something, over
 *  whatever its legs play, and stops it once it holds nothing. */
function holdArms(
    step: AuthoritativeStep,
    entity: Entity,
    isHeld: boolean,
    clip: string,
) {
    const isHolding = entity.get(UpperBodyClipTrait)?.name === clip;
    if (isHeld && !isHolding)
        playClip(step, entity, clip, {
            slot: ClipSlot.UpperBody,
            hold: true,
        });
    else if (!isHeld && isHolding)
        stopClip(step, entity, { slot: ClipSlot.UpperBody });
}

/** The container in `entity`'s hands, by name, or null for none. The
 *  stack stands its containers first and the hands take only a
 *  container, so it is the first one the carrier holds, and a loose trail
 *  find rides on the back with the hands free. */
function findHeldContainer(world: World, entity: Entity) {
    for (const item of readTrait(entity, CarrierTrait)?.items ?? []) {
        const container = findCargo(world, item.cargo)?.settings.container;
        if (container) return container.name;
    }
    return null;
}

/** Holds a carrier's arms round the container in its hands, a crate at
 *  its sides and a basket by its handle, and lets them go once it holds
 *  none. */
function holdGoods(step: AuthoritativeStep, entity: Entity) {
    const held = findHeldContainer(step.world, entity);
    //  Each hold is let go by its own clip, so an empty carrier lets go of
    //  whichever it held.
    holdArms(
        step,
        entity,
        held !== null && held !== bottleCrate.name,
        carryClip,
    );
    holdArms(step, entity, held === bottleCrate.name, crateClip);
}

/** Holds each islander's arms round a crate while its routine carries
 *  one, and a hire's or a player's character's round the goods it
 *  holds. */
export function holdCrates(step: AuthoritativeStep) {
    readEach(step.world, islanderQuery, ([npc], entity) =>
        entity.has(HelperTrait) || entity.has(IslandWorkerTrait)
            ? holdGoods(step, entity)
            : holdArms(
                  step,
                  entity,
                  isCarrying(npc.name, npc.routine),
                  crateClip,
              ),
    );
    readEach(step.world, carrierQuery, (_traits, entity) => {
        if (!entity.has(NpcTrait)) holdGoods(step, entity);
    });
}

/** Holds each hire where it stands while no player is on the island, the
 *  hire's routine timers and walk both, and lets the hire walk on from
 *  there as a player returns, so the island's work waits while nobody is
 *  on. */
export function pauseHelpers(step: AuthoritativeStep) {
    const isPeopled = isIslandPeopled(step.world);
    const pause = (_traits: unknown, entity: Entity) => {
        if (hasTrait(entity, MachinePausedTrait) !== isPeopled) return;
        if (isPeopled) removeTrait(step, entity, MachinePausedTrait);
        else addTrait(step, entity, MachinePausedTrait);
    };
    readEach(step.world, helperQuery, pause);
    readEach(step.world, islandWorkerQuery, pause);
}

/** Aims each picker at its trees at the ripest one of its plot, on the
 *  path beside it. */
export function aimPickers(step: AuthoritativeStep) {
    if (!isIslandPeopled(step.world)) return;
    readEach(step.world, helperQuery, ([helper, npc], entity) => {
        if (helper.job !== HelperJob.Picker) return;
        if (npc.routine !== PickerRoutine.Pick) return;
        const x = findPickX(step.world, helper.index);
        if (readTrait(entity, WalkTargetTrait)?.point?.[0] === x) return;
        const z = pickerPlots[helper.index].centre[1];
        setWalkTarget(step, entity, [x, plateau, z]);
    });
}

/** The routine a hire of each job loads in, where `loadedEvent` sends
 *  the hire off. */
const loadingRoutines: Partial<Record<HelperJob, string>> = {
    [HelperJob.Picker]: PickerRoutine.Pick,
    [HelperJob.Bottler]: BottlerRoutine.Load,
};

/** Sends each loading picker or bottler off with its load once the load
 *  is full, or once it holds some and nothing more waits for it: a picker
 *  to the hopper `findPickerHopper` chooses for its fruit, or nowhere
 *  while none takes it. A picker at a hopper goes back to its trees once
 *  its basket is empty, and walks on once the hopper stops taking its
 *  fruit. */
export function sendLoads(step: AuthoritativeStep) {
    if (!isIslandPeopled(step.world)) return;
    readEach(step.world, helperQuery, ([helper, npc], entity) => {
        if (npc.routine === PickerRoutine.Unload) {
            if (countCargo(entity) === 0)
                dispatchRoutineEvent(step, entity, unloadedEvent);
            else sendOnFromHopper(step, entity, helper.index);
            return;
        }
        if (npc.routine !== loadingRoutines[helper.job]) return;
        if (countCargo(entity) === 0) return;
        if (hasCargoRoom(entity, 1) && hasMoreToLoad(step.world, entity))
            return;
        if (helper.job !== HelperJob.Picker) {
            dispatchRoutineEvent(step, entity, loadedEvent);
            return;
        }
        const target = findPickerTarget(step.world, entity, helper.index);
        if (target) dispatchRoutineEvent(step, entity, readHaulEvent(target));
    });
}

/** The hopper picker `entity` of plot `plot` should walk its basket to,
 *  or null while none takes the fruit in it. */
function findPickerTarget(world: World, entity: Entity, plot: number) {
    const [first] = readCargo(entity);
    const fruit = first && readFruitKind(first.cargo);
    return fruit ? findPickerHopper(world, { plot, fruit }) : null;
}

/** Metres from a hopper a picker unloading there stands within. */
const hopperReach = 1.5;

/** The hopper a body stands at, or null. */
function findHopperAt(at: Vector3Like): PickerHopper | null {
    for (let press = 0; press < presses.length; press++)
        for (const side of [HopperSide.West, HopperSide.East]) {
            const [x, , z] =
                side === HopperSide.East
                    ? eastHopperSpot(press)
                    : westHopperSpot(press);
            if (Math.hypot(at.x - x, at.z - z) <= hopperReach)
                return { press, side };
        }
    return null;
}

/** Sends a picker on from a hopper that stopped taking its fruit, to the
 *  one `findPickerHopper` chooses, or back to its plot with its basket
 *  while none takes it. */
function sendOnFromHopper(
    step: AuthoritativeStep,
    entity: Entity,
    plot: number,
) {
    const position = readField(entity, TransformTrait, "position");
    const at = position && findHopperAt(position);
    const [first] = readCargo(entity);
    const fruit = first && readFruitKind(first.cargo);
    if (!at || !fruit || !isHopperRefusing(step.world, at, fruit)) return;
    const target = findPickerHopper(step.world, { plot, fruit });
    dispatchRoutineEvent(
        step,
        entity,
        target ? readHaulEvent(target) : unloadedEvent,
    );
}

function isBoatMoored(world: World) {
    return findMooredBoat(world) !== null;
}

/** Sends the dock hand out with a crate while the boat is moored, and
 *  back with it as the boat casts off on her way out or while she waits
 *  for the deckhand. */
export function sendDockHand(step: AuthoritativeStep) {
    const isMoored = isBoatMoored(step.world);
    readEach(step.world, islanderQuery, ([npc], entity) => {
        if (npc.name !== dockHandName) return;
        const event =
            npc.routine === DockHandRoutine.Ready && isMoored
                ? boatInEvent
                : (npc.routine === DockHandRoutine.Deliver ||
                        npc.routine === DockHandRoutine.Await) &&
                    !isMoored
                  ? boatOutEvent
                  : null;
        if (event) dispatchRoutineEvent(step, entity, event);
    });
}

/** Stands each presser idle while its press stops, as an arcade tycoon's
 *  crew stands at an empty station, and back to the handle as it starts. */
export function restPressers(step: AuthoritativeStep) {
    if (!isIslandPeopled(step.world)) return;
    readEach(step.world, helperQuery, ([helper, npc], entity) => {
        if (helper.job !== HelperJob.Presser) return;
        const isIdle = isHelperIdle(step.world, entity);
        const event =
            npc.routine === PresserRoutine.Work && isIdle
                ? restEvent
                : npc.routine === PresserRoutine.Rest && !isIdle
                  ? workEvent
                  : null;
        if (event) dispatchRoutineEvent(step, entity, event);
    });
}

/** Sends `event` to the routines of the NPC on `entity`. */
function dispatchRoutineEvent(
    step: AuthoritativeStep,
    entity: Entity,
    event: string,
) {
    readTrait(entity, NpcMachineTrait)?.compiled?.machine.send(
        step,
        entity,
        event,
    );
}

/** Sends the farmer to the west press's handle while it presses and
 *  nobody holds it, a player or a hired presser, and back to standing by
 *  as it stops; so he works the press only while it runs. */
export function tendFarmer(step: AuthoritativeStep) {
    const world = step.world;
    const handle = findPressPart(world, { part: "handle", press: 0 });
    const isWorkFree =
        isPressRunning(world, 0) &&
        !(handle && readField(handle, HandleTrait, "holder")) &&
        (readHelpers(world)?.pressers ?? 0) === 0;
    readEach(world, islanderQuery, ([npc], entity) => {
        if (npc.name !== "Farmer") return;
        const isAtWork =
            npc.routine === FarmerRoutine.Walk ||
            npc.routine === FarmerRoutine.Work;
        if (isWorkFree && !isAtWork)
            dispatchRoutineEvent(step, entity, farmerWorkEvent);
        else if (!isWorkFree && isAtWork)
            dispatchRoutineEvent(step, entity, farmerRestEvent);
    });
}

/** The moored boat and its record, or null with none in. */
function findMooredBoat(world: World) {
    const entity = findBoat(world);
    const boat = entity && readTrait(entity, BoatTrait);
    return entity && boat?.state === BoatState.Moored ? { entity, boat } : null;
}

/** Whether the deck still lacks a crate the load has filled. */
function isStackOwed(boat: Boat) {
    return boat.stacked < countCrates(boat);
}

/** Sends the deckhand to carry a crate of the load aboard while the deck
 *  lacks one, and counts each he lays down. */
export function stackCrates(step: AuthoritativeStep) {
    const moored = findMooredBoat(step.world);
    if (!moored) return;
    const crates = countCrates(moored.boat);
    let { stacked } = moored.boat;
    let loose: number[] | undefined;
    for (const { record } of readEvents(step, RoutineActionRequestedEvent))
        if (record.name === crateStackedAction && stacked < crates) {
            stacked++;
            loose = takeCrateBottles(loose ?? moored.boat.loose);
        }
    if (loose) {
        setTrait(step, moored.entity, BoatTrait, { stacked });
        editList(step, moored.entity, BoatTrait.fields.loose).copyFrom(loose);
    }
    if (stacked >= crates) return;
    readEach(step.world, islanderQuery, ([npc], entity) => {
        if (npc.name === "Deckhand" && npc.routine === DeckhandRoutine.Wait)
            dispatchRoutineEvent(step, entity, stackEvent(stacked));
    });
}

/** Whether a crate of sold bottles stands by the counter for the
 *  deckhand. */
function isCounterCrateWaiting(world: World) {
    const counter = findCounter(world);
    const record = counter && readTrait(counter, CounterTrait);
    return !!record && countCounterCrates(record) > 0;
}

/** Sends the moored boat's deckhand ashore for a crate of what sold at the
 *  counter while one stands there, and counts each he takes up. The
 *  order's crates go first, and once the boat is due off he starts no
 *  trip; one under way holds the cast-off,
 *  which waits for him back at his spot. */
export function fetchCounterCrates(step: AuthoritativeStep) {
    const counter = findCounter(step.world);
    const record = counter && readTrait(counter, CounterTrait);
    if (!counter || !record) return;
    let { fetched } = record;
    for (const { record: action } of readEvents(
        step,
        RoutineActionRequestedEvent,
    ))
        if (action.name === counterCrateTakenAction)
            fetched = calculateFetchedBottles({ sold: record.sold, fetched });
    if (fetched !== record.fetched)
        setTrait(step, counter, CounterTrait, { fetched });
    const moored = findMooredBoat(step.world);
    if (
        !moored ||
        isCastOffDue(moored.boat) ||
        isStackOwed(moored.boat) ||
        // The round trip ashore can outlast the entire first order.
        // Keep the deckhand aboard and leave sold crates for boat two.
        moored.boat.sailed === 0 ||
        countCounterCrates({ sold: record.sold, fetched }) === 0
    )
        return;
    readEach(step.world, islanderQuery, ([npc], entity) => {
        if (npc.name === "Deckhand" && npc.routine === DeckhandRoutine.Wait)
            dispatchRoutineEvent(step, entity, counterFetchEvent);
    });
}

/** Casts the boat off once it is due and its crew stands still: the
 *  deckhand waiting with the load's crates on the deck, and the dock hand
 *  not mid set-down, so neither leaves a crate between hands. */
export function castOffBoat(step: AuthoritativeStep) {
    const moored = findMooredBoat(step.world);
    if (!moored || !isCastOffDue(moored.boat)) return;
    let isCrewAtWork = false;
    readEach(step.world, islanderQuery, ([npc]) => {
        if (npc.name === "Deckhand")
            isCrewAtWork ||=
                npc.routine !== DeckhandRoutine.Wait ||
                isStackOwed(moored.boat);
        else if (npc.name === dockHandName)
            isCrewAtWork ||= npc.routine === DockHandRoutine.Unload;
    });
    if (!isCrewAtWork) castOff(step, moored.entity, moored.boat);
}

/** Starts the dock hand's and the deckhand's swaps on one tick, once she
 *  waits at the boat's side with a full crate and he at the deck's edge
 *  with an empty one, so neither swaps a crate with the air. None starts
 *  while the deck lacks a crate of the load, a crate of sold bottles
 *  waits at the counter, or the boat is due off. */
export function handOverCrates(step: AuthoritativeStep) {
    const moored = findMooredBoat(step.world);
    if (
        !moored ||
        isCastOffDue(moored.boat) ||
        isStackOwed(moored.boat) ||
        isCounterCrateWaiting(step.world)
    )
        return;
    let dockHand: Entity | null = null;
    let deckhand: Entity | null = null;
    readEach(step.world, islanderQuery, ([npc], entity) => {
        if (npc.name === dockHandName && npc.routine === DockHandRoutine.Await)
            dockHand = entity;
        else if (
            npc.name === "Deckhand" &&
            npc.routine === DeckhandRoutine.Wait
        )
            deckhand = entity;
    });
    if (!dockHand || !deckhand) return;
    dispatchRoutineEvent(step, dockHand, handOverEvent);
    dispatchRoutineEvent(step, deckhand, handOverEvent);
}

export const islanders = definePlugin(() => ({
    name: "islanders",
    systems: [
        defineSystem({
            name: "carry",
            phase: Phase.Rules,
            description:
                "Holds an islander's arms round the crate or goods it carries.",
            run: holdCrates,
        }),
        defineSystem({
            name: "pause",
            phase: Phase.Rules,
            description:
                "Holds each hire where it stands while no player is on the island.",
            run: pauseHelpers,
        }),
        defineSystem({
            name: "aim",
            phase: Phase.Rules,
            description:
                "Aims each hired picker at the ripest tree of its plot.",
            run: aimPickers,
        }),
        defineSystem({
            name: "loads",
            phase: Phase.Rules,
            description:
                "Sends a hired picker or bottler off once its load is full or nothing more waits.",
            run: sendLoads,
        }),
        defineSystem({
            name: "dock",
            phase: Phase.Rules,
            description:
                "Sends the dock hand out with crates while the boat is moored, and back as it leaves.",
            run: sendDockHand,
        }),
        defineSystem({
            name: "rest",
            phase: Phase.Rules,
            description:
                "Stands a hired presser idle while its press has no fruit or no room for a bottle.",
            run: restPressers,
        }),
        defineSystem({
            name: "farmer",
            phase: Phase.Rules,
            description:
                "Sends the farmer to the west press's free handle while it presses, and back to standing by as it stops.",
            run: tendFarmer,
        }),
        defineSystem({
            name: "handOver",
            phase: Phase.Rules,
            description:
                "Starts the dock hand's and the deckhand's crate swaps together, once both stand ready at the boat's side.",
            run: handOverCrates,
        }),
        defineSystem({
            name: "stack",
            phase: Phase.Rules,
            description:
                "Sends the deckhand to carry each crate the boat's load fills aboard, and counts it once it is down.",
            run: stackCrates,
        }),
        defineSystem({
            name: "counterCrates",
            phase: Phase.Rules,
            description:
                "Sends the moored boat's deckhand ashore for each crate of bottles sold at the counter, and counts each he takes up.",
            run: fetchCounterCrates,
        }),
        defineSystem({
            name: "castOff",
            phase: Phase.Rules,
            description:
                "Casts the boat off once it is loaded or its wait ran out, and its crew stands still.",
            run: castOffBoat,
        }),
    ],
}))();
