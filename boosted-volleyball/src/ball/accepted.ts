import {
    defineTrait,
    Reach,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";

//  The room's record of the hits it accepted, for a short while: a `hit`
//  command that arrives after the room's own test already made the same
//  car's hit from the same launch is answered with that launch rather than
//  refused. On the ball, for the room alone.

/** The hits the room accepted lately, oldest first, one per index across
 *  the three lists: the car, the ball's launch count at the launch it met,
 *  and the game seconds of the launch it made. */
export const AcceptedHitsTrait = defineTrait(
    "courtAcceptedHits",
    () => ({
        cars: [] as Entity[],
        fromLaunches: [] as number[],
        launches: [] as number[],
    }),
    { reach: Reach.Authority, entities: ["cars"] },
);

/** One accepted hit: the launch it met, its car and the launch it made. */
export interface AcceptedHit {
    car: Entity;
    /** The ball's launch count at the launch the hit met, its source. */
    fromLaunch: number;
    /** The game seconds of the launch the hit made. */
    launchSeconds: number;
}

/** Records `hit` on `ball`, and drops each hit made more than
 *  `keepSeconds` before it. */
export function rememberHit(
    step: AuthoritativeStep,
    ball: Entity,
    hit: AcceptedHit,
    keepSeconds: number,
) {
    const kept = readAcceptedHits(ball).filter(
        (old) => old.launchSeconds >= hit.launchSeconds - keepSeconds,
    );
    kept.push(hit);
    setTrait(step, ball, AcceptedHitsTrait, {
        cars: kept.map((old) => old.car),
        fromLaunches: kept.map((old) => old.fromLaunch),
        launches: kept.map((old) => old.launchSeconds),
    });
}

/** The accepted hits `ball` still keeps, oldest first. */
export function readAcceptedHits(ball: Entity): AcceptedHit[] {
    const held = ball.get(AcceptedHitsTrait);
    if (!held) return [];
    return held.cars.map((car, index) => ({
        car,
        fromLaunch: held.fromLaunches[index] ?? 0,
        launchSeconds: held.launches[index] ?? 0,
    }));
}

/** Clears `ball`'s accepted hits, on a reset. */
export function forgetHits(step: AuthoritativeStep, ball: Entity) {
    setTrait(step, ball, AcceptedHitsTrait, {
        cars: [],
        fromLaunches: [],
        launches: [],
    });
}

/** Where along the court the touch that made the ball's latest launch
 *  was: the referee counts a touch by the side it was on, which a start
 *  moved off the touch would not keep. On the ball, for the room alone. */
export const TouchPlaceTrait = defineTrait(
    "courtTouchPlace",
    { launch: -1, x: 0 },
    { reach: Reach.Authority },
);

/** Records the touch of `ball`'s launch `launch` at `x` along the court. */
export function rememberTouchPlace(
    step: AuthoritativeStep,
    ball: Entity,
    place: { launch: number; x: number },
) {
    setTrait(step, ball, TouchPlaceTrait, place);
}

/** Retires the touch stamp when a new practice rep takes the ball. */
export function forgetTouchPlace(step: AuthoritativeStep, ball: Entity) {
    setTrait(step, ball, TouchPlaceTrait, { launch: -1, x: 0 });
}

/** Where along the court the touch of `ball`'s launch `launch` was, or
 *  null for a launch no touch made. */
export function readTouchPlace(ball: Entity, launch: number): number | null {
    const place = ball.get(TouchPlaceTrait);
    return place && place.launch === launch ? place.x : null;
}
