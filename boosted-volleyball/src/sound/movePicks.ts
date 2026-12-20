import { create } from "zustand";

//  The flip's, the jump's and the ball hit's candidate sounds, one of each
//  picked at a time on this page so each can be chosen by ear in play. Nothing is stored or
//  replicated: a pick lasts as long as the page.

/** A candidate for the flip's sound, two takes each. */
export enum FlipCandidate {
    /** A broad rush of air on a car-soccer game's dodge as measured, with
     *  more low body to carry a slam: the default. */
    Air = "air",
    /** Air first, the car body's knock 60 ms in, then a wash of air that
     *  peaks at 0.17 s and fades over the spin. */
    Swish = "swish",
    /** A recorded whoosh slowed, over a soft thump and a low rumble through
     *  the spin. */
    Whoosh = "whoosh",
    /** A soft knock, then three swishes of air past the ear as the car
     *  tumbles, each duller than the last. */
    Whirl = "whirl",
}

/** Each flip candidate as the devtools name it. */
export const flipCandidateNames: Readonly<Record<FlipCandidate, string>> = {
    [FlipCandidate.Air]: "Air with low body",
    [FlipCandidate.Swish]: "Kick and swish",
    [FlipCandidate.Whoosh]: "Recorded whoosh",
    [FlipCandidate.Whirl]: "Tumble whirl",
};

/** A candidate for the jump's sound: two takes of the first jump and one
 *  of the jump in the air. */
export enum JumpCandidate {
    /** A puff of air darkening as it goes, over a car body's low knock. */
    Knock = "knock",
    /** A puff that swells for 0.1 s, holds and cuts off at 0.2 s, over a
     *  low push held to 0.3 s. */
    Swell = "swell",
    /** A ram's thock, steam let out fast that slows and drops in pitch,
     *  then a soft low whoomf: the default, picked by ear. */
    Ram = "ram",
}

/** Each jump candidate as the devtools name it. */
export const jumpCandidateNames: Readonly<Record<JumpCandidate, string>> = {
    [JumpCandidate.Knock]: "Knock and puff",
    [JumpCandidate.Swell]: "Swelling puff",
    [JumpCandidate.Ram]: "Ram and steam",
};

/** A candidate for the ball's hit, two takes at each of its light, medium
 *  and heavy grades. */
export enum HitCandidate {
    /** A volleyball's crack over a large ball's slowed bounce, strongest at
     *  90 to 180 Hz with the crack 7 to 14 dB under it. */
    Volley = "volley",
    /** A punching bag's blow under a basketball's slap, with a short low
     *  thump: the default, picked by ear over the volley. */
    Punch = "punch",
}

/** Each hit candidate as the devtools name it. */
export const hitCandidateNames: Readonly<Record<HitCandidate, string>> = {
    [HitCandidate.Volley]: "Volley crack",
    [HitCandidate.Punch]: "Punch and slap",
};

/** A page's pick of one sound and its setter. Every candidate's files load
 *  with the court's, so a pick is heard at the next play. */
export interface MovePickStore<Candidate> {
    candidate: Candidate;
    pick: (candidate: Candidate) => void;
}

function createMovePick<Candidate>(first: Candidate) {
    return create<MovePickStore<Candidate>>()((set) => ({
        candidate: first,
        pick: (candidate) => set({ candidate }),
    }));
}

//  ponytail: picks for one listen, for the page alone. Once each sound is
//  chosen, the other candidates' files and these stores go.
export const useFlipCandidate = createMovePick(FlipCandidate.Air);
export const useJumpCandidate = createMovePick(JumpCandidate.Ram);
export const useHitCandidate = createMovePick(HitCandidate.Punch);
