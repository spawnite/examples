import { useSyncExternalStore } from "react";

//  Which proof state the page draws, development only: from `?proof=` on
//  load, or set by the devtools' playtest actions, which `spawnite play
//  action` runs, so a shot list reaches every state with no URL.

/** The match HUD's states, by number. */
export const matchProofStates = [
    "match-1",
    "match-2",
    "match-3a",
    "match-3b",
    "match-4",
    "match-5",
    "match-6a",
    "match-6b",
    "match-7",
    "match-8a",
    "match-8b",
    //  Beyond the numbered states: two used with the local player locked out,
    //  the local third touch, the other side's row after the ball crosses,
    //  the other side's serve, state 4 with the edge arrow held to the
    //  16:9 frame's edge on a wider screen, a point the local player
    //  scored, and the centre tile's serve clock, the video preset's side
    //  clock at two digits, match point, the winning point's beat, the
    //  match point's serve, the tie that first raises the target, the
    //  first serve's count at its 3 and its GO, and the wait before it.
    "match-two-locked",
    "match-2-blue",
    "match-two-locked-blue",
    "match-third",
    "match-crossed",
    "match-serve-other",
    "match-4-framed",
    "match-you-scored",
    "match-serve-clock",
    "match-side-clock",
    "match-point-match",
    "match-final",
    "match-point-serve",
    "match-win-by",
    "match-count",
    "match-count-other",
    "match-count-mate",
    "match-go",
    "match-waiting",
] as const;

export type MatchProofState = (typeof matchProofStates)[number];

/** Practice's screens in open play: free play, a pack's shot waiting
 *  and in flight, the made and the missed callout, each pack's end, and
 *  a member's screen and end plate. */
export const practiceProofStates = [
    "practice-free",
    "practice-pack",
    "practice-pack-flight",
    "practice-made",
    "practice-missed",
    "practice-end",
    "practice-end-refused",
    "practice-end-last",
    "practice-end-smash",
    "practice-end-hang",
    "practice-end-wall-read",
    "practice-pack-hang",
    "practice-end-member",
    "practice-member",
] as const;

export type PracticeProofState = (typeof practiceProofStates)[number];

/** The Training page's states, a page of the lobby. */
export const trainingProofStates = [
    "training-solo",
    "training-party",
    "training-member",
    "training-first-visit",
    "training-return",
] as const;

export type TrainingProofState = (typeof trainingProofStates)[number];

/** The states the proof route draws: the in-game kit's sheet, the menus'
 *  kit's two pages, the match HUD's, practice's, the Training page's, the
 *  home's found search, the Rank page's, then the results'. */
export const proofStates = [
    "kit-sheet",
    "menu-kit",
    "menu-kit-items",
    ...matchProofStates,
    ...practiceProofStates,
    ...trainingProofStates,
    "home-searching",
    "home-found",
    "home-search-left-out",
    "home-party-away",
    "open-play-searching",
    "rank-placed",
    "rank-bronze",
    "rank-silver",
    "rank-promotion-pending",
    "rank-platinum",
    "rank-diamond",
    "rank-ace",
    "rank-unread",
    "rank-unavailable",
    "rank-no-queue",
    "rank-no-queue-placed",
    "rank-first-zero",
    "rank-placement-1",
    "rank-placement-2",
    "rank-placements",
    "rank-placement-4",
    "rank-fifth",
    "rank-placed-loss",
    "rank-champion",
    "rank-cooldown",
    "rank-searching",
    "results-casual",
    "results-defeat",
    "results-lobby-court",
    "results-searching",
    "results-starting",
    "results-cancelling",
    "results-found",
    "results-cancelled",
    "results-heading-home",
    "results-return-refused",
    "results-deadline",
    "results-ranked-up",
    "results-ranked-up-leaving",
    "results-ranked-loss",
    "results-ranked-down",
    "results-ranked-unchanged",
    "results-ranked-pending",
    "results-ranked-failed",
    "results-ranked-placement",
    "results-ranked-fifth",
    "results-ranked-champion",
    "results-private-leader",
    "results-private-member",
    "results-private-leader-left",
] as const;

export type ProofState = (typeof proofStates)[number];

function readQueryState(): ProofState | null {
    if (typeof window === "undefined") return null;
    const named = new URLSearchParams(window.location.search).get("proof");
    return proofStates.find((state) => state === named) ?? null;
}

let current: ProofState | null = readQueryState();
const listeners = new Set<() => void>();

/** Draws `state`, or nothing with null. */
export function setProofState(state: ProofState | null) {
    current = state;
    for (const listener of listeners) listener();
}

export function useProofState(): ProofState | null {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => current,
        () => null,
    );
}
