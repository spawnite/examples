import { BoostStep } from "./boost";
import { readRiseCost } from "../gathering/resources";
import type { GroupRecord } from "../group/group";
import { topLevel } from "../lantern/lantern";
import { type CalledNight } from "../lantern/rise";
import { findSparkFor, readSparkBand } from "../lantern/sparks";
import { readNextNightfallSeconds } from "./clock";
import { isDifficultyOpen, NightDifficulty } from "./difficulty";

//  What a ring of a home's bell calls, at any hour: the rise at standard
//  where the group can afford it, else a replay of the group's own level,
//  hard and extreme always replays. The rises up to level 3 come one after
//  another, and a replay below level 4 holds once a world day; from level 4
//  a world day holds one held night, a rise or a replay. The day ends at
//  the world's nightfall, so a lost night uses up none. And the bell card's numbers: what the night costs, what a
//  loss gives back, and what it wins.

/** The highest night a home rises to with no wait for the day's hold, so
 *  the first nights run back to back. A replay below the next level still
 *  holds once a day, since it stakes nothing and pays its pot. */
export const lastFreeNightLevel = 3;

/** Whether a night of `level` is one of a home's first nights, whose rise
 *  never waits and whose replay holds once a day on its own. Every later
 *  night counts the day's one hold, a rise or a replay. */
export const isEarlyNight = (level: number) => level <= lastFreeNightLevel;

/** The group's record as a ring reads it. */
export type BellGroup = Pick<
    GroupRecord,
    | "level"
    | "sparks"
    | "heldDifficulties"
    | "riseHeldAtSeconds"
    | "replayHeldAtSeconds"
>;

/** The night a ring calls, with its difficulty. */
export interface BellCall extends CalledNight {
    difficulty: NightDifficulty;
}

/** The night a home sets up at its lantern: the rise to the level above, at
 *  standard alone, or a replay of the group's own level at any difficulty
 *  open on it. */
export interface NightPick {
    isRise: boolean;
    difficulty: NightDifficulty;
    /** The boost's step, bought for every player on the list. */
    boost: BoostStep;
}

/** Whether `pick` and `other` name one night. */
export const isSamePick = (pick: NightPick, other: NightPick) =>
    pick.isRise === other.isRise &&
    pick.difficulty === other.difficulty &&
    pick.boost === other.boost;

/** The level this pick would fight, before checking whether it can ring. */
export const readPickedLevel = (
    group: Pick<BellGroup, "level">,
    pick: Pick<NightPick, "isRise">,
) => group.level + (pick.isRise ? 1 : 0);

/** Why a ring calls nothing: the difficulty is not open on the night, or
 *  the day's one hold is used, free again at Unix second
 *  `freeAtSeconds`. */
export type BellCallRefusal =
    | { refusal: "not-open" }
    | { refusal: "already-rung"; freeAtSeconds: number };

/** The Unix second a hold at `heldAtSeconds` frees its day, the next
 *  nightfall after it, or null where that day is free at `nowSeconds`, as
 *  for a home that never held one, at -1. The bell's refusal and the
 *  tracker's wait both read it. */
export function readDayFreeAtSeconds(
    heldAtSeconds: number,
    nowSeconds: number,
): number | null {
    if (heldAtSeconds < 0) return null;
    const freeAt = readNextNightfallSeconds(heldAtSeconds);
    return nowSeconds < freeAt ? freeAt : null;
}

/** The second `group` last held a night, by a rise or a replay, or -1
 *  where it held none: one hold a night counts either. */
export function readLastHoldSeconds(
    group: Pick<BellGroup, "riseHeldAtSeconds" | "replayHeldAtSeconds">,
): number {
    return Math.max(group.riseHeldAtSeconds, group.replayHeldAtSeconds);
}

/** A night a hold is asked for: its level, and whether it is the rise to
 *  that level or a replay of it. */
export interface HeldNight {
    level: number;
    isRise: boolean;
}

/** The Unix second `group`'s next hold of `night` comes free, or null where
 *  it is free at `nowSeconds`. Up to `lastFreeNightLevel` a rise never
 *  waits and a replay frees at the nightfall after the last replay. From
 *  the next level one hold a night, rise or replay, frees at the nightfall
 *  after the last hold. */
export function readHoldFreeAtSeconds(
    group: Pick<BellGroup, "riseHeldAtSeconds" | "replayHeldAtSeconds">,
    night: HeldNight,
    nowSeconds: number,
): number | null {
    if (!isEarlyNight(night.level))
        return readDayFreeAtSeconds(readLastHoldSeconds(group), nowSeconds);
    return night.isRise
        ? null
        : readDayFreeAtSeconds(group.replayHeldAtSeconds, nowSeconds);
}

/** The night `group`'s home sets up before anyone picks one: the next
 *  rise, the one the home works toward, even where the day's rise is held
 *  and its Start names when it comes free; at the top, the replay. */
export const readFirstPick = (group: Pick<BellGroup, "level">): NightPick => ({
    isRise: group.level < topLevel,
    difficulty: NightDifficulty.Standard,
    boost: BoostStep.None,
});

/** Why a picked night is none to start, including a rise at the cap or
 *  without a spark. */
export type PickRefusal = BellCallRefusal | { refusal: "at-top" | "no-spark" };

/** The night `pick` calls for `group` at Unix second `nowSeconds`, whatever
 *  its home's lantern holds toward it, or why it calls none. */
export function readPickedCall(
    group: BellGroup,
    pick: NightPick,
    nowSeconds: number,
): { call: BellCall } | PickRefusal {
    const level = readPickedLevel(group, pick);
    if (!pick.isRise) {
        if (level < 2 || !isDifficultyOpen(group, level, pick.difficulty))
            return { refusal: "not-open" };
        const freeAt = readHoldFreeAtSeconds(
            group,
            { level, isRise: false },
            nowSeconds,
        );
        return freeAt !== null
            ? {
                  refusal: "already-rung",
                  freeAtSeconds: freeAt,
              }
            : {
                  call: {
                      isRising: false,
                      level,
                      stake: {},
                      spark: null,
                      difficulty: pick.difficulty,
                  },
              };
    }
    if (group.level >= topLevel) return { refusal: "at-top" };
    if (pick.difficulty !== NightDifficulty.Standard)
        return { refusal: "not-open" };
    const freeAt = readHoldFreeAtSeconds(
        group,
        { level, isRise: true },
        nowSeconds,
    );
    if (freeAt !== null)
        return {
            refusal: "already-rung",
            freeAtSeconds: freeAt,
        };
    const spark = findSparkFor(group.sparks, level);
    if (readSparkBand(level) > 0 && spark === null)
        return { refusal: "no-spark" };
    return {
        call: {
            isRising: true,
            level,
            stake: { ...readRiseCost(level) },
            spark,
            difficulty: pick.difficulty,
        },
    };
}

/** The share of its pot a held night pays: the whole of a rise's, half of
 *  a replay's, rounded down. */
export const readPaidPot = (pot: number, isRising: boolean) =>
    isRising ? pot : Math.floor(pot / 2);
