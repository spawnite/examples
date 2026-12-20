import { readBoostScale, type BoostStep } from "./boost";
import type { SiegeRecord } from "./siege";

/** The ways a night's creatures bite its flame, by the behaviour that
 *  bites, which the night counts and a lost night's card names the one
 *  that drained the most of, so a new kind adds a key and changes no
 *  shape. */
export enum BiteKind {
    /** A runner's burst at the post. */
    Runner = "runner",
    /** A home night's hunter's blow on the lantern. */
    Hunter = "hunter",
    /** A home night's flame-biter's bite on the lantern. */
    FlameBiter = "flame-biter",
    /** A heavy-bodied creature's blow at the rim. */
    Heavy = "heavy",
}

/** One kind's bites on a night's flame: how many, a channel's run
 *  counting once, and their share of the full flame, each bite's taken
 *  at the full flame of its moment, so a wave fought by more defenders
 *  weighs no more than an earlier one. A burst counts its whole share
 *  even where less was left. */
export interface KindBites {
    count: number;
    share: number;
}

/** A night's bites by kind. */
export type NightBites = Partial<Record<BiteKind, KindBites>>;

/** The flame for one defender, before the first wave's count. */
export const fullFlame = 100;

/** The share of the full flame below which a flame is out: a float's
 *  remainder, such as three runners' thirds leave. */
export const spentFlame = 1e-9;
/** Flares each night: one thrown from quick use flinches creatures near
 *  the rim. */
export const flaresPerNight = 2;

/** `record`'s full flame before its boost's flame step: what a strike or
 *  an ember's heal takes a share of. */
export const readBaseFlame = (
    record: Pick<SiegeRecord, "fullFlame" | "boost">,
) => measureBaseFlame(record.fullFlame, record.boost);

/** The base flame of a full flame `fullFlame` raised by `boost`. */
export const measureBaseFlame = (fullFlame: number, boost: BoostStep) =>
    fullFlame / readBoostScale(boost).flame;

/** Whether a step's `bites` put `record`'s flame out by a runner's burst:
 *  the burst alone takes what was left. A burst that leaves flame another
 *  bite finishes is the flame's loss. */
export function isBurstLoss(
    record: Pick<SiegeRecord, "flame" | "fullFlame">,
    bites: Readonly<NightBites> | undefined,
) {
    const burst = (bites?.[BiteKind.Runner]?.share ?? 0) * record.fullFlame;
    return burst > 0 && record.flame - burst <= spentFlame * record.fullFlame;
}
