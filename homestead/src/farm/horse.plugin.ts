import { runAlone } from "./alone";
import {
    addSpeedModifier,
    addTrait,
    buttonInput,
    CharacterTrait,
    createQuery,
    defineCommand,
    defineSpeedModifier,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    findController,
    grantPredicted,
    InputTrait,
    InteractedEvent,
    isMovementLocked,
    number,
    ownsProduct,
    Phase,
    Reach,
    readEach,
    readCommands,
    readEvents,
    readGameSecondsAfter,
    readInput,
    removeSpeedModifier,
    setTrait,
    type AuthoritativeStep,
    type CharacterSpawnHook,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { behaviours } from "@spawnite/engine/behaviours";
import { characters } from "@spawnite/engine/characters";
import { farmerSpeeds, mountSpeed } from "./farmer";
import { farmPadButtons } from "./padLayout";
import { SleepPhase, SleepTrait } from "../kits/diorama-village/sleep";
import { FarmMap, FarmMapTrait, isSignpostMap, SignpostTrait } from "./maps";

/** The product that sells the horse. */
export const horseProduct = "horse";

//  Red Dead Redemption 2's horse comes at a whistle and canters up beside
//  the rider (from memory); a feel value the maintainer sets in a play
//  check.
/** Seconds the horse takes to canter up at a call, the farmer's move held
 *  meanwhile. */
export const horseArrivalSeconds = 0.6;

/** Whether the farmer rides the horse, on every page that draws him, and
 *  the game seconds the horse called at the last mount reaches him, when
 *  his move's hold ends: the view's canter runs to it. */
export const MountTrait = defineTrait(
    "mount",
    { isMounted: false, arrivesAtSeconds: 0 },
    { predicted: true, anyEntity: true, reach: Reach.Everyone },
);

//  The map's scene spawns the player's character anew on each map, so the
//  player keeps whether they rode across a road or a signpost; the save
//  keeps none of it, and a load starts on foot.
/** On a player, whether their character rode as it last stood, so the
 *  character the next map spawns rides on. */
const RiderTrait = defineTrait("rider", { isMounted: false });

/** The horse's canter over the farmer's walk. */
const mountModifier = defineSpeedModifier("mount");

/** The farmer held still while the horse canters up. */
const arrivalModifier = defineSpeedModifier("horseArrival");

/** Whether `character` rides the horse. */
export const isMounted = (character: Entity) =>
    character.get(MountTrait)?.isMounted ?? false;

/** Whether the horse goes on the map the world stands on: every map
 *  outdoors, never the mine's inside. */
export const isRidingMap = (world: World) =>
    isSignpostMap(world.get(FarmMapTrait)?.map ?? FarmMap.Farm);

/** Whether the player who controls `character` may call the horse now:
 *  they own it, and the map is outdoors. */
export function canRide(world: World, character: Entity) {
    const player = findController(world, character);
    return (
        player !== null &&
        ownsProduct(world, player, horseProduct) &&
        isRidingMap(world)
    );
}

const riders = createQuery(InputTrait, CharacterTrait);

const stepping: { step: PredictedStep | null } = { step: null };

//  The characters who pressed a prompt but a signpost's on this step, so
//  a ride button pressed on the same step leaves the press on foot. Only
//  the room's step fills it; a page predicts the call and takes the
//  room's answer.
const pressers = new Set<Entity>();

/** Whether `character` may be called onto the horse on `step`: the farm
 *  is awake, and they pressed no prompt on this step. */
const canCall = (step: PredictedStep, character: Entity) =>
    (step.world.get(SleepTrait)?.phase ?? SleepPhase.Awake) ===
        SleepPhase.Awake && !pressers.has(character);

/** Calls the horse or gets off at each press of the ride button, and sets
 *  each character's speed to the canter while mounted. A predicted system,
 *  before the walk, which a mounted farmer never takes. */
function rideHorses(step: PredictedStep) {
    stepping.step = step;
    step.readEachPredicted(riders, rideHorse);
    stepping.step = null;
    pressers.clear();
}

function rideHorse(_: unknown, character: PredictedEntity) {
    const step = stepping.step;
    if (!step) return;
    //  A fallen farmer lies under a grave, mounted on nothing.
    const isAllowed =
        canRide(step.world, character) && !character.has(DownedTrait);
    const was = isMounted(character);
    const toggled = readInput(character, horses.inputs.ride)
        ? was || canCall(step, character)
        : false;
    //  Derived on every step, so a refund, a load or the mine's inside
    //  never leaves the farmer mounted. Every act that holds the farmer's
    //  move plays on foot, whatever starts it: a press, or a panel's
    //  button such as the forge's.
    const is =
        isAllowed &&
        !isMovementLocked(step, character) &&
        (toggled ? !was : was);
    //  The hold's end, which the modifier reads the same way.
    const arrivesAtSeconds =
        is && !was
            ? readGameSecondsAfter(step, horseArrivalSeconds)
            : (character.get(MountTrait)?.arrivesAtSeconds ?? 0);
    if (is && !was)
        addSpeedModifier(step, character, {
            key: arrivalModifier,
            more: -1,
            seconds: horseArrivalSeconds,
        });
    if (is)
        addSpeedModifier(step, character, {
            key: mountModifier,
            more: mountSpeed / farmerSpeeds.run - 1,
        });
    else {
        removeSpeedModifier(step, character, mountModifier);
        removeSpeedModifier(step, character, arrivalModifier);
    }
    if (is === was) return;
    const mount = { isMounted: is, arrivesAtSeconds };
    if (character.has(MountTrait)) setTrait(step, character, MountTrait, mount);
    else addTrait(step, character, MountTrait, mount);
}

//  Stardew Valley's farmer uses no tool mounted and gets off with a click
//  (from memory); here a press gets the farmer off and acts in the same
//  press, so a phone player who rides to a plot taps once.
/** Gets each pressing farmer off the horse, so every press acts on foot,
 *  but at a signpost, whose travel keeps the farmer mounted, and keeps
 *  the horse from a call on the press's step. */
function dismountAtPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (!presser || entity?.has(SignpostTrait)) continue;
        pressers.add(presser);
        if (isMounted(presser))
            grantPredicted(step, presser, MountTrait, { isMounted: false });
    }
}

/** Why the room refuses a ride's end. */
export enum RideEndRefusal {
    /** The ride it names ended already, or another call began since. */
    NotThisRide = "not-this-ride",
}

/** Gets each farmer off a ride his page could not draw, such as on a
 *  saddle sheet that failed to load: only the ride the command names, so
 *  a late one never ends the next call's. */
function takeRideEnds(step: AuthoritativeStep) {
    for (const command of readCommands(step, horses.commands.endRide)) {
        //  The character the page drew, so a late end never reaches the
        //  next map's character, seated from the same arrival.
        const rider = command.entity;
        const mount = rider.get(MountTrait);
        //  Game seconds a call apart differ by a step at least.
        if (
            !mount?.isMounted ||
            Math.abs(
                mount.arrivesAtSeconds - command.payload.arrivesAtSeconds,
            ) > 0.001
        ) {
            command.refuse(RideEndRefusal.NotThisRide);
            continue;
        }
        grantPredicted(step, rider, MountTrait, { isMounted: false });
        command.accept();
    }
}

const mounts = createQuery(MountTrait);

/** Keeps on each rider's player whether their character rides. */
function keepRiders(step: AuthoritativeStep) {
    readEach(step.world, mounts, ([{ isMounted: is }], character) => {
        const player = findController(step.world, character);
        if (!player || (player.get(RiderTrait)?.isMounted ?? false) === is)
            return;
        if (player.has(RiderTrait))
            setTrait(step, player, RiderTrait, { isMounted: is });
        else addTrait(step, player, RiderTrait, { isMounted: is });
    });
}

/** Seats a character spawned for a player who rode on the map before. */
const seatRider: CharacterSpawnHook = ({ writer, character, player }) => {
    if (player?.get(RiderTrait)?.isMounted)
        addTrait(writer, character, MountTrait, { isMounted: true });
};

const rideSystem = defineSystem({
    name: "rideHorses",
    phase: Phase.Rules,
    predicted: true,
    description:
        "Calls the horse or gets the farmer off at each press of the ride button where the player owns the horse and the map is outdoors, and runs a mounted farmer at the canter.",
    run: runAlone(rideHorses),
});

/** The horse: a player who owns it calls it with the ride button, rides it
 *  at the canter on every map outdoors, and gets off with the same button
 *  or at any press. */
export const horses = definePlugin(() => ({
    name: "horses",
    description:
        "The horse a player buys: called with the ride button on any map outdoors, it carries the farmer at its canter until the same button, a press or the mine's inside gets the farmer off.",
    requires: [behaviours, characters],
    inputs: {
        //  H as Red Dead Redemption 2's whistle on PC (from memory); a
        //  phone taps the horse's button.
        ride: buttonInput({
            keys: ["KeyH"],
            gamepad: [farmPadButtons.ride],
            edge: true,
            description:
                "Calls the horse and mounts it, or gets off it once mounted.",
        }),
    },
    systems: [
        defineSystem({
            name: "dismountAtPresses",
            phase: Phase.Rules,
            before: [rideSystem],
            description:
                "Gets each mounted farmer who presses a prompt off the horse, but at a signpost, so the press acts on foot, and keeps the horse from a call on the press's step.",
            run: runAlone(dismountAtPresses),
        }),
        defineSystem({
            name: "endRides",
            phase: Phase.Rules,
            before: [rideSystem],
            description:
                "Gets each farmer off the ride his page could not draw, only the ride the command names.",
            answers: ["endRide"],
            run: runAlone(takeRideEnds),
        }),
        rideSystem,
        defineSystem({
            name: "keepRiders",
            phase: Phase.Rules,
            after: [rideSystem],
            description:
                "Keeps on each player whether their character rides, so the character a map change spawns rides on.",
            run: runAlone(keepRiders),
        }),
    ],
    commands: {
        /** Ends the ride whose horse arrives at `arrivesAtSeconds`, the
         *  page's answer to a saddle it could not draw. */
        endRide: defineCommand(
            { arrivesAtSeconds: number(0, Number.MAX_SAFE_INTEGER) },
            {
                entity: true,
                refusals: Object.values(RideEndRefusal),
                perSecond: 4,
                burst: 4,
            },
        ),
    },
    onCharacterSpawn: seatRider,
}));
