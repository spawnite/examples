import { Refusal } from "@spawnite/engine/core";
import { downedLine } from "../deep/downed";
import { GroupLogKind, type GroupLogEntry } from "../group/group";
import { PackRefusal } from "./pack";

//  The words a player reads of the pack: the lantern's window's button,
//  the card on entering the world, the bag's window's row, the crate and
//  the join. Words alone, so each view and a test read the same.

/** What travels with a packed lantern, in one sentence. */
export const travelsLine =
    "Every piece's materials and everything in its chests and kiln travel with it.";

/** The price of a pack, in one sentence: the pieces come back as
 *  materials, never placed. */
export const rebuildLine =
    "Plant it anywhere free: it comes at your level with a full tank, a crate beside it holds everything, and you build the home again by hand.";

/** The lantern's window's ask before a member packs a dry home. */
export const packAskLine = `Pack the home into its lantern? Every piece comes down. ${travelsLine}`;

/** A line for each refusal of a pack by hand. */
export const packRefusalLines: Readonly<
    Record<PackRefusal | Refusal.Downed, string>
> = {
    [PackRefusal.NoHome]: "Your group keeps no home to pack",
    [PackRefusal.Lit]: "It still burns: a home packs once its tank is dry",
    [PackRefusal.NightCalled]: "Its night is on: pack it after the night ends",
    [PackRefusal.MemberDowned]:
        "A member is knocked out: the home is their way back",
    [PackRefusal.MemberPresent]: "A member is in the world",
    [PackRefusal.Disconnected]: "A member just dropped and may be back",
    [PackRefusal.UnreadableHome]:
        "Your home cannot pack right now. This is not your fault.",
    [PackRefusal.RecentlyLeft]: "A member left less than 30 minutes ago",
    [Refusal.Downed]: downedLine,
};

/** Who plants a packed lantern, as a member reads it: `planter` is the
 *  leader's id while present, and empty for any member. */
export function readPlanterLine(
    planter: string,
    playerId: string,
    leaderName: string,
): string {
    if (planter === "") return "Any member in the world may plant it.";
    return planter === playerId
        ? "You plant it, as the group's leader."
        : `${leaderName || "Your leader"} plants it while here; with the leader away or idle 10 min, any member may.`;
}

/** The day `outAtSeconds` as a card reads it, in the player's own time. */
export function formatOutDay(outAtSeconds: number): string {
    return new Date(outAtSeconds * 1000).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
    });
}

/** Why the room packed a home that still burned, in one plain line. */
export const roomPackedLine =
    "The valley needed room for new homes, so your home was packed while your group was away. Its materials and items wait in the crate beside the lantern once you plant it again.";

/** The card's lines for a member whose group's home is packed, with the
 *  room's reason where it packed the home for room. */
export function readPackedCard(
    outAtSeconds: number,
    planterLine: string,
    isForRoom = false,
): string {
    const reason = isForRoom ? ` ${roomPackedLine}` : "";
    return `The light went out on ${formatOutDay(outAtSeconds)}.${reason} ${travelsLine} ${planterLine} L plants it.`;
}

/** The group's last pack in `log` where it was the room's own of a home
 *  that still burned, which it packs only for room, or null: the pack's
 *  second is the second its light went out, `outAtSeconds`, null with no
 *  packed lantern. A dry home's light went out before its pack, so a dry
 *  home packed for room reads as dry. */
export function findRoomPackEntry<
    Entry extends Pick<GroupLogEntry, "atSeconds" | "kind" | "by">,
>(log: readonly Entry[], outAtSeconds: number | null): Entry | null {
    if (outAtSeconds === null) return null;
    for (let index = log.length - 1; index >= 0; index--) {
        const entry = log[index];
        if (entry.kind !== GroupLogKind.HomePacked) continue;
        return entry.by === "" && entry.atSeconds === outAtSeconds
            ? entry
            : null;
    }
    return null;
}

/** Whether the group's last pack in `log` was for room, as
 *  `findRoomPackEntry` reads it. */
export function isPackedForRoom(
    log: readonly Pick<GroupLogEntry, "atSeconds" | "kind" | "by">[],
    outAtSeconds: number,
): boolean {
    return findRoomPackEntry(log, outAtSeconds) !== null;
}

/** How a player goes back to their old home: leave the group they are
 *  in, or, in none, plant it. */
export function readWayBackLine(isInGroup: boolean): string {
    return isInGroup
        ? "Leave this group to go back to it, and plant it with L."
        : "Plant it with L to go back to it.";
}

/** The card's lines for a player whose old home of one waits for them. */
export function readWaitingCard(
    level: number,
    outAtSeconds: number,
    isInGroup: boolean,
): string {
    return `Your old home, level ${level}, was packed on ${formatOutDay(outAtSeconds)} and waits for you alone. ${travelsLine} ${readWayBackLine(isInGroup)}`;
}

/** The group window's row of an old home that waits: its level and the
 *  day it packed, then where it waits and how the player goes back. */
export function readWaitingRow(
    level: number,
    outAtSeconds: number,
    isInGroup: boolean,
): { detail: string; line: string } {
    return {
        detail: `Level ${level}, packed ${formatOutDay(outAtSeconds)}`,
        line: `It waits packed in its lantern for you alone. ${readWayBackLine(isInGroup)} Planted again, it comes with a full tank and a crate that holds everything, and you build the home again by hand.`,
    };
}

/** What a player reads before a join or a leave packs their home of one
 *  of `level`, with `waitingLevel` the level of an old home that already
 *  waits for them, or null: the two become one, the higher level's. */
export function readPackPreview(
    level: number,
    waitingLevel: number | null,
    { isLeaving, hasHome }: { isLeaving: boolean; hasHome: boolean },
): string {
    const packs = hasHome
        ? `Your level-${level} home packs into its lantern: every piece comes down, and everything travels with it.`
        : `Your level-${level} home stays packed in its lantern.`;
    const kept = waitingLevel === null ? level : Math.max(level, waitingLevel);
    const fold =
        waitingLevel === null
            ? ""
            : ` Your old level-${waitingLevel} home waits too: the two become one home at level ${kept}, holding everything from both.`;
    //  A leave goes back at once only to an older home of a higher level,
    //  which the fold keeps; otherwise the one kept is the home left.
    const back = isLeaving
        ? waitingLevel === null || waitingLevel <= level
            ? " You are in no group then: plant it with L to go back to it."
            : ` You go back to it at once, at level ${kept}, and plant it with L.`
        : " It waits for you alone, with no time limit: leave the group you join to go back to it.";
    return `${packs}${fold}${back} Press again to go on.`;
}

/** The crate's name in the inventory window. */
export const crateName = "Crate";

/** What the crate's pane says. */
export const crateLine =
    "Your packed home's materials and items: take them, the crate goes once empty.";
