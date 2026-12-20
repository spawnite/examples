import { topLevel, type LanternLevel } from "../lantern/lantern";
import {
    readBuiltBench,
    readChurnBench,
    readPlacingBench,
    type BuiltBench,
    type ChurnBench,
} from "../home/benchBuilt";
import { readSweepBench, type SweepBench } from "../home/benchSweep";
import type { DeepBand } from "../gathering/bands";
import { cycleSeconds, duskSeconds, nightSeconds } from "./clock";
import { readBenchGun, readNamedBenchGun } from "./benchGun";
import { readEmberRunnersBench } from "./benchEmbers";
import type { WeaponId } from "../weapons/arms";
import {
    readHomeAliveCap,
    readNightAliveCap,
    readPineAliveCap,
    requireNightKnobs,
    rosterCap,
    startingKnobs,
    type NightKnobs,
} from "./table";
import { readSceneSetting, type SceneSetting } from "../scenes/sceneTime";
import { findBotWalkOverride } from "./hunter";
import { readBenchDay, type BenchDay } from "./benchDay";
import { worldPlayerCap } from "../room";
import { readDeepBench, readDeepPartySize, readDeepBands } from "./benchDeep";
import {
    type PineBenchKnobs,
    readPineBenchKnobs,
    readPineBench,
} from "./benchPine";

/** The bench's settings. */
export interface NightBenchOptions {
    /** The built homes the bench stands before its window, `BENCH_BUILT`. */
    built?: BuiltBench;
    /** Pieces a second the bench places as a system, `BENCH_PLACING`. */
    placing?: number;
    /** Pieces a minute the bench places and takes down, `BENCH_CHURN`. */
    churn?: ChurnBench;
    /** One home's night, its pieces gone and back, `BENCH_SWEEP`. */
    sweep?: SweepBench;
    /** Whether the flames never drain, so every siege keeps fighting at
     *  its cap through the window, the worst case: true by default. */
    holdFlames?: boolean;
    /** Whether every siege creature dies the step it comes out, a defence
     *  that always holds, so a run reaches a held night's settlement
     *  without bots: false by default. */
    defend?: boolean;
    /** The most bells it rings in a night: every lit lantern's where left
     *  out. */
    sieges?: number;
    /** Whether it rings a scene's fixture lanterns too, which no player
     *  planted: true by default. */
    fixtures?: boolean;
    /** The level each lantern it rings stands at first, such as a planted
     *  one's 1 raised to the top night's; its own where left out. */
    level?: LanternLevel;
    /** The rise each home calls, in its leader's order. */
    nightLevels?: readonly number[];
    /** The defenders assigned to each home, in its leader's order. */
    homeDefenders?: readonly number[];
    /** The last bots, which walk the valley and hold no home or post. */
    day?: BenchDay;
    /** Whether it plants a home for a player who holds none, on
     *  `placeBenchHomes`' places, while its lanterns fall short of
     *  `sieges`: false by default. */
    plantHomes?: boolean;
    /** The gun it puts in each player's character's hand, loaded, which
     *  the bots fire where `BENCH_GUN` names the same: none where left
     *  out. */
    gun?: WeaponId;
    /** The players it holds every bell for: no bell rings until the room
     *  holds that many characters and each stands at its lantern's post,
     *  or the bell's window is near its end, so the bell lists each bot
     *  however long its join and its walk took. None where left out. */
    waitForPosts?: number;
    /** The bots at the Pine's plaza, `Bot 1` to `Bot n`: it rings the
     *  Pine's bell as the night's window opens, through the Play tools'
     *  own step, and holds every other bell until the Pine's gather has a
     *  bell's lead left, so the sieges' first waves open with the Pine's.
     *  Those bots hold no post and plant no home. None where left out. */
    pine?: number;
    /** Whether the homes ring first, planned and admitted without the
     *  Pine's share, and the Pine's bell rings once every home night of
     *  `sieges` runs, so its first wave meets its hold for room and then
     *  opens over the bound: the room's largest total in play. With `pine`
     *  and assigned homes; false by default. */
    homesFirst?: boolean;
    /** The bots after the Pine's that hunt the Deep, `Bot pine + 1` to
     *  `Bot pine + deep`: they hold no post and plant no home, and the
     *  homes take the bots after them. None where left out. */
    deep?: number;
    /** The number of adjacent Deep bots in one party, one where omitted. */
    deepParty?: number;
    /** The bands the Deep parties may use, all four where omitted. */
    deepBands?: readonly DeepBand[];
    /** Whether every siege it rang loops, so a row's window holds them
     *  all fighting: it rings the Pine again each time its event ends,
     *  opening the new event's first wave at once, and calls each home's
     *  siege again once its own has ended. The rest between events is
     *  skipped, and the Pine's first event keeps its gather. False by
     *  default. */
    loop?: boolean;
    /** The Pine's bots, `Bot 1` to `Bot n`, at whose feet it keeps a
     *  landed drop of the Pine's while each stands in the ward, so each
     *  one's step reads the claims' light as a runner at a drop does, as
     *  `benchEmbers.ts` says. A measuring option: none where left out. */
    emberRunners?: number;
    /** Whether the bench takes its Pine's event to its last round as soon
     *  as it is rung, through the Play tools' own step: the Warden at the
     *  tree and the last round's waves at the alive cap. With `pine`
     *  alone; false by default. */
    pineBoss?: boolean;
    /** The Pine's knobs the bench puts on each event it rings, before its
     *  first wave reads them: the opening, its top, the commons' top and
     *  the stream's health. The event's own default for each left out. */
    pineKnobs?: PineBenchKnobs;
    /** Room-wide overrides applied before the first night step. */
    nightKnobs?: BenchNightKnobs;
    /** Whether the bench's own rings, its first rings, its repeats and the
     *  sweep's, start homes inside the Pine's fight, admitted by the usual
     *  fit, as `BENCH_RING_IN_PINE=1` asks: off by default, so they wait
     *  for the event's end as a player's ring does. */
    ringInPine?: boolean;
    /** Whether the bench takes its census of the siege creatures and
     *  counts the judged shots each step, for every gauge's read: as
     *  `areBenchGaugesOn` reads it, true by default. */
    gauges?: boolean;
}

/** The level the siege bench stands each home's lantern at, so its night
 *  raises it one: the page's `?benchLevel=` or the room's `BENCH_LEVEL`,
 *  1 to 11, and 11, the top night, where neither names one. Idle bots
 *  clear no wave, so a home stands in its first, and 3 rings the night to
 *  level 4, whose first wave overfills every cap. */
export function readBenchLevel(): LanternLevel {
    const setting = readSceneSetting("benchLevel", "BENCH_LEVEL");
    if (!setting) return 11;
    const level = Number(setting.value);
    if (!/^\d+$/.test(setting.value.trim()) || level < 1 || level > 11)
        throw new Error(
            `${setting.name} names no level a night rises from: give 1 to 11, such as ${setting.isAddress ? "?benchLevel=3" : "BENCH_LEVEL=3"}.`,
        );
    return level as LanternLevel;
}

/** The second of the cycle the night bench's scene opens at: the dusk's
 *  start, or the night's where the room's `NIGHT_START=night` asks, its
 *  bells open, so a room slowed far below the wall still reaches its
 *  first wave, the bell's lead on, inside a bench's window. */
export function readNightBenchStart() {
    const setting = readSceneSetting("nightStart", "NIGHT_START");
    if (!setting) return cycleSeconds - nightSeconds - duskSeconds;
    if (setting.value === "night") return cycleSeconds - nightSeconds;
    throw new Error(
        `${setting.name} names no opening the night bench knows: leave it out for the dusk, or give ${setting.isAddress ? "?nightStart=night" : "NIGHT_START=night"}.`,
    );
}

/** The bots a night bench opened at the night's start holds its bells
 *  for, from the room's `NIGHT_DEFENDERS`: none where it opens at the
 *  dusk. A count that is no whole number from 1 is refused. */
export function readNightDefenders(): number | undefined {
    if (readNightBenchStart() !== cycleSeconds - nightSeconds) return undefined;
    const setting = readSceneSetting("nightDefenders", "NIGHT_DEFENDERS");
    if (!setting)
        throw new Error(
            "NIGHT_DEFENDERS names no count of bots the held bells wait for: give a whole number from 1, such as NIGHT_DEFENDERS=100, beside NIGHT_START=night.",
        );
    return readDefenderCount(setting);
}

/** The bots `setting` holds the bells for, a whole number from 1. */
function readDefenderCount(setting: SceneSetting) {
    const count = Number(setting.value);
    if (setting.value.trim() === "" || !Number.isInteger(count) || count < 1)
        throw new Error(
            `${setting.name} names no count of bots the held bells wait for: give a whole number from 1, such as NIGHT_DEFENDERS=100.`,
        );
    return count;
}

interface BenchHomeList {
    sieges: number;
    min: number;
    max: number;
}

/** Reads a comma-separated list and repeats it in home order. */
function readBenchHomeList(
    setting: SceneSetting | undefined,
    { sieges, min, max }: BenchHomeList,
) {
    if (!setting) return undefined;
    if (sieges < 1 || sieges > worldPlayerCap)
        throw new Error(
            `${setting.name} needs BENCH_SIEGES between 1 and ${worldPlayerCap}.`,
        );
    const entries = setting.value
        .split(",")
        .map((entry) => (/^\d+$/.test(entry.trim()) ? Number(entry) : NaN));
    if (
        entries.length > sieges ||
        entries.some(
            (entry) =>
                !Number.isSafeInteger(entry) || entry < min || entry > max,
        )
    )
        throw new Error(
            `${setting.name} needs at most ${sieges} comma-separated whole numbers from ${min} to ${max}.`,
        );
    return Array.from(
        { length: sieges },
        (_, index) => entries[index % entries.length],
    );
}

/** Whether `BENCH_WAVE_LIMIT=1` keeps a home wave's time limit in a bench
 *  room, off by default so no measured row changes. Read by every scene
 *  that builds the bench. */
export function readBenchWaveLimit() {
    const setting = readSceneSetting("benchWaveLimit", "BENCH_WAVE_LIMIT");
    if (setting && setting.value !== "1")
        throw new Error(
            `${setting.name} keeps a home wave's time limit only as 1: give ${setting.isAddress ? "?benchWaveLimit=1" : "BENCH_WAVE_LIMIT=1"}, or leave it out.`,
        );
    return setting !== undefined;
}

/** Whether `BENCH_RING_IN_PINE=1` lets the bench's own rings start homes
 *  inside the Pine's fight. Only the room reads it. */
function readBenchRingInPine() {
    const setting = readSceneSetting("benchRingInPine", "BENCH_RING_IN_PINE");
    if (setting && setting.value !== "1")
        throw new Error(
            `${setting.name} lets the bench ring its homes inside the Pine's fight only as 1: give ${setting.isAddress ? "?benchRingInPine=1" : "BENCH_RING_IN_PINE=1"}, or leave it out.`,
        );
    return setting !== undefined;
}

const nightKnobSettings = [
    ["aliveBound", "BENCH_ALIVE_BOUND"],
    ["deepBodyBound", "BENCH_DEEP_BODY_BOUND"],
    ["deepSleepReach", "BENCH_DEEP_SLEEP_REACH"],
] as const;

//  The knobs a bench room's settings write, and the wave limit a
//  configured bench turns off.
type BenchNightKnobs = Partial<
    Pick<NightKnobs, (typeof nightKnobSettings)[number][0] | "isWaveLimit">
>;

function readBenchNightKnobs(): BenchNightKnobs | undefined {
    if (typeof process === "undefined") return undefined;
    let knobs: BenchNightKnobs | undefined;
    for (const [knob, name] of nightKnobSettings) {
        const text = process.env[name];
        if (text === undefined) continue;
        const value = text.trim() === "" ? NaN : Number(text);
        try {
            requireNightKnobs({ [knob]: value });
        } catch (error) {
            if (!(error instanceof Error)) throw error;
            const reason = error.message.replace(
                " in src/night/table.ts.",
                ".",
            );
            error.message = `${name}=${text}. ${reason} Set ${name} to a supported value or unset it.`;
            throw error;
        }
        knobs = { ...knobs, [knob]: value };
    }
    return knobs;
}

/** Whether `?benchHomesFirst=1` or `BENCH_HOMES_FIRST=1` rings the homes
 *  before the Pine: only beside the bench's Pine and a home plan. */
function readHomesFirst({
    pine,
    pineBoss,
    isPlanned,
}: {
    pine: number | undefined;
    pineBoss: boolean;
    isPlanned: boolean;
}) {
    const setting = readSceneSetting("benchHomesFirst", "BENCH_HOMES_FIRST");
    if (!setting) return false;
    if (setting.value !== "1")
        throw new Error(
            `${setting.name} rings the homes before the Pine only as 1: give ${setting.isAddress ? "?benchHomesFirst=1" : "BENCH_HOMES_FIRST=1"}, or leave it out.`,
        );
    if (pine === undefined)
        throw new Error(
            `${setting.name} rings the bench's Pine after its homes: name BENCH_PINE too, such as BENCH_PINE=30.`,
        );
    if (pineBoss)
        throw new Error(
            `${setting.name} reads the Pine's first wave after its hold, which BENCH_PINE_BOSS skips: leave BENCH_PINE_BOSS out.`,
        );
    if (!isPlanned)
        throw new Error(
            `${setting.name} rings planned homes before the Pine: name BENCH_SIEGES and BENCH_HOME_DEFENDERS too, such as BENCH_SIEGES=8 and BENCH_HOME_DEFENDERS=1,2.`,
        );
    return true;
}

/** Refuses homes rung first whose nights cut their alive cap, the nights
 *  to levels 2 to 4, since the bench plans and admits each home at its
 *  full cap. */
function requireFullHomeCaps(
    defenders: readonly number[],
    levels: readonly number[],
    knobs: NightKnobs,
) {
    if (
        defenders.some(
            (count, home) =>
                readNightAliveCap(levels[home], count, knobs) !==
                readHomeAliveCap(count, knobs),
        )
    )
        throw new Error(
            "BENCH_HOMES_FIRST plans each home at its full alive cap, which the nights to levels 2 to 4 cut: give BENCH_LEVELS of 5 and up, or BENCH_LEVEL of 4 and up.",
        );
}

interface HomeAdmission {
    knobs: NightKnobs;
    held: number;
}

function requireHomeAdmission(
    defenders: readonly number[],
    admission: HomeAdmission,
) {
    const { knobs } = admission;
    const places = countHomePlaces(defenders, admission);
    if (places > knobs.aliveBound)
        throw new Error(
            `BENCH_HOME_DEFENDERS needs ${places} slots including the room's reservations. Night admission allows ${knobs.aliveBound}. Use fewer defenders or homes.`,
        );
}

export function countHomePlaces(
    defenders: readonly number[],
    { knobs, held }: HomeAdmission,
) {
    return defenders.reduce(
        (sum, count) => sum + readHomeAliveCap(count, knobs),
        held,
    );
}

/** The capacity bench's sieges, where the page's `?benchSieges=` and the
 *  room's `BENCH_SIEGES` name a count, both alike, since a page composes the
 *  same step as its room: that many planted lanterns rung a night, each at
 *  the top night and never the spawn's fixture, where every player joins.
 *  Where `?benchHomes=1` or `BENCH_HOMES=1` asks, the bench plants the homes
 *  its players lack. Where `?benchPine=` or `BENCH_PINE` names a count, alone
 *  or beside the sieges, that many bots stand at the Pine and the bench rings
 *  it, and there `NIGHT_DEFENDERS` holds the bells for that many bots at
 *  their posts. `BENCH_DEEP` sends bots into the Deep after the Pine's,
 *  or from Bot 1. `BENCH_GUN` arms the bots, the revolver where it
 *  names none, and `BENCH_EMBER_RUNNERS` keeps a drop at the feet of that
 *  many of the Pine's bots. */
export function readSiegeBench(): NightBenchOptions | undefined {
    //  The Pine's first wave no longer waits for room, so a row that
    //  still names its cap would run another case than it says.
    const hold = readSceneSetting(
        "benchPineHoldSeconds",
        "BENCH_PINE_HOLD_SECONDS",
    );
    if (hold)
        throw new Error(
            `${hold.name} is gone: the Pine's first wave opens as its gather ends and cuts the homes to the bound. Drop it, and set ${hold.isAddress ? "?benchRingInPine=1" : "BENCH_RING_IN_PINE=1"} where the bench's homes should ring inside the fight.`,
        );
    const setting = readSceneSetting("benchSieges", "BENCH_SIEGES");
    const pine = readPineBench();
    const deep = readDeepBench();
    const deepParty = readDeepPartySize(deep);
    const deepBands = readDeepBands(deep);
    const day = readBenchDay();
    const nightKnobs = readBenchNightKnobs();
    const emberRunners = readEmberRunnersBench(pine);
    const pineBoss = readSceneSetting("benchPineBoss", "BENCH_PINE_BOSS");
    if (pineBoss && pineBoss.value !== "1")
        throw new Error(
            `${pineBoss.name} takes the Pine to its boss only as 1: give ${pineBoss.isAddress ? "?benchPineBoss=1" : "BENCH_PINE_BOSS=1"}, or leave it out.`,
        );
    if (pineBoss && pine === undefined)
        throw new Error(
            `${pineBoss.name} takes the bench's Pine to its boss: name BENCH_PINE too, such as BENCH_PINE=100.`,
        );
    const pineKnobs = readPineBenchKnobs(pine);
    const loop = readSceneSetting("benchLoop", "BENCH_LOOP");
    if (loop && loop.value !== "1")
        throw new Error(
            `${loop.name} loops the bench's sieges only as 1: give ${loop.isAddress ? "?benchLoop=1" : "BENCH_LOOP=1"}, or leave it out.`,
        );
    if (loop && !setting && pine === undefined)
        throw new Error(
            `${loop.name} loops the sieges the bench rings: name BENCH_SIEGES or BENCH_PINE too, such as BENCH_PINE=40.`,
        );
    const sieges = setting ? Number(setting.value) : 0;
    if (setting && (!Number.isInteger(sieges) || sieges < 1))
        throw new Error(
            `${setting.name} rings a whole number of sieges from 1: give one such as ${setting.isAddress ? "?benchSieges=20" : "BENCH_SIEGES=20"}.`,
        );
    const homeDefenders = readBenchHomeList(
        readSceneSetting("benchHomeDefenders", "BENCH_HOME_DEFENDERS"),
        { sieges, min: 1, max: rosterCap },
    );
    // ponytail: Assigned repeats support at most seven defenders a home.
    // Lift when the clock can reconsider a full roster after another bell is removed.
    if (loop && homeDefenders?.includes(rosterCap)) {
        const defenders = loop.isAddress
            ? "?benchHomeDefenders"
            : "BENCH_HOME_DEFENDERS";
        const looping = loop.isAddress ? "?benchLoop" : "BENCH_LOOP";
        const limit = rosterCap - 1;
        throw new Error(
            `${loop.name} supports at most ${limit} defenders per assigned home. Use ${limit} or fewer in ${defenders}, or unset ${looping}.`,
        );
    }
    const nightLevels = readBenchHomeList(
        readSceneSetting("benchLevels", "BENCH_LEVELS"),
        { sieges, min: 2, max: topLevel },
    );
    if (homeDefenders || nightLevels) {
        const override =
            typeof process !== "undefined" && process.env.BENCH_HUNTERS
                ? "BENCH_HUNTERS"
                : findBotWalkOverride();
        if (override)
            throw new Error(
                `${homeDefenders ? "BENCH_HOME_DEFENDERS" : "BENCH_LEVELS"} assigns home posts. Remove ${override} so the bots can reach their posts.`,
            );
    }
    //  Read before the return for no bench, so the switch alone is loud.
    const homesFirst = readHomesFirst({
        pine,
        pineBoss: !!pineBoss,
        isPlanned: sieges > 0 && !!homeDefenders,
    });
    const built = readBuiltBench();
    const placing = readPlacingBench();
    const churn = readChurnBench();
    const sweep = readSweepBench();
    if (!setting && pine === undefined && deep === undefined && !day) {
        const alone = [
            built && "BENCH_BUILT",
            placing !== undefined && "BENCH_PLACING",
            churn && "BENCH_CHURN",
            sweep && "BENCH_SWEEP",
        ].filter(Boolean);
        if (alone.length > 0)
            throw new Error(
                `${alone.join(" and ")} run inside the night bench: name BENCH_SIEGES, BENCH_PINE, BENCH_DEEP or BENCH_DAY too, such as BENCH_SIEGES=1.`,
            );
        return nightKnobs && { sieges: 0, holdFlames: false, nightKnobs };
    }
    const homeBots = homeDefenders?.reduce((sum, count) => sum + count, 0);
    const level = readBenchLevel();
    if (homeDefenders) {
        const knobs = nightKnobs
            ? { ...startingKnobs, ...nightKnobs }
            : startingKnobs;
        const pineShare = pine === undefined ? 0 : readPineAliveCap(knobs);
        if (homesFirst)
            requireFullHomeCaps(
                homeDefenders,
                nightLevels ?? homeDefenders.map(() => level + 1),
                knobs,
            );
        requireHomeAdmission(homeDefenders, {
            knobs,
            held: knobs.boundFill + (homesFirst ? 0 : pineShare),
        });
    }
    if (day) {
        const available = day.first - 1 - (pine ?? 0) - (deep ?? 0);
        if (
            available < (homeBots ?? sieges) ||
            (homeBots !== undefined && available !== homeBots)
        )
            throw new Error(
                "BENCH_DAY leaves the wrong number of bots for the Pine, the Deep and the homes. Match MAX_PLAYERS to the total of the configured roles.",
            );
    }
    const homes = readSceneSetting("benchHomes", "BENCH_HOMES");
    const bench: NightBenchOptions = {
        ...(built && { built }),
        ...(placing !== undefined && { placing }),
        ...(churn && { churn }),
        ...(sweep && { sweep }),
        sieges,
        level,
        fixtures: false,
        plantHomes: homes?.value === "1",
        gun: readBenchGun(),
        loop: loop ? true : undefined,
        gauges: areBenchGaugesOn() ? undefined : false,
        //  `BENCH_WAVE_LIMIT=1` keeps the home waves' time limit, which a
        //  bench turns off.
        nightKnobs: { isWaveLimit: readBenchWaveLimit(), ...nightKnobs },
        ...(readBenchRingInPine() && { ringInPine: true }),
        ...(deep !== undefined && { deep }),
        ...(deepParty !== undefined && { deepParty }),
        ...(deepBands && { deepBands }),
        ...(day && { day }),
        ...(nightLevels && { nightLevels }),
        ...(homeDefenders && { homeDefenders, waitForPosts: homeBots }),
    };
    if (
        sweep &&
        !day &&
        (pine !== undefined ||
            deep !== undefined ||
            homeDefenders ||
            nightLevels)
    )
        throw new Error(
            "BENCH_SWEEP beside the bench's roles plants its home for a day bot, which holds no home or post: name BENCH_DAY too.",
        );
    if (pine === undefined) return bench;
    //  Only the Pine's bench reads the held count, so a siege bench that
    //  names it for the night bench's scene runs as it did.
    const defenders = readSceneSetting("nightDefenders", "NIGHT_DEFENDERS");
    return {
        ...bench,
        pine,
        ...(homesFirst && { homesFirst }),
        waitForPosts: homeBots ?? (defenders && readDefenderCount(defenders)),
        emberRunners,
        pineBoss: pineBoss ? true : undefined,
        pineKnobs,
    };
}

/** Whether the room's bench bots stand idle, as `BENCH_IDLE=1` says: each
 *  walks to its post or its spot, where the bell lists it, and strikes,
 *  fires and takes nothing, so with `ROOM_INVULNERABLE=1` every night stands at its cap,
 *  as the home nights' cap cases stand their bots. Refused beside
 *  `BENCH_GUN`, whose bots fire. False where it is left out. */
export function readBenchIdle(): boolean {
    const setting = readSceneSetting("benchIdle", "BENCH_IDLE");
    if (setting === undefined) return false;
    if (setting.value !== "1")
        throw new Error(
            `${setting.name} stands the bench's bots idle with 1: give ${setting.isAddress ? "?benchIdle=1" : "BENCH_IDLE=1"}, or leave it out.`,
        );
    if (readNamedBenchGun() !== undefined)
        throw new Error(
            `${setting.name} stands the bots idle, and BENCH_GUN fires: drop BENCH_GUN.`,
        );
    return true;
}

/** Whether a bench room reads every gauge of its timeline each step, as
 *  the room's `BENCH_GAUGES` and the page's `?benchGauges=` say: 1, the
 *  default, for every gauge and the census they read; 0 for the lean
 *  timeline alone, so the room runs nothing a hosted room does not but
 *  those few reads. */
export function areBenchGaugesOn(): boolean {
    const setting = readSceneSetting("benchGauges", "BENCH_GAUGES");
    if (setting === undefined || setting.value === "1") return true;
    if (setting.value === "0") return false;
    throw new Error(
        `${setting.name} turns the bench's gauges on with 1 or to the lean few with 0: give ${setting.isAddress ? "?benchGauges=0" : "BENCH_GAUGES=0"} for a row that reads the room as it is hosted, or leave it out.`,
    );
}
