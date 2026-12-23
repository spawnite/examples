import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    findController,
    isPlayer,
    PlayerTrait,
    Reach,
    readEach,
    readPlayerId,
    readTrait,
    Role,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isInActiveCourt } from "../arena/courts";
import { findMatchEntity } from "./matchState";
import type { PointReason } from "./referee";
import { Side, SideTrait } from "./sides";

//  The match's scoreboard counts: one row for each player that drove a
//  seat, and one for each seat's bot, and five columns, each standing for
//  one of Rocket League's. Points for goals: a point the side won, to the
//  side's last car on the ball. Aces: a serve point no receiver touched,
//  to the server. Smashes for shots: a heavy hit the ball crossed the
//  net after, before any other touch, or that won the point. Blocks for
//  saves: the referee's blocks, one a contact. Sets for assists: sets
//  made. Rocket League's action point score is left out, as no rule here
//  weighs one against another.

/** A scoreboard with no rows. */
export function newMatchStats() {
    return {
        /** Each row's player id. */
        ids: [] as string[],
        names: [] as string[],
        sides: [] as Side[],
        isBots: [] as boolean[],
        points: [] as number[],
        aces: [] as number[],
        smashes: [] as number[],
        blocks: [] as number[],
        sets: [] as number[],
    };
}

/** The match's scoreboard, on the match's entity, for every page: the
 *  rows index for index across the lists, in the order each driver first
 *  took a seat. */
export const MatchStatsTrait = defineTrait("courtMatchStats", newMatchStats, {
    reach: Reach.Everyone,
});

/** What the count follows between a serve and its point, for the room
 *  alone: each side's last driver on the ball, the server, and whether
 *  anyone touched the ball after the serve's own touch. */
export const StatsCountTrait = defineTrait(
    "courtStatsCount",
    {
        orangeLast: "",
        blueLast: "",
        servingSide: null as Side | null,
        serverId: "",
        isReceived: false,
        /** The heavy hit waiting for the ball to cross the net, by its row
         *  and side. */
        smashId: "",
        smashSide: null as Side | null,
        /** The row of the last touch, where it was a block. */
        blockId: "",
    },
    { reach: Reach.Authority },
);

/** The scoreboard's record, as a page or the room reads it. */
export interface MatchStats {
    readonly ids: readonly string[];
    readonly names: readonly string[];
    readonly sides: readonly Side[];
    readonly isBots: readonly boolean[];
    readonly points: readonly number[];
    readonly aces: readonly number[];
    readonly smashes: readonly number[];
    readonly blocks: readonly number[];
    readonly sets: readonly number[];
}

/** The count's record between a serve and its point. */
export interface StatsCount {
    orangeLast: string;
    blueLast: string;
    servingSide: Side | null;
    serverId: string;
    isReceived: boolean;
    smashId: string;
    smashSide: Side | null;
    blockId: string;
}

/** One thing the scoreboard counts. */
export type StatsEvent =
    | { kind: "seat"; id: string; name: string; side: Side; isBot: boolean }
    | { kind: "serve"; id: string; side: Side }
    | {
          kind: "touch";
          id: string;
          side: Side;
          isBlock: boolean;
          isSet: boolean;
          isHeavy: boolean;
          /** The referee called the touch a fault, so it counts nothing. */
          isFault: boolean;
      }
    | { kind: "cross" }
    | { kind: "point"; side: Side; reason: PointReason };

/** Whether a touch on `side` comes after the serve's own touch, which
 *  spoils an ace: any touch of the other side's, or a second of the
 *  serving side's. */
function isAfterServe(count: StatsCount, side: Side): boolean {
    if (count.servingSide === null) return false;
    if (side !== count.servingSide) return true;
    return (side === Side.Orange ? count.orangeLast : count.blueLast) !== "";
}

/** The counted columns. */
type Column = "points" | "aces" | "smashes" | "blocks" | "sets";

/** A count with no serve. */
export const idleStatsCount: StatsCount = {
    orangeLast: "",
    blueLast: "",
    servingSide: null,
    serverId: "",
    isReceived: false,
    smashId: "",
    smashSide: null,
    blockId: "",
};

/** `stats` with one more in `id`'s `column`, or `stats` itself where no
 *  row has `id`. */
function bump(stats: MatchStats, id: string, column: Column): MatchStats {
    const at = stats.ids.indexOf(id);
    if (at < 0) return stats;
    const values = [...stats[column]];
    values[at] = (values[at] ?? 0) + 1;
    return { ...stats, [column]: values };
}

/** The scoreboard and the count after `event`, each a copy where it
 *  changed: a driver's first seat adds a row, and a count goes to the
 *  row whose id it names, where one exists. */
export function tallyStats(
    stats: MatchStats,
    count: StatsCount,
    event: StatsEvent,
): { stats: MatchStats; count: StatsCount } {
    switch (event.kind) {
        case "seat": {
            if (stats.ids.includes(event.id)) return { stats, count };
            return {
                stats: {
                    ids: [...stats.ids, event.id],
                    names: [...stats.names, event.name],
                    sides: [...stats.sides, event.side],
                    isBots: [...stats.isBots, event.isBot],
                    points: [...stats.points, 0],
                    aces: [...stats.aces, 0],
                    smashes: [...stats.smashes, 0],
                    blocks: [...stats.blocks, 0],
                    sets: [...stats.sets, 0],
                },
                count,
            };
        }
        case "serve":
            return {
                stats,
                count: {
                    ...idleStatsCount,
                    servingSide: event.side,
                    serverId: event.id,
                },
            };
        case "touch": {
            if (event.isFault) return { stats, count };
            let next = stats;
            //  Two block launches in one contact are one block.
            if (event.isBlock && count.blockId !== event.id)
                next = bump(next, event.id, "blocks");
            if (event.isSet) next = bump(next, event.id, "sets");
            const lastKey =
                event.side === Side.Orange ? "orangeLast" : "blueLast";
            //  A block stops an attack, so it arms no smash.
            const isSmash = event.isHeavy && !event.isBlock;
            return {
                stats: next,
                count: {
                    ...count,
                    //  An idle car has no row, so the side's last driver
                    //  keeps the point.
                    [lastKey]: event.id === "" ? count[lastKey] : event.id,
                    smashId: isSmash ? event.id : "",
                    smashSide: isSmash ? event.side : null,
                    blockId: event.isBlock ? event.id : "",
                    isReceived:
                        count.isReceived || isAfterServe(count, event.side),
                },
            };
        }
        case "cross":
            //  A heavy hit counts once the ball crosses the net after it.
            if (count.smashSide === null) return { stats, count };
            return {
                stats: bump(stats, count.smashId, "smashes"),
                count: { ...count, smashId: "", smashSide: null },
            };
        case "point": {
            let next = stats;
            const last =
                event.side === Side.Orange ? count.orangeLast : count.blueLast;
            if (last !== "") next = bump(next, last, "points");
            //  A heavy hit that won the point crossed.
            if (count.smashSide === event.side)
                next = bump(next, count.smashId, "smashes");
            if (
                event.side === count.servingSide &&
                !count.isReceived &&
                count.serverId !== ""
            )
                next = bump(next, count.serverId, "aces");
            return { stats: next, count: idleStatsCount };
        }
    }
}

/** Whom the point `side` wins is credited to, read before the count
 *  clears, from the side's last counted driver's row: the player id, empty
 *  for a bot's row, and the name as the match shows it, a bot's included.
 *  Both are empty where no driver of the side has touched yet. */
export function readPointCredit({
    stats,
    count,
    side,
}: {
    stats: MatchStats;
    count: StatsCount;
    side: Side;
}): { playerId: string; name: string } {
    const last = side === Side.Orange ? count.orangeLast : count.blueLast;
    const at = stats.ids.indexOf(last);
    if (last === "" || at < 0) return { playerId: "", name: "" };
    const isBot = stats.isBots[at] ?? false;
    return {
        playerId: isBot ? "" : readRowPlayer(last),
        name: readMatchName(stats.names[at] ?? "", isBot),
    };
}

/** A bot's own tag at a name's end, such as "Kai (bot)". */
const botTag = /\s*\(bot\)$/i;

/** A driver's name as the match shows it: a bot by its name alone, as
 *  Rocket League's bots play under their names, and a player's whole. */
export function readMatchName(name: string, isBot: boolean): string {
    return isBot ? name.replace(botTag, "") : name;
}

/** Counts `event` on the match's entity. */
export function countStats(
    step: AuthoritativeStep,
    match: Entity,
    event: StatsEvent,
) {
    const stats = match.get(MatchStatsTrait);
    const count = match.get(StatsCountTrait);
    if (!stats || !count) return;
    const next = tallyStats(stats, count, event);
    if (next.stats !== stats)
        setTrait(step, match, MatchStatsTrait, {
            ids: [...next.stats.ids],
            names: [...next.stats.names],
            sides: [...next.stats.sides],
            isBots: [...next.stats.isBots],
            points: [...next.stats.points],
            aces: [...next.stats.aces],
            smashes: [...next.stats.smashes],
            blocks: [...next.stats.blocks],
            sets: [...next.stats.sets],
        });
    if (next.count !== count)
        setTrait(step, match, StatsCountTrait, next.count);
}

/** Clears the scoreboard for a new match. */
export function clearStats(step: AuthoritativeStep, match: Entity) {
    addOrSetTrait(step, match, MatchStatsTrait, newMatchStats());
    addOrSetTrait(step, match, StatsCountTrait, idleStatsCount);
}

/** The row id of `player` on `side`: a player who comes back on the
 *  other side counts in a row of that side's. */
export function readRowId(player: string, side: Side): string {
    return `${player}@${side}`;
}

/** The side a player who comes back to the match played on: their side in
 *  a private match, by `privateSides`, where players choose and may change
 *  it, else the side of their first scoreboard row, which is the side the
 *  match opened them on. Null for a player the match has not seated. */
export function readReturningSide(
    {
        stats,
        privateSides,
    }: {
        stats: Pick<MatchStats, "ids" | "sides">;
        privateSides?: Readonly<Record<string, Side>>;
    },
    playerId: string,
): Side | null {
    if (privateSides && Object.hasOwn(privateSides, playerId))
        return privateSides[playerId];
    return (
        stats.sides.find(
            (side, at) => stats.ids[at] === readRowId(playerId, side),
        ) ?? null
    );
}

/** The player id a row belongs to, or the row's own id for a bot's. */
export function readRowPlayer(id: string): string {
    const at = id.lastIndexOf("@");
    const side = id.slice(at + 1);
    return at >= 0 && (side === Side.Orange || side === Side.Blue)
        ? id.slice(0, at)
        : id;
}

/** The id the scoreboard counts `car` under: its driver's player id on
 *  its side, a bot's seat, since the room gives bots their ids by seat
 *  and a seat's later bot would take an earlier one's, or null for an
 *  idle car no one drives. */
export function readStatsId(world: World, car: Entity): string | null {
    const driver = findController(world, car);
    if (!driver || !isPlayer(driver)) return null;
    const place = car.get(SideTrait);
    if (!place) return null;
    if (readTrait(driver, PlayerTrait)?.role !== Role.Bot)
        return readRowId(readPlayerId(driver), place.side);
    return `bot:${place.side}:${place.seat}`;
}

/** Adds a row for `car`'s driver, where it has none. */
export function seatStats(
    step: AuthoritativeStep,
    match: Entity,
    car: Entity,
    side: Side,
) {
    const id = readStatsId(step.world, car);
    const driver = findController(step.world, car);
    const player = driver ? readTrait(driver, PlayerTrait) : undefined;
    if (id === null || !player) return;
    if (match.get(MatchStatsTrait)?.ids.includes(id)) return;
    countStats(step, match, {
        kind: "seat",
        id,
        name: player.name,
        side,
        isBot: player.role === Role.Bot,
    });
}

/** The winning side's best player, for the mark beside the name: the most
 *  Points and Blocks together, then the most Smashes, and null where the
 *  top rows tie on both or no row is on the side. Sets stay out, since a
 *  press count is easy to run up. */
export function readBestPlayer(stats: MatchStats, winner: Side): string | null {
    let best: string | null = null;
    let bestScore = -1;
    let bestSmashes = -1;
    let isTied = false;
    for (let at = 0; at < stats.ids.length; at++) {
        if (stats.sides[at] !== winner) continue;
        const score = (stats.points[at] ?? 0) + (stats.blocks[at] ?? 0);
        const smashes = stats.smashes[at] ?? 0;
        if (
            score > bestScore ||
            (score === bestScore && smashes > bestSmashes)
        ) {
            best = stats.ids[at] ?? null;
            bestScore = score;
            bestSmashes = smashes;
            isTied = false;
        } else if (score === bestScore && smashes === bestSmashes)
            isTied = true;
    }
    return isTied ? null : best;
}

const sided = createQuery(SideTrait);

/** The seat of `side`'s best player's car, by `readBestPlayer`, or null
 *  where the match has no stats or no one best player. */
export function readBestSeat(world: World, side: Side): number | null {
    const match = findMatchEntity(world);
    const stats = match ? readTrait(match, MatchStatsTrait) : undefined;
    const best = stats ? readBestPlayer(stats, side) : null;
    if (best === null) return null;
    let seat: number | null = null;
    readEach(world, sided, ([place], car) => {
        if (
            place.side === side &&
            isInActiveCourt(world, car) &&
            readStatsId(world, car) === best
        )
            seat = place.seat;
    });
    return seat;
}
