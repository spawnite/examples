import { disconnectPackSeconds } from "../lantern/due";

//  The numbers of the home that sleeps, read by the room and its tests: a
//  home whose members are all away folds its pieces into one record when
//  the valley runs short of room, and stands again when a member returns.

/** Homes the reserve keeps room for beyond the seats, so members who leave
 *  while their homes still stand do not eat a newcomer's first pieces. */
export const rejoinReserveHomes = 10;

/** The room under which the longest-absent homes start to sleep. */
export const sleepStartRoom = 800;

/** The room at which homes stop going to sleep, so one pass frees a batch
 *  and the valley never sleeps a home every few minutes. */
export const sleepStopRoom = 1_600;

/** Seconds after a home's last member left before it may sleep: the wait
 *  a disconnect already gets before a dry pack, so a dropped connection
 *  never sleeps a home and wakes it. */
export const sleepGraceSeconds = disconnectPackSeconds;

/** The threshold for the sleeping-piece log, then each doubling.
 *  ponytail: change this once a measured room and checkpoint budget
 *  establishes the room's own limit for sleeping records. */
export const sleepingPieceMost = 20_000;

/** The valley-wide upper bound on piece materializations in one step.
 *  Provisional: one home's 150 takes at least 19 steps.
 *  ponytail: an engine signal for a step's remaining time would lift
 *  the fixed limit. */
export const wakePiecesPerStep = 8;

/** Placement checks shared by all returning homes in one step. */
export const wakeChecksPerStep = 24;

/** The share for retries. A clear home can still use the eight
 *  materializations when blocked homes use this whole share. */
export const wakeRetryChecksPerStep = wakeChecksPerStep - wakePiecesPerStep;

/** How long a home whose wake failed with a readable record sits out,
 *  doubling with each failure in a row up to the most, so a fault that
 *  repeats never takes the valley's wake budget every step. */
export const wakeFaultSeconds = 1;
export const wakeFaultMostSeconds = 60;

/** Saved entries to validate in new or progressing homes per step. */
export const wakeReadsPerStep = 300;

/** Saved entries to validate in retrying homes per step. */
export const wakeRetryReadsPerStep = 300;

/** The most pieces that go to sleep in one step. Measured at 0.35 to
 *  1.5 ms a piece under load, 2026-12-07. Nobody waits on a fold, so a
 *  small batch keeps a step's cost low: a home folds in 13 steps. */
export const sleepPiecesPerStep = 12;
