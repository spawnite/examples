import { create } from "zustand";

//  The boost's four candidates, and the lift that goes with each, one picked
//  at a time on this page so the boost can be chosen by ear in play. Nothing is
//  stored or replicated: the pick lasts as long as the page.

/** A candidate for the boost and the lift, each a start, a loop and a
 *  tail. */
export enum BoostCandidate {
    /** An ignition over the jet's roar, fuller and airier: the default. A
     *  bright tick, a hard low thump falling in pitch and a bright flare,
     *  shaped on a car-soccer game's boost start. Its lift is the jet's. */
    Ignition = "ignition",
    /** A brighter jet's roar. */
    Jet = "jet",
    /** A deep, fluttering burner. */
    Burner = "burner",
    /** A rocket's rush: a rocket's thrust under a rush of air with no
     *  tone, shaped on a car-soccer game's boost. */
    Rush = "rush",
}

/** Each candidate as the devtools name it. */
export const boostCandidateNames: Readonly<Record<BoostCandidate, string>> = {
    [BoostCandidate.Ignition]: "Ignition and roar",
    [BoostCandidate.Jet]: "Jet roar",
    [BoostCandidate.Burner]: "Deep burner",
    [BoostCandidate.Rush]: "Rocket rush",
};

/** Seconds a picked candidate's files are given to decode before it is
 *  heard: the engines' own deadline. The engine gives no preload
 *  completion signal, so playback still waits if a file takes longer
 *  to decode. */
export const pickSeconds = 2;

/** The page's pick, the candidate heard, and the setter. */
export interface BoostCandidateStore {
    /** The candidate last picked, which the devtools show at once. */
    candidate: BoostCandidate;
    /** The candidate the cars play: the pick, `pickSeconds` after it, so
     *  its starts and tails usually sound at once. */
    heard: BoostCandidate;
    pick: (candidate: BoostCandidate) => void;
}

/** The timer that hears the last pick. */
let hearing: ReturnType<typeof setTimeout> | undefined;

//  ponytail: a pick for one listen, for the page alone. Once the boost is
//  chosen, the other candidates' files and this store go.
export const useBoostCandidate = create<BoostCandidateStore>()((set, get) => ({
    candidate: BoostCandidate.Ignition,
    heard: BoostCandidate.Ignition,
    pick: (candidate) => {
        clearTimeout(hearing);
        set({ candidate });
        if (candidate === get().heard) return;
        hearing = setTimeout(
            () => set({ heard: candidate }),
            pickSeconds * 1000,
        );
    },
}));
