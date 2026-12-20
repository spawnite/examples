import { expect, it } from "vitest";
import {
    requirePlayerId,
    requireWorldId,
    WorldInfoStanding,
    WorldInfoState,
    WorldRequestOutcome,
    type WorldDirectory,
    type WorldInfo,
} from "@spawnite/engine";
import { mostPreviews } from "../../src/lobby/lobby";
import {
    isNameSettled,
    isUnsetIsland,
    listLobbyIslands,
    listPreviewAsks,
    LobbyRow,
    mostIslandsInRow,
    mostLobbyIslands,
} from "../../src/lobby/lobbyIslands";

//  The lobby's rows: the player's own islands, the friends' islands a tap
//  enters, online friends first, and the recent ones, and never a public
//  island, and no row with no island but My islands for Create new.

/** An island as the directory lists it. */
function island(id: string, fields: Partial<WorldInfo> = {}): WorldInfo {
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

/** A public island, which the game's creator owns and Browse lists. */
function publicIsland(id: string, fields: Partial<WorldInfo> = {}) {
    return island(id, { isCreatorOwned: true, isListed: true, ...fields });
}

/** The island the page plays in: a public one where `isPublic`. */
function here(id: string, playerCount = 1, isPublic = false) {
    return {
        worldId: requireWorldId(id),
        name: `${id} island`,
        playerCount,
        isCreatorOwned: isPublic,
        isListed: isPublic,
    };
}

function directory(fields: Partial<WorldDirectory> = {}): WorldDirectory {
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

/** Each row's island ids, by row. */
function readRows(lobby: ReturnType<typeof listLobbyIslands>) {
    return lobby.rows.map(({ row, islands }) => [
        row,
        islands.map(({ worldId }) => worldId),
    ]);
}

it("lists the player's islands, the friends' islands with a friend on first and the islands the player is crew on after, and the recent islands no other row shows", () => {
    const lobby = listLobbyIslands({
        directory: directory({
            mine: [
                island("home", { lastVisitAt: 1 }),
                island("second", { lastVisitAt: 5 }),
            ],
            shared: [
                island("crew", {
                    lastVisitAt: 3,
                    ownerPlayerId: requirePlayerId("p-ada"),
                    ownerName: "Ada",
                }),
            ],
            friendsOnline: [
                {
                    playerId: requirePlayerId("p-sam"),
                    name: "Sam",
                    world: island("sams", { playerCount: 2 }),
                },
                //  A friend the player may not follow in draws no island.
                {
                    playerId: requirePlayerId("p-lee"),
                    name: "Lee",
                    world: null,
                },
                //  Nor does a friend on a public island.
                {
                    playerId: requirePlayerId("p-kim"),
                    name: "Kim",
                    world: publicIsland("public", { playerCount: 5 }),
                },
            ],
            recent: [
                island("sams"),
                publicIsland("public"),
                island("beach"),
                island("home"),
            ],
        }),
        here: here("public", 5, true),
    });

    expect(readRows(lobby)).toEqual([
        [LobbyRow.Mine, ["second", "home"]],
        [LobbyRow.Friends, ["sams", "crew"]],
        [LobbyRow.Recent, ["beach"]],
    ]);
    expect(lobby.rows[1].islands[0]).toMatchObject({
        friendOn: { playerId: "p-sam", name: "Sam" },
        playerCount: 2,
    });
    //  The owner's face badges a friend's island nobody the player knows
    //  is on.
    expect(lobby.rows[1].islands[1]).toMatchObject({
        friendOn: null,
        ownerPlayerId: "p-ada",
        ownerName: "Ada",
    });
    expect(lobby.isCreationAllowed).toBe(true);
});

it("leaves the friends' row out where no friend's island shows, and lists no public island, the one the page plays in included", () => {
    const lobby = listLobbyIslands({
        directory: directory({
            mine: [island("home")],
            recent: [publicIsland("busy"), publicIsland("quiet")],
        }),
        here: here("busy", 6, true),
    });

    expect(readRows(lobby)).toEqual([[LobbyRow.Mine, ["home"]]]);
});

it("shows a player with no island Create new alone, with no friends' place and no public island", () => {
    const lobby = listLobbyIslands({
        directory: directory({ recent: [publicIsland("busy")] }),
        here: here("busy", 6, true),
    });

    expect(readRows(lobby)).toEqual([[LobbyRow.Mine, []]]);
    expect(lobby.isCreationAllowed).toBe(true);
});

it("lists no public island the player owns as the game's creator or crews on, and the creator's own islands, which Browse does not list", () => {
    const lobby = listLobbyIslands({
        directory: directory({
            mine: [
                publicIsland("public-1"),
                island("own", { isCreatorOwned: true }),
            ],
            shared: [publicIsland("public-2")],
        }),
        here: here("public-1", 3, true),
    });

    expect(readRows(lobby)).toEqual([[LobbyRow.Mine, ["own"]]]);
});

it("shows a guest Create new alone, whose form asks the guest to sign in, and no public island", () => {
    const lobby = listLobbyIslands({
        directory: directory({
            rules: { ...directory().rules, worldsLeft: 0 },
            recent: [publicIsland("busy")],
        }),
        here: here("busy", 6, true),
    });

    expect(readRows(lobby)).toEqual([[LobbyRow.Mine, []]]);
});

it("keeps every friend's island, the one the page plays in among them, past a row's cap", () => {
    const friends = Array.from(
        { length: mostIslandsInRow + 1 },
        (_, index) => ({
            playerId: requirePlayerId(`p-${index}`),
            name: `Friend ${index}`,
            world: island(`friend-${index}`),
        }),
    );
    const held = friends[mostIslandsInRow].world;
    const lobby = listLobbyIslands({
        directory: directory({
            friendsOnline: friends,
            recent: [held, island("beach")],
            rules: { ...directory().rules, isCreationAllowed: false },
        }),
        here: here(held.id),
    });

    expect(readRows(lobby)).toEqual([
        [LobbyRow.Friends, friends.map(({ world }) => world.id)],
        [LobbyRow.Recent, ["beach"]],
    ]);
    expect(lobby.rows[0].islands.at(-1)?.isHere).toBe(true);
});

it("keeps My islands for Create new, puts the island the page plays in first among the recent where no row shows it, and caps a row", () => {
    const many = Array.from({ length: mostIslandsInRow + 2 }, (_, index) =>
        island(`seen-${index}`),
    );
    const lobby = listLobbyIslands({
        directory: directory({
            recent: many,
            mine: [island("gone", { state: WorldInfoState.Deleted })],
        }),
        here: { ...here("linked", 3), name: "A linked island" },
    });

    expect(readRows(lobby)).toEqual([
        [LobbyRow.Mine, []],
        [
            LobbyRow.Recent,
            ["linked", ...many.slice(0, mostIslandsInRow).map(({ id }) => id)],
        ],
    ]);
    expect(lobby.rows[1].islands[0]).toEqual({
        worldId: "linked",
        name: "A linked island",
        ownerPlayerId: null,
        ownerName: null,
        playerCount: 3,
        friendOn: null,
        isHere: true,
    });
});

it("asks previews of the rows' islands, each once, within the limit, and none of the island here", () => {
    const rows = [
        requireWorldId("here"),
        ...Array.from({ length: mostPreviews + 1 }, (_, index) =>
            requireWorldId(`row-${index}`),
        ),
    ];

    const asked = listPreviewAsks({
        rows: [...rows, rows[1]],
        here: requireWorldId("here"),
    });

    expect(asked).toEqual(rows.slice(1, mostPreviews + 1));
});

it("asks for every row's island in one ask", () => {
    expect(mostLobbyIslands).toBeLessThanOrEqual(mostPreviews);
});

it("shows at most mostLobbyIslands islands, the player's own first and the friends' in their order, keeping a place for the island the page plays in", () => {
    const mine = [island("home", { lastVisitAt: 2 }), island("second")];
    const friends = Array.from({ length: mostLobbyIslands }, (_, index) =>
        island(`friend-${index}`, { lastVisitAt: mostLobbyIslands - index }),
    );
    const held = friends.at(-1)!;
    const lobby = listLobbyIslands({
        directory: directory({
            mine,
            shared: friends,
            recent: [island("beach")],
        }),
        here: here(held.id),
    });

    const shownFriends = mostLobbyIslands - mine.length - 1;
    expect(readRows(lobby)).toEqual([
        [LobbyRow.Mine, ["home", "second"]],
        [
            LobbyRow.Friends,
            [...friends.slice(0, shownFriends).map(({ id }) => id), held.id],
        ],
    ]);
    expect(lobby.rows.flatMap(({ islands }) => islands).length).toBe(
        mostLobbyIslands,
    );
    //  Seven to nine islands on the home screen.
    expect(mostLobbyIslands).toBeGreaterThanOrEqual(7);
    expect(mostLobbyIslands).toBeLessThanOrEqual(9);
});

it("reads an island as Play's new one only while every sign holds", () => {
    //  Each row breaks one sign of the island Play made and the game has
    //  not set: the player's own as primary owner, not the creator's, not
    //  deleted, under Play's name, with no settings of the game's.
    const unset: Partial<WorldInfo> = {
        name: "My world",
        standing: WorldInfoStanding.Owner,
        isPrimaryOwner: true,
        isCreatorOwned: false,
        state: WorldInfoState.Ready,
        settings: {},
    };
    const rows: [string, Partial<WorldInfo>, boolean][] = [
        ["all signs", {}, true],
        ["no settings at all", { settings: null }, true],
        ["a guest's trial island", { expiresAt: Date.UTC(2026, 11, 15) }, true],
        ["a member's", { standing: WorldInfoStanding.Member }, false],
        ["a co-owner's", { isPrimaryOwner: false }, false],
        ["the creator's", { isCreatorOwned: true }, false],
        ["deleted", { state: WorldInfoState.Deleted }, false],
        ["another name", { name: "Mango Cove" }, false],
        ["settings set", { settings: { visitorsBuild: false } }, false],
    ];
    for (const [sign, fields, isNew] of rows)
        expect([
            sign,
            isUnsetIsland(island("made", { ...unset, ...fields })),
        ]).toEqual([sign, isNew]);
});

it("sets the island's settings after a rename that was done or refused for its name, and after no other answer", () => {
    const rows: [WorldRequestOutcome, string | null, boolean][] = [
        [WorldRequestOutcome.Done, null, true],
        [WorldRequestOutcome.Refused, "name-refused", true],
        [WorldRequestOutcome.Refused, "failed", false],
        [WorldRequestOutcome.Refused, "unavailable", false],
        [WorldRequestOutcome.Refused, "busy", false],
        [WorldRequestOutcome.Refused, "not-found", false],
        [WorldRequestOutcome.Cancelled, null, false],
    ];
    for (const [outcome, refusal, isSettled] of rows)
        expect(isNameSettled({ outcome, refusal, message: null })).toBe(
            isSettled,
        );
});
