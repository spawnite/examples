// @vitest-environment node
import { expect, it } from "vitest";
import {
    ChainGoal,
    type ChainFacts,
    isLessonOverChain,
} from "../../src/farm/guide/lessonPriority";

//  The cases a played run met, each a lesson that took the plate and its
//  marker from a goal the player could act on there and then.
const cases: [string, ChainFacts, boolean][] = [
    [
        "the book's cue at the gather, whose wood stands to chop",
        { isYielding: false, goal: ChainGoal.Now },
        false,
    ],
    [
        "the book's cue at the mill's build, whose goods the farm gives now",
        { isYielding: true, goal: ChainGoal.Now },
        false,
    ],
    [
        "a new plot at the bakery's build, short of coins with wheat to sell",
        { isYielding: true, goal: ChainGoal.Now },
        false,
    ],
    [
        "a new plot at the board, a request's goods ready to gather",
        { isYielding: true, goal: ChainGoal.Now },
        false,
    ],
    [
        "the own house with 2 coins at a repair whose wood is on the farm",
        { isYielding: true, goal: ChainGoal.Now },
        false,
    ],
    [
        "a lesson at a build saving coins while every crop still grows",
        { isYielding: true, goal: ChainGoal.Resting },
        true,
    ],
    [
        "a lesson at the board while each request's goods still grow",
        { isYielding: true, goal: ChainGoal.Resting },
        true,
    ],
    [
        "a lesson at a goal a press away, whose marker rests and never yields",
        { isYielding: false, goal: ChainGoal.Resting },
        false,
    ],
    [
        "a lesson while the mill grinds the step's own batch",
        { isYielding: false, goal: ChainGoal.Waiting },
        true,
    ],
    [
        "a lesson while the first cart's run waits on its hour",
        { isYielding: true, goal: ChainGoal.Waiting },
        true,
    ],
    [
        "a lesson while the chain marks nothing at all",
        { isYielding: false, goal: ChainGoal.None },
        true,
    ],
];

it.each(cases)("%s", (_, facts, isLessonShown) => {
    expect(isLessonOverChain(facts)).toBe(isLessonShown);
});
