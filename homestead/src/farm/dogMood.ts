//  How the guide dog feels, read from what the game already knows: a step
//  won, the player walking off from the goal, an enemy near it or the player
//  hurt beside it. One mood at a time, each held long enough to read.

/** What the dog's moves show. */
export enum DogMood {
    Calm = "calm",
    Happy = "happy",
    Sad = "sad",
    Scared = "scared",
}

/** What the mood is read from, each frame. */
export interface MoodSignals {
    /** A step of the guide was won since the last read. */
    isStepWon: boolean;
    /** Metres a second the player moves away from the goal, eased. */
    awaySpeed: number;
    /** An enemy stands near the dog, or the player was hurt beside it. */
    isThreatened: boolean;
}

/** Seconds it stays glad after a step, the least it holds a sadness, how
 *  long the player walks off before it turns sad, how long it stays scared
 *  after the last threat, and the metres a second that count as walking
 *  off. */
export const moodTuning = {
    happySeconds: 5,
    leastSeconds: 3,
    sadAfterSeconds: 1.5,
    scaredAfterSeconds: 3,
    awaySpeed: 1.2,
};

/** The mood and what it was read from, kept between frames. */
export interface MoodState {
    mood: DogMood;
    /** When the mood began. */
    since: number;
    /** When the player began walking off, or null while they do not. */
    awaySince: number | null;
    /** When it was last threatened. */
    threatAt: number;
    /** When a step was last won, whose gladness waits out a stronger
     *  mood. */
    wonAt: number;
}

export const startMood = (): MoodState => ({
    mood: DogMood.Calm,
    since: 0,
    awaySince: null,
    threatAt: -Infinity,
    wonAt: -Infinity,
});

/** The mood at `seconds`: fear first, then sadness, then gladness. */
function readNextMood(state: MoodState, seconds: number) {
    const held = seconds - state.since;
    if (seconds - state.threatAt < moodTuning.scaredAfterSeconds)
        return DogMood.Scared;
    if (
        state.awaySince !== null &&
        seconds - state.awaySince >= moodTuning.sadAfterSeconds
    )
        return DogMood.Sad;
    if (state.mood === DogMood.Sad && held < moodTuning.leastSeconds)
        return DogMood.Sad;
    if (seconds - state.wonAt < moodTuning.happySeconds) return DogMood.Happy;
    return DogMood.Calm;
}

/** Reads `signals` into `state` and returns the mood at `seconds`. */
export function updateMood(
    state: MoodState,
    signals: MoodSignals,
    seconds: number,
): DogMood {
    if (signals.isThreatened) state.threatAt = seconds;
    if (signals.isStepWon) state.wonAt = seconds;
    state.awaySince =
        signals.awaySpeed > moodTuning.awaySpeed
            ? (state.awaySince ?? seconds)
            : null;
    const next = readNextMood(state, seconds);
    if (next !== state.mood) {
        state.mood = next;
        state.since = seconds;
    }
    return next;
}
