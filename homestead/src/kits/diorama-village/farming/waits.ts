import {
    MachinePausedTrait,
    readEvents,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { NightSleptEvent } from "../sleep";

/** Throws, before `verb` writes anything, on elapsed seconds that are
 *  negative or not finite. */
export function requireElapsedSeconds(verb: string, elapsedSeconds: number) {
    //  A number's type holds no range, so the verb checks it as it runs.
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0)
        throw new Error(
            `${verb} was handed ${elapsedSeconds} elapsed seconds: pass a finite number of seconds, 0 or more, such as a NightSleptEvent's skippedSeconds.`,
        );
}

/** Whether a hold stands over `entity`'s machine wait: `MachinePausedTrait`,
 *  or a hold its machine has stamped and not yet ended. */
export const isWaitHeld = (entity: Entity, waitHeldAtSeconds: number | null) =>
    waitHeldAtSeconds !== null || entity.has(MachinePausedTrait);

/** The seconds every night slept since the system's last run skipped. */
export function readSleptSeconds(step: AuthoritativeStep) {
    let seconds = 0;
    for (const { record } of readEvents(step, NightSleptEvent))
        seconds += record.skippedSeconds;
    return seconds;
}
