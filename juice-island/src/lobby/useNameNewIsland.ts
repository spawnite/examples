import { useEffect, useRef } from "react";
import {
    useHeldWorld,
    useWorldDirectory,
    WorldDirectoryStatus,
    type WorldId,
} from "@spawnite/engine";
import { nameIsland, useSelfName } from "../hud/islandIdentity";
import { isNameSettled, isUnsetIsland } from "./lobbyIslands";

//  The island Play made for a new player, a guest's a trial one, as its
//  owner first lands on it: named for them and set, while they play. The
//  loading screen waits for none of it, so a late directory holds nobody.
//  ponytail: Play makes the island as "My world" with no settings, so the
//  game names it and sets it, until Play can make the world with the
//  game's name and settings.

/** Names and sets the island Play just made for the player, once a page.
 *  Called once, by the island's HUD. */
export function useNameNewIsland() {
    const worlds = useWorldDirectory();
    const heldId = useHeldWorld()?.id ?? null;
    const selfName = useSelfName();
    const here =
        worlds.status === WorldDirectoryStatus.Ready
            ? worlds.directory?.mine.find(({ id }) => id === heldId)
            : undefined;
    const newId =
        here !== undefined && isUnsetIsland(here) && selfName !== ""
            ? here.id
            : null;
    const named = useRef<WorldId | null>(null);
    useEffect(() => {
        if (newId === null || named.current === newId) return;
        named.current = newId;
        //  The settings follow a rename that was done or refused for its
        //  name, so a rename cut short leaves both for the next arrival.
        //  Settings cut short after it stay unset, as on an island the
        //  store's world sheet made.
        void worlds
            .rename(newId, nameIsland(selfName))
            .then((renamed) =>
                isNameSettled(renamed)
                    ? worlds.setSettings(newId, { visitorsBuild: false })
                    : undefined,
            )
            .catch((error: unknown) => console.error(error));
        //  The island alone starts it, once.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [newId]);
}
