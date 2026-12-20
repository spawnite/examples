import { readLocalPlayer, type World } from "@spawnite/engine/core";
import { MatchPhase, MatchTrait } from "../rules/matchState";
import { isLobbyLeader } from "./lobbyRecord";
import { isOutOfPrivateContest } from "./matchRoomRecord";

/** Where the page stands toward the private contest. */
export interface PrivateLeave {
    readonly hasLeft: boolean;
    readonly isOnMenu: boolean;
}

const notLeft = { hasLeft: false, isOnMenu: false };
const home = { hasLeft: true, isOnMenu: true };
const results = { hasLeft: true, isOnMenu: false };

/** A leaver is home even while the party plays. Its leader gets the
 *  results back to choose what the party does next. Handlers read this at
 *  delivery, since Leave and a point can reach the page in one frame. */
export function readPrivateLeave(world: World): PrivateLeave {
    const me = readLocalPlayer(world);
    if (!me || !isOutOfPrivateContest(world, me)) return notLeft;
    const match = world.queryFirst(MatchTrait)?.get(MatchTrait);
    return match?.phase === MatchPhase.Over &&
        match.winner !== null &&
        isLobbyLeader(world, me)
        ? results
        : home;
}
