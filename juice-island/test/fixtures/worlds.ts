import {
    requireWorldId,
    WorldInfoStanding,
    WorldInfoState,
    type WorldDirectory,
    type WorldInfo,
} from "@spawnite/engine";
/** An island as the directory lists it. */
export function island(id: string, fields: Partial<WorldInfo> = {}): WorldInfo {
    return {
        id: requireWorldId(id),
        name: `${id} island`,
        kind: "",
        standing: WorldInfoStanding.Visitor,
        isPrimaryOwner: false,
        ownerPlayerId: null,
        ownerName: null,
        isCreatorOwned: false,
        state: WorldInfoState.Ready,
        isStranded: false,
        isRunning: false,
        playerCount: 0,
        maxPlayers: 6,
        friendCount: 0,
        region: "bhs",
        isListed: false,
        isOpenToFriends: true,
        isApprovalRequired: false,
        joinRequestCount: 0,
        isFavorite: false,
        lastVisitAt: null,
        deletedAt: null,
        expiresAt: null,
        settings: null,
        browseSettings: {},
        codes: null,
        ...fields,
    };
}

export function directory(
    fields: Partial<WorldDirectory> = {},
): WorldDirectory {
    return {
        rules: {
            isCreationAllowed: true,
            isListingAllowed: false,
            kinds: [
                { name: "", isCreationAllowed: true, isListingAllowed: false },
            ],
            worldsLeft: 2,
        },
        mine: [],
        shared: [],
        recent: [],
        favorites: [],
        deleted: [],
        requested: [],
        friendsOnline: [],
        ...fields,
    };
}
