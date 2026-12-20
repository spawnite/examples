import {
    PlayerTrait,
    usePlayer,
    useQueryFirst,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import {
    isPlayer,
    readPartyId,
    readPartyLeaderId,
    readPartyMemberIds,
    readPlayerId,
} from "@spawnite/engine/core";
import { useParty } from "@spawnite/engine/parties";
import { MatchRoomTrait } from "./matchRoomRecord";

//  This page's place in its party: whether it leads, which offers Remove,
//  whether it can leave, and when the lead passes, which the page says
//  once.

/** The page's player's place in a party, as the lobby offers its ways out. */
export enum PartyRole {
    /** No party, or a queue's match room, whose Leave match is the way
     *  out. */
    None = "none",
    /** The one member of their party, as in a friend's lobby the friend
     *  left. */
    Alone = "alone",
    /** Leads a party with at least one other member. */
    Leader = "leader",
    /** In a party another player leads. */
    Member = "member",
}

/** What `readPartyRole` reads: the player's and the leader's ids, null
 *  where the page has none. */
export interface PartyRoleFacts {
    playerId: string | null;
    leaderId: string | null;
    /** Members, connected or held, the leader among them. */
    memberCount: number;
    isQueueMatchRoom: boolean;
}

/** The player's `PartyRole`. The leader's id holds while the leader is
 *  between connections, so a member keeps Leave party meanwhile. */
export function readPartyRole({
    playerId,
    leaderId,
    memberCount,
    isQueueMatchRoom,
}: PartyRoleFacts): PartyRole {
    if (isQueueMatchRoom || playerId === null || leaderId === null)
        return PartyRole.None;
    if (leaderId !== playerId) return PartyRole.Member;
    return memberCount > 1 ? PartyRole.Leader : PartyRole.Alone;
}

/** `readPartyRole` for this page's player. */
export function usePartyRole(): PartyRole {
    const world = useWorld();
    const me = usePlayer();
    const party = useParty();
    const room = useTrait(useQueryFirst(MatchRoomTrait), MatchRoomTrait);
    return readPartyRole({
        playerId: me && isPlayer(me) ? readPlayerId(me) : null,
        leaderId: party ? readPartyLeaderId(world, party.party) : null,
        memberCount: party ? readPartyMemberIds(world, party.party).length : 0,
        isQueueMatchRoom: room !== undefined && !room.isInPlace,
    });
}

/** Whether another player leads this page's party. */
export function useIsPartyMember(): boolean {
    return usePartyRole() === PartyRole.Member;
}

/** Anyone in a group can leave it, including its leader. */
export function canLeaveParty(role: PartyRole): boolean {
    return role === PartyRole.Member || role === PartyRole.Leader;
}

/** What `canRemove` reads: the page's player's id and the target's. */
export interface RemoveFacts {
    role: PartyRole;
    playerId: string | null;
    targetId: string;
}

/** Whether the page offers Remove on `targetId`'s row: the leader's
 *  alone, never on the leader's own row, as the room refuses it. */
export function canRemove({ role, playerId, targetId }: RemoveFacts): boolean {
    return role === PartyRole.Leader && targetId !== playerId;
}

/** The party and its leader the page last saw. */
export interface LeadSeen {
    partyId: string;
    leaderId: string;
}

/** What the page sees of its party now: each null while it has none or
 *  the leader is between connections. */
export interface LeadNow {
    partyId: string | null;
    leaderId: string | null;
    leaderName: string | null;
}

/** The next `LeadSeen`, and the leader's name where the lead passed. The
 *  first sight of a party, as at the page's first mount, a replaced
 *  connection or another party, sets the baseline and passes nothing, and
 *  a party or a leader the page cannot read keeps the last sight. */
export function readLeadChange(
    seen: LeadSeen | null,
    now: LeadNow,
): { seen: LeadSeen | null; passedTo: string | null } {
    if (
        now.partyId === null ||
        now.leaderId === null ||
        now.leaderName === null
    )
        return { seen, passedTo: null };
    const next = { partyId: now.partyId, leaderId: now.leaderId };
    if (seen === null || seen.partyId !== now.partyId)
        return { seen: next, passedTo: null };
    if (seen.leaderId === now.leaderId) return { seen, passedTo: null };
    return { seen: next, passedTo: now.leaderName };
}

/** What the page sees of its party's lead now. */
export function useLeadNow(): LeadNow & { isYou: boolean } {
    const world = useWorld();
    const me = usePlayer();
    const party = useParty();
    const leaderName = useTrait(party?.leader ?? undefined, PlayerTrait)?.name;
    const partyId = party ? readPartyId(world, party.party) : null;
    const leaderId = party ? readPartyLeaderId(world, party.party) : null;
    //  The bound leader names the line, so a leader between connections
    //  waits for the seat to bind.
    const isBound =
        party?.leader != null && readPlayerId(party.leader) === leaderId;
    return {
        partyId,
        leaderId,
        leaderName: isBound ? leaderName || null : null,
        isYou:
            me != null &&
            isPlayer(me) &&
            leaderId !== null &&
            readPlayerId(me) === leaderId,
    };
}
