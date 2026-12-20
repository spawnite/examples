import {
    FlightTrait,
    readEvents,
    readTrait,
    type AuthoritativeStep,
    type Entity,
    type EventRecord,
} from "@spawnite/engine/core";
import { BallHitEvent } from "./hits";

//  The one reader of a ball's hits on the room. A hit names the launch it
//  made, and a feed, a hold, a respawn or a hop on the same tick launches
//  the ball again, so the flight now in the air is the one whose launch
//  count the ball holds. The events themselves stay for every reader that
//  keeps them: the pages, and a verdict on the outgoing flight.

type BallHit = EventRecord<typeof BallHitEvent>;

/** Each call's answer, which the next call reuses. */
const hits: BallHit[] = [];

/** The steps a player hook runs with, which hold no event window. */
const hookSteps = new WeakSet<AuthoritativeStep>();

/** Runs `run` in a player hook's `step`, in which a reader of the tick's
 *  hits reads none: the hook runs between two ticks, and the tick before it
 *  read every hit there is. */
export function runInPlayerHook<Result>(
    step: AuthoritativeStep,
    run: () => Result,
): Result {
    hookSteps.add(step);
    return run();
}

/** Whether `step` is a player hook's, which reads no events. */
export function isPlayerHookStep(step: AuthoritativeStep) {
    return hookSteps.has(step);
}

/** This tick's accepted hits on `ball` that made its live launch, oldest
 *  first: the evidence of the flight now in the air. A hit whose car went
 *  since keeps its place, with no car. The list lasts until the next
 *  call. */
export function readLiveHits(
    step: AuthoritativeStep,
    ball: Entity,
): readonly BallHit[] {
    hits.length = 0;
    if (hookSteps.has(step)) return hits;
    const launches = readTrait(ball, FlightTrait)?.launches;
    for (const { record } of readEvents(step, BallHitEvent, { entity: ball }))
        if (record.launch === launches) hits.push(record);
    return hits;
}

/** This tick's accepted hits on `ball`, whatever launched it since, oldest
 *  first: the evidence of a rep that a later launch on the same tick does
 *  not end, such as a lesson's serve before the dead ball's hop. The list
 *  lasts until the next call. */
export function readTickHits(
    step: AuthoritativeStep,
    ball: Entity,
): readonly BallHit[] {
    hits.length = 0;
    if (hookSteps.has(step)) return hits;
    for (const { record } of readEvents(step, BallHitEvent, { entity: ball }))
        hits.push(record);
    return hits;
}
