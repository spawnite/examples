import type { DeepReadonly } from "@spawnite/engine/core";
import { create } from "zustand";
import { Material, type Materials } from "../gathering/resources";
import { BoostStep } from "../night/boost";
import { sumMaterials } from "../night/materials";
import { isRestingLevel } from "../night/rest";
import {
    BiteKind,
    SiegeLoss,
    SiegeStage,
    type KindBites,
    type NightBites,
    type SiegeEndStage,
} from "../night/siege";
import {
    formatWinDate,
    readAwardLine,
    readCacheLine,
    readLeadersLine,
    readStashedLine,
    readWinsLine,
} from "../board/lines";
import type { BoardMark, BoardResults, OwnColumn } from "../board/traits";
import { CacheShare } from "../pine/pay";
import { PineEnd } from "../pine/eventTrait";
import type { PineReceipt } from "../pine/receipt";
import { PayTier } from "../landmarks/pay";
import type { RolledStack } from "../pine/roll";
import { LedgerTone, type LedgerRowData } from "./Card";
import { composeStandings, type Standings } from "./standings";

//  The night's result card as data, from the night's end and a few facts
//  the page read as it ended, so a change to what a night pays changes a
//  line here and never the view. It leads with what comes back, names a
//  loss's cause and one fix, and offers one action, as wiki/ui/style.md
//  and its frames result-card-*.webp draw it. The card waits for the
//  player, as Deep Rock Galactic's mission end, Killing Floor 2's wave
//  summary and Vermintide's end screen hold for a key: a timed card went
//  before a player read why the night was lost. Every string is
//  provisional, on the play check.

/** What a result card means, which warms or chills it. */
export enum ResultTone {
    /** The light stood: warm, with sparks at the seal. */
    Held = "held",
    /** The light fell: cold and grey, the seal smoking. */
    Lost = "lost",
    /** Neither, such as a dawn that ended the night: warm and plain. */
    Ended = "ended",
}

/** A night's end: a home night's end stage, or the Pine's event's end. */
export type NightEnd =
    | { kind: "home"; stage: SiegeEndStage }
    | { kind: "pine"; end: PineEnd; isTimedOut?: boolean };

/** The facts a card reads: some taken as the night ended, the rest read
 *  live while the card shows. */
export interface ResultFacts {
    /** Whether the lantern is the local player's group's own. */
    isOwn: boolean;
    /** A home lantern placed by the scene. */
    isFixture?: boolean;
    /** The local player's own share of the night's pot, as the room sent
     *  it: a hold pays it and a loss forfeits it. */
    pot: number;
    /** Whether the bell called a rising night. */
    isRising: boolean;
    /** Whether that rise staked materials, as every rise past level 2
     *  does, and the local player rang it, whose stake it was. */
    isStaked: boolean;
    /** Whether the local player helped the night from another home, and
     *  wins a quarter of its pot. */
    isHelper?: boolean;
    /** The level the night was fought at. */
    level: number;
    /** What the night's drop paid the local player, as the room noted
     *  it: a level's first hold pays its row's find once. */
    find?: Materials;
    /** The level its lantern's group stands at now, which a held rise
     *  raises as it settles. */
    groupLevel: number;
    /** Whether the room has settled the night, after which the group's
     *  level says whether a rise was spent or given back. */
    isSettled: boolean;
    /** Seconds the bell still rests after a lost night from level 4, or
     *  0 (`src/night/rest.ts`). */
    restSeconds: number;
    /** What the night staked, which the bell card named as its cost. */
    stake: Materials;
    /** What a lost night gave back of its stake. */
    back: Materials;
    /** The boost the night's list bought, spent win or lose, whose embers
     *  `stake` holds beside the stake's: none where left out. */
    boost?: BoostStep;
    /** What ended a lost night. */
    lostTo: SiegeLoss;
    /** The wave the night ended in, and its count. */
    wave: number;
    waves: number;
    /** The flame's bites by the kind that bit. */
    bites: Readonly<NightBites>;
    /** Whether the night is the local player's own, its group's or on its
     *  roster, whom its fix teaches, never a bystander's. */
    isOwnNight: boolean;
    /** Whether one defender fought it, whose loss to the downs comes only
     *  after the night's one get-up. */
    isSolo?: boolean;
    /** What the Pine's settlement paid the local player for this event,
     *  once it reaches the page. */
    pineAward?: {
        embers: number;
        roll: readonly RolledStack[];
        waiting?: readonly RolledStack[];
        /** The roll's tier; none where nothing rolled. */
        tier?: PayTier | "";
    };
    /** The Pine's board as the local player's own ranking holds it, once
     *  it reaches the page: none for a player the Pine did not count. */
    pineBoard?: {
        results: DeepReadonly<BoardResults> | null;
        own: readonly OwnColumn[];
        share: CacheShare | "";
        stashed: readonly RolledStack[];
    };
    /** The world's record of the Pine's wins, which every page holds. */
    pineMark?: DeepReadonly<BoardMark>;
}

/** The mark beside a lost night's cause. */
export enum CauseMark {
    Flame = "flame",
    Downs = "users",
    Time = "timer",
}

/** The seal at the card's head: the level it stands at, and the one it
 *  rose from where a held rise raised it. */
export interface ResultSeal {
    from?: number;
    level: number;
    isRaised: boolean;
}

/** The card's one action, on Space. */
export interface ResultPrimary {
    label: string;
}

/** A result card, ready to draw. */
export interface ResultCard {
    title: string;
    tone: ResultTone;
    /** What ended a lost night, with its mark. */
    cause?: { mark: CauseMark; text: string };
    /** One fix for the loss. */
    fix?: string;
    seal: ResultSeal;
    /** "Home lantern level 5" under the seal. */
    headline: string;
    /** A line under the headline, such as the Pine's. */
    detail?: string;
    /** The local player's pay from the Pine, with its roll's tier, which
     *  colours it and sounds as a chest's does. */
    award?: { text: string; tier?: PayTier };
    /** Net first: the rows of what came back and what was paid. */
    ledger: LedgerRowData[];
    ledgerNote?: string;
    /** The bell's rest after a lost night from level 4. */
    rest?: { seconds: number };
    /** The Pine's standings: the player's own numbers, and the ranked
     *  columns among two or more. */
    standings?: Standings;
    /** The cache's share where it is not a full one, such as "Your half
     *  cache". */
    shareLine?: string;
    /** What of the roll went to the stash. */
    stashedLine?: string;
    /** The Pine's mark: its wins, and the last win's leaders where this
     *  fight was not that win. */
    markLines?: string[];
    primary: ResultPrimary;
}

/** "Home lantern" for the local player's own, "Their lantern" for one the
 *  player helped. Never bare "the lantern", which two cold reads took for
 *  the carried lamp. */
const readLanternWords = (facts: ResultFacts) =>
    facts.isOwn ? "Home lantern" : "Their lantern";

/** " in wave 3 of 4", or nothing before the first wave. */
const readWaveWords = (facts: ResultFacts, lead = " in") =>
    facts.wave > 0 && facts.waves > 0
        ? `${lead} wave ${facts.wave} of ${facts.waves}`
        : "";

/** What ended a lost night, with the wave it ended in. */
function readCause(facts: ResultFacts): ResultCard["cause"] {
    switch (facts.lostTo) {
        //  The last blow is never named: the fix names the kind that took
        //  the most, so the two never disagree.
        case SiegeLoss.Flame:
        case SiegeLoss.Runner:
            return {
                mark: CauseMark.Flame,
                text: `The flame went out${readWaveWords(facts)}`,
            };
        case SiegeLoss.Downs:
            return {
                mark: CauseMark.Downs,
                text: `${facts.isSolo ? "You went down again after getting up" : "Everyone was down at once"}${readWaveWords(facts, ", in")}`,
            };
        case SiegeLoss.Time:
            return {
                mark: CauseMark.Time,
                text: `Time ran out${readWaveWords(facts)}`,
            };
        default:
            return undefined;
    }
}

/** Each kind's words in the fix: its plural, what it did to the flame,
 *  and the act that counters it. */
const biteFixes: Readonly<
    Record<BiteKind, { kinds: string; did: string; act: string }>
> = {
    [BiteKind.Runner]: {
        kinds: "Runners",
        did: "reached it",
        act: "Shoot them first.",
    },
    [BiteKind.FlameBiter]: {
        kinds: "Flame-biters",
        did: "bit it",
        act: "Shoot the biters in green coats.",
    },
    [BiteKind.Heavy]: {
        kinds: "Heavies",
        did: "struck it",
        act: "Shoot them at the light's edge.",
    },
    [BiteKind.Hunter]: {
        kinds: "Hunters",
        did: "struck it",
        act: "Stay where they can reach you.",
    },
};

/** The kind that took the largest share of the flame, ties to the kind
 *  first in `biteFixes`, with its bites; null before any bite. */
export function readTopBite(
    bites: ResultFacts["bites"],
): ({ kind: BiteKind } & KindBites) | null {
    let top: ({ kind: BiteKind } & KindBites) | null = null;
    for (const kind of Object.keys(biteFixes) as BiteKind[]) {
        const each = bites[kind];
        if (each && each.count > 0 && (!top || each.share > top.share))
            top = { kind, ...each };
    }
    return top;
}

/** How many times, in words. */
const formatTimes = (count: number) =>
    count === 1 ? "once" : count === 2 ? "twice" : `${count} times`;

/** The loss's one fix for the night's own players: the downs' own, or
 *  the counter to the kind that took the largest share of the flame. */
function readFix(facts: ResultFacts): string | undefined {
    //  A night with no cause, such as a lantern gone, has nothing to fix.
    //  A wave out of time names no kind: the bites did not end it.
    if (
        !facts.isOwnNight ||
        facts.lostTo === SiegeLoss.None ||
        facts.lostTo === SiegeLoss.Time
    )
        return undefined;
    if (facts.lostTo === SiegeLoss.Downs)
        return facts.isSolo
            ? "Back away from the crowd before it reaches you."
            : "Stay near each other, so one can revive another.";
    const top = readTopBite(facts.bites);
    if (!top) return undefined;
    const words = biteFixes[top.kind];
    return `${words.kinds} ${words.did} ${formatTimes(top.count)}. ${words.act}`;
}

/** Whether a held rise raised its lantern yet: the settlement raised
 *  the group's level. */
const isRaised = (facts: ResultFacts) =>
    facts.isRising && facts.groupLevel >= facts.level;

/** The level a lantern keeps after an end that raised nothing. */
const readKeptLevel = (facts: ResultFacts) =>
    facts.groupLevel > 0
        ? facts.groupLevel
        : facts.isRising
          ? facts.level - 1
          : facts.level;

/** Whether `materials` holds any count. */
const isAny = (materials: Materials) =>
    Object.values(materials).some((count) => (count ?? 0) > 0);

/** A ledger row, or none where it holds nothing. */
const composeRow = (
    label: string,
    amounts: Materials,
    tone: LedgerTone,
    sign?: "+" | "-",
): LedgerRowData[] =>
    isAny(amounts) ? [{ label, amounts, tone, ...(sign && { sign }) }] : [];

/** The ember amount of `count`, or none. */
const ember = (count: number): Materials => (count > 0 ? { ember: count } : {});

/** Whether `facts`' night bought a boost. */
const isBoosted = (facts: ResultFacts) =>
    (facts.boost ?? BoostStep.None) !== BoostStep.None;

/** What `paid` lost of itself with `back` returned. */
function readLost(paid: Materials, back: Materials): Materials {
    const lost: Materials = {};
    for (const [material, count] of Object.entries(paid) as [
        Material,
        number,
    ][]) {
        const left = count - (back[material] ?? 0);
        if (left > 0) lost[material] = left;
    }
    return lost;
}

/** A lost home night's card. It leads with what the player put in less
 *  what the room gave that player back, the room sharing a split stake's
 *  return by what each put in, and a boost spent whole. */
function composeLost(facts: ResultFacts): ResultCard {
    const isResting = isRestingLevel(facts.level);
    const isBoost = isBoosted(facts);
    const net = facts.isStaked ? readLost(facts.stake, facts.back) : {};
    const lantern = facts.isFixture
        ? "Fixture lantern"
        : readLanternWords(facts);
    return {
        title: "Night lost",
        tone: ResultTone.Lost,
        cause: readCause(facts),
        fix: readFix(facts),
        seal: { level: readKeptLevel(facts), isRaised: false },
        headline: `${lantern} stays level ${readKeptLevel(facts)}`,
        ledger: facts.isStaked
            ? [
                  ...composeRow(
                      !isBoost
                          ? "Stake lost"
                          : facts.isRising
                            ? "Stake and boost lost"
                            : "Boost spent",
                      net,
                      LedgerTone.Lead,
                      "-",
                  ),
                  ...composeRow(
                      isBoost ? "Put in" : "The stake",
                      facts.stake,
                      LedgerTone.Plain,
                  ),
                  ...composeRow("Stake back", facts.back, LedgerTone.Plain),
              ]
            : [],
        ledgerNote: facts.isStaked
            ? !isBoost
                ? "A tenth of the stake is kept."
                : facts.isRising
                  ? "A tenth of the stake is kept, and the boost is spent."
                  : "The boost is spent, win or lose."
            : facts.pot > 0
              ? facts.isHelper
                  ? `Your quarter of the pot, ${countEmbers(facts.pot)}, is lost.`
                  : `The night's pot of ${countEmbers(facts.pot)} is lost.`
              : undefined,
        ...(isResting &&
            facts.restSeconds > 0 && {
                rest: { seconds: facts.restSeconds },
            }),
        primary: {
            label: facts.isFixture ? "Continue" : "Back to the lantern",
        },
    };
}

/** A held home night's card: a rise leads with the level, then what was
 *  won and the stake paid, since its stake is a purchase; a replay leads
 *  with half its pot. What was won is one package: the pot's embers with
 *  what a level's first hold paid, which the room notes once. */
function composeHeld(facts: ResultFacts): ResultCard {
    const raised = isRaised(facts);
    //  A held rise pays a member its pot whole, a replay half of it, and a
    //  helper a quarter of either.
    const potLabel = facts.isHelper
        ? "Your quarter of the pot"
        : facts.isRising
          ? "The night's pot"
          : "Half the night's pot";
    //  The package names the find it holds beside the pot's share.
    const find = facts.find ?? {};
    const hasFind = Object.values(find).some((count) => count > 0);
    const won = composeRow(
        hasFind ? `${potLabel} and first hold's find` : potLabel,
        sumMaterials(ember(facts.pot), find),
        LedgerTone.Lead,
        "+",
    );
    const ledger = raised
        ? [
              ...won,
              ...composeRow(
                  isBoosted(facts) ? "Stake and boost" : "The stake",
                  facts.isStaked ? facts.stake : {},
                  LedgerTone.Plain,
              ),
          ]
        : [
              ...won,
              //  A replay stakes nothing: what it took is its boost.
              ...composeRow(
                  "The boost",
                  isBoosted(facts) && facts.isStaked ? facts.stake : {},
                  LedgerTone.Plain,
              ),
          ];
    const level = raised ? facts.level : readKeptLevel(facts);
    return {
        title: "Night defended",
        tone: ResultTone.Held,
        seal: raised
            ? { from: facts.level - 1, level, isRaised: true }
            : { level, isRaised: false },
        headline: raised
            ? `${readLanternWords(facts)} level ${level}`
            : `${readLanternWords(facts)} keeps level ${level}`,
        ledger,
        primary: { label: "Continue" },
    };
}

/** A night its backstop or a restart ended unfinished: the stake back, and
 *  no pot. */
function composeEnded(facts: ResultFacts): ResultCard {
    const level = readKeptLevel(facts);
    return {
        title: "The night ended unfinished",
        tone: ResultTone.Ended,
        seal: { level, isRaised: false },
        headline: `${readLanternWords(facts)} keeps level ${level}`,
        ledger: composeRow(
            !isBoosted(facts)
                ? "Stake back"
                : facts.isRising
                  ? "Stake and boost back"
                  : "Boost back",
            facts.isStaked ? facts.stake : {},
            LedgerTone.Lead,
        ),
        primary: { label: "Continue" },
    };
}

/** Each home night's end's card. */
const homeCards: Readonly<
    Record<SiegeEndStage, (facts: ResultFacts) => ResultCard>
> = {
    [SiegeStage.Lost]: composeLost,
    [SiegeStage.Held]: composeHeld,
    [SiegeStage.Retreat]: composeEnded,
};

/** The cue the Pine's award takes, as a chest's roll does: its roll's
 *  tier; none for an award with no roll, or none yet. */
export function readAwardCue(award: ResultFacts["pineAward"]): PayTier | null {
    if (!award || award.roll.length === 0 || !award.tier) return null;
    return award.tier;
}

/** Each world's settlements whose cue has sounded, by player and end. */
const cued = new WeakMap<object, Set<string>>();

/** Whether `account`'s award in `world`, settled at `atSeconds`, sounds
 *  now: once for each settlement, however often its card mounts again, as
 *  a card the track swaps out and back or a development double mount
 *  does. */
export function takeAwardCue(
    world: object,
    account: string,
    atSeconds: number,
): boolean {
    const heard = cued.get(world) ?? new Set<string>();
    cued.set(world, heard);
    const key = `${account}:${atSeconds}`;
    if (heard.has(key)) return false;
    heard.add(key);
    return true;
}

/** The Pine's pay as a card keeps it, with the second it settled at. */
export type PinePay = {
    award: NonNullable<ResultFacts["pineAward"]>;
    atSeconds: number;
} | null;

/** The pay of the event that ended at `endedAtSeconds`. Once the card
 *  has seen it, only its waiting line follows the live receipt. */
export function readPineSettlement(
    receipt: PineReceipt | undefined,
    endedAtSeconds: number,
    kept: PinePay = null,
): PinePay {
    const own =
        receipt?.endedAtSeconds === endedAtSeconds ? receipt : undefined;
    if (kept) {
        return {
            ...kept,
            award: {
                ...kept.award,
                waiting: own ? copyStacks(own.waiting) : [],
            },
        };
    }
    if (!own) return null;
    return {
        award: {
            embers: own.embers,
            roll: copyStacks(own.roll),
            waiting: copyStacks(own.waiting),
            tier: own.rollTier,
        },
        atSeconds: own.endedAtSeconds,
    };
}

/** `stacks` copied out of the world's record. */
function copyStacks(stacks: readonly RolledStack[]) {
    return stacks.map((stack) => ({ ...stack }));
}

/** The local player's pay on the Pine's card, once the settlement reaches
 *  the page, with its roll's tier; none where it paid nothing. */
function readPineAward(facts: ResultFacts): ResultCard["award"] {
    const award = facts.pineAward;
    const text = award
        ? readAwardLine(award.embers, award.roll, award.waiting)
        : "";
    if (!text) return undefined;
    const tier = readAwardCue(award);
    return tier ? { text, tier } : { text };
}

/** Each end of the Pine's event: its title, tone, line and note. Its
 *  bell's rests are `src/pine/rules.ts`'s. */
const pineEnds: Readonly<
    Record<
        PineEnd,
        { title: string; tone: ResultTone; detail?: string; note?: string }
    >
> = {
    [PineEnd.Held]: { title: "The Pine held", tone: ResultTone.Held },
    [PineEnd.Lost]: {
        title: "The Pine's flame fell",
        tone: ResultTone.Lost,
        detail: "Its bell rests for 30 minutes.",
    },
    [PineEnd.CalledOff]: {
        title: "The Pine's event was called off",
        tone: ResultTone.Ended,
        detail: "Nobody stood in its plaza as the first wave came.",
    },
    [PineEnd.Restart]: {
        title: "The Pine's event ended",
        tone: ResultTone.Ended,
    },
    [PineEnd.NewWorld]: { title: "The Pine rests", tone: ResultTone.Ended },
};

/** The Pine's own board on its card: the standings, the cache's share
 *  where it is not full and the stash, for a player it counted, and the
 *  mark wherever the post reaches the page. */
function readPineBoard(
    end: PineEnd,
    { pineBoard: board, pineMark: mark }: ResultFacts,
): Partial<ResultCard> {
    const standings = board ? composeStandings(board.results, board.own) : null;
    const isFull =
        !board || board.share === "" || board.share === CacheShare.Full;
    const shareLine = isFull ? "" : readCacheLine(board.share, 0);
    const stashedLine = board ? readStashedLine(board.stashed) : "";
    const wins = mark ? readWinsLine(mark.wins) : "";
    //  A win's leaders are this fight's own, whom its standings name.
    const leaders =
        mark && !(end === PineEnd.Held && standings)
            ? readLeadersLine(mark.leaders)
            : "";
    const markLines = [
        ...(wins && mark
            ? [`${wins}, the last on ${formatWinDate(mark.lastWinAtSeconds)}`]
            : []),
        ...(leaders ? [leaders] : []),
    ];
    return {
        ...(standings && { standings }),
        ...(shareLine && { shareLine }),
        ...(stashedLine && { stashedLine }),
        ...(markLines.length > 0 && { markLines }),
    };
}

/** The Pine's card for `end`: its title, its line, the local player's
 *  pay and the Pine's board, with no lantern of the player's. */
function composePine(
    { end, isTimedOut }: Extract<NightEnd, { kind: "pine" }>,
    facts: ResultFacts,
): ResultCard {
    const { title, tone, detail, note } = pineEnds[end];
    const award = readPineAward(facts);
    return {
        title:
            end === PineEnd.Lost && isTimedOut
                ? "The Pine's time ran out"
                : title,
        tone,
        seal: { level: facts.level, isRaised: false },
        headline: "",
        ...(detail && { detail }),
        ...(award && { award }),
        ledger: [],
        ...(note && { ledgerNote: note }),
        ...readPineBoard(end, facts),
        primary: { label: "Continue" },
    };
}

/** The card for a night's `end`. */
export function composeResultCard(
    end: NightEnd,
    facts: ResultFacts,
): ResultCard {
    return end.kind === "pine"
        ? composePine(end, facts)
        : homeCards[end.stage](facts);
}

/** Seconds after a night's end within which a page that never saw it
 *  fought still shows its card, such as one that joined as it ended: past
 *  them, a night that page never fought ends with no card. */
export const lateCardSeconds = 4;

/** Whether a result card shows on this page now, which the lantern's
 *  window reads so it waits for the card. */
export const useResultCardShowing = create<{
    isShowing: boolean;
    /** Whether the card is on screen, rather than yielding to a window or
     *  the knockout. */
    isShown: boolean;
}>(() => ({
    isShowing: false,
    isShown: false,
}));

/** `count` embers in words: "1 ember", "29 embers". */
function countEmbers(count: number) {
    return `${count} ember${count === 1 ? "" : "s"}`;
}
