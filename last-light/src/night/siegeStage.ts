import { NightOutcome } from "./record";

/** Where a siege stands. */
export enum SiegeStage {
    /** The bell rang and fixed the list: it gathers before the first wave. */
    Ready = "ready",
    Wave = "wave",
    /** Between two waves: a breath to prepare. */
    Gap = "gap",
    /** The last wave fell with the flame burning. */
    Held = "held",
    /** A room's restart ended the night unfinished. */
    Retreat = "retreat",
    /** The creatures drained the flame. */
    Lost = "lost",
}

/** What ended a lost night, which the result card names. */
export enum SiegeLoss {
    /** Not lost, or lost before a cause was kept. */
    None = "",
    /** The creatures' strikes and casts put the flame out. */
    Flame = "flame",
    /** A runner's burst at the lantern put the flame out. */
    Runner = "runner",
    /** Every defender was down at once. */
    Downs = "downs",
    /** A wave's time limit ran out before it was cleared. */
    Time = "time",
}

/** Who may enrol on a siege, the caller's choice at the bell: anyone at
 *  the post, or the lantern's group alone. As Monster Hunter's quest board
 *  asks at departure whether anyone or friends alone may join. */
export enum SiegeAccess {
    Open = "open",
    GroupOnly = "group-only",
}

/** A stage a night ends in. */
export type SiegeEndStage =
    SiegeStage.Held | SiegeStage.Retreat | SiegeStage.Lost;

/** Whether `stage` is one a night ends in. A siege `endSiege` ended
 *  carries its `endedAtSeconds`; one a room's restart rebuilt in an end
 *  stage carries -1. */
export const isSiegeEndStage = (stage: SiegeStage): stage is SiegeEndStage =>
    stage === SiegeStage.Held ||
    stage === SiegeStage.Retreat ||
    stage === SiegeStage.Lost;

/** The outcome a night's record keeps for an end at `stage`: the stalled
 *  night's backstop is an interruption. */
export const readStageOutcome = (stage: SiegeEndStage) =>
    stage === SiegeStage.Held
        ? NightOutcome.Held
        : stage === SiegeStage.Lost
          ? NightOutcome.Lost
          : NightOutcome.Interrupted;
