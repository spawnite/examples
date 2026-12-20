// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireWorldId,
    SignInRefusal,
    WorldDirectoryStatus,
    WorldInfoStanding,
    WorldInfoState,
    WorldRequestOutcome,
    SignInOutcome,
    type SignInResult,
    type WorldDirectory,
    type WorldInfo,
} from "@spawnite/engine";
import { KeepIslandLine } from "../../src/hud/KeepIslandLine";
import { InviteSheet } from "../../src/hud/InviteSheet";
import { useHud, Sheet } from "../../src/hud/hudStore";
import { useSignIn } from "../../src/hud/SignInButton";
import { LobbyHud } from "../../src/lobby/LobbyHud";
import { useLobby } from "../../src/lobby/lobbyStore";

//  A trial island, one the platform erases unless its owner signs in, says
//  its last day and Sign in to keep it, from the player's own press. A
//  kept island says neither. A sign-in the app declines leaves quietly,
//  and the invite sheet and a refused make offer Sign in where it answers
//  them.

const requestSignIn = vi.hoisted(() => vi.fn<() => Promise<SignInResult>>());
const shareWorld = vi.hoisted(() => vi.fn());
const browsePlaces = vi.hoisted(() => vi.fn());
const join = vi.hoisted(() => vi.fn());
const restartGame = vi.hoisted(() => vi.fn());
let directory: WorldDirectory | null = null;
//  The directory the app stopped serving this page, as after a sign-in.
let isUnavailable = false;
//  The lobby's caption reads the player's tutorials, which
//  test/hud/SceneCaption.test.tsx covers with a world.
vi.mock("../../src/hud/SceneCaption", () => ({
    LobbyCaption: () => null,
    useIsCaptionDue: () => false,
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    requestSignIn,
    restartGame,
    useHeldWorld: () => ({
        id: requireWorldId("home"),
        isCreatorOwned: false,
        isListed: false,
    }),
    useWorldDirectory: () =>
        isUnavailable
            ? {
                  status: WorldDirectoryStatus.Unavailable,
                  directory: null,
                  shareWorld,
                  browsePlaces,
              }
            : directory === null
              ? { status: WorldDirectoryStatus.Loading, directory: null }
              : {
                    status: WorldDirectoryStatus.Ready,
                    directory,
                    shareWorld,
                    join,
                },
}));
vi.mock("../../src/hud/islandIdentity", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/islandIdentity")>()),
    useSelfName: () => "Ada",
}));

/** The start of the UTC day the platform may erase the trial island. */
const erasedFrom = Date.UTC(2026, 11, 15);

/** The player's own island, here, a trial one where `expiresAt` is set. */
function home(expiresAt: number | null): WorldInfo {
    return {
        id: requireWorldId("home"),
        name: "Ada's Island",
        kind: "",
        standing: WorldInfoStanding.Owner,
        isPrimaryOwner: true,
        ownerPlayerId: null,
        ownerName: "Ada",
        isCreatorOwned: false,
        state: WorldInfoState.Ready,
        isStranded: false,
        isRunning: true,
        playerCount: 1,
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
        expiresAt,
        settings: null,
        browseSettings: {},
        codes: null,
    };
}

function readDirectory(mine: WorldInfo[]): WorldDirectory {
    return {
        rules: {
            isCreationAllowed: true,
            isListingAllowed: false,
            kinds: [],
            worldsLeft: 0,
        },
        mine,
        shared: [],
        recent: [],
        favorites: [],
        deleted: [],
        requested: [],
        friendsOnline: [],
    };
}

/** Presses `name` and lets the sign-in's answer land. */
async function press(name: string | RegExp) {
    fireEvent.click(screen.getByRole("button", { name }));
    await act(() => Promise.resolve());
}

afterEach(() => {
    requestSignIn.mockReset();
    shareWorld.mockReset();
    browsePlaces.mockReset();
    join.mockReset();
    restartGame.mockReset();
    directory = null;
    isUnavailable = false;
    useSignIn.setState(useSignIn.getInitialState(), true);
    useHud.setState(useHud.getInitialState(), true);
    useLobby.setState(useLobby.getInitialState(), true);
    document.body.replaceChildren();
});

it("says a trial island's last day, the day before its erase, and signs in from the player's press", async () => {
    directory = readDirectory([home(erasedFrom)]);
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Done,
        refusal: null,
    });
    render(<KeepIslandLine />);

    expect(screen.getByText("Until 14 Dec")).toBeTruthy();
    expect(requestSignIn).not.toHaveBeenCalled();
    await press("Sign in to keep it");
    expect(requestSignIn).toHaveBeenCalledOnce();
});

it("says nothing on an island kept for good, a signed-in player's", () => {
    directory = readDirectory([home(null)]);
    const { container } = render(<KeepIslandLine />);

    expect(container.textContent).toBe("");
});

it("takes the button away quietly once the app declines to open the sign-in again", async () => {
    directory = readDirectory([home(erasedFrom)]);
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Refused,
        refusal: SignInRefusal.Declined,
    });
    render(<KeepIslandLine />);

    await press("Sign in to keep it");

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Until 14 Dec")).toBeTruthy();
});

it("says why when the browser blocked the sign-in", async () => {
    directory = readDirectory([home(erasedFrom)]);
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Refused,
        refusal: SignInRefusal.PopupBlocked,
    });
    render(<KeepIslandLine />);

    await press("Sign in to keep it");

    expect(screen.getByRole("status").textContent).toBe(
        "Allow pop-ups to sign in.",
    );
});

it("says the player is signed in, with no Sign in left, where the game goes on as the account on a new page", async () => {
    directory = readDirectory([home(erasedFrom)]);
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.DoneOnNewPage,
        refusal: null,
    });
    render(<KeepIslandLine />);

    await press("Sign in to keep it");

    expect(screen.getByRole("status").textContent).toBe("Signed in.");
    expect(screen.queryByRole("button")).toBeNull();
});

it("says the sign-in failed where the app refused it for a reason this engine does not list", async () => {
    directory = readDirectory([home(erasedFrom)]);
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Refused,
        refusal: SignInRefusal.Unknown,
    });
    render(<KeepIslandLine />);

    await press("Sign in to keep it");

    expect(screen.getByRole("status").textContent).toBe(
        "Sign-in failed. Try again.",
    );
});

it("offers Sign in to invite on a trial island, which issues no invite link", async () => {
    directory = readDirectory([home(erasedFrom)]);
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Cancelled,
        refusal: null,
    });
    useHud.setState({ sheet: Sheet.Invite });
    render(<InviteSheet />);

    expect(
        screen.queryByRole("button", { name: "Share the invite link" }),
    ).toBeNull();
    await press("Sign in to invite friends");
    expect(requestSignIn).toHaveBeenCalledOnce();
});

it("keeps the invite link on a kept island", () => {
    directory = readDirectory([home(null)]);
    useHud.setState({ sheet: Sheet.Invite });
    render(<InviteSheet />);

    expect(
        screen.getByRole("button", { name: "Share the invite link" }),
    ).toBeTruthy();
    expect(
        screen.queryByRole("button", { name: "Sign in to invite friends" }),
    ).toBeNull();
});

it("says at an island's row why its join was refused, on the sheet, and opens no island list", async () => {
    const cove = { ...home(null), id: requireWorldId("cove"), name: "Cove" };
    //  Visited lately too, so it stands in two lists: the pressed row alone
    //  takes the line.
    directory = { ...readDirectory([home(null), cove]), recent: [cove] };
    join.mockResolvedValueOnce({
        outcome: WorldRequestOutcome.Refused,
        refusal: "not-found",
        message: "That island is gone.",
    });
    useHud.setState({ sheet: Sheet.Invite });
    render(<InviteSheet />);

    const pressCove = async () => {
        fireEvent.click(screen.getAllByRole("button", { name: /^Cove/ })[0]);
        await act(() => Promise.resolve());
    };
    await pressCove();

    expect(join).toHaveBeenCalledWith({ worldId: "cove" });
    expect(screen.getByRole("status").textContent).toBe("That island is gone.");
    expect(useHud.getState().sheet).toBe(Sheet.Invite);
    expect(useLobby.getState().isOpen).toBe(false);

    //  The next press takes the line away while it waits.
    join.mockReturnValueOnce(new Promise(() => undefined));
    await pressCove();
    expect(screen.queryByRole("status")).toBeNull();
});

it("only closes the sheet on a press of the island the page plays in", async () => {
    directory = readDirectory([home(null)]);
    useHud.setState({ sheet: Sheet.Invite });
    render(<InviteSheet />);

    await press(/^Ada's Island/);

    expect(join).not.toHaveBeenCalled();
    expect(useHud.getState().sheet).toBe(Sheet.None);
});

it("offers a reload in the invites' place once the app stops serving the page its islands, as after a sign-in that worked", () => {
    isUnavailable = true;
    useHud.setState({ sheet: Sheet.Invite });
    render(<InviteSheet />);

    expect(
        screen.getByText("Your islands aren't showing right now."),
    ).toBeTruthy();
    for (const name of [
        "Share the invite link",
        "Invite a friend by name",
        "Browse islands",
        "Sign in to invite friends",
    ])
        expect(screen.queryByRole("button", { name })).toBeNull();
    expect(restartGame).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reload game" }));
    expect(restartGame).toHaveBeenCalledOnce();
});

it("puts Sign in beside a refused make that signing in answers, over the lobby", async () => {
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Cancelled,
        refusal: null,
    });
    useLobby.getState().refuseForSignIn("Sign in to make your island.");
    render(<LobbyHud />);

    expect(screen.getByText("Sign in to make your island.")).toBeTruthy();
    await press("Sign in");
    expect(requestSignIn).toHaveBeenCalledOnce();
});

it("clears the refused make's line once the player signs in, and keeps it on a cancel", async () => {
    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Cancelled,
        refusal: null,
    });
    useLobby.getState().refuseForSignIn("Sign in to make your island.");
    render(<LobbyHud />);

    await press("Sign in");
    expect(screen.getByText("Sign in to make your island.")).toBeTruthy();

    requestSignIn.mockResolvedValue({
        outcome: SignInOutcome.Done,
        refusal: null,
    });
    await press("Sign in");
    //  Create new makes the island as the account, on the directory the
    //  lobby shows: the game cannot tell the account's from the guest's.
    expect(screen.queryByText("Sign in to make your island.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
});
