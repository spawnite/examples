import {
    openInvites,
    openPlayerCard,
    requirePlayerId,
    usePrivateRoomMenu,
    type WorldRequestResult,
} from "@spawnite/engine";
import { useCallback } from "react";
import { readAppAnswer } from "../../lobby/invite";
import { menuWords } from "../../lobby/menuContent";

/** Makes `playerId` the party's leader, the member card's Make leader,
 *  and answers the app's answer. Call it in the leader's press: the app
 *  asks the leader to confirm, so the game draws no confirm of its own. */
export function useMakeLeader(): (
    playerId: string,
) => Promise<WorldRequestResult> {
    const { setLeader } = usePrivateRoomMenu();
    return useCallback(
        (playerId) => setLeader(requirePlayerId(playerId)),
        [setLeader],
    );
}

/** Opens the app's card on `playerId`, with add friend, report and block,
 *  and answers the app's answer. Call it in the player's press. */
export function openProfile(playerId: string): Promise<WorldRequestResult> {
    return openPlayerCard(requirePlayerId(playerId));
}

/** Opens the app's invite sheet, the strip's Friends, and answers the
 *  sentence to show where it could not, or null. Call it in the player's
 *  press. It opens for a player alone, in a search and in a full party,
 *  with the invites the player received, the player's friends and the
 *  lobby's link. The app's Party sheet holds only the party's members, so
 *  it is no way to friends. */
export function useOpenFriends(): () => Promise<string | null> {
    return useCallback(
        async () =>
            readAppAnswer(await openInvites(), {
                byPress: menuWords.friendsByPress,
                failed: menuWords.friendsFailed,
            }),
        [],
    );
}
