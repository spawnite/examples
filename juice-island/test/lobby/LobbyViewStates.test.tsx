import { create } from "@react-three/test-renderer";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requirePlayerId,
    requireWorldId,
    WorldDirectoryStatus,
    WorldInfoStanding,
    WorldInfoState,
    WorldRequestOutcome,
    type WorldDirectory,
    type WorldInfo,
} from "@spawnite/engine";
import { freshIslandPreview } from "../../src/lobby/islandPreview";
import { listLobbyIslands, type LobbyHere } from "../../src/lobby/lobbyIslands";
import { LobbyView } from "../../src/lobby/LobbyView";
import { useLobby } from "../../src/lobby/lobbyStore";
import type { LobbyIslandsRead } from "../../src/lobby/useLobbyIslands";

//  The lobby's sandbars in each state a player meets it in: Create new
//  and Invite friends beside the player's first island, Invite friends
//  inviting to it, and Create new alone for a player with none, a guest
//  among them.

const inviteFriends = vi.hoisted(() => vi.fn());
let directory: WorldDirectory;
/** The island the page plays in, where a test names one. */
let here: LobbyHere | null = null;
/** Whether the app has answered the island list. */
let isAnswered = true;
/** What each Panel the view mounted holds, drawn on the page by the test,
 *  since the test renderer draws three.js alone. */
let panels: ReactNode[] = [];
//  The lobby's caption and its hand read the player's tutorials, which
//  test/hud/SceneCaption.test.tsx covers with a world.
vi.mock("../../src/hud/SceneCaption", () => ({
    LobbyCaption: () => null,
    useIsCaptionDue: () => false,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorldDirectory: () => ({
        status: WorldDirectoryStatus.Ready,
        directory,
        inviteFriends,
    }),
    useLoadingHold: () => undefined,
    useInspect: () => undefined,
    Views: ({ children }: { children: ReactNode }) => children,
    WaterContactFoam: ({ children }: { children: ReactNode }) => children,
    Panel: ({ children }: { children: ReactNode }) => {
        panels.push(children);
        return null;
    },
}));
vi.mock("@react-three/drei", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@react-three/drei")>()),
    Html: () => null,
}));
//  The islands' own drawing, which loads models; none of it draws a
//  button.
vi.mock("../../src/lobby/Miniatures", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    Miniatures: () => null,
}));
vi.mock("../../src/lobby/LobbySailboat", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    LobbySailboat: () => null,
}));
vi.mock("../../src/lobby/Islets", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    Islets: () => null,
}));
vi.mock("../../src/lobby/LobbyPlate", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    LobbyPlate: () => null,
}));
vi.mock("../../src/lobby/SailRoute", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    SailRoute: () => null,
}));
vi.mock("../../src/lobby/useLobbyIslands", () => ({
    useLobbyIslands: (): LobbyIslandsRead => ({
        islands: isAnswered ? listLobbyIslands({ directory, here }) : null,
        readPreview: () => freshIslandPreview,
        fetched: [],
    }),
}));
vi.mock("../../src/lobby/useSail", () => ({
    useTapIsland: () => () => undefined,
}));

/** An island the directory lists. */
function island(id: string): WorldInfo {
    return {
        id: requireWorldId(id),
        name: `${id} island`,
        kind: "",
        standing: WorldInfoStanding.Owner,
        isPrimaryOwner: true,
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
    };
}

/** A directory with `fields`, and `worldsLeft` worlds left to make. */
function readDirectory(
    fields: Partial<WorldDirectory>,
    worldsLeft = 9,
): WorldDirectory {
    return {
        rules: {
            isCreationAllowed: true,
            isListingAllowed: false,
            kinds: [],
            worldsLeft,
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

/** Mounts the lobby on `directory` and draws its Panels on the page. */
async function mountLobby() {
    panels = [];
    const renderer = await create(<LobbyView />, { width: 393, height: 852 });
    render(<>{panels}</>);
    return renderer;
}

afterEach(() => {
    inviteFriends.mockReset();
    here = null;
    isAnswered = true;
    useLobby.setState(useLobby.getInitialState(), true);
});

it("holds Create new beside Invite friends for a player with a friend's island, whose press names the new island", async () => {
    directory = readDirectory({
        mine: [island("home")],
        friendsOnline: [
            {
                playerId: requirePlayerId("p-sam"),
                name: "Sam",
                world: island("sams"),
            },
        ],
    });
    const renderer = await mountLobby();

    expect(screen.getByRole("button", { name: /Create new/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Invite friends/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Create new/ }));
    expect(useLobby.getState().isNaming).toBe(true);
    await renderer.unmount();
});

it("holds Invite friends beside the player's first island, which it invites to", async () => {
    directory = readDirectory({ mine: [island("home")] });
    inviteFriends.mockResolvedValue({
        outcome: WorldRequestOutcome.Refused,
        refusal: "unavailable",
        message: null,
    });
    const renderer = await mountLobby();

    fireEvent.click(screen.getByRole("button", { name: /Invite friends/ }));
    expect(inviteFriends).toHaveBeenCalledWith("home");
    await vi.waitFor(() =>
        expect(useLobby.getState().refusal).toBe(
            "Your friends cannot be invited now.",
        ),
    );
    await renderer.unmount();
});

it.each([
    ["a signed-in player with no island", 9],
    ["a guest", 0],
])(
    "holds Create new alone, with no Invite friends, for %s",
    async (_, worldsLeft) => {
        directory = readDirectory({}, worldsLeft);
        const renderer = await mountLobby();

        expect(screen.getByRole("button", { name: /Create new/ })).toBeTruthy();
        expect(
            screen.queryByRole("button", { name: /Invite friends/ }),
        ).toBeNull();
        await renderer.unmount();
    },
);

it.each([
    ["with the island list in hand", true],
    ["before the island list has answered", false],
])(
    "keeps a refused Go home's reason as it opens picked on a friend's island, %s",
    async (_, answeredAtOnce) => {
        const sams = island("sams");
        directory = readDirectory({ mine: [island("home")], shared: [sams] });
        here = { ...sams, worldId: sams.id };
        isAnswered = answeredAtOnce;
        useLobby.getState().open();
        useLobby.getState().refuse("Your island is full.");
        const renderer = await mountLobby();
        isAnswered = true;
        await renderer.update(<LobbyView />);

        expect(useLobby.getState()).toMatchObject({
            picked: "sams",
            refusal: "Your island is full.",
        });
        //  The player's own pick takes the line away.
        useLobby.getState().tapIsland(requireWorldId("home"));
        expect(useLobby.getState().refusal).toBeNull();
        await renderer.unmount();
    },
);
