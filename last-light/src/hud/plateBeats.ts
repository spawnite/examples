import { ResultTone, type ResultCard } from "./resultCard";
import type { ResultPlate } from "./resultPlate";
import { boardColumns } from "../board/rules";

//  The night's result plate lands its parts one beat at a time, as a
//  match's end screen does, in one pass from the top down: the level, which
//  lands hardest, the four totals, the player's pay, each row of the list
//  beside it with its numbers counting up, each thing the level opened, and
//  Continue. A lost night shows its seal with its title, since a loss
//  builds to nothing, and lands the rest quietly with no count. Each part
//  is laid out from the first frame, so a beat moves nothing around it.

/** What lands on a beat. */
export enum BeatKind {
    /** A row of the night's list, or one of a player alone's numbers. */
    Row = "row",
    /** One of the four totals. */
    Total = "total",
    /** The side column: the player's pay on a held night, the cost of a
     *  lost one. */
    Pay = "pay",
    /** The seal and its level. */
    Level = "level",
    /** One thing a raised level opened. */
    Unlock = "unlock",
    /** Continue. */
    Action = "action",
}

/** One beat: what lands, which one of its kind, when, and how long its
 *  number counts up after it lands. */
export interface PlateBeat {
    kind: BeatKind;
    index: number;
    atMs: number;
    countMs: number;
}

/** What a plate holds, which sets its beats. */
export interface PlateShape {
    isHeld: boolean;
    /** The list's rows, or a player alone's own numbers. */
    rows: number;
    totals: number;
    hasPay: boolean;
    unlocks: number;
}

/** The reveal's times in milliseconds: each row lands with a short slide
 *  and a quick count, each total a beat of its own and the level the
 *  hardest accent. The times are design targets the play check tunes. */
export const plateBeatTimes = {
    /** The title stands alone before the level. */
    firstMs: 400,
    /** The level's stamp settles before the totals start. */
    levelGapMs: 600,
    /** A step short enough for eight rows. */
    rowStepMs: 320,
    rowCountMs: 300,
    /** The pause after a group, before the next one starts. */
    groupGapMs: 350,
    totalStepMs: 180,
    totalCountMs: 300,
    /** The pay counts longest, while the rows beside it start. */
    payCountMs: 600,
    unlockStepMs: 150,
    /** Continue comes once the last thing has settled. */
    actionGapMs: 500,
} as const;

/** The shape of the plate `plate` beside its card `card`: a player
 *  alone's own numbers land as its rows, the Pine's columns each as one,
 *  and the side column always stands, with the pay or the cost. */
export const readPlateShape = (
    card: Pick<ResultCard, "tone">,
    plate: Pick<ResultPlate, "rows" | "own" | "totals" | "unlocks" | "pine">,
): PlateShape => ({
    isHeld: card.tone === ResultTone.Held,
    //  The Pine's three columns, or a player alone's three numbers, stand
    //  whether or not its board has reached the page yet.
    rows: plate.pine
        ? boardColumns.length
        : (plate.own?.length ?? plate.rows.length),
    totals: plate.totals.length,
    hasPay: true,
    unlocks: plate.unlocks.length,
});

/** How a group of like parts lands, in milliseconds. */
interface GroupTimes {
    /** Between one part and the next. */
    stepMs?: number;
    /** How long each part's number counts. */
    countMs?: number;
}

/** The beats of a plate of `shape`, in time order. */
export function listPlateBeats(shape: PlateShape): PlateBeat[] {
    const times = plateBeatTimes;
    const beats: PlateBeat[] = [];
    const count = (countMs: number) => (shape.isHeld ? countMs : 0);
    let at = times.firstMs;
    //  The last beat's time, where the next group's gap starts: a group
    //  may start while the last number still counts, which keeps the rhythm.
    let settled = 0;
    const add = (kind: BeatKind, index: number, atMs: number, countMs = 0) => {
        beats.push({ kind, index, atMs, countMs });
        settled = Math.max(settled, atMs);
    };
    /** Lands `length` beats of `kind`, `stepMs` apart, each counting for
     *  `countMs`, then leaves a group's gap. */
    const addGroup = (
        kind: BeatKind,
        length: number,
        { stepMs = 0, countMs = 0 }: GroupTimes = {},
    ) => {
        for (let index = 0; index < length; index++)
            add(kind, index, at + index * stepMs, count(countMs));
        if (length > 0) at = settled + times.groupGapMs;
    };
    if (shape.isHeld) {
        add(BeatKind.Level, 0, at);
        at += times.levelGapMs;
    } else add(BeatKind.Level, 0, 0);
    addGroup(BeatKind.Total, shape.totals, {
        stepMs: times.totalStepMs,
        countMs: times.totalCountMs,
    });
    addGroup(BeatKind.Pay, shape.hasPay ? 1 : 0, {
        countMs: times.payCountMs,
    });
    addGroup(BeatKind.Row, shape.rows, {
        stepMs: times.rowStepMs,
        countMs: times.rowCountMs,
    });
    if (shape.isHeld)
        addGroup(BeatKind.Unlock, shape.unlocks, {
            stepMs: times.unlockStepMs,
        });
    add(BeatKind.Action, 0, settled + times.actionGapMs);
    return beats;
}

/** Milliseconds a beat may land after its time and still sound: about
 *  four frames at 60 fps, past which its sound reads as a pile-up rather
 *  than a beat. */
export const plateSoundLateMs = 250;

/** The beats among `landing`, which one frame lands `elapsedMs` into the
 *  reveal, that sound: each within `plateSoundLateMs` of its time, and the
 *  level whenever it lands, so a page that missed frames, as behind
 *  another tab, skips the backlog's knocks but keeps the one that says
 *  what the night did. */
export function listSoundedBeats(
    landing: readonly PlateBeat[],
    elapsedMs: number,
): PlateBeat[] {
    return landing.filter(
        ({ kind, atMs }) =>
            kind === BeatKind.Level || elapsedMs - atMs <= plateSoundLateMs,
    );
}

/** How many of `beats`, in time order, have landed `elapsedMs` into the
 *  reveal. */
export function countLandedBeats(
    beats: readonly PlateBeat[],
    elapsedMs: number,
): number {
    let landed = 0;
    while (landed < beats.length && beats[landed].atMs <= elapsedMs) landed++;
    return landed;
}

/** The beat of `kind` and `index` among the first `landed` of `beats`,
 *  or null while it has not landed and where the plate has none. */
export function findLandedBeat(
    beats: readonly PlateBeat[],
    landed: number,
    kind: BeatKind,
    index = 0,
): PlateBeat | null {
    for (let at = 0; at < Math.min(landed, beats.length); at++)
        if (beats[at].kind === kind && beats[at].index === index)
            return beats[at];
    return null;
}

/** The share of its value a number shows `sinceMs` after it landed, over
 *  a count of `countMs`: quick at first, easing into the value. */
export function readCountShare(sinceMs: number, countMs: number): number {
    if (countMs <= 0 || sinceMs >= countMs) return 1;
    const share = Math.max(sinceMs, 0) / countMs;
    const left = 1 - share;
    return 1 - left * left * left;
}

/** The whole number `value` shows at `share` of its count. */
export const readCountValue = (value: number, share: number) =>
    Math.round(value * share);
