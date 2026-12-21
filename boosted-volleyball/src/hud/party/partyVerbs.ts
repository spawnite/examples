import {
    openInvites,
    openParty,
    openPlayerCard,
    requirePlayerId,
    usePrivateRoomMenu,
    type WorldRequestResult,
} from "@spawnite/engine";
import { useCallback, useMemo } from "react";
import { readAppAnswer, type AppAnswerWords } from "../../lobby/invite";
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

/** The app checks for a live press. Ask immediately and share the reply
 *  while a second press would open another sheet over the first. */
export function usePartySheets() {
    return useMemo(() => {
        let pending: Promise<string | null> | null = null;
        function ask(
            open: () => Promise<WorldRequestResult>,
            words: AppAnswerWords,
        ) {
            pending ??= open()
                .then(
                    (answer) => readAppAnswer(answer, words),
                    () => words.failed,
                )
                .finally(() => {
                    pending = null;
                });
            return pending;
        }
        return {
            party: () =>
                ask(openParty, {
                    byPress: menuWords.partyByPress,
                    failed: menuWords.partyFailed,
                }),
            friends: () =>
                ask(openInvites, {
                    byPress: menuWords.friendsByPress,
                    failed: menuWords.friendsFailed,
                }),
        };
    }, []);
}
