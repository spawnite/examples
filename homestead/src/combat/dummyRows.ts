import { HayknotAct } from "./hayknots";

/** The training dummy's rows, each drawn facing down, left, right and
 *  up. */
export enum DummyRow {
    Idle = "idle",
    /** Dozing, before its lesson and after it. */
    Rest = "rest",
    /** Jolted out of its doze as its lesson opens. */
    Wake = "wake",
    Tell = "tell",
    Swipe = "swipe",
    /** Slumped after a swipe that landed. */
    Recover = "recover",
    /** Wobbling after a swipe that met nobody. */
    Dizzy = "dizzy",
    Hurt = "hurt",
}

/** What the dummy's view reads to pick its row. */
export interface DummyMoment {
    act: HayknotAct;
    /** Seconds in the act. */
    seconds: number;
    isResting: boolean;
    /** Whether its last swipe landed. */
    isStruck: boolean;
    /** Seconds left of a cut's flinch. */
    hurtSeconds: number;
    /** Seconds left of its waking. */
    wakeSeconds: number;
}

/** Seconds into its recovery the swipe's farthest pose still shows. */
export const swipeHoldSeconds = 0.25;

/** The row the dummy shows. A cut never hides its tell, which the player
 *  dodges by. */
export function readDummyRow({
    act,
    seconds,
    isResting,
    isStruck,
    hurtSeconds,
    wakeSeconds,
}: DummyMoment): DummyRow {
    if (act === HayknotAct.Tell) return DummyRow.Tell;
    if (act === HayknotAct.Lash) return DummyRow.Swipe;
    if (hurtSeconds > 0) return DummyRow.Hurt;
    if (isResting) return DummyRow.Rest;
    if (act === HayknotAct.Recover) {
        if (seconds < swipeHoldSeconds) return DummyRow.Swipe;
        return isStruck ? DummyRow.Recover : DummyRow.Dizzy;
    }
    return wakeSeconds > 0 ? DummyRow.Wake : DummyRow.Idle;
}
