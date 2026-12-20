import { useEffect, useMemo } from "react";
import {
    readPlayers,
    sendCommand,
    useHeldWorld,
    usePlayer,
    useTrait,
    useWorld,
    useWorldDirectory,
    useWorldRead,
    WorldDirectoryStatus,
    type WorldId,
} from "@spawnite/engine";
import {
    freshIslandPreview,
    readIslandPreview,
    type IslandPreview,
} from "./islandPreview";
import { lobby, LobbyPreviewsTrait } from "./lobby";
import {
    listLobbyIslands,
    listPreviewAsks,
    type LobbyIslands,
} from "./lobbyIslands";

//  What the lobby shows, read where the page reads it: the rows from the
//  player's directory, the island the page plays in drawn live
//  from its own records, and every other island's preview fetched through
//  the room, asked for again as the rows change.

/** The lobby's rows, each island's preview, and whether the directory has
 *  answered: null rows while it loads. */
export interface LobbyIslandsRead {
    islands: LobbyIslands | null;
    readPreview: (island: WorldId) => IslandPreview;
    /** The islands whose previews the room answered, and whether each had
     *  one, for a playtest's read. */
    fetched: { worldId: WorldId; hasPreview: boolean }[];
}

/** Milliseconds the islands asked for stay unchanged before the ask
 *  goes: the command's one ask a second, so a list that changes as the
 *  directory answers never asks faster than it allows. */
const askSettleMilliseconds = 1000;

export function useLobbyIslands(): LobbyIslandsRead {
    const world = useWorld();
    const worlds = useWorldDirectory();
    const held = useHeldWorld();
    const self = usePlayer();
    const herePlayers = useWorldRead((read) => readPlayers(read).length);
    //  Compared field by field, so an unchanged island renders nothing.
    const herePreview = useWorldRead(readIslandPreview);
    const fetched = useTrait(self, LobbyPreviewsTrait)?.previews;
    const directory =
        worlds.status === WorldDirectoryStatus.Ready ? worlds.directory : null;
    const islands = useMemo(
        () =>
            directory === null
                ? null
                : listLobbyIslands({
                      directory,
                      here:
                          held === null
                              ? null
                              : {
                                    worldId: held.id,
                                    name: held.name,
                                    playerCount: herePlayers,
                                    isCreatorOwned: held.isCreatorOwned,
                                    isListed: held.isListed,
                                },
                  }),
        [directory, held, herePlayers],
    );
    const asked = useMemo(
        () =>
            listPreviewAsks({
                rows: (islands?.rows ?? []).flatMap(({ islands: row }) =>
                    row.map(({ worldId }) => worldId),
                ),
                here: held?.id ?? null,
            }),
        [islands, held],
    );
    const askedKey = asked.join(" ");
    useEffect(() => {
        if (asked.length === 0) return;
        //  Once the list settles: the command takes one ask a second.
        const settle = setTimeout(
            () =>
                void sendCommand(world, lobby.commands.fetchPreviews, {
                    worlds: asked,
                }),
            askSettleMilliseconds,
        );
        return () => clearTimeout(settle);
        //  The ids alone change what it asks.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [world, askedKey]);
    return {
        islands,
        fetched: (fetched ?? []).map(({ worldId, preview }) => ({
            worldId,
            hasPreview: preview !== null,
        })),
        readPreview: (island) => {
            if (island === held?.id) return herePreview;
            return (
                fetched?.find(({ worldId }) => worldId === island)?.preview ??
                freshIslandPreview
            );
        },
    };
}
