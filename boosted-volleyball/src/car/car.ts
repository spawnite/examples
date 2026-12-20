import {
    box,
    control,
    ControlledTrait,
    createQuery,
    definePrefab,
    grantPredicted,
    measureLength,
    defineTrait,
    Reach,
    readControlled,
    readLocalPlayer,
    RigidBodyType,
    setTrait,
    Simulation,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type CollisionMask,
    type Entity,
    type JoinStep,
    type TraitRecord,
    type World,
    yawToQuaternion,
} from "@spawnite/engine/core";
import { Quaternion, Vector2, Vector3 } from "three";
import { tuningDefaults, type Tuning } from "../tuning/defaults";
import { readAppliedTuning } from "../tuning/tuning";
import { CarView } from "../views/car/CarView";
import { carRideHeight, sprungSpawnHeight } from "./rideHeight";
import { driving } from "./inputs";
import { admitDriver, spawnInCourt } from "../arena/courts";
import {
    placeAtRest,
    readRest,
    strikeBoxCentre,
    strikeBoxHalf,
} from "./sprung";

//  The car: a predicted kinematic box every player drives, its whole moving
//  state in one trait the room and the driver's page agree on, as the kart
//  of packages/room/test/outside/racer.ts keeps its own. The verbs that
//  write it are under src/car/.

/** Where a jump stands. */
export enum JumpPhase {
    /** On the ground, the jump not pressed. */
    Ground = "ground",
    /** The first press is held, still pushing up. */
    Held = "held",
    /** In the air, the hold over or released. */
    Airborne = "airborne",
}

/** No roll is running: `rollStartSeconds`'s value then. */
export const noRoll = -1;
/** Ticks in a row on the floor a landing takes, so a brush mid-roll is no
 *  landing. */
export const landingTicks = 2;

/** The car's moving state, which the room and the driver's page must agree
 *  on, seen by every page so each draws every car. Every tolerance is a
 *  guess the 150 ms room test tunes. */
export const CarTrait = defineTrait(
    "courtCar",
    {
        /** Metres a second. */
        velocity: () => new Vector3(),
        /** The sprung car's centre of mass, which its step moves and its
         *  transform follows: kept here at the record's 0.0001, finer than
         *  the transform's stream. */
        centre: () => new Vector3(),
        /** Radians a second about the car's own axes, in the air: x to its
         *  right, y up, z out of its tail. */
        angularVelocity: () => new Vector3(),
        /** The car's full rotation, its attitude: what the view draws, the
         *  thrust follows and the ball's contact reads. The mover's box
         *  takes its heading alone. */
        rotation: () => new Quaternion(),
        /** Where the car stood at the tick's start, for the hit's sweep. */
        previousPosition: () => new Vector3(),
        /** The car's full attitude at the tick's start, for the hit's sweep
         *  between it and `rotation`. */
        previousRotation: () => new Quaternion(),
        isGrounded: true,
        jumpPhase: JumpPhase.Ground,
        /** Substeps since the jump from the floor, counted from its press
         *  until the car lands: the hold reads it, and a car with none
         *  drove off the floor. */
        jumpSubsteps: 0,
        /** The game seconds the last jump from the floor fired at, `noRoll`
         *  for none yet: a view reads a jump once by it. */
        jumpStartSeconds: noRoll,
        /** Whether the car left the floor under the lift's thrust, with no
         *  jump: cleared as it lands. A press while its wheels still reach
         *  the court is the air's. */
        isLiftedOff: false,
        /** Substeps in the air since the jump's hold ended, which the
         *  second action's window reads. */
        airSubstepsSinceJump: 0,
        /** Substeps since the roll's press, counted until the car lands:
         *  its torque, its height rule and the pitch lock after it read
         *  it. */
        rollSubsteps: 0,
        /** Whether the double jump is still to fire in this airborne
         *  stretch: set at the take-off, cleared when it fires. */
        hasSecondJump: false,
        /** The game seconds the last double jump fired at, `noRoll` for
         *  none yet: a view reads a jump in the air once by it. */
        secondJumpSeconds: noRoll,
        /** Whether the flips are the car's in this airborne stretch: set
         *  at the take-off, cleared on landing. One second action reads
         *  `hasSecondJump` and `flipsSpent` beside it. */
        hasRoll: false,
        /** Flips started in this airborne stretch, which `airFlips`
         *  bounds: 0 on the floor. */
        flipsSpent: 0,
        /** The game seconds the running roll started at, `noRoll` for
         *  none: set at the press, cleared once its torque ends. */
        rollStartSeconds: noRoll,
        /** The roll's direction in the car's frame, x to the right and y
         *  forward, 1 long, or zero for a roll with no direction. */
        rollDirection: () => new Vector2(),
        isBoosting: false,
        /** Ticks the rear boost has fired since it began, 60 a second,
         *  which its shortest run waits on; 0 while it is off. */
        boostTicks: 0,
        /** The game seconds the last boost began at, `noRoll` for none
         *  yet: a view reads a boost's start once by it. */
        boostStartSeconds: noRoll,
        isLifting: false,
        /** The boost bar left, seconds of full rear boost. */
        boostLeftSeconds: 0,
        /** Seconds since the rear boost last fired, which its refill waits
         *  on. */
        boostRestSeconds: 0,
        /** The lift bar left, seconds of full lift thrust. */
        liftLeftSeconds: 0,
        /** Seconds since the lift last fired, which its refill waits on. */
        liftRestSeconds: 0,
        /** How far the powerslide's grip has ramped in, 0 to 1. */
        slide: 0,
        /** The steering as it ramps towards the keys, -1 to 1. */
        steer: 0,
        /** Whether jump was held last tick, so a press is told from a
         *  hold. */
        isJumpDown: false,
        /** Seconds in the air with no pitch or roll input, which the
         *  levelling waits on. */
        tiltIdleSeconds: 0,
        /** Whether W's pitch is held back: set by a jump or a lift from
         *  the floor with W held and the safety on, let go when W is, on S, an air
         *  roll or a landing. */
        isPitchHeldBack: false,
        /** Whether S's pitch is held back: set by a lift from the floor
         *  with S held and the safety on, let go when S is, on W, an air
         *  roll or a landing. */
        isNoseUpHeldBack: false,
        /** Ticks in a row the ground probes met the floor, up to
         *  `landingTicks`, the most a landing reads: a landing takes two,
         *  so a brush is no landing, and a car standing still holds it. */
        floorTicks: 0,
        /** The upward speed, metres a second, the floor's stop of the car's
         *  lowest corner added last tick, which this tick takes back: a fix
         *  of the car's place, not a launch. */
        floorPushSpeed: 0,
        /** The roll's direction in world space, 1 long, latched at the
         *  press for the whole spin: `rollDirection` turned by the car's
         *  heading on the floor, or the kick's own direction where the
         *  flip's assist or the kick along the nose tilted or turned it. */
        rollWorldDirection: () => new Vector3(),
        /** The vertical speed the roll's height rule holds the car at,
         *  metres a second: the kick's own vertical part, 0 for a level
         *  kick, so an aimed dive keeps its fall. */
        rollHoldSpeed: 0,
        /** The game seconds before which the ball passes through this car. */
        touchReadyAtSeconds: 0,
        /** Whether this car gave the ball its push in a contact the two
         *  have not parted from: its touches bounce the ball alone until
         *  they part. */
        isPushSpent: false,
        /** The game seconds the set is ready again at. */
        setReadyAtSeconds: 0,
        /** The sprung car's front wheels' steer angle, radians, right
         *  positive: set in one substep for the next substep's tyres, as
         *  RocketSim's wheels hold it. */
        wheelSteer: 0,
        /** Each wheel's drive for the next substep's tyres, metres a second
         *  squared: a quarter of the car's. */
        wheelDrive: 0,
        /** Each wheel's most rolling brake for the next substep's tyres,
         *  metres a second squared. */
        wheelBrake: 0,
        /** Each wheel's side grip, x, and forward grip, y, for the next
         *  substep's tyres. A wheel off the court keeps its last. */
        frontLeftGrip: () => new Vector2(),
        frontRightGrip: () => new Vector2(),
        rearLeftGrip: () => new Vector2(),
        rearRightGrip: () => new Vector2(),
        /** Whether the sprung car's hull touched the court in the last
         *  substep, which the recoveries read, and the court's normal
         *  there. */
        isHullTouching: false,
        hullNormal: () => new Vector3(),
        /** Substeps the roof's recovery still turns the car, and its turn's
         *  sign about the nose: 1 or -1. */
        roofRecoverySubsteps: 0,
        roofRecoverySign: 0,
    },
    {
        predicted: {
            tolerance: {
                velocity: 0.05,
                centre: 0.02,
                angularVelocity: 0.01,
                //  The angle between the two, radians.
                rotation: 0.02,
                previousPosition: 0.01,
                previousRotation: 0.02,
                jumpSubsteps: 0,
                airSubstepsSinceJump: 0,
                rollSubsteps: 0,
                rollStartSeconds: 0.001,
                secondJumpSeconds: 0.001,
                jumpStartSeconds: 0.001,
                boostStartSeconds: 0.001,
                rollDirection: 0.001,
                boostLeftSeconds: 0.001,
                boostRestSeconds: 0.001,
                liftLeftSeconds: 0.001,
                liftRestSeconds: 0.001,
                slide: 0.01,
                steer: 0.001,
                tiltIdleSeconds: 0.001,
                floorPushSpeed: 0.001,
                rollWorldDirection: 0.001,
                rollHoldSpeed: 0.001,
                touchReadyAtSeconds: 0,
                setReadyAtSeconds: 0,
                wheelSteer: 0.001,
                wheelDrive: 0.001,
                wheelBrake: 0.001,
                frontLeftGrip: 0.001,
                frontRightGrip: 0.001,
                rearLeftGrip: 0.001,
                rearRightGrip: 0.001,
                hullNormal: 0.001,
                roofRecoverySubsteps: 0,
                roofRecoverySign: 0,
            },
        },
        reach: Reach.Everyone,
        anyEntity: true,
    },
);

/** The car's box, every car and every skin: 0.9 m wide, 0.45 m tall and
 *  1.25 m long. Its nose faces -z in its own frame. */
export const carSize = [0.9, 0.45, 1.25] as const;
/** The radius of the car's footprint on the floor: half the diagonal of
 *  its width and length, so a car turned any way stays inside it. */
export const carFootprintRadius = measureLength(carSize[0], carSize[2]) / 2;

/** How the car stands at rest, off its transform: the transform's height,
 *  its strike box's centre height and half height, and the radius about
 *  the transform its box keeps inside on the floor. */
export interface CarStance {
    rideHeight: number;
    boxHeight: number;
    boxHalfHeight: number;
    footprintRadius: number;
}

/** The car's stance at each rest height its tuning settles it at. */
const sprungStances = new Map<number, CarStance>();

/** How the car stands at rest, at the height its springs settle it at on
 *  `tuning`: pass the room's applied tuning. */
export function readCarStance(tuning: Readonly<Tuning>): Readonly<CarStance> {
    const rideHeight = readRest(tuning).height;
    let stance = sprungStances.get(rideHeight);
    if (!stance) {
        stance = {
            rideHeight,
            boxHeight: rideHeight + strikeBoxCentre.y,
            boxHalfHeight: strikeBoxHalf.y,
            footprintRadius: measureLength(
                strikeBoxHalf.x,
                strikeBoxHalf.z + Math.abs(strikeBoxCentre.z),
            ),
        };
        sprungStances.set(rideHeight, stance);
    }
    return stance;
}

/** How far under its corners a floor counts as under the car's wheels. */
export const carProbeLength = 0.6;
/** How far the drawn car reaches from its centre: along its length, the
 *  rally hatch's nose (`models.json`'s bounds, -0.641 to 0.625); across,
 *  a front tyre at full steer (0.455). Its top is the box's, which the
 *  model's 0.217 stays under: a hull past it would hold an overturned
 *  car off where its box rests. */
const drawnHalfLength = 0.641;
const drawnHalfWidth = 0.46;
const drawnTop = carSize[1] / 2;

/** How far the drawn car reaches below its centre at `rotation`: the
 *  lowest corner of a box around everything either view draws, its sides
 *  run down to where the wheels meet the floor at the ride height. The
 *  ride height when level. */
export function readHullDepth(rotation: Readonly<Quaternion>) {
    const { x, y, z, w } = rotation;
    //  The world height of the car's own x, y and z: the rotation matrix's
    //  middle row.
    const alongX = 2 * (x * y + w * z);
    const alongY = 1 - 2 * (x * x + z * z);
    const alongZ = 2 * (y * z - w * x);
    return (
        Math.abs(alongX) * drawnHalfWidth +
        Math.abs(alongZ) * drawnHalfLength +
        Math.max(alongY * carRideHeight, -alongY * drawnTop)
    );
}
/** The car's nose in its own frame. */
export const carForward: Readonly<Vector3> = new Vector3(0, 0, -1);

/** The car: a kinematic box that `moveAndSlide` moves. */
export const carPrefab = definePrefab("courtCar", {
    traits: [CarTrait],
    view: CarView,
    body: { bodyType: RigidBodyType.Kinematic },
    collider: { shape: box({ size: [...carSize] }) },
});

/** The yaw, radians about +y, that turns the car's nose from -z onto +x:
 *  the orange side's facing. Blue's is its negative. */
export const facingBlueYaw = -Math.PI / 2;

/** A car's moving state, as the trait holds it: what every verb reads and
 *  writes. */
export type CarState = TraitRecord<typeof CarTrait>;

/** Whether the car is off the floor on a jump of its own, its press held
 *  or its count running, rather than off a wall's edge or a knock. */
export function isJumpedOff(
    car: Pick<CarState, "jumpPhase" | "jumpSubsteps" | "isGrounded">,
) {
    return (
        !car.isGrounded &&
        (car.jumpPhase === JumpPhase.Held || car.jumpSubsteps > 0)
    );
}

/** Every car with its pose: what the drive steps. */
export const drivenCars = createQuery(CarTrait, TransformTrait);

/** The rotation of a car standing level with its nose turned `yaw` radians
 *  about +y from -z. */
function readLevelRotation(yaw: number) {
    return yawToQuaternion(yaw);
}

/** The sizes of a car's two bars, in seconds of thrust, and the rest
 *  each refill waits on. */
export type CarBars = Pick<
    Tuning,
    | "boostSeconds"
    | "liftSeconds"
    | "boostRefillDelaySeconds"
    | "liftRefillDelaySeconds"
>;

/** A car's state at rest, level and turned `yaw`, with both bars full and
 *  rested and every other timer cleared. */
export function createCarState(
    yaw: number,
    {
        bars = tuningDefaults,
        at = new Vector3(),
    }: {
        bars?: CarBars;
        at?: Vector3;
        /** ponytail: taken and unread while the bots' planning passes it,
         *  every car being sprung; it goes with that last caller. */
        isSprung?: true;
    } = {},
): CarState {
    return {
        velocity: new Vector3(),
        centre: at.clone(),
        angularVelocity: new Vector3(),
        rotation: readLevelRotation(yaw),
        previousPosition: at.clone(),
        previousRotation: readLevelRotation(yaw),
        isGrounded: true,
        jumpPhase: JumpPhase.Ground,
        jumpSubsteps: 0,
        jumpStartSeconds: noRoll,
        isLiftedOff: false,
        airSubstepsSinceJump: 0,
        rollSubsteps: 0,
        hasSecondJump: false,
        secondJumpSeconds: noRoll,
        hasRoll: false,
        flipsSpent: 0,
        rollStartSeconds: noRoll,
        rollDirection: new Vector2(),
        isBoosting: false,
        boostTicks: 0,
        boostStartSeconds: noRoll,
        isLifting: false,
        boostLeftSeconds: bars.boostSeconds,
        //  Full bars have rested their whole delay.
        boostRestSeconds: bars.boostRefillDelaySeconds,
        liftLeftSeconds: bars.liftSeconds,
        liftRestSeconds: bars.liftRefillDelaySeconds,
        slide: 0,
        steer: 0,
        isJumpDown: false,
        tiltIdleSeconds: 0,
        isPitchHeldBack: false,
        isNoseUpHeldBack: false,
        //  On the floor already, so a standing car's record holds still.
        floorTicks: landingTicks,
        floorPushSpeed: 0,
        rollWorldDirection: new Vector3(),
        rollHoldSpeed: 0,
        touchReadyAtSeconds: 0,
        isPushSpent: false,
        setReadyAtSeconds: 0,
        wheelSteer: 0,
        wheelDrive: 0,
        wheelBrake: 0,
        frontLeftGrip: new Vector2(),
        frontRightGrip: new Vector2(),
        rearLeftGrip: new Vector2(),
        rearRightGrip: new Vector2(),
        isHullTouching: false,
        hullNormal: new Vector3(),
        roofRecoverySubsteps: 0,
        roofRecoverySign: 0,
    };
}

/** The car's body over the prefab's, in the cars' own layer. Its box
 *  meets nothing, since the car's own hull meets the court: the box only
 *  carries the pose, so `moveAndSlide` places it at once on both ends,
 *  where a kinematic target would wait for a physics step the page's
 *  replay never runs. */
const carBody = {
    bodyType: RigidBodyType.Kinematic,
    collisionLayer: driving.collisionLayers.cars,
    collisionMask: [] as CollisionMask,
} as const;

/** Where a car is made: its spot, its nose turned `yaw` radians about +y
 *  from -z, and its court. */
export interface CarPlace {
    x: number;
    z: number;
    yaw: number;
    court: number;
}

/** Places a car at rest on the floor of `court` at `x`, `z`, turned
 *  `yaw`, with both bars full at `bars`' sizes. */
export function spawnCar(
    step: AuthoritativeStep | JoinStep,
    { x, z, yaw, court }: CarPlace,
    tuning: Tuning,
): Entity {
    const position = new Vector3(x, sprungSpawnHeight, z);
    const state = createCarState(yaw, { bars: tuning, at: position });
    placeAtRest(state, tuning);
    position.copy(state.centre);
    return spawnInCourt(step, carPrefab, {
        position,
        rotation: state.rotation,
        body: carBody,
        traits: [CarTrait(state)],
        court,
    });
}

/** Puts `car` at rest at `x`, `z` on a floor `y` high, level and turned
 *  `yaw`, with a full, rested meter and lift and every other timer
 *  cleared: a drill's reset, the reset between points and a course's
 *  start on its platform. */
export function resetCar(
    step: AuthoritativeStep,
    car: Entity,
    { x, y = 0, z, yaw }: { x: number; y?: number; z: number; yaw: number },
) {
    const tuning = readAppliedTuning(step.world);
    const position = new Vector3(x, y + sprungSpawnHeight, z);
    const state = createCarState(yaw, { bars: tuning, at: position });
    placeAtRest(state, tuning);
    state.centre.y += y;
    position.copy(state.centre);
    teleport(step, car, { position, rotation: state.rotation });
    setCarFromRoom(step, car, state);
}

/** Writes `value` into `car`'s state from a rule on the room alone, such
 *  as a reset or the room's serve. A driven car's state is predicted on
 *  its driver's page, so the write is a grant there, which the page takes
 *  as the room's word rather than correcting toward it. A car no player
 *  drives has no page to tell. */
export function setCarFromRoom(
    step: AuthoritativeStep,
    car: Entity,
    value: Partial<CarState>,
) {
    if (car.has(ControlledTrait)) grantPredicted(step, car, CarTrait, value);
    else setTrait(step, car, CarTrait, value);
}

/** Hands `car` to `player`, predicted on the player's page and driven from
 *  the player's driving context from the next tick, with the camera
 *  following it. */
export function takeWheel(
    step: AuthoritativeStep | JoinStep,
    player: Entity,
    car: Entity,
) {
    admitDriver(step, player, car);
    control(step, player, car, carControl);
}

/** How a player drives a car: predicted on the player's page, from the
 *  driving context, the camera following it. */
const carControl = {
    simulation: Simulation.Predicted,
    context: driving.contexts.car,
    viewTarget: true,
    //  The car's record carries its own centre and attitude at 0.0001, so
    //  its pose need only follow: its transform's rotation travels at
    //  0.001 and is not sent again for less, which the default's hundredth
    //  of a degree would read as a correction while the springs settle.
    poseTolerance: { position: 0.02, rotationRadians: 0.02 },
    smoothing: { snapDistance: 4 },
} as const;

/** The local player's car, or undefined. */
export function readLocalCar(world: World) {
    const player = readLocalPlayer(world);
    if (!player) return undefined;
    const [car] = readControlled(world, player, CarTrait);
    return car;
}
