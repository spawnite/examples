import {
    openInvites,
    WorldRequestOutcome,
    type WorldRequestResult,
} from "@spawnite/engine";
import { useCallback } from "react";
import { menuWords } from "./menuContent";

/** The sentences a press on one of the app's verbs shows where it did
 *  nothing. */
export interface AppAnswerWords {
    /** Where the app did not count the press, such as a gamepad's while
     *  the app reads no pad: the presses that work, which the button that
     *  asked words for itself. */
    byPress: string;
    /** Where the app refused with no sentence of its own. */
    failed: string;
}

/** The invite sheet's words. */
const inviteAnswerWords: AppAnswerWords = {
    byPress: menuWords.inviteByPress,
    failed: menuWords.inviteFailed,
};

/** The sentence to show for the app's answer to a verb the player
 *  pressed, or null where it did what was asked or the player cancelled
 *  it in the app. A refusal shows the app's own sentence, such as a
 *  party still loading, where a second press is the answer. */
export function readAppAnswer(
    answer: WorldRequestResult,
    words: AppAnswerWords,
): string | null {
    if (answer.outcome !== WorldRequestOutcome.Refused) return null;
    if (answer.refusal === "no-press") return words.byPress;
    return answer.message ?? words.failed;
}

/** The sentence to show for the app's answer to `openInvites`, or null
 *  where the sheet opened. */
export function readInviteAnswer(answer: WorldRequestResult): string | null {
    return readAppAnswer(answer, inviteAnswerWords);
}

/** Opens the app's invite sheet for this lobby, with the invites the
 *  player received, the player's friends and the lobby's link, and
 *  answers the sentence to show where it could not, or null. Call it in
 *  the player's press, as the app opens the sheet only then. */
export function useInvite(): () => Promise<string | null> {
    return useCallback(async () => readInviteAnswer(await openInvites()), []);
}
