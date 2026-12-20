import type { CourseId } from "../practice/activity";

//  The flight course as a page hears it: a ring's chime as each ring is
//  passed, rising a semitone a ring, and the finish's sound as the circuit
//  is cleared. A circuit started over, and one the page first sees under
//  way, sound nothing.

export enum CourseCue {
    Ring = "ring",
    Finish = "finish",
}

/** The circuit on one frame of the page. */
export interface CourseMoment {
    courseId: CourseId;
    repEpoch: number;
    /** The ring to take, the count of rings passed. */
    gateIndex: number;
    isFinished: boolean;
}

/** What plays: the cue, and for a ring which one was passed. */
export interface CourseSound {
    cue: CourseCue;
    ringIndex: number | null;
}

/** The sounds between two frames, in the order they happened: a chime
 *  for each ring passed, then the finish. A page whose frames come apart
 *  still hears every ring.
 *  ponytail: read from the replicated state, so a pass and a retry inside
 *  one frame sound nothing; a pass event from the room would lift it. */
export function readCourseCues(
    before: CourseMoment | null,
    now: CourseMoment | null,
): CourseSound[] {
    if (!before || !now || !isSameAttempt(before, now)) return [];
    const sounds: CourseSound[] = [];
    for (let ring = before.gateIndex; ring < now.gateIndex; ring++)
        sounds.push({ cue: CourseCue.Ring, ringIndex: ring });
    if (now.isFinished && !before.isFinished)
        sounds.push({ cue: CourseCue.Finish, ringIndex: null });
    return sounds;
}

/** Whether two frames show one attempt at one circuit. */
export function isSameAttempt(
    before: CourseMoment | null,
    now: CourseMoment | null,
): boolean {
    return (
        before !== null &&
        now !== null &&
        before.courseId === now.courseId &&
        before.repEpoch === now.repEpoch
    );
}

/** The course's sounds waiting to start, in order, and when the last one
 *  started, in seconds on the page's clock. */
export interface CueQueue {
    waiting: readonly CourseSound[];
    lastStartAt: number | null;
}

export const emptyCueQueue: CueQueue = { waiting: [], lastStartAt: null };

/** `queue` after a frame that went from `before` to `now`, its cues
 *  last. Nothing waiting is dropped: each cue marks a ring the player
 *  passed or a circuit they finished, so it plays even after a retry,
 *  Next or leaving, in order behind the cues before it. */
export function queueCourseCues(
    queue: CueQueue,
    before: CourseMoment | null,
    now: CourseMoment | null,
): CueQueue {
    return {
        waiting: [...queue.waiting, ...readCourseCues(before, now)],
        lastStartAt: queue.lastStartAt,
    };
}

/** What `takeCourseCue` gives: the cue to start now, or the seconds to
 *  wait for the next, and the queue after. */
export type CueTake =
    | { cue: CourseSound; queue: CueQueue }
    | { cue: null; waitSeconds: number | null; queue: CueQueue };

/** The next cue of `queue` to start at `clock`, once `gap` seconds have
 *  passed since the last started, so two read as two. */
export function takeCourseCue(
    queue: CueQueue,
    clock: number,
    gap: number,
): CueTake {
    const [cue, ...rest] = queue.waiting;
    if (cue === undefined) return { cue: null, waitSeconds: null, queue };
    const readyAt =
        queue.lastStartAt === null ? clock : queue.lastStartAt + gap;
    if (clock < readyAt)
        return { cue: null, waitSeconds: readyAt - clock, queue };
    return { cue, queue: { waiting: rest, lastStartAt: clock } };
}
