import { create } from "zustand";
import { HomeMode } from "./homeModes";
import { isSearching, SearchState } from "./search";

//  What this page meant by the party's search, which the room's record
//  cannot say: whether the leader pressed Cancel here, and the Play the
//  focus takes once the search ends. Home and the practice screens share
//  it, so a cancel that ends away from Home still names its Play on
//  return.

/** The page's own side of the party's search. */
export interface SearchIntent {
    /** The leader pressed Cancel on this page, so the cancel is theirs and
     *  not the room's. */
    isCancelPressed: boolean;
    /** The Play button the focus goes to once the search ends, or null. */
    nextMode: HomeMode | null;
    /** The focus took its Play since the search ended. */
    isNextModeTaken: boolean;
}

export const useSearchIntent = create<SearchIntent>()(() => ({
    isCancelPressed: false,
    nextMode: null,
    isNextModeTaken: false,
}));

/** The leader pressed Cancel, from the strip or the engine's menu. Every
 *  change of mode is Cancel, then Play, and the strip's line names Play
 *  Casual as the second press. */
export function pressCancel() {
    useSearchIntent.setState({
        isCancelPressed: true,
        nextMode: HomeMode.Casual,
    });
}

/** The room cancels the search on a friend's arrival, `nextMode` the Play
 *  that searches together. A Cancel already pressed keeps its own. */
export function noteRoomCancel(nextMode: HomeMode) {
    if (!useSearchIntent.getState().isCancelPressed)
        useSearchIntent.setState({ nextMode });
}

/** The Play the focus takes now the search has ended, handed over once
 *  for each ended search: the one this page kept, else `endPlay`, the one
 *  the ended search names (`readSearchEndPlay`). */
export function takeNextMode(endPlay: HomeMode | null = null): HomeMode | null {
    const { nextMode, isNextModeTaken } = useSearchIntent.getState();
    const mode = nextMode ?? (isNextModeTaken ? null : endPlay);
    if (mode !== null)
        useSearchIntent.setState({ nextMode: null, isNextModeTaken: true });
    return mode;
}

/** What a change of the lobby's `search` does to the intent. */
export enum IntentStep {
    Keep = "keep",
    Clear = "clear",
}

/** The step for the lobby's `search` going from `before` to `now`: a new
 *  search starts with no intent, and so does a search a cancel the queue
 *  never answered returned to. A Cancel pressed while the ticket was made
 *  survives its acknowledgement, and an ended search keeps its Play and
 *  its pressed Cancel for the focus and the end notice. */
export function readIntentStep(before: string, now: string): IntentStep {
    if (!isSearching(before) && isSearching(now)) return IntentStep.Clear;
    if (before === SearchState.Cancelling && now === SearchState.Searching)
        return IntentStep.Clear;
    return IntentStep.Keep;
}

/** A new search, or one a cancel returned to, starts with no intent. */
export function clearSearchIntent() {
    useSearchIntent.setState({
        isCancelPressed: false,
        nextMode: null,
        isNextModeTaken: false,
    });
}
