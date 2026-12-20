// The lesson tests' world: a room with one player on the court, and the
// helpers that pose its car and read its ball.
import {
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readEvents,
    readFlight,
    readGameSeconds,
    sendCommand,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Vector2, Vector3 } from "three";
import { findBall } from "../../src/ball/ball";
import { BallHitEvent } from "../../src/ball/hits";
import { CarTrait, JumpPhase } from "../../src/car/car";
import { game } from "../../src/game";
import {
    LessonAction,
    LessonId,
    LessonTrait,
    PracticePhase,
    PracticeRepResolvedEvent,
    RepOutcome,
    RepReason,
    readActivityStamp,
    readPracticeActivity,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import { room as roomDescriptor } from "../../src/room";
import type { Tuning } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { placeCar } from "../ball/hitRoom";

export type MadeWorld = CreateTestWorldResult;

/** A room's world with one player on the court, the lesson's results
 *  logged as the room emits them. */
export function openLessonWorld(createTestWorld: CreateTestWorld) {
    const results: {
        repEpoch: number;
        outcome: RepOutcome;
        reason: RepReason;
        lessonId: LessonId | null;
        atSeconds: number;
    }[] = [];
    /** Each car that hit the ball, in order. */
    const hits: Entity[] = [];
    const log = definePlugin(() => ({
        name: "lesson-result-log",
        systems: [
            defineSystem({
                name: "logLessonResult",
                phase: Phase.Rules,
                run: (step) => {
                    for (const { record } of readEvents(
                        step,
                        PracticeRepResolvedEvent,
                    ))
                        results.push({
                            ...record,
                            atSeconds: readGameSeconds(step),
                        });
                    for (const { record } of readEvents(step, BallHitEvent))
                        if (record.car) hits.push(record.car);
                },
            }),
        ],
    }));
    const made = createTestWorld({
        plugins: [...game.plugins, log()],
        room: roomDescriptor,
    });
    const player = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    const readCar = () => {
        const [car] = readControlled(made.world, player, CarTrait);
        if (!car) throw new Error("No car.");
        return car;
    };
    const lesson = () => made.world.queryFirst(LessonTrait)?.get(LessonTrait);
    /** Sends `sent` and steps the room past its answer. */
    const settle = <Result>(sent: Promise<Result>) => {
        made.step(2);
        return sent;
    };
    const press = (action: LessonAction) =>
        settle(
            sendCommand(made.world, drills.commands.lessonAction, {
                ...readActivityStamp(made.world),
                action,
                expectedEpoch: readPracticeActivity(made.world).repEpoch,
            }),
        );
    const start = (lessonId: LessonId) =>
        settle(
            sendCommand(made.world, drills.commands.startLesson, {
                ...readActivityStamp(made.world),
                lessonId,
            }),
        );
    /** Steps until the rep has its result, at most `seconds`. */
    const stepToResult = (seconds = 20) => {
        for (let tick = 0; tick < seconds * 60; tick++) {
            if (lesson()?.phase === PracticePhase.Result) return;
            made.step(1);
        }
    };
    return {
        made,
        player,
        readCar,
        lesson,
        settle,
        press,
        start,
        results,
        hits,
        stepToResult,
    };
}

export function readBallAt(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    const flown = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    });
    if (!flown) throw new Error("No flight.");
    return { ball, position: flown.position.clone(), isHeld: flown.isHeld };
}

interface DriveOptions {
    speed: number;
    rise?: number;
    /** In the air, with this many flips spent. */
    flips?: number;
    /** Metres the car's centre stands above the ball's, under it by
     *  default: a smash meets the ball from above. */
    above?: number;
    /** Metres the car's centre stands short of the ball's along x. */
    back?: number;
}

/** Puts `car` just short of the ball, its nose a few centimetres off
 *  and a little under the ball's middle or `above` it, driving along +x: the room's own
 *  hit judges the contact over the next ticks. */
export function driveInto(
    made: MadeWorld,
    car: Entity,
    { speed, rise = 0, flips, above = -0.5, back = 1.85 }: DriveOptions,
) {
    const { position } = readBallAt(made.world);
    const at = position.clone().add(new Vector3(-back, above, 0));
    runAuthoritativeSystemForTest(made, (step) => {
        placeCar(car, at, { velocity: new Vector3(speed, rise, 0) })(step);
        if (flips !== undefined)
            setTrait(step, car, CarTrait, {
                isGrounded: false,
                jumpPhase: JumpPhase.Airborne,
                flipsSpent: flips,
            });
    });
}

/** Writes `change` into the room's tuning record, so a case that waits
 *  on a clock steps a short one rather than the default's seconds. */
export function setTuningForTest(made: MadeWorld, change: Partial<Tuning>) {
    runAuthoritativeSystemForTest(made, (step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("The room has no tuning record.");
        setTrait(step, record, TuningTrait, change);
    });
}

/** Puts `car` at `at`, moving at `velocity`,
 *  so the room judges where it passes over the next ticks. */
export function placeMoving(
    made: MadeWorld,
    car: Entity,
    { at, velocity }: { at: Vector3; velocity: Vector3 },
) {
    runAuthoritativeSystemForTest(made, placeCar(car, at, { velocity }));
}

/** Puts `car` in the air just above where it stands, rising, as the
 *  jump's press leaves the floor: its hold under way. */
export function leaveOnJump(made: MadeWorld, car: Entity) {
    const at = car.get(CarTrait)?.centre;
    if (!at) throw new Error("No car.");
    runAuthoritativeSystemForTest(made, (step) => {
        placeCar(car, new Vector3(at.x, at.y + 0.3, at.z), {
            velocity: new Vector3(0, 4, 0),
        })(step);
        setTrait(step, car, CarTrait, {
            isGrounded: false,
            jumpPhase: JumpPhase.Held,
            jumpSubsteps: 1,
        });
    });
}

/** Puts `car` into a forward flip over where it stands, the flip step's
 *  first part. */
export function flipOnOpenSand(step: AuthoritativeStep, car: Entity) {
    const at = car.get(CarTrait)?.centre;
    if (!at) throw new Error("No car.");
    placeCar(car, new Vector3(at.x, 2, at.z))(step);
    setTrait(step, car, CarTrait, {
        isGrounded: false,
        jumpPhase: JumpPhase.Airborne,
        flipsSpent: 1,
        rollStartSeconds: readGameSeconds(step),
        rollDirection: new Vector2(0, 1),
    });
}

/** Whether the flip step waits with its ball, its first part done. */
export function isFlipBallUp(world: World) {
    const lesson = world.queryFirst(LessonTrait)?.get(LessonTrait);
    return lesson?.beat === 1 && lesson.phase === PracticePhase.Running;
}

/** Flips on open sand and steps into the flip step's second part, the
 *  ball waiting. */
export function skipOpenFlip(made: MadeWorld, car: Entity) {
    runAuthoritativeSystemForTest(made, (step) => flipOnOpenSand(step, car));
    for (let tick = 0; tick < 240 && !isFlipBallUp(made.world); tick++)
        made.step(1);
    if (!isFlipBallUp(made.world))
        throw new Error("The flip's first part never ended.");
    made.step(2);
}
