import {
    transitionScene,
    useWorldDirectory,
    WorldRequestOutcome,
    type WorldCreatedResult,
    type WorldRequestResult,
} from "@spawnite/engine";
import type { LobbyIsland } from "./lobbyIslands";
import { openLobby, useLobby } from "./lobbyStore";

//  Sail: the island the page plays in closes the lobby as a transition in
//  place, under the loading screen while the island's shaders build;
//  any other is joined, behind the friend on it where there is one, so a
//  friend's private island lets the player in. The page that arrives opens
//  on the island, as every arrival does.

/** What a sail reads of the island it sails to. */
type SailTarget = Pick<LobbyIsland, "worldId" | "name" | "isHere" | "friendOn">;

/** The line under the island's name while the sail's cover shows. */
const sailLine = "Setting sail";

/** Sails to `island`: closes the lobby over the island here, or joins
 *  another. */
export function useSail() {
    const worlds = useWorldDirectory();
    const close = useLobby((state) => state.close);
    return (island: SailTarget) => {
        if (island.isHere) {
            //  The cover names the island, so the player reads the tap as
            //  taken from its first frame.
            transitionScene(close, {
                screen: { title: island.name, line: sailLine },
            }).catch((error: unknown) => console.error(error));
            return;
        }
        sailBy(() =>
            island.friendOn === null
                ? worlds.join({ worldId: island.worldId })
                : worlds.join({ friend: island.friendOn.playerId }),
        );
    };
}

/** A tap on `island`, on its miniature or its plate: the first picks
 *  it, and a tap on the picked island sails there. */
export function useTapIsland() {
    const tapIsland = useLobby((state) => state.tapIsland);
    const sail = useSail();
    return (island: SailTarget) => {
        if (tapIsland(island.worldId)) sail(island);
    };
}

/** The line a refused join shows where the platform gives no sentence. */
const refusedJoinLine = "That island cannot be reached now.";

/** Sails with `join`, the platform's. A refusal, or a call that fails,
 *  keeps the page on its island and hands `showRefusal` the platform's
 *  sentence or `refusedJoinLine`: the lobby shows it, opened where it was
 *  closed, unless the caller shows it in its own place. A join the
 *  platform refuses after the page leaves says so on the app's own play
 *  screen. */
export function sailBy(
    join: () => Promise<WorldRequestResult>,
    showRefusal: (line: string) => void = openLobby,
) {
    void join().then(
        ({ outcome, message }) => {
            if (outcome === WorldRequestOutcome.Refused)
                showRefusal(message ?? refusedJoinLine);
        },
        (error: unknown) => {
            console.error(error);
            showRefusal(refusedJoinLine);
        },
    );
}

/** Makes an island of the player's own named `name`, and sails there once
 *  it is made. */
export function useCreateIsland() {
    const worlds = useWorldDirectory();
    return async (name: string): Promise<WorldCreatedResult> => {
        const made = await worlds.create({
            name,
            settings: { visitorsBuild: false },
        });
        const { worldId } = made;
        if (made.outcome === WorldRequestOutcome.Done && worldId !== null)
            sailBy(() => worlds.join({ worldId }));
        return made;
    };
}
