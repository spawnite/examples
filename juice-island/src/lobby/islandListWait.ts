import { useEffect } from "react";
import {
    useLoadingHold,
    useWorldDirectory,
    WorldDirectoryStatus,
} from "@spawnite/engine";
import { useLobby } from "./lobbyStore";

//  The lobby draws its islands from the player's world directory, which
//  the app answers after the page has loaded. A lobby opened before the
//  answer keeps its opening's cover up until the list is in, so it draws
//  whole. A list that keeps the player waiting past the hold, or that the
//  app does not serve, lets the cover lift over the lobby's own sea, and
//  says so there.

/** Seconds the cover holds for the island list: well past a
 *  round trip of the directory query, under half a second, and short
 *  enough that a stuck one gives the player its Try again before the
 *  loading screen's own stall notice, at 20 s. */
export const islandListHoldSeconds = 10;

/** Where the lobby's wait for its island list stands. */
export enum IslandListWait {
    /** The list is in, and the lobby draws its islands. */
    Answered = "answered",
    /** Unanswered, inside the cover's hold. */
    Held = "held",
    /** Unanswered past the hold: the lobby's sea shows without islands. */
    Late = "late",
    /** The app serves no directory: a page it kept through the player's
     *  sign-in until that page reloads, or an app older than the page. */
    Unavailable = "unavailable",
}

/** Where the lobby's wait for its island list stands now. */
export function useIslandListWait(): IslandListWait {
    const { status } = useWorldDirectory();
    const isListLate = useLobby((state) => state.isListLate);
    if (status === WorldDirectoryStatus.Ready) return IslandListWait.Answered;
    if (status === WorldDirectoryStatus.Unavailable)
        return IslandListWait.Unavailable;
    return isListLate ? IslandListWait.Late : IslandListWait.Held;
}

/** Holds the cover while the lobby waits for its island list,
 *  for at most `islandListHoldSeconds`, and answers where the wait
 *  stands. Called once, by the lobby's view. */
export function useHoldForIslandList(): IslandListWait {
    const wait = useIslandListWait();
    const isHeld = wait === IslandListWait.Held;
    useLoadingHold("the lobby's island list", isHeld);
    const markListLate = useLobby((state) => state.markListLate);
    useEffect(() => {
        if (!isHeld) return;
        const late = setTimeout(markListLate, islandListHoldSeconds * 1000);
        return () => clearTimeout(late);
    }, [isHeld, markListLate]);
    return wait;
}
