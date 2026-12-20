import { findItem } from "@spawnite/engine/inventory";
import { Material, materialNames } from "../gathering/kinds";
import { isMaterialName } from "../gathering/materials";
import { CacheShare } from "../pine/pay";
import type { RolledStack } from "../pine/roll";
import { BoardColumn } from "./rules";
import type { MarkLeader } from "../pine/bell";

//  The words the end screens read of a fight's board (R2-7, M-6): each
//  column's title, the player's own cache of embers, the roll and the
//  stash, and the mark's count of wins. Pure, so a test reads the same
//  lines a page draws.

/** Each column's title on the Pine's board and its mark. The embers
 *  column counts embers banked that restored the flame, apart from the
 *  embers the Pine pays. */
export const columnTitles: Readonly<Record<BoardColumn, string>> = {
    [BoardColumn.Damage]: "Damage",
    [BoardColumn.Embers]: "Flame restored",
    [BoardColumn.Revives]: "Revives",
};

/** Each column's title on a home night's result, whose embers column
 *  counts every ember a defender picks up, one into a full flame too. */
export const homeColumnTitles: Readonly<Record<BoardColumn, string>> = {
    ...columnTitles,
    [BoardColumn.Embers]: "Embers picked up",
};

/** A count of embers in words, such as "1 ember" or "20 embers". */
export const formatEmbers = (embers: number) =>
    embers === 1 ? "1 ember" : `${embers} embers`;

/** A stack in words, such as "24 charcoal rifle rounds", "2 bandages" or
 *  "36 wood": a material reads as a mass, an item counted by its name. */
function formatStack({ item, count }: RolledStack) {
    if (item === Material.Ember) return formatEmbers(count);
    if (isMaterialName(item))
        return `${count} ${materialNames[item].displayName.toLowerCase()}`;
    const name = (
        findItem(item)?.displayName ?? item.replaceAll("-", " ")
    ).toLowerCase();
    return count === 1 || name.endsWith("s")
        ? `${count} ${name}`
        : `${count} ${name}s`;
}

/** The player's roll, such as "Your roll: 24 charcoal rifle rounds" or
 *  "Your roll: 23 embers more"; empty for none. */
export function readRollLine(roll: readonly RolledStack[]) {
    if (roll.length === 0) return "";
    return `Your roll: ${roll.map(formatRolled).join(", ")}`;
}

/** A rolled stack in words: embers a roll adds read "N embers more". */
const formatRolled = (stack: RolledStack) =>
    stack.item === Material.Ember
        ? `${formatEmbers(stack.count)} more`
        : formatStack(stack);

/** What of the award has not reached the pack, embers and items that fit
 *  neither it nor the stash, such as "Waiting for room in your pack: 2
 *  bandages, 45 embers"; empty for none. */
export function readWaitingLine(waiting: readonly RolledStack[]) {
    if (waiting.length === 0) return "";
    return `Waiting for room in your pack: ${waiting.map(formatStack).join(", ")}`;
}

/** What a player earned, such as "You earned 45 embers and 2 bandages.",
 *  with what of it waits for room; empty for nothing. */
export function readAwardLine(
    embers: number,
    roll: readonly RolledStack[],
    waiting: readonly RolledStack[] = [],
) {
    if (embers <= 0 && roll.length === 0) return "";
    const words = [
        ...(embers > 0 ? [formatEmbers(embers)] : []),
        ...roll.map(formatRolled),
    ];
    const last = words.pop();
    const earned = `You earned ${words.length > 0 ? `${words.join(", ")} and ` : ""}${last}.`;
    return waiting.length > 0
        ? `${earned} ${readWaitingLine(waiting)}.`
        : earned;
}

/** What of the roll went to the stash, such as "Your pack was full: 2
 *  bandages went to your stash"; empty for none. */
export function readStashedLine(stashed: readonly RolledStack[]) {
    if (stashed.length === 0) return "";
    return `Your pack was full: ${stashed.map(formatStack).join(", ")} went to your stash`;
}

/** What the player's cache line opens with, by its share. */
const shareLeads: Readonly<Record<CacheShare, string>> = {
    [CacheShare.Full]: "Your full cache",
    [CacheShare.Half]: "Your half cache",
    [CacheShare.Loss]: "Your share of a fallen Pine",
    [CacheShare.NoWaves]: "No cache: the Pine fell before a wave was cleared",
    [CacheShare.None]: "No cache: be active in 2 windows of 30 s or more",
    [CacheShare.Several]: "Your caches from those events together",
};

/** The player's cache line, such as "Your full cache: 20 embers"; empty
 *  with no share. */
export function readCacheLine(share: CacheShare | "", embers: number) {
    if (share === "") return "";
    return embers > 0
        ? `${shareLeads[share]}: ${formatEmbers(embers)}`
        : shareLeads[share];
}

/** A column's value as the board shows it: whole numbers, grouped. */
export const formatBoardValue = (value: number) =>
    Math.round(value).toLocaleString("en-US");

/** `rank` as 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function formatOrdinal(rank: number) {
    const tens = rank % 100;
    if (tens >= 11 && tens <= 13) return `${rank}th`;
    const suffix = ["th", "st", "nd", "rd"][rank % 10] ?? "th";
    return `${rank}${suffix}`;
}

/** The mark's count, such as "Held 3 times"; empty before the first win. */
export function readWinsLine(wins: number) {
    if (wins <= 0) return "";
    return wins === 1 ? "Held once" : `Held ${wins} times`;
}

/** The last win's leaders, such as "Last win's leaders: Ada in damage,
 *  Ben in flame restored"; empty for none. */
export function readLeadersLine(
    leaders: readonly Pick<MarkLeader, "column" | "name">[],
) {
    if (leaders.length === 0) return "";
    const named = leaders.map(
        ({ column, name }) =>
            `${readBoardName(name)} in ${columnTitles[column].toLowerCase()}`,
    );
    return `Last win's leaders: ${named.join(", ")}`;
}

/** The line over a cache paid on the player's return, `when` the event's
 *  end in the player's own words, such as "13 Nov, 18:40", or the last
 *  event's where several are paid together. */
export const readOwedLine = (when: string, isSeveral = false) =>
    isSeveral
        ? `Paid as you came back: the Pine's events up to the one that ended ${when}`
        : `Paid as you came back: the Pine's event that ended ${when}`;

/** A Unix second as the player's own day, such as "13 Nov", with the
 *  hour and minute too where `withTime`, such as "13 Nov, 18:40". */
export function formatWinDate(atSeconds: number, withTime = false) {
    return new Date(atSeconds * 1000).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        ...(withTime && { hour: "2-digit", minute: "2-digit" }),
    });
}

/** A name on the board, or the words for a player who has left. */
export const readBoardName = (name: string) => name || "A player who left";
