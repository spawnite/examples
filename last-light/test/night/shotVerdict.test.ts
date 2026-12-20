// @vitest-environment node
import { expect, it } from "vitest";
import { describeMissRun, judgeShot, judgeShots } from "./shotVerdict";

//  The first session's verdict on a shot: each row one case the driver
//  meets in a fight.

const base = {
    isRefused: false,
    healthBefore: 100,
    healthNow: 100,
    ageSeconds: 0,
};

it.each([
    { name: "no answer yet", shot: {}, outcome: "pending" },
    {
        name: "a fall since the press",
        shot: { healthNow: 80 },
        outcome: "fell",
    },
    {
        name: "a creature gone since the press",
        shot: { healthNow: 0 },
        outcome: "fell",
    },
    {
        name: "a refusal, the health as it was",
        shot: { isRefused: true },
        outcome: "refused",
    },
    {
        name: "a refusal, while the health fell",
        shot: { isRefused: true, healthNow: 80 },
        outcome: "refused",
    },
    {
        name: "the health as it was, just short of the limit",
        shot: { ageSeconds: 2.9 },
        outcome: "pending",
    },
    {
        name: "time out with the health as it was",
        shot: { ageSeconds: 3 },
        outcome: "unanswered",
    },
    {
        name: "time out after a fall that came before the press",
        shot: { healthBefore: 80, healthNow: 80, ageSeconds: 3 },
        outcome: "unanswered",
    },
] as const)("calls $name $outcome", ({ shot, outcome }) => {
    expect(judgeShot({ ...base, ...shot }, 3)).toBe(outcome);
});

//  Two shots at one creature, both pressed at 100 and both unanswered,
//  then one fall to 80 that either could have made: each is called fell,
//  whichever is judged first, and neither is called a hit or unanswered.
it("gives two pending shots at one creature the same verdicts in both orders", () => {
    const first = { ...base, healthNow: 80, ageSeconds: 3.2 };
    const second = { ...base, healthNow: 80, ageSeconds: 1.1 };
    expect(judgeShots([first, second], 3)).toEqual(["fell", "fell"]);
    expect(judgeShots([second, first], 3)).toEqual(["fell", "fell"]);
});

//  A run of misses mixes refusals and time-outs, and its shots can
//  settle out of the order they were pressed, so the run's own words
//  claim neither, and the shot that settled it is named by number, with
//  its own distance at the press and its own outcome.
it.each([
    {
        name: "two time-outs then a refusal",
        shot: {
            id: 14,
            away: 4,
            outcome: "refused",
            ageSeconds: 0.4,
            health: 60,
        },
        inRow: 3,
        line: "3 misses in a row at a common as they settled; shot 14, pressed 4.0 m off, was refused by the room",
    },
    {
        name: "an early shot settling after two later refusals",
        shot: {
            id: 12,
            away: 8,
            outcome: "unanswered",
            ageSeconds: 3.2,
            health: 60,
        },
        inRow: 3,
        line: "3 misses in a row at a common as they settled; shot 12, pressed 8.0 m off, showed no fall and no refusal 3.2 s on, at health 60",
    },
    {
        name: "a first miss",
        shot: {
            id: 3,
            away: 2.5,
            outcome: "refused",
            ageSeconds: 0.2,
            health: 100,
        },
        line: "a miss at a common; shot 3, pressed 2.5 m off, was refused by the room",
        inRow: 1,
    },
] as const)("names the settling shot after $name", ({ shot, line, inRow }) => {
    expect(describeMissRun({ inRow, kind: "common", ...shot })).toBe(line);
});
