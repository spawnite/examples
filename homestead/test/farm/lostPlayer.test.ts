// @vitest-environment node
import { expect, it } from "vitest";
import {
    GoalHint,
    startLost,
    stepLost,
    type LostSample,
} from "../../src/farm/lostPlayer";

const tick = 0.1;
/** Metres a second the player runs. */
const run = 4;

/** A stretch of a walk: its seconds, and the metres a second the way to
 *  the goal shortens by. */
interface Leg extends Partial<Pick<LostSample, "isBusy">> {
    seconds: number;
    closing: number;
    /** Metres a second the goal itself walks off, or nearer below 0. */
    goalLeaving?: number;
}

/** The hint after each of `legs`, from 40 metres off. */
function readHints(legs: readonly Leg[]) {
    let metresLeft = 40;
    let lost = startLost();
    return legs.map(({ seconds, closing, goalLeaving = 0, isBusy = false }) => {
        for (let spent = 0; spent < seconds - tick / 2; spent += tick) {
            const goalShift = goalLeaving * tick;
            metresLeft += goalShift - closing * tick;
            lost = stepLost(lost, {
                metresLeft,
                goalShift,
                isBusy,
                deltaSeconds: tick,
            });
        }
        return lost.hint;
    });
}

const { None, Wind, Light } = GoalHint;
const still = (seconds: number): Leg => ({ seconds, closing: 0 });
const back = (seconds: number): Leg => ({ seconds, closing: -run });
const on = (seconds: number): Leg => ({ seconds, closing: run });

it.each<{ name: string; legs: readonly Leg[]; hints: readonly GoalHint[] }>([
    { name: "a player on the way", legs: [on(8)], hints: [None] },
    {
        name: "a slow walk on the way",
        legs: [{ seconds: 20, closing: 1 }],
        hints: [None],
    },
    {
        name: "a short stop",
        legs: [on(1), still(3.5), on(1)],
        hints: [None, None, None],
    },
    {
        name: "a player who stands",
        legs: [still(3.8), still(0.4)],
        hints: [None, Wind],
    },
    {
        name: "a player who stands as the villager they look for comes nearer",
        legs: [{ ...still(3.8), goalLeaving: -2 }, still(0.4)],
        hints: [None, Wind],
    },
    {
        name: "a player who follows a villager at the villager's own pace",
        legs: [{ ...on(20), goalLeaving: run }],
        hints: [None],
    },
    {
        name: "the wrong way",
        legs: [back(3.8), back(0.4)],
        hints: [None, Wind],
    },
    {
        name: "standing and the wrong way as one count",
        legs: [still(2), back(2.2)],
        hints: [None, Wind],
    },
    {
        name: "the light in the wind's place at 30 s",
        legs: [still(29.8), still(0.4)],
        hints: [Wind, Light],
    },
    {
        name: "a short sidestep, which keeps the hint",
        legs: [still(5), on(0.2), back(0.2)],
        hints: [Wind, Wind, Wind],
    },
    {
        name: "the right way, which ends the hint",
        legs: [still(5), on(0.5)],
        hints: [Wind, None],
    },
    {
        name: "the right way from far past the stop",
        legs: [back(6), on(0.5)],
        hints: [Wind, None],
    },
    {
        name: "a count that starts over",
        legs: [still(31), on(0.5), still(3.8), still(0.4)],
        hints: [Light, None, None, Wind],
    },
    {
        name: "a busy player",
        legs: [{ ...still(60), isBusy: true }, still(3.8), still(0.4)],
        hints: [None, None, Wind],
    },
    {
        name: "a hint as the player turns busy",
        legs: [still(5), { ...still(0.1), isBusy: true }],
        hints: [Wind, None],
    },
])("hints at $name", ({ legs, hints }) => {
    expect(readHints(legs)).toEqual(hints);
});
