import type { WaitingView } from "../group/view";

/** What a page knows of whether the player's group ever planted. */
export interface InviteNoteState {
    /** The home stands, or the group is past its first night. */
    isPlanted: boolean;
    /** This page saw the group's home stand. */
    wasSeenPlanted: boolean;
    /** The room's view of the group says its home is packed. */
    isPacked: boolean;
    /** The player's packed old home of one, and whether the player is in a
     *  group now, where a plant goes to that group and not back to it. */
    waiting: Readonly<Pick<WaitingView, "isInGroup">> | null;
}

/** Whether the first card shows its note on inviting friends: until the
 *  group first plants.
 *  ponytail: the room's view of the group is up to a quarter second behind
 *  the group's record, so the note can come or go that much late as a player
 *  changes group; the group's id on that view would lift it. */
export function isInviteNoteShown({
    isPlanted,
    wasSeenPlanted,
    isPacked,
    waiting,
}: InviteNoteState): boolean {
    const isOldHomeNext = waiting !== null && !waiting.isInGroup;
    return !isPlanted && !wasSeenPlanted && !isPacked && !isOldHomeNext;
}
