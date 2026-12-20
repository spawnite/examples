import {
    core,
    createQuery,
    definePlugin,
    defineSystem,
    FlightTrait,
    moveAndSlide,
    Phase,
    readEach,
    readEvents,
    readFlight,
    readTrait,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { Quaternion, Vector2, Vector3 } from "three";
import { findBall, type holdBall } from "../../src/ball/ball";
import { BallHitEvent, type BallHitRecord } from "../../src/ball/hits";
import { measureCarGap, readCarBox } from "../../src/ball/contact";
import { CarTrait, noRoll } from "../../src/car/car";
import { cars } from "../../src/car/cars";
import { drills } from "../../src/practice/drills";
import { tuningDefaults } from "../../src/tuning/defaults";
import { readAppliedTuning } from "../../src/tuning/tuning";

//  The hit in a real room. A stub replaces the car's drive, so each case
//  sets its car's path: each tick it notes where the car stood and how it
//  was turned, then moves it at its own velocity with no gravity, and
//  turns it at `stubYaw`'s rate. The page tests its
//  car after tick T's move against the ball's flight from T to T+1, and
//  the handler on T+1 reads the car as moved through T, on the page and
//  on the room alike.

const drivenCars = createQuery(CarTrait, TransformTrait);

/** The yaw rate every stubbed car turns at, radians a second, the same
 *  on the room and each page. The stub writes it to a turning car's
 *  record each tick, over any spin the recoil wrote. */
export const stubYaw = { rate: 0 };

const yawTurn = new Quaternion();
const stubMove = new Vector3();
const upAxis = new Vector3(0, 1, 0);

function driveStub(step: PredictedStep) {
    step.updateEachPredicted(drivenCars, ([car, transform], entity) => {
        car.previousPosition.copy(transform.position);
        car.previousRotation.copy(car.rotation);
        const yawRate = stubYaw.rate;
        if (yawRate !== 0) {
            //  The touch reads the car's spin off its record.
            car.angularVelocity.set(0, yawRate, 0);
            car.rotation.premultiply(
                yawTurn.setFromAxisAngle(upAxis, yawRate * step.deltaSeconds),
            );
        }
        if (car.velocity.lengthSq() === 0 && yawRate === 0) return;
        //  The car's box follows its record's centre, so the stub moves
        //  the centre and lands the box on it, as the drive does.
        car.centre.addScaledVector(car.velocity, step.deltaSeconds);
        moveAndSlide(step, entity, {
            velocity: stubMove
                .subVectors(car.centre, transform.position)
                .divideScalar(step.deltaSeconds),
            rotation: car.rotation,
        });
    });
}

//  Free play puts a ball held off its hold back on it, so each case holds
//  the ball where it needs with the drills off.
export const drillsOff = definePlugin(() => ({
    name: "drills-off",
    systems: [
        defineSystem({
            name: "noDrills",
            phase: Phase.Rules,
            replaces: drills.systems.drills,
            answers: [
                drills.commands.startDrill,
                drills.commands.resetDrill,
                drills.commands.setDrillSpawn,
            ],
            run: () => {
                //  Nothing: the drills' resets stay off.
            },
        }),
    ],
}));

export const stubDriver = definePlugin(() => ({
    name: "stub-driver",
    systems: [
        defineSystem({
            name: "stubDrive",
            phase: Phase.Physics,
            before: [core.systems.physics],
            replaces: cars.systems.drive,
            predicted: true,
            run: driveStub,
        }),
    ],
}));

/** Every hit the room accepted, in order, with the flight it launched,
 *  the last of its tick, and each car's gap to that launch's start where
 *  the car stood as the hit resolved. */
export const heard: (Omit<BallHitRecord, "car"> & {
    car: Entity | null;
    launched?: { position: Vector3; velocity: Vector3 };
    launchGaps?: Map<Entity, number>;
})[] = [];
const hitCars = createQuery(CarTrait);
export const hitLog = definePlugin(() => ({
    name: "hit-log",
    systems: [
        defineSystem({
            name: "logHits",
            phase: Phase.Rules,
            run: (step) => {
                const ball = findBall(step.world);
                const flight = ball && readTrait(ball, FlightTrait);
                for (const { record } of readEvents(step, BallHitEvent)) {
                    const launchGaps = new Map<Entity, number>();
                    if (flight)
                        readEach(step.world, hitCars, ([state], car) => {
                            launchGaps.set(
                                car,
                                measureCarGap(
                                    state.previousPosition,
                                    state.previousRotation,
                                    flight.position,
                                    tuningDefaults.ballRadius,
                                    readCarBox(state),
                                ),
                            );
                        });
                    heard.push({
                        ...record,
                        ...(flight && {
                            launched: {
                                position: flight.position.clone(),
                                velocity: flight.velocity.clone(),
                            },
                            launchGaps,
                        }),
                    });
                }
            },
        }),
    ],
}));

export const timeout = 90_000;
export const facingBlue = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    -Math.PI / 2,
);

/** Where the ball's flight stands on `world` at `atSeconds`. */
export function readBallAt(world: World, atSeconds: number) {
    const ball = findBall(world);
    const flown = ball && readFlight(world, ball, { atSeconds });
    if (!flown) throw new Error("No ball in flight.");
    return { position: flown.position.clone(), isHeld: flown.isHeld };
}

/** Places `car` at rest at `at`, facing +x, with no roll. */
export function placeCar(
    car: Entity,
    at: Vector3,
    {
        velocity = new Vector3(),
        touchReadyAtSeconds = 0,
        rotation = facingBlue,
    } = {},
) {
    return (step: Parameters<typeof holdBall>[0]) => {
        teleport(step, car, { position: at, rotation });
        //  The car's box follows its record's centre, so both move.
        setTrait(step, car, CarTrait, {
            centre: at,
            rotation,
            previousPosition: at,
            previousRotation: rotation,
            velocity,
            rollStartSeconds: noRoll,
            rollDirection: new Vector2(),
            touchReadyAtSeconds,
        });
    };
}

/** Where a ball rests `gap` metres over `car`'s roof, as it stands. */
export function readOverRoof(
    car: Entity,
    gap: number,
    radius = tuningDefaults.ballRadius,
) {
    const state = readTrait(car, CarTrait);
    const pose = readTrait(car, TransformTrait);
    if (!state || !pose) throw new Error("No car.");
    const at = pose.position.clone();
    let low = pose.position.y;
    let high = pose.position.y + 3;
    for (let pass = 0; pass < 40; pass++) {
        at.y = (low + high) / 2;
        const measured = measureCarGap(
            pose.position,
            state.rotation,
            at,
            radius,
            readCarBox(state),
        );
        if (measured < gap) low = at.y;
        else high = at.y;
    }
    at.y = high;
    return at;
}

/** The least gap from the room's ball to any of `cars`' boxes, each where
 *  it stood at the tick's start: the ball's sample after a tick pairs with
 *  that pose, since a hit sweeps the car's move against the ball's next
 *  tick. */
export function readDeepest(world: World, cars: Entity[]) {
    const ball = findBall(world);
    const at = ball && readTrait(ball, TransformTrait)?.position;
    if (!at) throw new Error("No ball.");
    //  The radius the room's ball flies at, which a test may tune.
    const radius = readAppliedTuning(world).ballRadius;
    let deepest = Infinity;
    for (const car of cars) {
        const state = readTrait(car, CarTrait);
        if (!state) continue;
        deepest = Math.min(
            deepest,
            measureCarGap(
                state.previousPosition,
                state.previousRotation,
                at,
                radius,
                readCarBox(state),
            ),
        );
    }
    return deepest;
}

/** Where `car`'s centre stands so its box is `gap` from a ball at
 *  `ballAt`, on the line back along `toward` through `offset`. */
export function readCarStart(
    car: Entity,
    {
        ballAt,
        toward,
        gap,
        offset,
    }: { ballAt: Vector3; toward: Vector3; gap: number; offset?: Vector3 },
) {
    const state = readTrait(car, CarTrait);
    if (!state) throw new Error("No car.");
    const back = toward.clone().normalize().negate();
    const at = new Vector3();
    let low = 0;
    let high = 8;
    for (let pass = 0; pass < 60; pass++) {
        const middle = (low + high) / 2;
        at.copy(ballAt)
            .addScaledVector(back, middle)
            .add(offset ?? new Vector3());
        const measured = measureCarGap(
            at,
            //  Match placeCar, even when the car spawned at a slight pitch.
            facingBlue,
            ballAt,
            tuningDefaults.ballRadius,
            readCarBox(state),
        );
        if (measured < gap) low = middle;
        else high = middle;
    }
    return at
        .copy(ballAt)
        .addScaledVector(back, high)
        .add(offset ?? new Vector3());
}
