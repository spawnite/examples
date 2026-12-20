import { lateEdgeSeconds } from "@spawnite/engine/core";
import { isHeldForCount, MatchPhase, type CountRecord } from "../rules/match";
import type { Tuning } from "../tuning/defaults";

//  When the car reads Jump's and Boost's presses beside their held state.
//  The room runs a press that reaches it up to `lateEdgeSeconds` late, so
//  for that span after a hold lets go, a press it runs may be one the hold
//  took.

/** Whether a match at `record`, `sinceSeconds` into its phase, let its
 *  cars go on GO! within the last `lateEdgeSeconds`: a press the room runs
 *  now may then be one the count held. It reads the record and the clock
 *  alone, as `isHeldForCount` does, so the page and the room agree. GO!
 *  turns the count to play, the one way into play. */
export function isCountJustOver(
    record: CountRecord,
    sinceSeconds: number,
    tuning: Pick<Tuning, "countdownSeconds">,
): boolean {
    if (record.phase === MatchPhase.Playing)
        return sinceSeconds < lateEdgeSeconds;
    //  GO!'s own tick, before the rules turn the count to play.
    return (
        !isHeldForCount(record, sinceSeconds, tuning) &&
        isHeldForCount(record, sinceSeconds - lateEdgeSeconds, tuning)
    );
}
