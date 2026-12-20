// @vitest-environment node
import { lateEdgeSeconds } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import { FlipMode } from "../../src/car/flipAssist";
import {
    holdMoves,
    restingControls,
    type CarControls,
} from "../../src/car/inputs";
import { isCountJustOver } from "../../src/car/latePress";
import {
    isHeldForCount,
    MatchPhase,
    readCountdownSeconds,
} from "../../src/rules/match";

//  The count's hold as the room and the driver's page both read it: every
//  move of the car at rest from the count's start until GO!, and the
//  player's input as pressed from GO! on. The decision reads the match's
//  record and the step's clock alone, so a page that joins mid-count
//  holds its car as the room does, from its first read.

const tuning = { countdownSeconds: 1 };
const first = { orange: 0, blue: 0 };
const later = { orange: 2, blue: 1 };
const firstGo = readCountdownSeconds(first, tuning);
const laterGo = readCountdownSeconds(later, tuning);

/** Each move pressed, beside the player's two modes set away from rest. */
const pressed: CarControls = {
    throttle: 1,
    pitch: -1,
    stickPitch: 0.5,
    steer: -1,
    stickSteer: 0.75,
    boost: true,
    jump: true,
    wasBoostPressed: true,
    wasJumpPressed: true,
    lift: true,
    slide: true,
    airRoll: true,
    aerialSafety: true,
    flipMode: FlipMode.Assisted,
};

/** The car's moves: drive, turn, boost, jump and flip, their presses, the
 *  lift, the slide and the air roll. */
const moves = [
    "throttle",
    "pitch",
    "stickPitch",
    "steer",
    "stickSteer",
    "boost",
    "jump",
    "wasBoostPressed",
    "wasJumpPressed",
    "lift",
    "slide",
    "airRoll",
] as const;

/** The car's controls on a court whose match stands at `phase` and
 *  `score`, `since` seconds into the phase, with `pressed` held. */
function readControls(
    phase: MatchPhase,
    score: { orange: number; blue: number },
    since: number,
    isWaitingForPages = false,
): CarControls {
    const controls = { ...pressed };
    return isHeldForCount({ phase, ...score, isWaitingForPages }, since, tuning)
        ? holdMoves(controls)
        : controls;
}

describe("the count's hold", () => {
    it.each([
        ["the first count's start", MatchPhase.Countdown, first, 0, true],
        [
            "the first count's last beat",
            MatchPhase.Countdown,
            first,
            firstGo - 0.01,
            true,
        ],
        ["the first GO!", MatchPhase.Countdown, first, firstGo, false],
        ["the first serve's play", MatchPhase.Playing, first, 0, false],
        ["a later count's start", MatchPhase.Countdown, later, 0, true],
        [
            "a later count's last beat",
            MatchPhase.Countdown,
            later,
            laterGo - 0.01,
            true,
        ],
        ["a later GO!", MatchPhase.Countdown, later, laterGo, false],
        ["a later serve's play", MatchPhase.Playing, later, 0, false],
        //  A joiner's page reads the record for the first time mid-count.
        [
            "a joiner's first read mid first count",
            MatchPhase.Countdown,
            first,
            firstGo / 2,
            true,
        ],
        [
            "a joiner's first read mid later count",
            MatchPhase.Countdown,
            later,
            laterGo / 2,
            true,
        ],
        ["a point's flash", MatchPhase.Point, later, 0, false],
        ["the match's end", MatchPhase.Over, later, 0, false],
        ["free practice", MatchPhase.Off, first, 0, false],
    ])("reads each move at %s", (_, phase, score, since, isHeld) => {
        const controls = readControls(phase, score, since);
        for (const move of moves)
            expect(controls[move], move).toBe(
                isHeld ? restingControls[move] : pressed[move],
            );
        //  The player's modes are settings, not moves: the hold keeps them.
        expect(controls.aerialSafety).toBe(true);
        expect(controls.flipMode).toBe(FlipMode.Assisted);
    });

    it("holds each move for as long as the first count waits for the pages", () => {
        const controls = readControls(
            MatchPhase.Countdown,
            first,
            firstGo + 20,
            true,
        );
        for (const move of moves)
            expect(controls[move], move).toBe(restingControls[move]);
    });
});

//  A press the count held can reach the room up to `lateEdgeSeconds` after
//  GO!, so the car leaves the presses alone over that span, and from its
//  next tick reads them again.
describe("the span after GO! a held press can still land in", () => {
    /** The last tick after GO!, at 60 a second, that a press on the
     *  count's last tick lands on: the room runs a press up to
     *  `lateEdgeSeconds` late, rounded to the nearest tick. */
    const lastLanding = Math.round(lateEdgeSeconds * 60) - 1;
    it.each([
        ["mid count, held", MatchPhase.Countdown, first, firstGo / 2, false],
        ["the first GO!", MatchPhase.Countdown, first, firstGo, true],
        ["play's first tick", MatchPhase.Playing, first, 0, true],
        [
            "the last tick a held press lands on",
            MatchPhase.Playing,
            first,
            lastLanding / 60,
            true,
        ],
        [
            "the tick after",
            MatchPhase.Playing,
            first,
            (lastLanding + 1) / 60,
            false,
        ],
        ["a later GO!", MatchPhase.Countdown, later, laterGo, true],
        ["a point's flash", MatchPhase.Point, later, 0, false],
        ["free practice", MatchPhase.Off, first, 0, false],
    ])("reads %s", (_, phase, score, since, isJustOver) => {
        expect(
            isCountJustOver(
                { phase, ...score, isWaitingForPages: false },
                since,
                tuning,
            ),
        ).toBe(isJustOver);
    });

    it("reads no span while the first count waits for the pages", () => {
        expect(
            isCountJustOver(
                {
                    phase: MatchPhase.Countdown,
                    ...first,
                    isWaitingForPages: true,
                },
                firstGo + 20,
                tuning,
            ),
        ).toBe(false);
    });
});
