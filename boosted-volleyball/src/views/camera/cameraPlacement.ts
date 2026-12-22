import type { Entity } from "@spawnite/engine/core";
import { Vector3 } from "three";

//  Whether the car or the ball was put somewhere since the last frame, as a
//  drill's reset does, so the camera cuts to its new pose and never swings
//  to it. The engine counts the car's teleports, and the car is drawn where
//  its record stands as the count rises. The page draws the ball at a clock
//  of its own, so the ball's record holds the time of each placement, and
//  each shows on the frame that clock reaches it.

/** What was put somewhere, the car where both were. */
export enum Placement {
    None = "none",
    Car = "car",
    Ball = "ball",
}

/** The car and how many times it was teleported, as the engine counts. */
export interface CountedCar {
    entity: Entity;
    teleports: number;
}

/** The ball as a frame draws it. */
export interface PlacedBall {
    entity: Entity;
    /** Where this frame draws it. */
    drawnAt: Readonly<Vector3>;
    /** The game seconds of its newest placements, oldest first. */
    placedAtSeconds: readonly number[];
    /** The game seconds this frame draws it at, which may fall between two
     *  steps. */
    drawnAtSeconds: number;
    /** Whether a point's effect has taken it out of view, for a view that
     *  waits for it where it last stood. */
    isHidden?: boolean;
}

/** What a placement is read from, each frame. */
export interface PlacementFrame {
    car: CountedCar;
    /** Null while there is no ball. */
    ball: PlacedBall | null;
    /** Whether the camera faces the ball. The chase cuts for the car alone. */
    isBallCam: boolean;
    /** One step of the world. */
    stepSeconds: number;
}

/** What the last frames read. */
export interface PlacementWatch {
    /** Null before the first frame. */
    car: CountedCar | null;
    ball: Entity | null;
    /** The newest placement of the ball the page has drawn whole, game
     *  seconds. */
    ballDrawnPast: number;
    /** Whether this frame draws the ball between the place it left and the
     *  one it was put at, where it never was. */
    isBallBetween: boolean;
    /** Whether the ball was hidden and the page has not yet drawn it back. */
    isBallAway: boolean;
    /** Where the ball stands for the camera: where it is drawn, and where it
     *  last stood while it is hidden or between two places. */
    readonly ballStands: Vector3;
}

/** A watch before its first frame, which is a placement itself. */
export function createPlacementWatch(): PlacementWatch {
    return {
        car: null,
        ball: null,
        ballDrawnPast: -Infinity,
        isBallBetween: false,
        isBallAway: false,
        ballStands: new Vector3(),
    };
}

/** Every tick falls on a sixtieth of a second, at any tick rate. */
const ticksFallOn = 60;
/** More than two ways of computing one moment differ by, seconds. */
const sameMoment = 1e-6;

/** The exact moment of a time off a record, which keeps it rounded to a
 *  tenth of a millisecond. */
function readMoment(seconds: number) {
    return Math.round(seconds * ticksFallOn) / ticksFallOn;
}

/** Whether this frame is the first to draw the ball at a new place. The
 *  draw between two steps stands the ball between their places, so a fast
 *  screen has a few frames on the way, which `isBallBetween` tells. A
 *  placement the page hears of late shows on the frame it does. A hidden
 *  ball comes back at the placement the page has heard of and not drawn.
 *  Reads the ball alone, so a view that follows the ball and no car reads
 *  it too. */
export function takeBallPlacement(
    watch: PlacementWatch,
    ball: PlacedBall | null,
    stepSeconds: number,
) {
    const isNew = ball !== null && watch.ball !== ball.entity;
    watch.ball = ball?.entity ?? null;
    watch.isBallBetween = false;
    if (isNew || !ball) {
        watch.ballDrawnPast = -Infinity;
        watch.isBallAway = false;
    }
    if (!ball) return false;
    if (ball.isHidden && !isNew) {
        watch.isBallAway = true;
        return false;
    }
    let isPlaced = isNew;
    for (const placedAt of ball.placedAtSeconds) {
        const at = readMoment(placedAt);
        if (at <= watch.ballDrawnPast) continue;
        if (ball.drawnAtSeconds >= at - sameMoment) {
            isPlaced = true;
            watch.ballDrawnPast = at;
        } else if (
            watch.isBallAway ||
            ball.drawnAtSeconds > at - stepSeconds + sameMoment
        )
            watch.isBallBetween = !isNew;
    }
    if (watch.isBallBetween) return false;
    watch.isBallAway = false;
    watch.ballStands.copy(ball.drawnAt);
    return isPlaced;
}

/** Reads what was put somewhere since the last frame, and keeps this one. */
export function takePlacement(
    watch: PlacementWatch,
    { car, ball, isBallCam, stepSeconds }: PlacementFrame,
): Placement {
    const isCarPlaced =
        watch.car?.entity !== car.entity ||
        watch.car.teleports !== car.teleports;
    watch.car = { entity: car.entity, teleports: car.teleports };
    const isBallPlaced = takeBallPlacement(watch, ball, stepSeconds);
    if (isCarPlaced) return Placement.Car;
    return isBallCam && isBallPlaced ? Placement.Ball : Placement.None;
}
