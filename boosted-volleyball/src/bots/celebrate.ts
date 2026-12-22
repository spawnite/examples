import {
    readGameSeconds,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { restingControls, type CarControls } from "../car/inputs";
import { EndBeat, readCloseUpSeconds, readEndBeat } from "../rules/celebration";
import { readMatch } from "../rules/match";
import { SideTrait } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";

//  A winning car's celebration, as Rocket League's winners move in their
//  line-up: on the spot, by itself, a person's car as a bot's. The drive
//  steps it through the car's own keys, so every page sees the same car
//  and its effects and sounds play as they do in play. Each move lands the
//  car back near its mark, which the end's camera frames.

/** What a winning car does on one beat. */
export enum CelebrationMove {
    Jump = "jump",
    /** Two jumps with no direction, so no flip carries the car away. */
    DoubleJump = "double-jump",
    /** The lift's jet straight up for a moment. */
    Lift = "lift",
}

const moves = [
    CelebrationMove.Jump,
    CelebrationMove.DoubleJump,
    CelebrationMove.Lift,
] as const;

/** Start the two seats 0.2 s apart. */
export const celebration = {
    startSeconds: 0.1,
    minimumBeatSeconds: 1.4,
    seatDelaySeconds: 0.2,
    // Time from the first press until the car lands at default gravity.
    landingSeconds: {
        [CelebrationMove.Jump]: 1.15,
        [CelebrationMove.DoubleJump]: 2.5,
        [CelebrationMove.Lift]: 2.1,
    },
} as const;

/** The move a winning car in `seat` makes `since` seconds after the
 *  line-up placed the cars, and its seconds into it, or null before the
 *  first or when no move has time to land in `moveSeconds`, after which
 *  the camera moves in on cars at rest. */
export function readCelebrationMove(
    since: number,
    seat: number,
    moveSeconds: number,
) {
    const {
        startSeconds,
        seatDelaySeconds,
        minimumBeatSeconds,
        landingSeconds,
    } = celebration;
    let start = startSeconds + seat * seatDelaySeconds;
    // Judge a move by its start so a key never cuts off mid-jump.
    while (start <= since) {
        for (const move of moves) {
            const remaining = moveSeconds - start;
            if (remaining < landingSeconds[CelebrationMove.Jump]) return null;
            const seconds = since - start;
            const duration = Math.max(minimumBeatSeconds, landingSeconds[move]);
            if (seconds < duration)
                return {
                    move:
                        remaining >= landingSeconds[move]
                            ? move
                            : CelebrationMove.Jump,
                    seconds,
                };
            start += duration;
        }
    }
    return null;
}

/** Whether a line-up with `moveSeconds` for its moves fits a double jump,
 *  whose rise the wide shot then leaves room for. */
export function hasDoubleJump(moveSeconds: number) {
    const { startSeconds, minimumBeatSeconds, landingSeconds } = celebration;
    return (
        startSeconds +
            minimumBeatSeconds +
            landingSeconds[CelebrationMove.DoubleJump] <=
        moveSeconds
    );
}

/** Writes into `controls` the keys of `move`, `seconds` into it, over
 *  resting keys: no throttle and no steer, so it drives nowhere. */
export function writeCelebrationControls(
    controls: CarControls,
    { move, seconds }: { move: CelebrationMove; seconds: number },
) {
    Object.assign(controls, restingControls);
    switch (move) {
        case CelebrationMove.Jump:
            controls.jump = seconds < 0.04;
            return;
        case CelebrationMove.DoubleJump:
            controls.jump = seconds < 0.15 || (seconds >= 0.3 && seconds < 0.4);
            return;
        case CelebrationMove.Lift:
            controls.lift = seconds < 0.5;
            return;
    }
}

/** The keys of `car` while its side has won the match: resting keys
 *  through the verdict, its move, as `readCelebrationMove` reads it, once
 *  the line-up has placed the cars, and resting keys through the
 *  scoreboard after it. Null where the match is not over or `car`'s side
 *  lost, so its driver's keys stand, which the room holds for a loser. */
export function readWinnerControls(
    controls: CarControls,
    world: World,
    car: Entity,
    tuning: Pick<Tuning, "celebrationSeconds" | "resultSeconds">,
) {
    const record = readMatch(world);
    const seat = car.get(SideTrait);
    if (!record || !seat || seat.side !== record.winner) return null;
    const now = readGameSeconds(world);
    const lineUpAt = record.lineUpAtSeconds;
    const { beat } = readEndBeat(
        record,
        now - record.phaseAtSeconds,
        tuning,
        lineUpAt !== null,
    );
    if (beat === EndBeat.None) return null;
    const move =
        beat === EndBeat.Celebration && lineUpAt !== null
            ? readCelebrationMove(
                  now - lineUpAt,
                  seat.seat,
                  record.phaseAtSeconds + readCloseUpSeconds(tuning) - lineUpAt,
              )
            : null;
    if (move) writeCelebrationControls(controls, move);
    else Object.assign(controls, restingControls);
    return controls;
}
