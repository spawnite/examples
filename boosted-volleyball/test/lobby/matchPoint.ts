import { setTrait } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the game tests its network rules in a room
import type { TestRoom } from "@spawnite/room/testing";
import {
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readMatch,
} from "../../src/rules/match";
import { readEndSeconds } from "../../src/rules/celebration";
import { tuningDefaults } from "../../src/tuning/defaults";
import {
    findTuningEntity,
    readTuning,
    TuningTrait,
} from "../../src/tuning/tuning";

export const shortEnd = { celebrationSeconds: 1, resultSeconds: 3 };
// Allow the final point pause, both result screens and a second for the move.
export const shortReturnSeconds =
    tuningDefaults.betweenPointsSeconds + readEndSeconds(shortEnd) + 1;

/** The next point wins at the cap of nine, whichever side scores. */
export async function setMatchPoint(room: TestRoom) {
    await room.runAuthoritativeSystem((step) => {
        const match = findMatchEntity(step.world);
        if (!match) throw new Error("No match.");
        const tuning = findTuningEntity(step.world);
        if (!tuning) throw new Error("No tuning.");
        setTrait(step, tuning, TuningTrait, { pointsToWin: 7, pointsCap: 9 });
        setTrait(step, match, MatchTrait, { orange: 8, blue: 8 });
    });
}

/** Whether the room's ball is in play. */
function isRallying(room: TestRoom) {
    const ball = findBall(room.world);
    return ball?.get(RallyTrait)?.phase === RallyPhase.Rally;
}

/** Give a lobby test a real winning point without waiting for the bots
 *  to miss. The referee still decides who wins and records the result. A
 *  point already in play becomes the winning one. */
export async function playShortMatchPoint(room: TestRoom) {
    await room.playUntil(() => {
        const match = readMatch(room.world);
        return (
            isRallying(room) ||
            (match?.phase === MatchPhase.Countdown && !match.isWaitingForPages)
        );
    });
    await setMatchPoint(room);
    await room.runAuthoritativeSystem((step) => {
        const tuning = findTuningEntity(step.world);
        if (!tuning) throw new Error("No tuning.");
        setTrait(step, tuning, TuningTrait, shortEnd);
    });
    if (!isRallying(room)) await advancePhase(room, MatchPhase.Countdown);
    await advancePhase(room, MatchPhase.Playing);
}

// Skip idle clock time. The room still serves, awards the point and sets up the next serve.
export async function advancePhase(room: TestRoom, phase: MatchPhase) {
    const match = findMatchEntity(room.world);
    const ball = findBall(room.world);
    if (!match || !ball) throw new Error("Missing match or ball");
    if (phase === MatchPhase.Playing) {
        await room.runAuthoritativeSystem((step) =>
            launchBall(step, {
                position: {
                    x: 8,
                    y: readTuning(step.world).ballRadius + 0.05,
                    z: 2,
                },
                velocity: { x: 0, y: -8, z: 0 },
            }),
        );
        await room.playUntil(
            () => readMatch(room.world)?.phase === MatchPhase.Point,
        );
        return;
    }
    await room.runAuthoritativeSystem((step) =>
        setTrait(step, match, MatchTrait, { phaseAtSeconds: -10 }),
    );
    if (phase === MatchPhase.Point) {
        await room.playUntil(
            () => readMatch(room.world)?.phase === MatchPhase.Countdown,
        );
        return;
    }
    await room.playUntil(
        () => ball.get(RallyTrait)?.phase === RallyPhase.Serving,
    );
    await room.runAuthoritativeSystem((step) =>
        setTrait(step, ball, RallyTrait, { phaseAtSeconds: -10 }),
    );
    await room.playUntil(
        () => ball.get(RallyTrait)?.phase === RallyPhase.Rally,
    );
}
