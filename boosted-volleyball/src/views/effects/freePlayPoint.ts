import {
    CommandStatus,
    FlightTrait,
    readCommandResults,
    readFlight,
    readTrait,
    type Entity,
    type EventRecord,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { findBall } from "../../ball/ball";
import {
    findPracticeActivity,
    PracticeActivity,
    readPracticeActivity,
    RepOutcome,
    RepReason,
    type PracticeRepResolvedEvent,
} from "../../practice/activity";
import { drills, DrillTrait, type DrillKind } from "../../practice/drills";
import { isUnderLobbyMenu } from "../../lobby/lobbyRecord";
import { isMatchActive } from "../../rules/matchState";
import { findSideAt, readOtherSide, type Side } from "../../rules/sides";
import { readDrawnBallSeconds } from "./pointBall";

/** The result the page uses to identify an open practice landing. */
export type PracticeRep = Pick<
    EventRecord<typeof PracticeRepResolvedEvent>,
    "drillId" | "outcome" | "isTerminal" | "reason"
>;

export function isPracticePoint(rep: PracticeRep) {
    return (
        rep.drillId !== null &&
        rep.isTerminal &&
        rep.reason === RepReason.Landed &&
        (rep.outcome === RepOutcome.Clear || rep.outcome === RepOutcome.Miss)
    );
}

/** The lobby menu can keep the last drill on the court. */
export function findOpenDrill(world: World) {
    if (
        readPracticeActivity(world).activity !== PracticeActivity.Open ||
        isUnderLobbyMenu(world) ||
        isMatchActive(world)
    )
        return;
    return findPracticeActivity(world)?.get(DrillTrait);
}

export interface PracticeBurst {
    drill: DrillKind;
    repEpoch: number;
    resetAtSeconds: number;
}

/** A feed can advance the shot without interrupting the fan. Only a
 *  player's reset or drill pick stamps resetAtSeconds. The shot arrows
 *  instead send a command for the rep the player wants to skip. */
export function isPracticeBurstActive(world: World, burst: PracticeBurst) {
    const current = findOpenDrill(world);
    if (
        !current ||
        current.drill !== burst.drill ||
        current.resetAtSeconds !== burst.resetAtSeconds
    )
        return false;
    if (current.repEpoch === burst.repEpoch) return true;
    return !readCommandResults(world, drills.commands.stepShot).some(
        (result) =>
            result.status === CommandStatus.Accepted &&
            result.payload.expectedEpoch >= burst.repEpoch,
    );
}

/** A lesson's ball down on the sand, and when its launch and its landing
 *  were, game seconds. */
export interface LessonLanding {
    ball: Entity;
    launchedAtSeconds: number;
    atSeconds: number;
}

function isLessonOpen(world: World) {
    return (
        readPracticeActivity(world).activity === PracticeActivity.Lesson &&
        !isUnderLobbyMenu(world)
    );
}

/** The lesson's ball once the page draws it dead on the sand, or null
 *  while the step holds it or it flies. The page reads the landing from
 *  the flight itself, since the room's results name only the landings that
 *  end a step. The drawn ball decides, not the page's clock: beside Kai's
 *  car it trails that clock and would burst in the air. */
export function findLessonLanding(world: World): LessonLanding | null {
    if (!isLessonOpen(world)) return null;
    const ball = findBall(world);
    const launchedAtSeconds = ball && readTrait(ball, FlightTrait)?.atSeconds;
    if (!ball || launchedAtSeconds === undefined) return null;
    const flight = readFlight(world, ball, {
        atSeconds: readDrawnBallSeconds(world, ball),
    });
    if (!flight || flight.isHeld || flight.landedAtSeconds === null)
        return null;
    return { ball, launchedAtSeconds, atSeconds: flight.landedAtSeconds };
}

/** Whether `landing` is one `burst` did not play for: another ball's, or
 *  of a launch made since. A correction writes the same launch again, its
 *  count and its landing a little apart, and bursts nothing more. */
export function isNewLanding(
    landing: LessonLanding,
    burst: LessonLanding | null,
) {
    return (
        landing.ball !== burst?.ball ||
        landing.launchedAtSeconds > burst.atSeconds
    );
}

/** Seconds a room's correction may move a landing by and leave its burst. */
const landingSlack = 0.1;

/** Whether `burst` still stands: the lesson is open, and the ball came
 *  down by the moment the page draws. A page sees a landing before the
 *  room's word for it, so a correction can put the ball back in the air.
 *  The next hold or feed never cuts the burst short. */
export function isLessonBurstActive(world: World, burst: LessonLanding) {
    if (!isLessonOpen(world) || findBall(world) !== burst.ball) return false;
    const launchedAt = readTrait(burst.ball, FlightTrait)?.atSeconds;
    if (launchedAt === undefined) return false;
    if (launchedAt > burst.atSeconds) return true;
    const flight = readFlight(world, burst.ball, {
        atSeconds: Math.max(
            burst.atSeconds + landingSlack,
            readDrawnBallSeconds(world, burst.ball),
        ),
    });
    return !!flight && (flight.isHeld || flight.landedAtSeconds !== null);
}

/** The side a point that came down at `x` scores for, across the net from
 *  the half it landed in. */
export function readScoringSide(x: number): Side {
    return readOtherSide(findSideAt(x));
}

/** Seconds after a landing the room's result for it may come. A result
 *  later than that is a second one for a ball still lying, judged again as
 *  the player comes back from the lobby's menu. */
const resultWithin = 0.25;

/** The landing position, or null for a new hold, a ball still in flight
 *  or a landing older than the result window. */
export function findPracticeLanding(
    world: World,
    judgedAtSeconds: number,
): Vector3 | null {
    const ball = findBall(world);
    if (!ball) return null;
    //  readFlight resolves the rounded event time to its exact tick. A
    //  direct comparison can put that tick's landing after its own result.
    const flight = readFlight(world, ball, { atSeconds: judgedAtSeconds });
    if (
        !flight ||
        flight.isHeld ||
        flight.landedAtSeconds === null ||
        flight.landedAtSeconds < judgedAtSeconds - resultWithin
    )
        return null;
    return new Vector3().copy(flight.position);
}
