import {
    findParty,
    readPartyLeader,
    readPartyLeaderId,
    readPartyMemberIds,
    readPartyMembers,
    readPlayers,
    type World,
} from "@spawnite/engine/core";
import {
    leaveToHome,
    useWorld,
    type LeaveToHomeResult,
} from "@spawnite/engine";
import { parties, useParty } from "@spawnite/engine/parties";

/** A lobby is one party: the app invite brings a friend into the private
 *  room and the plugin admits them into its party. Queue match rooms
 *  instead seat the groups of their allocation. */
export function lobbyParties() {
    return parties({ mode: "room" });
}

/** Takes this page's player out of the party to their own lobby, the one
 *  call every Leave party makes. `describeLeavePartyStay` names what the
 *  page shows where the player stays. */
export function leaveParty(): Promise<LeaveToHomeResult> {
    return leaveToHome();
}

/** The lobby's one party, including members whose places it still holds. */
export function readLobbyParty(world: World) {
    for (const player of readPlayers(world)) {
        const party = findParty(world, player);
        if (party !== null)
            return {
                leader: readPartyLeader(world, party),
                members: readPartyMembers(world, party),
                memberIds: readPartyMemberIds(world, party),
            };
    }
    return { leader: null, members: [], memberIds: [] };
}

/** The party the page belongs to, rather than the room's occupants. */
export function useLobbyParty() {
    const world = useWorld();
    const party = useParty();
    return (
        party && {
            ...party,
            memberIds: readPartyMemberIds(world, party.party),
            //  The party's leader by id, which names a leader away too.
            leaderId: readPartyLeaderId(world, party.party),
        }
    );
}
