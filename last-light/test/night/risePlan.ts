//  The first session's next step toward level 3, read from the bag and
//  the bell's two allowances, so the ordinary Checks run covers the
//  driver's choice while its page run is the GPU job's.

/** What the driver does next: wait for the ended night to settle, hold a
 *  replay for its pot, stop short of the stake, wait for the rise's
 *  allowance, or ring the rise. */
export type RiseStep =
    | { step: "settle" }
    | { step: "replay" }
    | { step: "short"; held: number; needed: number }
    | { step: "wait"; seconds: number }
    | { step: "ring" };

/** The next step for a bag of `embers` against a stake of `needed`, with
 *  each allowance's seconds until it rings again. An ended night still
 *  holding the bell comes first, since its pay may not have reached the
 *  bag. A short bag takes the day's replay where it is free, and a full
 *  one waits for the rise's. */
export function readRiseStep({
    embers,
    needed,
    replayWait,
    riseWait,
    isSettling,
}: {
    embers: number;
    needed: number;
    replayWait: number;
    riseWait: number;
    isSettling: boolean;
}): RiseStep {
    if (isSettling) return { step: "settle" };
    if (embers < needed)
        return replayWait === 0
            ? { step: "replay" }
            : { step: "short", held: embers, needed };
    return riseWait > 0
        ? { step: "wait", seconds: riseWait }
        : { step: "ring" };
}
