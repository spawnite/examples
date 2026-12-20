import { GroupLogKind, type GroupLogEntry } from "./group";
import { GroupRefusal } from "./membership";
import { downedLine } from "../deep/downed";

//  The lines a page shows for the group's refusals and its log.

/** A line for each refusal of a group's command. */
export const groupRefusalLines: Readonly<Record<GroupRefusal, string>> = {
    [GroupRefusal.NotInGroup]: "You are not in that group",
    [GroupRefusal.NotLeader]: "That is the leader's call",
    [GroupRefusal.AlreadyMember]: "Already a member",
    [GroupRefusal.GroupFull]: "The group is full",
    [GroupRefusal.SiegeInProgress]:
        "The group's night is on: wait for its settlement",
    [GroupRefusal.NoInvitation]: "No invitation from that group waits for you",
    [GroupRefusal.NoHome]: "Stand in the light of another group's home to ask",
    [GroupRefusal.RosterChanged]: "The group changed: look again",
    [GroupRefusal.NotAPlayer]: "That is no player",
    [GroupRefusal.NoOffer]: "Nobody named you successor",
    [GroupRefusal.TooManyWaiting]: "Too many waiting: let some lapse first",
    [GroupRefusal.Leader]: "The leader stays: hand over the lead first",
    [GroupRefusal.Downed]: downedLine,
    [GroupRefusal.JoinerDowned]: "They are knocked out: answer once they stand",
    [GroupRefusal.JoinerHomeUnreadable]:
        "Their home cannot pack right now. This is not their fault.",
    [GroupRefusal.UnreadableHome]:
        "Your home cannot pack right now. This is not your fault.",
};

/** What each log entry reads as, with the names it names. */
export function formatLogEntry(
    entry: GroupLogEntry,
    readName: (player: string) => string,
    isPackedForRoom = false,
): string {
    const who = readName(entry.player);
    const by = readName(entry.by);
    switch (entry.kind) {
        case GroupLogKind.Founded:
            return `${who} founded the group`;
        case GroupLogKind.Joined:
            return `${who} joined`;
        case GroupLogKind.Left:
            return `${who} left`;
        case GroupLogKind.Removed:
            return `${by} removed ${who}`;
        case GroupLogKind.LeaderChanged:
            return entry.by === ""
                ? `${who} leads now`
                : `${by} handed the lead to ${who}`;
        case GroupLogKind.HomePlanted:
            return `${who} planted the home`;
        case GroupLogKind.HomePacked:
            if (isPackedForRoom)
                return "The valley needed the room, so the home was packed into its lantern";
            return entry.by === ""
                ? "The home was packed into its lantern"
                : `${by} packed the home into its lantern`;
    }
}
