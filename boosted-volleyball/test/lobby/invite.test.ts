// @vitest-environment node
import { expect, it } from "vitest";
import { WorldRequestOutcome, type WorldRequestResult } from "@spawnite/engine";
import { readAppAnswer, readInviteAnswer } from "../../src/lobby/invite";
import { menuWords } from "../../src/lobby/menuContent";

//  What the lobby says for the app's answer to its Invite: nothing where
//  the sheet opened, the presses that open it where the app did not count
//  the press, and the app's own sentence otherwise.

const answers: [WorldRequestResult, string | null][] = [
    [{ outcome: WorldRequestOutcome.Done, refusal: null, message: null }, null],
    [
        {
            outcome: WorldRequestOutcome.Refused,
            refusal: "no-press",
            message: "The invite sheet opens only in the player's press.",
        },
        menuWords.inviteByPress,
    ],
    [
        {
            outcome: WorldRequestOutcome.Refused,
            refusal: "unavailable",
            message: "The invite sheet needs a player seated in a room.",
        },
        "The invite sheet needs a player seated in a room.",
    ],
    [
        {
            outcome: WorldRequestOutcome.Refused,
            refusal: "unavailable",
            message: null,
        },
        menuWords.inviteFailed,
    ],
];

it.each(answers)("answers %o with %s", (answer, sentence) => {
    expect(readInviteAnswer(answer)).toBe(sentence);
});

it("names the strip's Party button where the app did not count a press on it", () => {
    const noPress: WorldRequestResult = {
        outcome: WorldRequestOutcome.Refused,
        refusal: "no-press",
        message: "The invite sheet opens only in the player's press.",
    };
    expect(
        readAppAnswer(noPress, {
            byPress: menuWords.friendsByPress,
            failed: menuWords.friendsFailed,
        }),
    ).toBe("Click or tap Party to open invites.");
});

//  The app's answer to any verb a press asks: a cancel in the app's own
//  confirm says nothing, as the player chose it there, and a party still
//  loading shows the app's own sentence, where a second press is the
//  answer.
const words = { byPress: "By press.", failed: "Failed." };
const verbAnswers: [string, WorldRequestResult, string | null][] = [
    [
        "done",
        { outcome: WorldRequestOutcome.Done, refusal: null, message: null },
        null,
    ],
    [
        "cancelled",
        {
            outcome: WorldRequestOutcome.Cancelled,
            refusal: null,
            message: null,
        },
        null,
    ],
    [
        "no press",
        {
            outcome: WorldRequestOutcome.Refused,
            refusal: "no-press",
            message: "Only in a press.",
        },
        "By press.",
    ],
    [
        "a party still loading",
        {
            outcome: WorldRequestOutcome.Refused,
            refusal: "failed",
            message: "The party is still loading. Try again.",
        },
        "The party is still loading. Try again.",
    ],
    [
        "a refusal with no sentence",
        {
            outcome: WorldRequestOutcome.Refused,
            refusal: "busy",
            message: null,
        },
        "Failed.",
    ],
];

it.each(verbAnswers)("answers %s with its sentence", (_, answer, sentence) => {
    expect(readAppAnswer(answer, words)).toBe(sentence);
});
