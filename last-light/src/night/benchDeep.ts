import { deepBudget, type DeepBudget } from "../deep/population";
import { Band, type DeepBand } from "../gathering/bands";
import { readSceneSetting } from "../scenes/sceneTime";
import { findBotWalkOverride, type HuntParty } from "./hunter";
import type { BenchRoles } from "./benchRoles";

const allDeepBands = [
    Band.First,
    Band.Second,
    Band.Third,
    Band.Fourth,
] as const;

interface DeepBandShare {
    count: number;
    bands?: readonly DeepBand[];
}

/** The band for the `index`th Deep party, from 1. The selected bands
 *  share the parties by their camp ceilings, or in turn without ceilings. */
export function readDeepBotBand(
    index: number,
    { count, bands = allDeepBands }: DeepBandShare,
): DeepBand {
    const ceilings = (readDeepBudgetBench() ?? deepBudget).ceilings;
    if (!ceilings) return bands[(index - 1) % bands.length];
    const total = bands.reduce((sum, band) => sum + ceilings[band], 0);
    if (total === 0 && bands !== allDeepBands)
        return bands[(index - 1) % bands.length];
    const share = (index - 0.5) / count;
    let reached = 0;
    for (const band of bands) {
        reached += ceilings[band] / total;
        if (share < reached) return band;
    }
    return bands[bands.length - 1];
}

/** How the Deep's bots walk, as `BENCH_DEEP_WALK` names it. */
export enum DeepWalk {
    /** Point to point inside the bot's band, after no shade, as a player
     *  crossing the dark: the camps it wakes stand full behind it. */
    Travel = "travel",
    /** From camp to camp, as the hundred bench's hunter: it clears what
     *  it wakes, so the ceilings' places hold emptied camps. */
    Hunt = "hunt",
}

/** The Deep's bots' walk the room's `BENCH_DEEP_WALK` names: travel where
 *  it names none. */
export function readDeepWalk(): DeepWalk {
    const setting = readSceneSetting("benchDeepWalk", "BENCH_DEEP_WALK");
    if (!setting) return DeepWalk.Travel;
    if (setting.value === DeepWalk.Travel || setting.value === DeepWalk.Hunt)
        return setting.value;
    throw new Error(
        `${setting.name} names no walk the Deep's bots know: give travel or hunt, or leave it out for travel.`,
    );
}

export function readDeepHuntParty(
    roles: BenchRoles | undefined,
): HuntParty | undefined {
    if (!roles?.deepParty || roles.deepParty === 1) return undefined;
    return { first: roles.pine + 1, count: roles.deep, size: roles.deepParty };
}

/** The bots crossing the Deep, numbered after the Pine's or from Bot 1.
 *  Refused with another setting that would replace their walk. */
export function readDeepBench(): number | undefined {
    const setting = readSceneSetting("benchDeep", "BENCH_DEEP");
    if (!setting) return undefined;
    const count = Number(setting.value);
    if (setting.value.trim() === "" || !Number.isInteger(count) || count < 1)
        throw new Error(
            `${setting.name} sends a whole number of bots into the Deep from 1: give one such as ${setting.isAddress ? "?benchDeep=30" : "BENCH_DEEP=30"}.`,
        );
    if (typeof process !== "undefined" && process.env.BENCH_HUNTERS)
        throw new Error(
            `${setting.name}: BENCH_HUNTERS takes a share of the same bots to hunt, so drop BENCH_HUNTERS.`,
        );
    const override = findBotWalkOverride();
    if (override)
        throw new Error(
            `${setting.name} sets the Deep bots' walk. Remove ${override}.`,
        );
    return count;
}

export function readDeepPartySize(deep: number | undefined) {
    const setting = readSceneSetting("benchDeepParty", "BENCH_DEEP_PARTY");
    if (!setting) return undefined;
    if (deep === undefined)
        throw new Error(`${setting.name} needs BENCH_DEEP to seat Deep bots.`);
    const size = /^\d+$/.test(setting.value.trim())
        ? Number(setting.value)
        : NaN;
    if (!Number.isSafeInteger(size) || size < 1 || size > deep)
        throw new Error(
            `${setting.name} needs a whole number from 1 to ${deep} bots per party.`,
        );
    return size;
}

export function readDeepBands(deep: number | undefined) {
    const setting = readSceneSetting("benchDeepBands", "BENCH_DEEP_BANDS");
    if (!setting) return undefined;
    if (deep === undefined)
        throw new Error(`${setting.name} needs BENCH_DEEP to seat Deep bots.`);
    const range = /^([1-4])(?:-([1-4]))?$/.exec(setting.value.trim());
    const first = Number(range?.[1]);
    const last = Number(range?.[2] ?? range?.[1]);
    if (!range || first > last)
        throw new Error(
            `${setting.name} needs a band from 1 to 4 or an ascending range such as 1-3.`,
        );
    return allDeepBands.filter((band) => band >= first && band <= last);
}

/** The Deep's budget a bench names, so one build benches each: the page's
 *  `?deepCeilings=` and the room's `DEEP_CEILINGS`, four counts for bands
 *  1 to 4 such as `40,55,50,30`, or `none` for the per-player rule; and
 *  `?deepFasterRefill=1` or `DEEP_FASTER_REFILL=1`; and `?deepTakenWait=`
 *  or `DEEP_TAKEN_WAIT`, the seconds a taken camp's cell waits, 0 for none.
 *  The game's own where none names one. */
export function readDeepBudgetBench(): DeepBudget | undefined {
    const ceilings = readSceneSetting("deepCeilings", "DEEP_CEILINGS");
    const faster = readSceneSetting("deepFasterRefill", "DEEP_FASTER_REFILL");
    const wait = readSceneSetting("deepTakenWait", "DEEP_TAKEN_WAIT");
    if (!ceilings && !faster && !wait) return undefined;
    return {
        ceilings: ceilings
            ? readDeepCeilings(ceilings.value, ceilings.name)
            : deepBudget.ceilings,
        fasterRefill: faster ? faster.value === "1" : deepBudget.fasterRefill,
        takenWaitSeconds: wait
            ? readTakenWait(wait.value, wait.name)
            : deepBudget.takenWaitSeconds,
        walkerSpacing: deepBudget.walkerSpacing,
    };
}

/** The seconds `text` names, a whole count. */
function readTakenWait(text: string, name: string) {
    const seconds = Number(text.trim());
    if (!/^\d+$/.test(text.trim()) || !Number.isSafeInteger(seconds))
        throw new Error(
            `${name} names no wait: give whole seconds, such as 30, or 0 for none.`,
        );
    return seconds;
}

/** The ceilings `text` names, `none` or four whole counts. */
function readDeepCeilings(text: string, name: string) {
    if (text === "none") return null;
    //  Digits only: Number reads an empty field as 0, a band with no camps.
    const fields = text.split(",").map((field) => field.trim());
    if (fields.length !== 4 || !fields.every((field) => /^\d+$/.test(field)))
        throw new Error(
            `${name} names no ceilings: give four whole counts for depths 1 to 4, such as 40,55,50,30, or none.`,
        );
    const counts = fields.map(Number);
    //  And a count Number reads whole: 309 nines read as Infinity.
    if (!counts.every(Number.isSafeInteger))
        throw new Error(
            `${name} names a ceiling past ${Number.MAX_SAFE_INTEGER}: give four whole counts for depths 1 to 4, such as 40,55,50,30, or none.`,
        );
    return {
        [Band.First]: counts[0],
        [Band.Second]: counts[1],
        [Band.Third]: counts[2],
        [Band.Fourth]: counts[3],
    };
}
