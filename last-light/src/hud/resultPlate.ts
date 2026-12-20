import type { DeepReadonly } from "@spawnite/engine/core";
import { formatClock } from "./clock";
import { readLadderRows, type LadderGive } from "../lantern/ladderRows";
import { NightRole, readHelperPay } from "../night/record";
import { rankResultRows, type NightResultRecord } from "../night/result";
import { homeColumnTitles } from "../board/lines";
import { BoardColumn } from "../board/rules";
import type { ResultFacts } from "./resultCard";
import {
    composeOwnNumbers,
    composeStandings,
    type StandingNumber,
    type Standings,
} from "./standings";
import {
    formatOrdinal,
    readCacheLine,
    readStashedLine,
    readWaitingLine,
} from "../board/lines";
import type { BoardMark, BoardResults } from "../board/traits";
import { PineEnd } from "../pine/eventTrait";
import type { PayTier } from "../landmarks/pay";
import { CacheShare } from "../pine/pay";
import type { RolledStack } from "../pine/roll";
import { pineWaves } from "../pine/rules";
import { Material } from "../gathering/resources";
import type { IconName } from "@spawnite/engine";

//  The night's result plate, the parts the result card does not hold: the
//  night's list ranked by creatures downed, with the board's columns and
//  their leaders, the four totals, and what a raised level opens. A player
//  alone reads their own numbers in place of a list of one. The card's
//  title, seal and ledger stand beside it. The Pine's win and loss take
//  the same plate, with its own stamp, totals, pay and ranked columns.

/** One row of the plate's list. */
export interface PlateRow {
    rank: number;
    /** "You" for the local player's own row. */
    name: string;
    isOwn: boolean;
    creatures: number;
    damage: number;
    /** Embers banked that restored the flame. */
    flame: number;
    revives: number;
    /** The board's columns the row ranks first in. */
    leads: readonly BoardColumn[];
    /** Embers the row won from the pot, or null on a night not held. */
    pot: number | null;
}

/** How a total reads its count. */
export enum TotalFormat {
    /** The count alone, or the count against `of`, as "4 / 4". */
    Plain = "plain",
    Percent = "percent",
    /** Seconds, read as minutes and seconds. */
    Clock = "clock",
}

/** One of the plate's four totals: its value, and the count it counts up
 *  to as the plate lands it. */
export interface PlateTotal {
    label: string;
    value: string;
    count: number;
    format: TotalFormat;
    /** What the count stands against, such as the night's waves. */
    of?: number;
}

/** `total` read at `count`, as it shows part way through its count. */
export function formatTotal(
    total: Pick<PlateTotal, "format" | "of">,
    count: number,
): string {
    if (total.format === TotalFormat.Percent) return `${count}%`;
    if (total.format === TotalFormat.Clock) return formatClock(count);
    return total.of === undefined ? `${count}` : `${count} / ${total.of}`;
}

/** A total with its value read from its count. */
const total = (
    label: string,
    count: number,
    format: TotalFormat,
    of?: number,
): PlateTotal => ({
    label,
    value: formatTotal({ format, of }, count),
    count,
    format,
    ...(of !== undefined && { of }),
});

/** The Pine's own parts of its plate. */
export interface PinePlate {
    /** What stamps under the title: a win's count in the world, or a
     *  loss's bell rest. */
    stamp: { icon: IconName; text: string } | null;
    /** Its board's ranked columns, or a player alone's numbers; null for a
     *  keeper it did not count. */
    standings: Standings | null;
    /** What it paid the local player: its embers, the cache's and the
     *  roll's together, the roll's other items and the roll's tier, which
     *  colours it; null for nothing. */
    win: { embers: number; items: RolledStack[]; tier?: PayTier } | null;
    /** The cache's share where it is not full, what went to the stash or
     *  waits for room, and on a loss the world's wins. */
    lines: string[];
}

/** The plate's own parts, ready to draw. */
export interface ResultPlate {
    rows: PlateRow[];
    /** A player alone: their own numbers, which stand in for the list. */
    own: StandingNumber[] | null;
    totals: PlateTotal[];
    /** What the raised level opens; none on a night that raised none. */
    unlocks: readonly LadderGive[];
    /** The Pine's parts, on its plate alone. */
    pine?: PinePlate;
}

/** What the plate reads beside the night's result. */
export interface PlateFacts {
    /** The local player's account. */
    account: string;
    isHeld: boolean;
    /** The local player's own pay, as the room sent it. */
    ownPot: number;
    /** What the level the night raised opens, or none. */
    gives: readonly LadderGive[];
}

/** What a night at `level` opened for a group now at `groupLevel`: the
 *  level's gifts once a held rise raised the group to it, and none for a
 *  replay or a rise not raised. */
export function readOpenedGives(
    { isRising, level }: Pick<ResultFacts, "isRising" | "level">,
    groupLevel: number,
): readonly LadderGive[] {
    if (!isRising || groupLevel < level) return [];
    return readLadderRows(groupLevel)[level - 1]?.gives ?? [];
}

/** The plate for `result` as the local player reads it. Every member of
 *  a held night wins the same share, and a helper a quarter of it, so a
 *  row's share is its role's; the local player's own is what the room
 *  paid. */
export function composeResultPlate(
    result: DeepReadonly<NightResultRecord>,
    facts: PlateFacts,
): ResultPlate {
    const rows = rankResultRows(result.rows).map((row, index) => {
        const isOwn = row.account === facts.account;
        const share =
            row.role === NightRole.Member
                ? result.potEach
                : readHelperPay(result.potEach);
        return {
            rank: index + 1,
            name: isOwn ? "You" : row.name || "A player who left",
            isOwn,
            creatures: row.creatures,
            damage: row.damage,
            flame: row.flame,
            revives: row.revives,
            leads: row.leads,
            pot: !facts.isHeld ? null : isOwn ? facts.ownPot : share,
        };
    });
    const [alone] = rows;
    return {
        rows,
        own:
            rows.length === 1 && alone.isOwn
                ? composeOwnNumbers(
                      {
                          [BoardColumn.Damage]: alone.damage,
                          [BoardColumn.Embers]: alone.flame,
                          [BoardColumn.Revives]: alone.revives,
                      },
                      {},
                      homeColumnTitles,
                  )
                : null,
        totals: [
            total(
                "Waves held",
                result.wavesHeld,
                TotalFormat.Plain,
                result.waves,
            ),
            total("Creatures downed", result.kills, TotalFormat.Plain),
            total(
                "Lowest flame",
                Math.round(result.lowestFlame * 100),
                TotalFormat.Percent,
            ),
            total("Time", Math.ceil(result.seconds), TotalFormat.Clock),
        ],
        unlocks: facts.gives,
    };
}

/** What the page counted of the Pine's fight as it ended. */
export interface PineTally {
    /** The waves it cleared, which a loss counts as held. */
    wavesCleared: number;
    kills: number;
    /** Seconds from its first wave to its end. */
    seconds: number;
}

/** What the Pine's plate reads: its end, the page's tally, what it paid
 *  and ranked the local player once that reaches the page, the Pine's own
 *  results and the world's mark of its wins, which every page holds, and
 *  the card's lines on its bell's rest and its wins. */
export interface PinePlateFacts {
    isHeld: boolean;
    /** Unix seconds it ended at, which a win's mark must reach before the
     *  stamp counts it. */
    endedAtSeconds: number;
    tally: PineTally;
    award?: ResultFacts["pineAward"];
    board?: ResultFacts["pineBoard"];
    /** The Pine's own results, as its post holds them. */
    results?: DeepReadonly<BoardResults> | null;
    mark?: DeepReadonly<BoardMark>;
    restLine: string;
    /** The card's lines on the world's wins, which a loss keeps. */
    markLines?: readonly string[];
}

/** The stamp under a Pine's title: the win's place in the world's count,
 *  once the mark counts this win, or a loss's bell rest. */
function readPineStamp({
    isHeld,
    endedAtSeconds,
    mark,
    restLine,
}: PinePlateFacts): PinePlate["stamp"] {
    if (!isHeld) return restLine ? { icon: "timer", text: restLine } : null;
    if (!mark || mark.wins <= 0 || mark.lastWinAtSeconds < endedAtSeconds)
        return null;
    return {
        icon: "trophy",
        text:
            mark.wins === 1
                ? "Its first win in this world"
                : `Its ${formatOrdinal(mark.wins)} win in this world`,
    };
}

/** What the Pine paid: the cache's embers with those its roll added, the
 *  roll's other items and its tier, or null for nothing. */
function readPineWin(award: PinePlateFacts["award"]): PinePlate["win"] {
    if (!award) return null;
    const rolledEmbers = award.roll
        .filter(({ item }) => item === Material.Ember)
        .reduce((sum, { count }) => sum + count, 0);
    const items = award.roll
        .filter(({ item }) => item !== Material.Ember)
        .map((stack) => ({ ...stack }));
    const embers = award.embers + rolledEmbers;
    if (embers <= 0 && items.length === 0) return null;
    return { embers, items, ...(award.tier && { tier: award.tier }) };
}

/** The plate for the Pine's win or loss as the local player reads it:
 *  its stamp, four totals, what it paid and its ranked columns. Its shape
 *  holds whatever reaches the page later, the pay, the board or the mark,
 *  so a reveal under way never shifts: the four totals and the three
 *  columns always stand, filled as they arrive. */
export function composePinePlate(facts: PinePlateFacts): ResultPlate {
    const { isHeld, tally, award, board } = facts;
    const standings = board ? composeStandings(board.results, board.own) : null;
    const share = board?.share ?? "";
    const counted =
        board?.results?.counted ??
        (facts.results?.end === (isHeld ? PineEnd.Held : PineEnd.Lost)
            ? facts.results.counted
            : 0);
    const lines = [
        share === "" || share === CacheShare.Full
            ? ""
            : readCacheLine(share, 0),
        board ? readStashedLine(board.stashed) : "",
        award?.waiting ? readWaitingLine(award.waiting) : "",
        ...(isHeld ? [] : (facts.markLines ?? [])),
    ].filter((line) => line !== "");
    return {
        rows: [],
        own: null,
        totals: [
            total(
                "Waves held",
                isHeld ? pineWaves : Math.min(tally.wavesCleared, pineWaves),
                TotalFormat.Plain,
                pineWaves,
            ),
            total("Creatures downed", tally.kills, TotalFormat.Plain),
            total("Keepers", counted, TotalFormat.Plain),
            total(
                "Time",
                Math.ceil(tally.seconds || (board?.results?.seconds ?? 0)),
                TotalFormat.Clock,
            ),
        ],
        unlocks: [],
        pine: {
            stamp: readPineStamp(facts),
            standings,
            win: readPineWin(award),
            lines,
        },
    };
}
