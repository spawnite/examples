// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { HomeMode } from "../../src/lobby/homeModes";
import { SearchState } from "../../src/lobby/search";
import {
    clearSearchIntent,
    IntentStep,
    noteRoomCancel,
    pressCancel,
    readIntentStep,
    takeNextMode,
    useSearchIntent,
} from "../../src/lobby/searchIntent";

//  What the page meant by the party's search, which the room's record
//  cannot say: a Cancel the leader pressed, and the Play the focus takes
//  once the search ends, kept across Home and the practice screens.

afterEach(clearSearchIntent);

describe("the search intent", () => {
    it("keeps the Play a pressed Cancel names, Play Casual, against the room's cancel that follows", () => {
        pressCancel();
        noteRoomCancel(HomeMode.Ranked);
        expect(useSearchIntent.getState()).toEqual(
            expect.objectContaining({
                isCancelPressed: true,
                nextMode: HomeMode.Casual,
            }),
        );
    });

    it("keeps the room's cancel's Play where no Cancel was pressed", () => {
        noteRoomCancel(HomeMode.Ranked);
        expect(useSearchIntent.getState().isCancelPressed).toBe(false);
        expect(takeNextMode()).toBe(HomeMode.Ranked);
    });

    it("hands the next Play over once, and clears with a new search", () => {
        pressCancel();
        expect(takeNextMode()).toBe(HomeMode.Casual);
        expect(takeNextMode()).toBeNull();
        expect(useSearchIntent.getState().isCancelPressed).toBe(true);
        clearSearchIntent();
        expect(useSearchIntent.getState().isCancelPressed).toBe(false);
    });

    it("hands the ended search's own Play over once, where the page never kept one, and again after a new search", () => {
        //  A page that never drew the room's cancel, or arrived after it.
        expect(takeNextMode(HomeMode.Ranked)).toBe(HomeMode.Ranked);
        expect(takeNextMode(HomeMode.Ranked)).toBeNull();
        clearSearchIntent();
        expect(takeNextMode(HomeMode.Ranked)).toBe(HomeMode.Ranked);
    });

    it("hands over the kept Play before the ended search's, and only one of them", () => {
        noteRoomCancel(HomeMode.Ranked);
        expect(takeNextMode(HomeMode.Ranked)).toBe(HomeMode.Ranked);
        expect(takeNextMode(HomeMode.Ranked)).toBeNull();
        clearSearchIntent();
        pressCancel();
        expect(takeNextMode(HomeMode.Ranked)).toBe(HomeMode.Casual);
        expect(takeNextMode(HomeMode.Ranked)).toBeNull();
    });
});

describe("readIntentStep", () => {
    it.each([
        //  A new search starts with no intent.
        [SearchState.Idle, SearchState.Joining, IntentStep.Clear],
        ["timed-out", SearchState.Joining, IntentStep.Clear],
        [SearchState.Idle, SearchState.Searching, IntentStep.Clear],
        //  A Cancel pressed while the ticket was made survives its
        //  acknowledgement.
        [SearchState.Joining, SearchState.Searching, IntentStep.Keep],
        [SearchState.Joining, SearchState.Cancelling, IntentStep.Keep],
        [SearchState.Searching, SearchState.Cancelling, IntentStep.Keep],
        //  The search ends: its Play and the pressed Cancel stay for the
        //  focus and the end notice.
        [SearchState.Cancelling, SearchState.Idle, IntentStep.Keep],
        [SearchState.Cancelling, "group-changed", IntentStep.Keep],
        [SearchState.Searching, SearchState.Found, IntentStep.Keep],
        //  A cancel the queue never answered returns to the search, which
        //  takes Cancel again.
        [SearchState.Cancelling, SearchState.Searching, IntentStep.Clear],
    ])("%s then %s: %s", (before, now, step) => {
        expect(readIntentStep(before, now)).toBe(step);
    });
});
