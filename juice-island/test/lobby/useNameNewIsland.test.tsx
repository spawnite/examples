// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    requireWorldId,
    WorldDirectoryStatus,
    WorldInfoStanding,
    WorldInfoState,
    WorldRequestOutcome,
    type WorldDirectory,
    type WorldInfo,
} from "@spawnite/engine";
import { useLobby } from "../../src/lobby/lobbyStore";
import { useNameNewIsland } from "../../src/lobby/useNameNewIsland";

//  Every arrival plays on the island the page joined, with no lobby, no
//  make and no move. The island Play just made for a new player is named
//  for its owner and set, once, whenever the directory answers.

const create = vi.hoisted(() => vi.fn());
const join = vi.hoisted(() => vi.fn());
const rename = vi.hoisted(() => vi.fn());
const setSettings = vi.hoisted(() => vi.fn());
let directory: WorldDirectory | null = null;
let heldId: string | null = null;
let selfName = "Ada";
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorldDirectory: () => ({
        status:
            directory === null
                ? WorldDirectoryStatus.Loading
                : WorldDirectoryStatus.Ready,
        directory,
        create,
        join,
        rename,
        setSettings,
    }),
    useHeldWorld: () => (heldId === null ? null : { id: heldId }),
}));
vi.mock("../../src/hud/islandIdentity", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/islandIdentity")>()),
    useSelfName: () => selfName,
}));

/** An island the player owns. */
const home: WorldInfo = {
    id: requireWorldId("home"),
    name: "Home",
    kind: "",
    standing: WorldInfoStanding.Owner,
    isPrimaryOwner: true,
    ownerPlayerId: null,
    ownerName: "Ada",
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
};

/** A directory with `worldsLeft` worlds left to make and `mine`. */
function readDirectory(worldsLeft: number, mine: WorldInfo[] = []) {
    return {
        rules: {
            isCreationAllowed: true,
            isListingAllowed: false,
            kinds: [],
            worldsLeft,
        },
        mine,
        shared: [],
        recent: [],
        favorites: [],
        deleted: [],
        requested: [],
        friendsOnline: [],
    } satisfies WorldDirectory;
}

/** The island Play made for the player: the platform's name, no settings. */
const made: WorldInfo = {
    ...home,
    id: requireWorldId("made"),
    name: "My world",
    settings: {},
};

beforeEach(() => {
    rename.mockResolvedValue({ outcome: WorldRequestOutcome.Done });
    setSettings.mockResolvedValue({ outcome: WorldRequestOutcome.Done });
});

afterEach(() => {
    for (const verb of [create, join, rename, setSettings]) verb.mockReset();
    directory = null;
    heldId = null;
    selfName = "Ada";
    useLobby.setState(useLobby.getInitialState(), true);
});

/** Mounts the hook and lets its answers land. */
async function arrive() {
    const mounted = renderHook(() => useNameNewIsland());
    await act(() => Promise.resolve());
    return {
        rerender: async () => {
            mounted.rerender();
            await act(() => Promise.resolve());
        },
    };
}

it.each([
    ["a new player on a public island", "public", readDirectory(10)],
    ["a new guest on a public island", "public", readDirectory(1)],
    ["an owner on a public island", "public", readDirectory(9, [home])],
    ["an owner on their own island", "home", readDirectory(9, [home])],
    ["a new player on a friend's island", "friends", readDirectory(10)],
    [
        "an owner of a new island on another one",
        "friends",
        readDirectory(9, [made]),
    ],
])("leaves %s on it: no lobby, make, move or rename", async (_, here, list) => {
    directory = list;
    heldId = here;
    await arrive();

    expect(useLobby.getState().isOpen).toBe(false);
    for (const verb of [create, join, rename, setSettings])
        expect(verb).not.toHaveBeenCalled();
});

it("names the island Play made for the player and sets it as the game makes its own", async () => {
    directory = readDirectory(9, [made]);
    heldId = made.id;
    await arrive();

    expect(create).not.toHaveBeenCalled();
    expect(join).not.toHaveBeenCalled();
    expect(useLobby.getState().isOpen).toBe(false);
    expect(rename).toHaveBeenCalledWith(made.id, "Ada's Island");
    expect(setSettings).toHaveBeenCalledWith(made.id, { visitorsBuild: false });
});

it("names it once, however late the directory, the island and the player's name come and however often they change", async () => {
    selfName = "";
    const page = await arrive();
    heldId = made.id;
    await page.rerender();
    directory = readDirectory(9, [made]);
    await page.rerender();
    expect(rename).not.toHaveBeenCalled();

    selfName = "Ada";
    await page.rerender();
    expect(rename).toHaveBeenCalledOnce();

    directory = readDirectory(9, [{ ...made, playerCount: 1 }]);
    await page.rerender();
    directory = null;
    await page.rerender();
    directory = readDirectory(9, [made]);
    await page.rerender();
    expect(rename).toHaveBeenCalledOnce();
    expect(setSettings).toHaveBeenCalledOnce();
});

it("sets the island's settings once its name is refused", async () => {
    directory = readDirectory(9, [made]);
    heldId = made.id;
    rename.mockResolvedValue({
        outcome: WorldRequestOutcome.Refused,
        refusal: "name-refused",
        message: "That name is not allowed.",
    });
    await arrive();

    expect(setSettings).toHaveBeenCalledWith(made.id, { visitorsBuild: false });
});

it("leaves the island's settings for the next arrival when its rename fails or throws", async () => {
    directory = readDirectory(9, [made]);
    heldId = made.id;
    rename.mockResolvedValue({
        outcome: WorldRequestOutcome.Refused,
        refusal: "failed",
        message: "Try again.",
    });
    await arrive();
    const error = vi.spyOn(console, "error").mockReturnValue(undefined);
    rename.mockRejectedValue(new Error("offline"));
    await arrive();

    expect(rename).toHaveBeenCalledTimes(2);
    expect(setSettings).not.toHaveBeenCalled();
    error.mockRestore();
});

it.each([
    ["in Create new", { settings: { visitorsBuild: false } }],
    ["in the store's world sheet", { name: "Mango Cove" }],
])("leaves an island the player named %s as named", async (_, fields) => {
    directory = readDirectory(9, [{ ...made, ...fields }]);
    heldId = made.id;
    await arrive();

    expect(rename).not.toHaveBeenCalled();
    expect(setSettings).not.toHaveBeenCalled();
});
