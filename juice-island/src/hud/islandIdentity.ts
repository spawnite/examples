import {
    PlayerTrait,
    readPlayers,
    readTrait,
    readWorldStanding,
    useHeldWorld,
    usePlayer,
    useWorldDirectory,
    useWorldRead,
    WorldDirectoryStatus,
    WorldStanding,
    type WorldId,
    type WorldInfo,
} from "@spawnite/engine";

//  Whose island this is, as every piece of the HUD names it: a new island
//  takes its owner's name, as Adopt Me's and Bloxburg's plots read
//  "<player>'s house", and a public island Play made takes the platform's
//  generated name, such as "Emberwatch".

/** The most characters the platform takes in a world's name. */
export const islandNameLimit = 50;

const possessive = "'s Island";

/** A new island's name: its owner's. */
export function nameIsland(ownerName: string): string {
    return `${ownerName.trim().slice(0, islandNameLimit - possessive.length)}${possessive}`;
}

/** The island the room holds, as the HUD names it. */
export interface Island {
    id: WorldId;
    name: string;
    /** Its owner's name; null for an island the platform owns. */
    ownerName: string | null;
    /** Whether the page's own player is an owner, a co-owner among them. */
    isOwner: boolean;
    /** Whether the game's creator owns it: a public island Play fills. */
    isPublic: boolean;
    /** Whether the page's own player only visits. */
    isVisiting: boolean;
    /** The player's own island to go back to: the one last played of
     *  those the player owns, other than this one; null for none. */
    home: WorldInfo | null;
    /** Whether the platform lets the player make another island. */
    isCreationAllowed: boolean;
}

/** The page's own player's name, or "" before the player is seated. */
export function useSelfName(): string {
    const self = usePlayer();
    return useWorldRead((world) => {
        const player = readPlayers(world).find((each) => each === self);
        return (player && readTrait(player, PlayerTrait)?.name) ?? "";
    });
}

/** The island the room holds; null in a room that holds none. */
export function useIsland(): Island | null {
    const held = useHeldWorld();
    const directory = useWorldDirectory();
    const self = usePlayer();
    const standing = useWorldRead((world) => {
        const player = readPlayers(world).find((each) => each === self);
        return player ? readWorldStanding(player) : null;
    });
    if (held === null) return null;
    const lists =
        directory.status === WorldDirectoryStatus.Ready
            ? directory.directory
            : null;
    const home =
        lists?.mine
            .filter((each) => each.id !== held.id)
            .sort(
                (first, second) =>
                    (second.lastVisitAt ?? 0) - (first.lastVisitAt ?? 0),
            )[0] ?? null;
    return {
        id: held.id,
        name: held.name,
        ownerName: held.ownerName,
        isOwner: standing === WorldStanding.Owner,
        isPublic: held.isCreatorOwned,
        isVisiting: standing === WorldStanding.Visitor,
        home,
        isCreationAllowed: lists?.rules.isCreationAllowed ?? false,
    };
}
