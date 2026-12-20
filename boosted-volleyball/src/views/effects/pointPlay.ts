import { readGameSeconds, type World } from "@spawnite/engine/core";
import { cueBallHide } from "./pointBall";
import {
    pointEffects,
    readBallHideAfterSeconds,
    type PlayedPoint,
    type PointEffectName,
} from "./pointEffectDefinitions";

//  What the point's host hands each effect's view: the last point it
//  played, which every view reads each frame, and the cue a view gives as
//  its effect covers the ball.

/** The last point the host played, which each view reads every frame:
 *  `serial` counts plays and stops, so a view starts or ends one as it
 *  changes. */
export interface PointPlay {
    serial: number;
    name: PointEffectName;
    point: PlayedPoint;
    hide: PointHideCue;
    /** Whether the host ended the point's effect before its time, so no
     *  view draws it. */
    isStopped: boolean;
}

/** When a playing effect takes the ball: the point's game seconds, the
 *  hide's key, and whether its view has taken the ball yet. */
export interface PointHideCue {
    atSeconds: number;
    isTaken: boolean;
}

export interface PointEffectViewProps {
    play: Readonly<PointPlay>;
    /** The open pose in a product inspection, in effect seconds. */
    idleAge?: number;
}

/** Takes the ball on the first frame `play`'s effect, drawn `age` seconds
 *  in, reaches its definition's hide: each effect's view calls it as it
 *  draws, so the ball goes on the frame the effect covers it. Whether this
 *  frame took it, so the view draws its cover on it. */
export function takeBallOnCue(
    world: World,
    play: Readonly<PointPlay>,
    age: number,
) {
    const { hide } = play;
    if (hide.isTaken) return false;
    const afterSeconds = readBallHideAfterSeconds(
        { age, atSeconds: hide.atSeconds, nowSeconds: readGameSeconds(world) },
        pointEffects[play.name],
    );
    if (afterSeconds === null) return false;
    hide.isTaken = true;
    cueBallHide(world, hide.atSeconds, afterSeconds);
    return true;
}

/** Whether `play` is `name`'s effect and the host has not stopped it. */
export function isPointPlaying(
    play: Readonly<PointPlay>,
    name: PointEffectName,
) {
    return play.name === name && !play.isStopped;
}

/** Ends `play`'s effect on every view's next frame, and its cue to take
 *  the ball: a point whose moment has passed, such as free play's once the
 *  player leaves it. */
export function stopPointPlay(play: PointPlay) {
    if (play.isStopped) return;
    play.isStopped = true;
    play.hide.isTaken = true;
    play.serial += 1;
}

/** A view's clock for its own effect: seconds its frames have counted, and
 *  when its effect last started on them. */
export interface EffectClock {
    serial: number;
    elapsed: number;
    startedAt: number;
}

/** A clock that has played nothing, from `play`'s serial as the view
 *  mounts, so a view mounted after a play never plays it late. */
export function createEffectClock(play: Readonly<PointPlay>): EffectClock {
    return { serial: play.serial, elapsed: 0, startedAt: -Infinity };
}

/** Counts a frame of `delta` seconds on `clock`, and on the frame the host
 *  plays a new point, starts `name`'s effect where it is that point's, or
 *  ends it where another effect took the point or the host stopped it.
 *  Whether `name`'s effect started on this frame. */
export function tickEffectClock(
    clock: EffectClock,
    { play, name, delta }: EffectTick,
) {
    clock.elapsed += delta;
    if (play.serial === clock.serial) return false;
    clock.serial = play.serial;
    const isStarted = isPointPlaying(play, name);
    clock.startedAt = isStarted ? clock.elapsed : -Infinity;
    return isStarted;
}

/** A frame as an effect's clock counts it. */
export interface EffectTick {
    play: Readonly<PointPlay>;
    name: PointEffectName;
    delta: number;
}
