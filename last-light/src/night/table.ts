//  The night's table and its composer: what a siege sends for one defender
//  at each level, and how it grows with the defenders sealed on its roster.
//  Pure numbers, so a test reads a night's plan without a world. Every
//  number is an estimate the playtest tunes; the shape is the loop page's:
//  three waves at the low levels, five at the top, more of them from more
//  sides as the defenders grow, never a tougher shade.

import { inUnits, readRiseCost, type Materials } from "../gathering/resources";
import { difficultySteps, NightDifficulty } from "./difficulty";

export type { Materials } from "../gathering/resources";

/** One level's night for one defender. */
export interface NightRow {
    /** The level a held night raises the lantern to. */
    level: number;
    /** The shades in each wave, for one defender, in order. */
    waves: readonly number[];
    /** The night's casters for one defender, spread over the waves from
     *  `castersFrom` on. */
    casters: number;
    /** The first wave, from 1, casters come in: 2, or 3 at band 1; 0 for
     *  none. */
    castersFrom: number;
    /** The night's breakers for one defender, one a wave over the last
     *  waves. */
    breakers: number;
    /** The runners in each wave, for one defender, in order; none where
     *  left out. */
    runners?: readonly number[];
    /** The flame-biters in each wave, for one defender, in order; none
     *  where left out. */
    flameBiters?: readonly number[];
    /** How many times the stream's cadence the night's releases are apart;
     *  1 where left out. */
    releaseScale?: number;
    /** The creatures each wave opens with at once, in order; the stream's
     *  `opening` for a wave left out. */
    openings?: readonly number[];
    /** Each wave's `releaseScale`, in order; the row's for a wave left
     *  out. */
    releaseScales?: readonly number[];
    /** The most alive at once for one defender, a party's cap by heads cut
     *  by the same share; the home night's caps where left out. */
    alive?: number;
    /** The drop each of the host group's defenders on full pay gets on
     *  a held night of the level, beside the pot: once a player, the first
     *  time that player holds a night of the level (M-40). */
    drop: Materials;
    /** The night's authored reference pot for one defender at standard,
     *  hard and extreme: what a held night pays, whatever fell. */
    pot: NightPots;
}

/** A night's pot at each difficulty. */
export type NightPots = Readonly<Record<NightDifficulty, number>>;

/** A row's pots at standard, hard and extreme. */
const pots = (standard: number, hard: number, extreme: number): NightPots => ({
    [NightDifficulty.Standard]: standard,
    [NightDifficulty.Hard]: hard,
    [NightDifficulty.Extreme]: extreme,
});

/** The solo table: the design's twelve-level night for one defender, from the
 *  siege design. Each `pot` is the pot the
 *  night's kills filled at its counts before the stream, the design's
 *  authored reference pot, which the economy run moves. */
export const nightTable: readonly NightRow[] = [
    {
        level: 2,
        //  The teaching night: a newcomer who jogs from a near creature and
        //  hits 70% of its shots holds it, and one who hits a third holds
        //  about half. It is slow, small and few at once, with one
        //  flame-biter a wave at the most, the order's first kind. Read by
        //  test/night/firstNight.extended.test.ts and the home bench's
        //  novice.
        waves: [5, 6, 8],
        flameBiters: [0, 1, 1],
        releaseScale: 2,
        alive: 3,
        casters: 0,
        castersFrom: 0,
        breakers: 0,
        //  The first win's sulfur makes the first hot rounds at the kiln
        //  before the first burnt camp, which has the first vein.
        drop: inUnits({ ember: 2, sulfur: 4 }),
        pot: pots(34, 46, 54),
    },
    {
        level: 3,
        //  The runner's first night, beside the flame-biters met on 2. A
        //  solo meets at most 5 at once, a step up from night 2's 3 where
        //  the home cap of 8 was a cliff in play. The lower band is provisional.
        waves: [5, 6, 7],
        flameBiters: [0, 1, 1],
        runners: [0, 1, 1],
        alive: 5,
        casters: 0,
        castersFrom: 0,
        breakers: 0,
        drop: { ember: 5 },
        pot: pots(41, 53, 61),
    },
    {
        level: 4,
        //  The second tuned night, with the level's kit, as a stream. Its
        //  flame-biters come as on nights 2 and 3, to test what those
        //  taught. A solo meets at most 5 at once, a provisional band
        //  for this night.
        waves: [14, 17, 20],
        runners: [2, 3, 3],
        flameBiters: [0, 1, 1],
        alive: 5,
        casters: 0,
        castersFrom: 0,
        breakers: 0,
        drop: { ember: 7 },
        pot: pots(45, 63, 69),
    },
    {
        level: 5,
        //  The caster's first night. From here every night keeps the kinds
        //  met before it, with a runner or a flame-biter in every wave
        //  beside the hunters, and no night smaller than the one before.
        waves: [11, 13, 15, 17],
        runners: [0, 1, 1, 1],
        flameBiters: [1, 0, 1, 1],
        casters: 1,
        castersFrom: 3,
        breakers: 0,
        drop: inUnits({ blackwood: 2, ember: 2 }),
        pot: pots(57, 73, 85),
    },
    {
        level: 6,
        //  The mixing night: no new kind, the kinds met so far mixed
        //  through its waves. No heavy yet.
        waves: [12, 14, 16, 18],
        runners: [1, 1, 1, 2],
        flameBiters: [1, 1, 0, 1],
        casters: 1,
        castersFrom: 2,
        breakers: 0,
        drop: inUnits({ blackwood: 3, ember: 3 }),
        pot: pots(65, 81, 93),
    },
    {
        level: 7,
        //  The heavy's first night, in its last wave.
        waves: [12, 14, 16, 18],
        runners: [1, 1, 1, 2],
        flameBiters: [1, 1, 0, 1],
        casters: 2,
        castersFrom: 2,
        breakers: 1,
        drop: inUnits({ heartwood: 2, ember: 3 }),
        pot: pots(78, 96, 110),
    },
    {
        level: 8,
        waves: [12, 15, 17, 19],
        runners: [1, 1, 1, 2],
        flameBiters: [1, 1, 0, 1],
        casters: 2,
        castersFrom: 2,
        breakers: 1,
        drop: inUnits({ heartwood: 2, ember: 4 }),
        pot: pots(84, 104, 118),
    },
    {
        level: 9,
        //  Five waves from here.
        waves: [10, 12, 14, 16, 18],
        runners: [1, 1, 1, 2, 2],
        flameBiters: [1, 1, 0, 1, 1],
        casters: 2,
        castersFrom: 2,
        breakers: 1,
        drop: inUnits({ heartwood: 3, ember: 4 }),
        pot: pots(88, 110, 126),
    },
    {
        level: 10,
        waves: [11, 13, 15, 17, 19],
        runners: [1, 1, 1, 2, 2],
        flameBiters: [1, 1, 0, 1, 1],
        casters: 2,
        castersFrom: 2,
        breakers: 2,
        drop: inUnits({ heartwood: 3, ember: 5 }),
        pot: pots(104, 128, 146),
    },
    {
        level: 11,
        //  The runners' night: fourteen runners for a solo.
        waves: [12, 14, 16, 18, 20],
        runners: [2, 3, 3, 3, 3],
        flameBiters: [1, 1, 0, 1, 1],
        casters: 3,
        castersFrom: 2,
        breakers: 2,
        drop: inUnits({ heartwood: 4, ember: 5 }),
        pot: pots(113, 137, 157),
    },
    {
        level: 12,
        waves: [13, 16, 18, 20, 21],
        runners: [1, 1, 1, 2, 2],
        flameBiters: [1, 1, 0, 1, 1],
        casters: 3,
        castersFrom: 2,
        breakers: 2,
        drop: inUnits({ heartwood: 4, ember: 6 }),
        pot: pots(119, 145, 165),
    },
];

/** The level a group's first night rises to. */
export const firstNightLevel = 2;

/** A group's first night, the rise to level 2: the level's row eased for a
 *  newcomer, whose first wave opens with one common and two more follow,
 *  each released at 1.5 times the row's spacing, so a killed one is
 *  replaced in 12 s where the row's takes 8. Waves 2 and 3 keep the row's
 *  counts and pace. A repeat of level 2 fights the row itself.
 *  Provisional, tuned from play. */
const firstNightRow: NightRow = {
    ...readNightRow(firstNightLevel),
    waves: [3, 6, 8],
    openings: [1],
    releaseScales: [3],
};

/** The row the night to `level` fights: the first night's own where
 *  `isFirstNight`, a rise from level 1, else the level's. */
export const readNightRowFor = (level: number, isFirstNight = false) =>
    isFirstNight && Math.round(level) === firstNightLevel
        ? firstNightRow
        : readNightRow(level);

/** The row for the night that raises a lantern to `level`, clamped to the
 *  table's ends. */
export function readNightRow(level: number): NightRow {
    const first = nightTable[0].level;
    const index = Math.min(
        Math.max(Math.round(level) - first, 0),
        nightTable.length - 1,
    );
    return nightTable[index];
}

/** The pot a held night to `level` at `difficulty` pays each member on its
 *  list whole: the table's one authored number, whatever the list's
 *  length, so a member of a group wins what a solo wins. "The night's
 *  money" in the economy design: a kill that never happens does not
 *  shrink it. */
export const readNightPot = (level: number, difficulty: NightDifficulty) =>
    readNightRow(level).pot[difficulty];

/** How many times the solo table's shades each wave sends for `defenders`:
 *  S(n) = 1 + 0.75 (n - 1), so 1.75 for two and 5.5 for seven. */
export const shadeScale = (defenders: number) => 1 + 0.75 * (defenders - 1);

/** The directions a wave comes from: one for one or two defenders, then
 *  one more for every two, up to four. */
export const readLanes = (defenders: number) =>
    Math.min(Math.ceil(countDefenders(defenders) / 2), 4);

/** The elites, casters and breakers together, a siege keeps alive at once:
 *  half as many as its defenders, rounded up, so one a lane up to eight. */
export const readEliteCap = (defenders: number) =>
    Math.ceil(countDefenders(defenders) / 2);

/** At least one defender: a night nobody defends is a solo's. */
function countDefenders(defenders: number) {
    return Math.max(Math.round(defenders), 1);
}

/** One wave as the composer plans it. */
export interface WavePlan {
    /** Plain shades over every lane. */
    shades: number;
    /** Casters over every lane. */
    casters: number;
    /** Breakers over every lane. */
    breakers: number;
    /** Runners over every lane, which go for the lantern alone. */
    runners: number;
    /** Flame-biters over every lane, which go for the lantern and bite
     *  it. */
    flameBiters: number;
}

/** A whole night for one siege, sealed at its first wave. */
export interface NightPlan {
    level: number;
    defenders: number;
    lanes: number;
    /** Every creature alive at once, the elites' share included. */
    aliveCap: number;
    /** The elites alive at once, inside `aliveCap`. */
    eliteCap: number;
    waves: readonly WavePlan[];
    /** What a rise to the level costs, which a rising night's bell
     *  stakes and a held rise spends: the gathering's `readRiseCost`. */
    riseCost: Materials;
    drop: Materials;
}

/** The night that raises a lantern to `level` for `defenders` sealed on
 *  its roster, the first night's eased row where `isFirstNight`: each wave's hunters, runners, flame-biters and the night's
 *  elites the solo table's times S(n), rounded up, at least one elite a
 *  lane on a night that has any, and the lanes and the alive caps by the
 *  level and the count. A harder `difficulty` grows the hunters, runners
 *  and flame-biters by its step. */
export function composeNight(
    level: number,
    defenders: number,
    difficulty = NightDifficulty.Standard,
    knobs: Pick<NightKnobs, "soloAlive" | "isAliveCut"> = startingKnobs,
    isFirstNight = false,
): NightPlan {
    const row = readNightRowFor(level, isFirstNight);
    const counted = countDefenders(defenders);
    const lanes = readHomeLanes(row.level, counted);
    const scale = shadeScale(counted);
    const step = difficultySteps[difficulty];
    const waveCount = row.waves.length;
    const casterWaves =
        row.castersFrom > 0 ? waveCount - row.castersFrom + 1 : 0;
    //  The elites' floor of one a lane reads the group's lanes, so a solo
    //  on two sides keeps the table's one caster.
    const groupLanes = readLanes(counted);
    const casters = spreadEvenly(
        growElites(row.casters, scale, groupLanes),
        casterWaves,
    );
    const breakers = spreadEvenly(
        growElites(row.breakers, scale, groupLanes),
        row.breakers,
    );
    const waves = row.waves.map((solo, index) => {
        const casterIndex = index - (waveCount - casterWaves);
        const breakerIndex = index - (waveCount - row.breakers);
        return {
            shades: Math.ceil(solo * scale * step),
            casters: casterIndex >= 0 ? casters[casterIndex] : 0,
            breakers: breakerIndex >= 0 ? breakers[breakerIndex] : 0,
            runners: Math.ceil((row.runners?.[index] ?? 0) * scale * step),
            flameBiters: Math.ceil(
                (row.flameBiters?.[index] ?? 0) * scale * step,
            ),
        };
    });
    return {
        level: row.level,
        defenders: counted,
        lanes,
        aliveCap: readNightAliveCap(level, counted, knobs),
        eliteCap: readEliteCap(counted),
        waves,
        riseCost: readRiseCost(row.level),
        drop: row.drop,
    };
}

/** A night's elites of one kind for `solo` on the table: grown like the
 *  shades, rounded up, and at least one a lane on a night that has any. */
function growElites(solo: number, scale: number, lanes: number) {
    return solo > 0 ? Math.max(Math.ceil(solo * scale), lanes) : 0;
}

/** `count` over `slots` waves as evenly as it goes, the earlier waves
 *  taking the remainder, so the first wave that may hold one does. */
function spreadEvenly(count: number, slots: number) {
    return Array.from(
        { length: slots },
        (_, index) =>
            Math.floor(count / slots) + (index < count % slots ? 1 : 0),
    );
}

//  The ward night's numbers. Each row id names the design page's line.

/** One number for each of the Ashen's three kinds. */
export interface PerAshenKind {
    common: number;
    thrower: number;
    heavy: number;
}

/** A value the bench may move inside its range: where it starts, and the
 *  least and the most it may take. */
export interface Knob {
    readonly start: number;
    readonly min: number;
    readonly max: number;
}

/** K-2: the most defenders a roster holds; an open bell refuses the ninth. */
export const rosterCap = 8;

/** The defenders a ward number is read for: at least one, at most a full
 *  roster. */
function countRoster(defenders: number) {
    return Math.min(countDefenders(defenders), rosterCap);
}

/** K-2: the flame a night starts with for `defenders`, 100 times S(n),
 *  unrounded: 100 for a solo and 625 for eight. */
export const readFullFlame = (defenders: number) =>
    100 * shadeScale(countRoster(defenders));

/** K-2: the creatures each defender let channel the flame at once before
 *  the drain left, which the bench's model still plays. */
export const channelSlotsPerDefender = 2;

/** K-2: the creatures that could channel at once for `defenders`. */
export const readChannelSlots = (defenders: number) =>
    channelSlotsPerDefender * countRoster(defenders);

/** K-2: the creatures a ward night kept alive at once, 2n + 2, before the
 *  home's cap by heads, `readNightAliveCap`; the bench's model plays it. */
export const readWardAliveCap = (defenders: number) =>
    readChannelSlots(defenders) + 2;

/** A home night's places alive at once by heads, a heavy one head, for
 *  one to eight defenders: 8, 14, 20 and 26 to four, then 32, 36, 40 and
 *  44. A cap and never a count to fill. Past four the counts wait on the
 *  room's read at one home, and a lower cap is an edit here. */
export const homeAlive = [8, 14, 20, 26, 32, 36, 40, 44] as const;

/** A solo's places the bench and the play may try: 8 against 10. */
export const soloAlive: Knob = { start: homeAlive[0], min: 8, max: 10 };

/** The creatures a home night keeps alive at once for `defenders`, by
 *  heads: `homeAlive`, a solo's from the knobs' `soloAlive`. */
export const readHomeAliveCap = (
    defenders: number,
    knobs: Pick<NightKnobs, "soloAlive"> = startingKnobs,
) => {
    const counted = countRoster(defenders);
    return counted === 1 ? knobs.soloAlive : homeAlive[counted - 1];
};

/** The creatures the night to `level` keeps alive at once for `defenders`,
 *  by heads: the home's cap, cut to the share its row sets unless the
 *  knobs' `isAliveCut` is off. */
export function readNightAliveCap(
    level: number,
    defenders: number,
    knobs: Pick<NightKnobs, "soloAlive"> &
        Partial<Pick<NightKnobs, "isAliveCut">> = startingKnobs,
) {
    const cap = readHomeAliveCap(defenders, knobs);
    const { alive } = readNightRow(level);
    return alive === undefined || knobs.isAliveCut === false
        ? cap
        : Math.ceil((cap * alive) / homeAlive[0]);
}

/** A home night's wave is a stream: `opening` creatures at once as it
 *  opens, then one each `cadenceSeconds` while a place is free, the
 *  opening the same at every size and a party's cadence quickened by S(n).
 *  A night's row spaces it farther by its `releaseScale`, or a wave's
 *  own in `releaseScales`.
 *  Its side moves round the column after each run of `sideRuns`, so after
 *  3, then 2 and 3 in turn. Its first flame threat, a runner, caster or
 *  heavy, comes once `threatFrom` of its hunters are out, from another
 *  side. The threat after a flame-biter comes no sooner than
 *  `threatGapSeconds` after it, quickened by S(n) as the cadence is, so a
 *  solo can kill the biter before night 3's runner plants: the practiced
 *  bench bot's biter shows a median 6.5 s on the trace, 11.5 s at the
 *  75th percentile. Provisional, tuned from play. */
export const stream = {
    opening: 2,
    cadenceSeconds: 4,
    threatFrom: 0.6,
    threatGapSeconds: 14,
    sideRuns: [3, 2, 3],
} as const;

/** Metres in from the column's wall a runner comes out within. */
export const runnerSpawnDepth = 4;

/** Seconds after a wave's last creature became the one body alive, with
 *  none still to come, that every page marks it at the screen's edge. */
export const lastCreatureMarkSeconds = 5;

/** Seconds from a home night's last wave falling to its hold. */
export const heldSettleSeconds = 5;

/** A home wave's time limit on the game's clock: hidden for the longer of
 *  `leastHiddenSeconds` and its planned stream plus `pastStreamSeconds`,
 *  then a countdown shown for `shownSeconds`, red under `urgentSeconds`,
 *  at whose end the night is lost. The longest planned streams, the last
 *  waves of extreme night 12 for two and extreme night 11 for six, are
 *  175 s, so most players never see the countdown. The loss waits `graceSeconds` past 0:00, so a hit that
 *  lands on the last tick, after the night's rules read it, or a shot
 *  still in flight, clears the wave. Provisional, tuned from play. */
export const waveLimit = {
    leastHiddenSeconds: 240,
    pastStreamSeconds: 120,
    shownSeconds: 120,
    urgentSeconds: 30,
    graceSeconds: 0.5,
} as const;

/** Seconds from a home night's bell past which the hidden backstop
 *  settles a night still running as a retreat, so a fault never strands a
 *  home: 40 minutes, far past a night's length, about 6 minutes to level
 *  7 for a solo or four on the bench. No player sees it. */
export const nightBackstopSeconds = 2400;

/** The sides a home night's waves come from: one on the first night, two
 *  from the night to level 3, and one more for every two defenders past
 *  two, up to four. */
export const readHomeLanes = (level: number, defenders: number) =>
    Math.min((level >= 3 ? 2 : 1) + readLanes(defenders) - 1, 4);

/** Seconds from a home wave's last creature falling to the next wave. */
export const homeGapSeconds = 10;

/** Seconds before a home wave opens that its lanes' glow stands whole on
 *  the column's wall. */
export const laneGlowLeadSeconds = 2;

/** Metres past the light the home night's arena reaches, the column's
 *  wall: players of the night cannot leave it, and its creatures come out
 *  of it. */
export const arenaPastRim = 20;

/** Metres inside or outside the wall the arena's hold stands a
 *  character. */
export const wallMargin = 0.02;

/** Metres clear of the wall's line, on the side they stand, the arena's
 *  hold keeps every character while the wall rises, so it never rises
 *  through anyone. */
export const arenaRiseClear = 2;

/** The runner, which goes for the lantern alone: its metres a second, its
 *  health as a share of the common's at the night's tier, its fuse at the
 *  lantern, the points of the flame its burst takes, its draw scale,
 *  and the metres from the post it stops and plants at. Tune both in play.
 *  ponytail: it stands at the common's scale, since the model's hit zones
 *  on its bones need 1; zones that follow a scaled model lift it. */
export const runner = {
    //  Over the keeper's 3.75 jog and under his 6.25 sprint, the one home
    //  creature that is: a player sprints for it or shoots it.
    speed: 4.8,
    healthShare: 2 / 3,
    fuseSeconds: 1.5,
    //  Fixed points at every roster, since the bodies already scale by
    //  S(n): a third of a solo's 100, so three bursts and a bite take a
    //  solo's flame.
    burstPoints: 33,
    /** Its draw scale, the common's for now. */
    scale: 1,
    postReach: 1.4,
} as const;

/** A runner's health on the home night to `level`: two start revolver
 *  body shots or one head shot on the first night. */
export const readRunnerHealth = (level: number) =>
    Math.round(readAshenHealth(level).common * runner.healthShare);

/** A hunter that turns on the lantern strikes it for this share of the
 *  full flame every common's blow, its wind-up and its rest (`blowSeconds`
 *  below: 1 s and 1.8 s). */
export const hunterLanternBlow = { share: 0.01, intervalSeconds: 2.8 } as const;

/** The flame-biter, a common's body that goes for the lantern and bites
 *  it until it is killed, never a player: the points of the flame a bite
 *  takes, fixed at every roster as the runner's burst is, the seconds from
 *  one bite to the next, on the common's wind-up (`blowSeconds`), and the
 *  metres from the post it stops and bites at. Estimates the night bench
 *  tunes: a player who kills none loses the night to level 2, and one who
 *  kills each within 10 s of its first bite loses under 15% of the flame
 *  to them. */
export const flameBiter = {
    bitePoints: 1,
    intervalSeconds: 1.7,
    postReach: 1.4,
} as const;

/** Seconds a hunter finds no way to its player before it turns on the
 *  lantern, as at a player on a building. */
export const hunterUnreachableSeconds = 4;

/** The share of the full flame one ember heals, picked up or collected at
 *  a wave's end. */
export const emberHealShare = 0.03;

/** A solo defender gets up by themselves once a night: the seconds after
 *  going down. The get-up is a revive's, at `reviveShare` of the maximum
 *  health (`src/deep/knockout.ts`). No hit lands on the defender through
 *  the get-up's clip, which takes no move, and for `graceAfterClipSeconds`
 *  of control past it, until they fire. While they wait, the flame loses
 *  `drainShare` of its base each `drainEverySeconds`. Starting
 *  values, guesses for play. */
export const soloGetUp = {
    seconds: 5,
    graceAfterClipSeconds: 1.5,
    drainShare: 0.02,
    drainEverySeconds: 1.8,
} as const;

/** N2-14: a solo count of any kind for `defenders`, times S(n), rounded
 *  up, as the composer grows each wave. */
export const readScaledCount = (solo: number, defenders: number) =>
    Math.ceil(solo * shadeScale(countRoster(defenders)));

/** N2-18: the night whose waves bring the first heavy. */
export const firstHeavyLevel = 7;

/** N2-16: seconds from a wave's last creature falling to the next wave. */
export const wardGapSeconds = 15;

/** N2-16: seconds from the bell to the first wave at the least: the
 *  arrival's beats, then the lanes' glow, so the first creature comes out
 *  of the wall about 9 s after the bell, where 30 s left the player
 *  waiting with nothing to do. */
export const bellLeadSeconds = 9;

/** Seconds a place the room's bound frees is held for the ring waiting at
 *  the head of the queue, for a member of its home to ring it. */
//  ponytail: a guess, provisional until a play check tunes it; a full
//  room's queue leaves a place idle at most this long each time the head
//  wait does not ring.
export const bellOfferSeconds = 60;

/** N2-10: the ember drops a kill leaves, by kind. */
export const emberDropCount: Readonly<PerAshenKind> = {
    common: 1,
    thrower: 2,
    heavy: 3,
};

/** An ember drop's rules: where it lands in metres past the rim (N2-09,
 *  M-44), every kill's drawn between the two on its bearing, so a rim
 *  kill's lands at least 4 m out, out of reach from inside; how long it
 *  lies and flashes (N2-08); the pickup's reach from the feet and how many
 *  a player carries (N2-07); and the flame one banked restores (N2-06). */
export const emberDrop = {
    minPastRim: 4,
    maxPastRim: 8,
    lifeSeconds: 45,
    /** Seconds before it goes that it flashes. */
    flashSeconds: 10,
    pickupReach: 1.5,
    carry: 3,
    flame: 8,
    /** The most drops a room keeps lying or in flight at once, over every
     *  night, the oldest going out first past it: three for each creature
     *  the room's budget of 120 holds, a heavy's drop. Without it, kills at
     *  15 a second room-wide, the budget's 120 creatures each living about
     *  8 s, with 1.3 drops a kill for 45 s, keep about 880 (an estimate). */
    roomCap: 360,
} as const;

/** Ember a banked drop counts toward the economy bench's reference pot
 *  (N2-21), from which the authored pots are tuned; a night's pay never
 *  reads it. */
export const bankedEmberPot = 1;

/** K-7: the flare, two a night as built, cancels every channel and
 *  flinches every creature within `reach` metres of the rim. */
export const flare = { perNight: 2, reach: 6, flinchSeconds: 3 } as const;

/** N2-27: a defender who dies outside the ward during the night stands at
 *  the home lantern after these seconds, at this health. */
export const outsideRespawnSeconds = 10;
export const outsideRespawnHealth = 50;

/** The siege creatures a room may hold alive at once over every home
 *  night and the Pine's event, applied at the bell: a bell is admitted
 *  only while the room's planned peak fits under it. Mid-night only the
 *  Pine's first wave lowers it, cutting running home nights' caps,
 *  `cutHomeNights`. A
 *  creature costs the fleet's main thread about 0.0018 (measured on the
 *  night-cap bench, 2026-11-22). With four full rooms packed on one
 *  launch machine, the layout on, none slowed at 125 and two slowed at
 *  150 (the Fleet's four-room pack, 2026-12-09). */
export const aliveBound: Knob = { start: 125, min: 100, max: 200 };

/** The Deep's living walkers, guards and guardians, room-wide. */
const deepBodyBound: Knob = { start: 260, min: 100, max: 260 };

/** Metres from a camp's centre that keep its walkers awake. */
const deepSleepReach: Knob = { start: 90, min: 80, max: 90 };

/** Places a stand-in night holds against the room's bound, which the Play
 *  tools' step sets to fill the bound so a ring meets the wait; none in
 *  play. */
export const boundFill: Knob = { start: 0, min: 0, max: aliveBound.max };

/** Siege creatures that come out of the dark in one tick across the room,
 *  the Pine's and every home's together, so eight homes streaming on their
 *  own clocks never align their births on one tick. A birth past them waits
 *  a tick, in the siege query's order, and its stream's clock keeps its own
 *  time. */
export const spawnsPerStep = 2;

/** K-3 and M-16: the most the Pine's event keeps alive at once. */
export const pineCap: Knob = { start: 32, min: 16, max: 52 };

/** The Pine's running reservation and live cap. The fight's authored
 *  ceiling keeps bench settings above 32 from increasing it. A fractional
 *  setting rounds up, as the stream releases a whole creature below the cap. */
export const readPineAliveCap = (knobs: Pick<NightKnobs, "pineCap">) =>
    Math.min(Math.ceil(knobs.pineCap), pineCap.start);

/** The ember drop's values the bench may move: the drops by kind, and
 *  the rest of `emberDrop`. */
export interface EmberKnobs {
    readonly drops: Readonly<PerAshenKind>;
    readonly minPastRim: number;
    readonly maxPastRim: number;
    readonly lifeSeconds: number;
    readonly flashSeconds: number;
    readonly pickupReach: number;
    readonly carry: number;
    readonly flame: number;
    readonly roomCap: number;
}

/** Where a claim's light heals a player inside a home night's column while
 *  the night is fought, from the first wave's count to its end. The day, a
 *  home with no night, and the Pine's event keep the light's heal. */
export enum NightLightHeal {
    /** It heals nobody in the column while the night runs. */
    Off = "off",
    /** It heals in the count and the gaps between waves, never in a wave. */
    Gaps = "gaps",
    /** It heals as by day. */
    Heals = "heals",
}

/** The knobs' values a night runs on: the room's load of siege creatures
 *  and the ward's fixed help, read by the rules and the bench alike: the
 *  ember drop, the flare and the stand at home after a death outside. */
export interface NightKnobs {
    /** The room's bound on creatures alive, `aliveBound`. */
    readonly aliveBound: number;
    readonly deepBodyBound: number;
    readonly deepSleepReach: number;
    /** Places a stand-in night holds against the bound, `boundFill`. */
    readonly boundFill: number;
    readonly pineCap: number;
    /** A solo's places alive at once, `soloAlive`. */
    readonly soloAlive: number;
    /** Whether a night's row cuts the home cap to its `alive` share. Off,
     *  every night keeps the home cap: the bench's cap cases, which read
     *  the room's cost at it on the one night whose first wave fills it. */
    readonly isAliveCut: boolean;
    /** Whether a home wave has its time limit, `waveLimit`. Off, a wave
     *  runs until it is cleared: the bench's rooms, whose idle bots stand
     *  in waves that never end. */
    readonly isWaveLimit: boolean;
    /** A home wave's stream for a solo: `stream`'s opening, cadence and
     *  gap after a flame-biter. */
    readonly stream: {
        readonly opening: number;
        readonly cadenceSeconds: number;
        readonly threatGapSeconds: number;
    };
    readonly embers: EmberKnobs;
    readonly flare: { readonly reach: number; readonly flinchSeconds: number };
    readonly outsideStand: {
        readonly seconds: number;
        readonly health: number;
    };
    /** Where the light heals a player in a home night's column. */
    readonly lightHeal: NightLightHeal;
    /** The commons' beat on one player (`BeatKnobs`). */
    readonly beat: BeatKnobs;
    /** Metres a second a home night's hunter runs, null for
     *  `nightCommonSpeed`. */
    readonly commonSpeed: number | null;
}

/** How the commons on one player wind up, by day and by night: `slots` at
 *  once, `wideSlots` from ring `wideFromRing`, each 1 to 3. One slot keeps
 *  a ring's spacing between tells and never starts one before the last
 *  ends. Past one, a tell starts once a slot is free and `staggerSeconds`
 *  after the last began, from a side `sideRadians` round from every tell
 *  that runs. */
export interface BeatKnobs {
    readonly slots: number;
    readonly wideSlots: number;
    readonly wideFromRing: number;
    readonly staggerSeconds: number;
    readonly sideRadians: number;
}

/** The knobs a bench case writes: any of them, each group in part. */
export interface NightKnobOverrides {
    aliveBound?: number;
    deepBodyBound?: number;
    deepSleepReach?: number;
    boundFill?: number;
    pineCap?: number;
    soloAlive?: number;
    isAliveCut?: boolean;
    isWaveLimit?: boolean;
    stream?: Partial<NightKnobs["stream"]>;
    embers?: Partial<Omit<EmberKnobs, "drops">> & {
        drops?: Partial<PerAshenKind>;
    };
    flare?: Partial<NightKnobs["flare"]>;
    outsideStand?: Partial<NightKnobs["outsideStand"]>;
    lightHeal?: NightLightHeal;
    beat?: Partial<BeatKnobs>;
    commonSpeed?: number | null;
}

/** The knobs at their starts. */
export const startingKnobs: NightKnobs = {
    aliveBound: aliveBound.start,
    deepBodyBound: deepBodyBound.start,
    deepSleepReach: deepSleepReach.start,
    boundFill: boundFill.start,
    pineCap: pineCap.start,
    soloAlive: soloAlive.start,
    isAliveCut: true,
    isWaveLimit: true,
    stream: {
        opening: stream.opening,
        cadenceSeconds: stream.cadenceSeconds,
        threatGapSeconds: stream.threatGapSeconds,
    },
    embers: { drops: emberDropCount, ...emberDrop },
    flare: { reach: flare.reach, flinchSeconds: flare.flinchSeconds },
    outsideStand: {
        seconds: outsideRespawnSeconds,
        health: outsideRespawnHealth,
    },
    lightHeal: NightLightHeal.Off,
    //  Two wind-ups at once on one player, three from tier 3, staggered so
    //  three of ring 3's 0.9 s tells overlap: under 0.45 s. Guesses for
    //  the play. A side of 70 degrees, as the hold ring's places stand 20
    //  degrees apart and sway 4.5 either way: those four apart always
    //  count as two sides, so a third turn finds one, where a quarter turn
    //  held three 41% of 26 s of a crowd of eight and 70 degrees 89%.
    beat: {
        slots: 2,
        wideSlots: 3,
        wideFromRing: 3,
        staggerSeconds: 0.4,
        sideRadians: (70 * Math.PI) / 180,
    },
    commonSpeed: null,
};

/** The knobs a bench case runs on: the starts with `overrides` over them,
 *  each checked inside its range. Throws naming the knob out of range. */
export function requireNightKnobs(
    overrides: NightKnobOverrides = {},
): NightKnobs {
    const knobs: NightKnobs = {
        ...startingKnobs,
        ...overrides,
        embers: {
            ...startingKnobs.embers,
            ...overrides.embers,
            drops: {
                ...startingKnobs.embers.drops,
                ...overrides.embers?.drops,
            },
        },
        flare: { ...startingKnobs.flare, ...overrides.flare },
        outsideStand: {
            ...startingKnobs.outsideStand,
            ...overrides.outsideStand,
        },
        beat: { ...startingKnobs.beat, ...overrides.beat },
        stream: { ...startingKnobs.stream, ...overrides.stream },
    };
    requireWardHelp(knobs);
    requireBeat(knobs.beat);
    if (
        knobs.commonSpeed !== null &&
        !(knobs.commonSpeed >= 1 && knobs.commonSpeed <= 8)
    )
        throw new Error(
            `A home night's common's speed must be 1 to 8 m/s, not ${knobs.commonSpeed}.`,
        );
    requireInRange("The room's bound", knobs.aliveBound, aliveBound);
    requireInRange("The Deep's body bound", knobs.deepBodyBound, deepBodyBound);
    if (!Number.isInteger(knobs.deepBodyBound))
        throw new Error(
            `The Deep's body bound is ${knobs.deepBodyBound}. Use a whole number in src/night/table.ts.`,
        );
    requireInRange(
        "The Deep's sleep range",
        knobs.deepSleepReach,
        deepSleepReach,
    );
    requireInRange("The bound's stand-in places", knobs.boundFill, boundFill);
    requireInRange("The Pine's cap", knobs.pineCap, pineCap);
    requireInRange("A solo's alive at once", knobs.soloAlive, soloAlive);
    if (!Number.isInteger(knobs.soloAlive))
        throw new Error(
            `A solo's alive at once is ${knobs.soloAlive}: it takes a whole number in src/night/table.ts.`,
        );
    requireStream(knobs.stream);
    return knobs;
}

/** Throws where a wave's stream could not run: an opening that is not a
 *  whole 1 to 8, a cadence outside 0.5 to 30 s, or a gap after a
 *  flame-biter outside 0 to 60 s. */
function requireStream({
    opening,
    cadenceSeconds,
    threatGapSeconds,
}: NightKnobs["stream"]) {
    if (!Number.isInteger(opening) || opening < 1 || opening > 8)
        throw new Error(
            `A wave's opening is ${opening}: it takes a whole 1 to 8 in src/night/table.ts.`,
        );
    if (!(cadenceSeconds >= 0.5 && cadenceSeconds <= 30))
        throw new Error(
            `A wave's cadence is ${cadenceSeconds} s: it takes 0.5 to 30 s in src/night/table.ts.`,
        );
    if (!(threatGapSeconds >= 0 && threatGapSeconds <= 60))
        throw new Error(
            `A wave's gap after a flame-biter is ${threatGapSeconds} s: it takes 0 to 60 s in src/night/table.ts.`,
        );
}

/** Throws where the beat could not run: a slot count that is not 1, 2 or
 *  3, a wide ring that is not a whole ring, a stagger under 0.1 s, two
 *  ticks at the slowest rate, as two turns starting on one tick would tell
 *  from one side, or a side past a half turn. */
function requireBeat({
    slots,
    wideSlots,
    wideFromRing,
    staggerSeconds,
    sideRadians,
}: BeatKnobs) {
    for (const [name, count] of [
        ["The beat's slots", slots],
        ["The beat's wide slots", wideSlots],
    ] as const)
        if (!Number.isInteger(count) || count < 1 || count > 3)
            throw new Error(`${name} must be 1, 2 or 3, not ${count}.`);
    if (!Number.isInteger(wideFromRing) || wideFromRing < 1)
        throw new Error(
            `The beat's wide ring must be a whole ring from 1, not ${wideFromRing}.`,
        );
    if (!(staggerSeconds >= 0.1 && Number.isFinite(staggerSeconds)))
        throw new Error(
            `The beat's stagger must be 0.1 s or more and finite, not ${staggerSeconds}.`,
        );
    if (!(sideRadians >= 0 && sideRadians <= Math.PI))
        throw new Error(
            `The beat's side must be 0 to a half turn, not ${sideRadians}.`,
        );
}

/** The commons that may wind up on one player at once, by the ring of the
 *  one that tells. */
export const readBeatSlots = (beat: BeatKnobs, ring: number) =>
    ring >= beat.wideFromRing ? beat.wideSlots : beat.slots;

/** Throws where a value of the ward's fixed help could not run a night:
 *  one that is not a number, or below 0, a carry that is not whole and at
 *  least 1, or a band or a flash that runs backwards. The design gives
 *  these no range, so the bench may move each freely past these. */
function requireWardHelp({ embers, flare, outsideStand }: NightKnobs) {
    const values: [string, number][] = [
        ["A common's ember drops", embers.drops.common],
        ["A thrower's ember drops", embers.drops.thrower],
        ["A heavy's ember drops", embers.drops.heavy],
        ["The ember band's near edge", embers.minPastRim],
        ["The ember band's far edge", embers.maxPastRim],
        ["An ember's life", embers.lifeSeconds],
        ["An ember's flash", embers.flashSeconds],
        ["An ember's pickup reach", embers.pickupReach],
        ["An ember's flame", embers.flame],
        ["The room's cap on ember drops", embers.roomCap],
        ["The flare's reach", flare.reach],
        ["The flare's flinch", flare.flinchSeconds],
        ["The stand's delay", outsideStand.seconds],
        ["The stand's health", outsideStand.health],
    ];
    for (const [name, value] of values)
        if (!(value >= 0) || !Number.isFinite(value))
            throw new Error(
                `${name} is ${value}: it takes a number of 0 or more in src/night/table.ts.`,
            );
    if (!Number.isInteger(embers.carry) || embers.carry < 1)
        throw new Error(
            `An ember's carry is ${embers.carry}: it takes a whole number of 1 or more in src/night/table.ts.`,
        );
    if (embers.maxPastRim < embers.minPastRim)
        throw new Error(
            `The ember band runs from ${embers.minPastRim} m to ${embers.maxPastRim} m: its far edge takes a value at its near edge or past it in src/night/table.ts.`,
        );
    if (embers.flashSeconds > embers.lifeSeconds)
        throw new Error(
            `An ember's flash of ${embers.flashSeconds} s outlasts its life of ${embers.lifeSeconds} s in src/night/table.ts.`,
        );
}

function requireInRange(
    name: string,
    value: number,
    { min, max }: Pick<Knob, "min" | "max">,
) {
    if (!(value >= min && value <= max))
        throw new Error(
            `${name} is ${value}, outside its range of ${min} to ${max} in src/night/table.ts.`,
        );
}

/** R3-1: a heavy's blow on the ward: the flame it takes, and the seconds
 *  between blows. It does not grow with the group either. */
export const heavyWardBlow = { flame: 8, intervalSeconds: 4 } as const;

/** A ward night's heavy turns from the ward on a player outside it only
 *  within `turnReach` metres, and gives the
 *  player up past `leashReach`, so it never flips at one line. A shot from
 *  farther off leaves it on the ward. The leash is the game's own value
 *  (estimate). */
export const heavyWardReach = { turnReach: 6, leashReach: 8.5 } as const;

/** N2-20: ember a kill counts toward the economy bench's reference pot,
 *  by kind: the built `shadeEmber`. */
export const potEmber: Readonly<PerAshenKind> = {
    common: 1,
    thrower: 3,
    heavy: 5,
};

/** N9-01, N9-08, N9-11: each kind's health at tiers 1 to 4, the Deep's
 *  bands; tier 1's heavy is the design's, which the built band 1 lacks. */
const ashenHealth: readonly Readonly<PerAshenKind>[] = [
    //  The start revolver's 10 kills a thrower in 4 chest shots, 2 to
    //  the head.
    { common: 30, thrower: 40, heavy: 180 },
    { common: 60, thrower: 180, heavy: 360 },
    { common: 150, thrower: 450, heavy: 900 },
    { common: 375, thrower: 1125, heavy: 2250 },
];

/** N9-01: the tier a home night to `level` fields: 1 to level 6, 2 for 7
 *  and 8, 3 for 9 to 11, and 4 at 12. Tier 2 waits for night 7 so the
 *  mixing night is not harder than the heavy's first night. */
export const readAshenTier = (level: number) =>
    level <= 6 ? 1 : level <= 8 ? 2 : level <= 11 ? 3 : 4;

/** N9-01, N9-08, N9-11: each kind's health on the home night to `level`. */
export const readAshenHealth = (level: number) =>
    readTierHealth(readAshenTier(level));

/** N9-04, package R2-5: health each kind's blow takes from a player, flat
 *  at every tier: a common's blow, a thrower's brand and a heavy's blow. */
export const blowDamage: Readonly<PerAshenKind> = {
    common: 10,
    thrower: 20,
    heavy: 30,
};

/** N9-01: each kind's health at `tier`, a home night's tier or a Deep
 *  band, from 1 to 4. */
export const readTierHealth = (tier: number) =>
    ashenHealth[Math.min(Math.max(Math.round(tier), 1), 4) - 1];

/** A kind's blow's seconds: its wind-up, the tell a player reads, and its
 *  rest from the blow to its next wind-up. */
export interface BlowSeconds {
    readonly windUp: number;
    readonly rest: number;
}

/** N9-05, N9-09, N9-11: each kind's blow's seconds: a common's ring-1
 *  tell and rest (`commonBeats`), a thrower's 1.2 s throw and 4 s before
 *  the next, and a heavy's 1.2 s wind-up with the built rest. */
export const blowSeconds: Readonly<Record<keyof PerAshenKind, BlowSeconds>> = {
    common: { windUp: 1, rest: 1.8 },
    thrower: { windUp: 1.2, rest: 4 },
    heavy: { windUp: 1.2, rest: 1.2 },
};

/** A common's beat in one ring: the tell a player reads before its bite,
 *  its rest after the bite, and the least seconds from one common's tell
 *  on a player to the next one's. */
export interface CommonBeat {
    readonly tellSeconds: number;
    readonly restSeconds: number;
    readonly spacingSeconds: number;
}

/** The common's beat by ring, the design page's "Creatures in the Deep":
 *  a 1.0 s tell, 0.9 s in rings 3 and 4, a 1.8 s rest, and tells on one
 *  player spaced 1.6, 1.2, 1.0 and 0.9 s apart. A Deep common's ring is its
 *  band, a night's common's its night's tier. Each a guess for the play. */
export const commonBeats: Readonly<Record<1 | 2 | 3 | 4, CommonBeat>> = {
    1: { tellSeconds: 1, restSeconds: 1.8, spacingSeconds: 1.6 },
    2: { tellSeconds: 1, restSeconds: 1.8, spacingSeconds: 1.2 },
    3: { tellSeconds: 0.9, restSeconds: 1.8, spacingSeconds: 1 },
    4: { tellSeconds: 0.9, restSeconds: 1.8, spacingSeconds: 0.9 },
};

/** The common's beat in `ring`, held to rings 1 to 4: a fraction rounds,
 *  and a ring that is no number reads as ring 1. */
export const readCommonBeat = (ring: number): CommonBeat =>
    commonBeats[
        (Number.isNaN(ring)
            ? 1
            : Math.min(Math.max(Math.round(ring), 1), 4)) as 1 | 2 | 3 | 4
    ];

/** Metres of a common's beat, between its middle and its player's: it
 *  brakes from `brakeFrom`, tells from `plantAt`, and its bite reaches
 *  `lungeTo`. A hit in the tell pushes it back `pushBack` on the room.
 *  Through its tell it walks on along the way it faced as the tell began,
 *  keeping `plantAt` from a player who backs away, and stands for the last
 *  `coilSeconds`. Its bite strikes `arcDegrees` across that way, so a
 *  player who steps aside is missed. Provisional, for the play. */
export const commonPlant = {
    brakeFrom: 4,
    plantAt: 1.6,
    lungeTo: 2.8,
    pushBack: 0.6,
    coilSeconds: 0.4,
    arcDegrees: 60,
} as const;

/** Where a common waits for its turn on a player: a place on a ring
 *  `holdRadius` round the player, past its plant and its brake, and on
 *  rings farther out for a crowd, stepping along its ring to its place at
 *  `stepSpeed`, and half-rearing for `feintSeconds` as it takes a turn.
 *  A front of as many as may tell at once and `frontSpare` more waits at
 *  its plant instead: each that has bitten, or came within
 *  `pressFrom` of its player. The turns stay with a full front, so none
 *  walks off after its bite, until another stands `frontKeep` nearer.
 *  Provisional, for the play. */
export const commonPlaces = {
    holdRadius: 4.5,
    pressFrom: 3.6,
    frontSpare: 2,
    frontKeep: 1.5,
    stepSpeed: 1.5,
    feintSeconds: 0.3,
} as const;

/** N4-02, K-9: a guardian's slam, its blow at every fort: the health it
 *  takes from each player within its metres of the guardian's middle,
 *  so a full player survives two, after its wind-up, the tell a player
 *  steps out of, then the heavy's rest. */
export const guardianSlam = {
    damage: 35,
    radius: 3.5,
    windUpSeconds: 1.2,
    restSeconds: blowSeconds.heavy.rest,
} as const;

/** N4-02, K-9: the heart's slam, a guardian's with 50 for its damage, so
 *  a full player survives one. */
export const heartSlam = { ...guardianSlam, damage: 50 } as const;

/** N9-08: a thrower's brand: the metres it is thrown from at the most,
 *  and its metres a second, flown straight at where its target stood as
 *  the wind-up began. */
export const brandFlight = { range: 25, speed: 20 } as const;

/** The share of the speeds they were built at that the Deep's creatures run
 *  at, and that every gait changes at: the common's run of 3.2 m/s over the
 *  6.5 it was built at. */
export const creatureSpeedShare = 3.2 / 6.5;

/** The share of its built speed a creature that hunts nobody walks at: a
 *  guard on its patrol, and one walking out of a ward. */
export const creatureWalkShare = 0.75;

/** N9-07, N9-11: each kind's metres a second, in the dark and in a light
 *  alike. The common and the thrower run under the keeper's 3.75 jog and
 *  every kind over his 2.25 backward walk (`movement/speeds.ts`,
 *  `game.ts`). The Deep's run slower still (`deepRunSpeeds`).
 *  Provisional, tuned from play. */
export const ashenSpeeds: Readonly<Record<keyof PerAshenKind, number>> = {
    common: 3.2,
    thrower: 3.2,
    heavy: 2.4,
};

/** Metres a second a home night's hunter runs, every night and tier: under
 *  the kind's 3.2, which the Deep's commons and the camps' guards keep. A common then closes 20 m on a player backing away aiming,
 *  at 1.05 m/s, in 13.8 s, where 3.2 took 9.3 s. */
export const nightCommonSpeed = 2.5;

/** Metres a second a night's flame-biter runs for the lantern: over the
 *  kind's 3.2, so it crosses the 20 m from the wall to the light's rim in
 *  about 4.4 s, where 3.2 took 6.3 s. A try for the play check. */
export const flameBiterSpeed = 4.5;

/** N9-04 and M-15: the lever on every kind's blow in tiers 3 and 4, 1 at
 *  launch. Its two steps for the sitting are `blowLeverSteps`. */
export const blowLever = 1;
export const blowLeverSteps = [1.25, 1.5] as const;
/** The first tier the lever reaches. */
export const blowLeverFromTier = 3;

/** The times its blow a creature of `tier` deals: `lever` from
 *  `blowLeverFromTier`, else 1. */
export const readBlowLever = (tier: number, lever: number = blowLever) =>
    tier >= blowLeverFromTier ? lever : 1;

/** N9-15: the health a player meets a night with, the engine's character's
 *  100, which no armour raises. */
export const playerHealth = 100;

/** N9-15: the blows of each kind a player at full health survives, in
 *  every tier, which `blowDamage` and the lever at launch hold to. */
export const survivedBlows: Readonly<PerAshenKind> = {
    common: 9,
    thrower: 4,
    heavy: 3,
};

/** N2-23: seconds of one activity window: a hit, a banked ember drop or a
 *  revive inside it counts the defender active. */
export const activityWindowSeconds = 30;
