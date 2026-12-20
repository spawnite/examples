// @vitest-environment node
import { expect, it } from "vitest";
import {
    isKeyFaded,
    isPieceCountShown,
    keyStripPlacements,
    type KeyHint,
    type KeyHintFacts,
} from "../../src/home/hammerHints";
import { GuideStep } from "../../src/home/buildGuide";

//  The hammer's hints step back once learnt: each key once seen past the
//  first few placements, and the home's count until it nears its cap.

const learnt: KeyHintFacts = {
    placements: keyStripPlacements,
    step: null,
    seenKeys: ["place", "to-take-down", "wheel"],
    isBarred: false,
};

it.for<{ case: string; hint: KeyHint; facts: KeyHintFacts; isFaded: boolean }>([
    {
        case: "a seen key after the first placements",
        hint: "place",
        facts: learnt,
        isFaded: true,
    },
    {
        case: "a seen key before them",
        hint: "place",
        facts: { ...learnt, placements: keyStripPlacements - 1 },
        isFaded: false,
    },
    {
        case: "a key first met later, such as R on a stair",
        hint: "turn-in-hand",
        facts: learnt,
        isFaded: false,
    },
    {
        case: "the way back from take-down, first met",
        hint: "to-build",
        facts: learnt,
        isFaded: false,
    },
    {
        case: "a seen key the guide points at",
        hint: "wheel",
        facts: { ...learnt, step: GuideStep.Wheel },
        isFaded: false,
    },
    {
        case: "a seen key barred here",
        hint: "place",
        facts: { ...learnt, isBarred: true },
        isFaded: false,
    },
    {
        case: "take-down's click, though the key into it shares its words",
        hint: "remove",
        facts: learnt,
        isFaded: false,
    },
])("fades $case: $isFaded", ({ hint, facts, isFaded }) => {
    expect(isKeyFaded(hint, facts)).toBe(isFaded);
});

it.for([
    { placed: 9, isWheelOpen: false, isShown: false },
    { placed: 9, isWheelOpen: true, isShown: true },
    { placed: 140, isWheelOpen: false, isShown: true },
])(
    "shows the count at $placed of 150 with the wheel open $isWheelOpen: $isShown",
    ({ placed, isWheelOpen, isShown }) => {
        expect(isPieceCountShown({ placed, most: 150 }, isWheelOpen)).toBe(
            isShown,
        );
    },
);
