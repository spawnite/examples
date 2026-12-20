import {
    addOrSetTrait,
    readGameSeconds,
    readPlayerId,
    readPlayers,
    type Authority,
    type Entity,
    type TickSource,
    type World,
} from "@spawnite/engine/core";
import { LessonsSeenTrait, readLessonsSeen } from "../hud/lessons";
import { bellLeadSeconds } from "./table";

//  The card before the first wave of a player's first night: what the
//  night is and what holding it gives, while the dark arrives. The room
//  holds the first wave for it while a listed defender has not seen it,
//  and marks it seen on each of them as the wave opens, so a lost first
//  night's retry starts at the bell's own lead. A defender who saw it
//  already, in this world or another, meets the lead's own line.

/** The level a player's first night raises a lantern to. */
export const firstNightLevel = 2;

/** The mark the card leaves in a player's lessons record, beside the
 *  lessons' own: no lesson line tells it. */
export const nightCardMark = "night-card";

/** Seconds from the bell to the first wave while the card shows: its
 *  title, its four lines, each read before the next comes in, and 6 s for
 *  the last, past the arrival's beats. */
export const nightCardLeadSeconds = 19.5;

/** Seconds since the bell each part of the card comes in at, and when it
 *  goes out, before the first wave. A line stands alone for half a second
 *  and a quarter more for each of its words before the next comes in.
 *  Provisional, tuned from play. */
export const nightCardBeats = {
    title: 1.2,
    lines: [2.8, 6.3, 9.1, 12.1],
    outFrom: 18.2,
    outTo: 19.2,
} as const;

/** Whether `player` has seen the card. */
export const isNightCardSeen = (player: Entity | null) =>
    readLessonsSeen(player).includes(nightCardMark);

/** The seated players of `accounts`, in the room. */
function readSeated(world: World, accounts: readonly string[]) {
    return readPlayers(world).filter((player) =>
        accounts.includes(readPlayerId(player)),
    );
}

/** Whether a night to `level` for `accounts` owes the card to one of
 *  them: a first night with a seated defender who has not seen it. */
export function isNightCardOwed(
    world: World,
    level: number,
    accounts: readonly string[],
) {
    return (
        level === firstNightLevel &&
        readSeated(world, accounts).some((player) => !isNightCardSeen(player))
    );
}

/** Seconds from the bell to the first wave of a night to `level` for
 *  `accounts`: the card's while it is owed, the bell's own otherwise. */
export const readBellLead = (
    world: World,
    level: number,
    accounts: readonly string[],
) =>
    isNightCardOwed(world, level, accounts)
        ? nightCardLeadSeconds
        : bellLeadSeconds;

/** Marks the card seen on each seated defender of a first night as its
 *  first wave opens. */
export function markNightCardSeen(
    writer: Authority,
    world: World,
    level: number,
    accounts: readonly string[],
) {
    if (level !== firstNightLevel) return;
    for (const player of readSeated(world, accounts)) {
        const seen = readLessonsSeen(player);
        if (!seen.includes(nightCardMark))
            addOrSetTrait(writer, player, LessonsSeenTrait, {
                seen: [...seen, nightCardMark],
            });
    }
}

/** Seconds since the bell of a night in its lead whose first wave opens
 *  at game second `waveAtSeconds`, at the clock of `source`. */
export const readCardSeconds = (source: TickSource, waveAtSeconds: number) =>
    nightCardLeadSeconds - (waveAtSeconds - readGameSeconds(source));
