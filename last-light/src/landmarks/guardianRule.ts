import { ladder } from "../lantern/ladder";
import {
    findSparkFor,
    readBandSpark,
    readSparkBand,
    type Spark,
} from "../lantern/sparks";

//  A guardian's rules, as the final design's rulings give them (K-9, K-10,
//  R3-8, M-10, N5-02): its health by its band and the players in its
//  fight, who earns its clear, and what a clear pays. The fight's length
//  is the rule and the health its knob. Every number is a starting value,
//  for the play check. The room's systems are `guardian.ts`.

/** A guardian's band: 1 to 3 for the forts' bands, 4 for the heart. */
export type GuardianBand = 1 | 2 | 3 | 4;

/** R3-8: each band's ruled health for one player in the fight. */
export const guardianHealths: Readonly<Record<GuardianBand, number>> = {
    1: 2000,
    2: 3000,
    3: 15000,
    4: 60000,
};

/** The most players the health grows for. */
export const mostFighters = 8;

/** A knob with its value and the range the economy run turns it in. */
export interface GuardianKnob {
    value: number;
    min: number;
    max: number;
}

/** M-10: the first knob, times every guardian's ruled health. */
export const guardianHealthScale: GuardianKnob = {
    value: 1,
    min: 0.5,
    max: 2,
};

/** M-10: the second knob, the share of its health each player past the
 *  first adds. */
export const guardianFighterSlope: GuardianKnob = {
    value: 0.5,
    min: 0.35,
    max: 0.75,
};

/** The two knobs' values. */
export interface GuardianKnobs {
    healthScale: number;
    fighterSlope: number;
}

/** The knobs as ruled. */
export const guardianKnobs: GuardianKnobs = {
    healthScale: guardianHealthScale.value,
    fighterSlope: guardianFighterSlope.value,
};

/** Throws where `value` is outside `knob`'s range, naming it. A range is
 *  no type, and the economy run sets the knobs at run time. */
function requireInRange(name: string, value: number, knob: GuardianKnob) {
    if (!(value >= knob.min && value <= knob.max))
        throw new Error(
            `The guardian's ${name} is ${value}: set it from ${knob.min} to ${knob.max}.`,
        );
}

/** A guardian's health at `band` for `fighters` players in its fight, at
 *  most 8: its ruled health × (1 + slope (n − 1)). */
export function readGuardianHealth(
    band: GuardianBand,
    fighters: number,
    knobs: GuardianKnobs = guardianKnobs,
) {
    requireInRange("healthScale", knobs.healthScale, guardianHealthScale);
    requireInRange("fighterSlope", knobs.fighterSlope, guardianFighterSlope);
    const counted = Math.min(Math.max(Math.round(fighters), 1), mostFighters);
    return Math.round(
        guardianHealths[band] *
            knobs.healthScale *
            (1 + knobs.fighterSlope * (counted - 1)),
    );
}

/** `health` resized to `maximum`, keeping its fraction. */
export function resizeGuardianHealth(
    health: { current: number; maximum: number },
    maximum: number,
) {
    const fraction = health.maximum > 0 ? health.current / health.maximum : 1;
    //  A living guardian keeps at least 1, so a resize never fells it.
    const current = Math.round(fraction * maximum);
    return {
        current: health.current > 0 ? Math.max(1, current) : 0,
        maximum,
    };
}

/** K-9: seconds a touch keeps a player in the fight. */
export const fightSeconds = 30;

/** One player's last touch of a guardian: a hit on it, or its hit on the
 *  player. */
export interface FightTouch {
    player: string;
    /** The player's group's key, or the player's own where none. */
    group: string;
    atSeconds: number;
}

/** A guardian's fight: each player's last touch within the count's
 *  30 s, and the players counted, which only rises. Its credit is the
 *  camp's rule (`credit.ts`). */
export interface GuardianFight {
    touches: readonly FightTouch[];
    fighters: number;
}

/** `fight` with `touch` as its player's last. */
export function noteFightTouch(
    fight: GuardianFight,
    touch: FightTouch,
): GuardianFight {
    const touches = fight.touches.filter(
        (each) =>
            each.player !== touch.player &&
            each.atSeconds > touch.atSeconds - fightSeconds,
    );
    return { ...fight, touches: [...touches, touch] };
}

/** `fight` with its count raised to the players who touched it in the
 *  last 30 s, where that is more. */
export function countFighters(
    fight: GuardianFight,
    nowSeconds: number,
): GuardianFight {
    let count = 0;
    for (const touch of fight.touches)
        if (touch.atSeconds > nowSeconds - fightSeconds) count++;
    return count > fight.fighters ? { ...fight, fighters: count } : fight;
}

/** One player who earns a clear, with the group it earns it for. */
export interface ClearCredit {
    player: string;
    group: string;
}

/** Minutes after its fall a guardian returns, by its ring: the design's
 *  5, 10, 15 and 15. */
const guardianReturnMinutes: Readonly<Record<GuardianBand, number>> = {
    1: 5,
    2: 10,
    3: 15,
    4: 15,
};

/** Seconds after its fall a guardian of `band` returns. */
export function readGuardianReturnSeconds(band: GuardianBand) {
    return guardianReturnMinutes[band] * 60;
}

/** Seconds before its return its tell runs. */
export const guardianTellSeconds = 10;

/** What a site's guardian keeps across a restart: its fall, and each
 *  group that cleared it once. */
export interface GuardianRecord {
    site: string;
    /** The Unix second it last fell, -1 for never. */
    fellAtSeconds: number;
    /** Whether it has stood again since that fall. Older records owe a return. */
    hasReturned?: boolean;
    clearedGroups: readonly string[];
}

/** A site's record before its guardian's first fall. */
export function createGuardianRecord(site: string): GuardianRecord {
    return { site, fellAtSeconds: -1, hasReturned: false, clearedGroups: [] };
}

/** What a crediting group holds, which a later clear's spark reads. */
export interface ClearGroup {
    group: string;
    level: number;
    sparks: readonly Spark[];
}

/** What one fall asks of the rule. */
export interface GuardianClearOptions {
    nowSeconds: number;
    band: GuardianBand;
    credits: readonly ClearCredit[];
    /** Each crediting group's level and sparks. A key missing here, a lone
     *  player's, has no group to hold a spark. */
    groups: readonly ClearGroup[];
}

/** The rule's answer: the sparks paid, and the record after the fall.
 *  What each credited player takes is the fort's chest (`pay.ts`). */
export interface GuardianClearResult {
    sparks: { group: string; spark: Spark }[];
    record: GuardianRecord;
}

/** The next level from `level` whose rise needs a spark: 4 from levels 1
 *  to 3, the next level after, and null at the top, which rises no more. */
function readNextSparkLevel(level: number) {
    if (level >= ladder.length) return null;
    let next = Math.floor(level) + 1;
    while (readSparkBand(next) === 0 && next < ladder.length) next++;
    return next;
}

/** Whether a clear pays `held` the guardian's `spark`: the group holds
 *  none its next spark-gated rise can use, and this one serves it. */
export function isClearSparkDue(
    held: Pick<ClearGroup, "level" | "sparks">,
    spark: Spark,
) {
    const next = readNextSparkLevel(held.level);
    return (
        next !== null &&
        findSparkFor(held.sparks, next) === null &&
        findSparkFor([spark], next) !== null
    );
}

/** Judges one fall: every clear, first or later, pays one spark of the
 *  band to each crediting group that holds none its next spark-needing
 *  rise can use and whose rise this band's serves, however many of its
 *  members it credits. */
export function judgeGuardianClear(
    record: GuardianRecord,
    clear: GuardianClearOptions,
): GuardianClearResult {
    const spark = readBandSpark(clear.band);
    const cleared = [...record.clearedGroups];
    const sparks: GuardianClearResult["sparks"] = [];
    const firstGroups = new Set<string>();
    for (const { group } of clear.credits) {
        if (sparks.some((each) => each.group === group)) continue;
        if (firstGroups.has(group)) continue;
        const held = clear.groups.find((each) => each.group === group);
        if (!cleared.includes(group)) {
            firstGroups.add(group);
            cleared.push(group);
        }
        if (!held) continue;
        if (isClearSparkDue(held, spark)) sparks.push({ group, spark });
    }
    return {
        sparks,
        record: {
            site: record.site,
            fellAtSeconds: clear.nowSeconds,
            hasReturned: false,
            clearedGroups: cleared,
        },
    };
}
