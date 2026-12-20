//  What a shot's answer says, for the first session's miss line: the
//  driver checks its pending shots while the fight runs on, and never
//  waits on one, for test/night/firstSession.page.ts.

export type ShotOutcome =
    /** No answer yet. */
    | "pending"
    /** The room refused it. */
    | "refused"
    /** The creature's health fell since the press, or it is gone. This
     *  shot or another may have done it, so it is no miss and no hit. */
    | "fell"
    /** The time is out with no refusal and the health as it was at the
     *  press. The page saw nothing land, though a room running late can
     *  still apply it. */
    | "unanswered";

/** What the page reads of one sent shot. */
export interface ShotReading {
    /** The room's refusal of the shot reached the page. */
    isRefused: boolean;
    /** The creature's health at the press. */
    healthBefore: number;
    /** Its health now, 0 once it is gone. */
    healthNow: number;
    /** Seconds since the press, real. */
    ageSeconds: number;
}

/** What a shot at a creature came to, from its own reading alone, so no
 *  other shot and no order of judging changes it. A refusal outranks a
 *  fall, since another shot may have made the fall. */
export function judgeShot(
    { isRefused, healthBefore, healthNow, ageSeconds }: ShotReading,
    limitSeconds: number,
): ShotOutcome {
    if (isRefused) return "refused";
    if (healthNow < healthBefore) return "fell";
    return ageSeconds >= limitSeconds ? "unanswered" : "pending";
}

/** Each shot's outcome, in the order given. */
export const judgeShots = (shots: ShotReading[], limitSeconds: number) =>
    shots.map((shot) => judgeShot(shot, limitSeconds));

/** The opening of the line for a run of misses at one creature. The run
 *  can mix refusals and time-outs, and its shots can settle out of the
 *  order they were pressed, so its own words claim neither. The shot
 *  that settled it is named by number, with its own distance at the
 *  press and its own outcome. */
export function describeMissRun({
    inRow,
    kind,
    id,
    away,
    outcome,
    ageSeconds,
    health,
}: {
    inRow: number;
    kind: string;
    /** The settling shot's number. */
    id: number;
    /** Metres from the keeper to the creature at that shot's press. */
    away: number;
    outcome: "refused" | "unanswered";
    ageSeconds: number;
    /** The creature's health when the shot was judged. */
    health: number;
}) {
    const run =
        inRow === 1
            ? `a miss at a ${kind}`
            : `${inRow} misses in a row at a ${kind} as they settled`;
    const shot = `shot ${id}, pressed ${away.toFixed(1)} m off,`;
    const said =
        outcome === "refused"
            ? "was refused by the room"
            : `showed no fall and no refusal ${ageSeconds.toFixed(1)} s on, at health ${Math.round(health)}`;
    return `${run}; ${shot} ${said}`;
}
