import { hash32 } from "@spawnite/engine/core";

//  Who led a party into a queue match. A match's groups name their members
//  in the order they queued, and Play again queues its presser first, so
//  the party's ticket carries its leader and Play again keeps it.

/** What a queue match's results do about the player's party. */
export enum PartyReturn {
    /** The player goes alone. */
    None = "",
    /** The leader, with members to take: Back to lobby takes them too. */
    Offered = "offered",
    /** The leader pressed, and the party is on its way. */
    Taking = "taking",
    /** A member the leader's press is taking. */
    TakenAlong = "taken-along",
}

/** `playerId` as a whole number, the only form of a name that a queue
 *  attribute holds. Two members of one party matching has odds of about
 *  one in four billion, and the first of them then leads. */
export function readLeaderMark(playerId: string): number {
    return hash32(playerId);
}

interface PartyGroup {
    members: readonly { playerId: string }[];
    attributes: Readonly<Record<string, number | boolean | string>> | null;
}

/** The id of the member `group` queued under, or null for a player alone
 *  and once the leader is no longer in the group. A ticket that names no
 *  leader, as from a lobby on an older version, leads by its first
 *  member. */
export function findPartyLeader({
    members,
    attributes,
}: PartyGroup): string | null {
    if (members.length < 2) return null;
    const mark = attributes?.leader;
    if (mark === undefined) return members[0]?.playerId ?? null;
    return (
        members.find(({ playerId }) => readLeaderMark(playerId) === mark)
            ?.playerId ?? null
    );
}
