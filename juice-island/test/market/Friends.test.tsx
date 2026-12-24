// @vitest-environment jsdom
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { it as testWorld } from "@spawnite/engine/testing";
import {
    requirePlayerId,
    WorldDirectoryStatus,
    WorldInfoState,
    WorldInfoStanding,
    WorldRequestOutcome,
    type World,
    type WorldCreatedResult,
    type WorldDirectory,
    type WorldRequestResult,
} from "@spawnite/engine";
import { readIslandPlayers } from "../../src/hud/crew";
import { Friends } from "../../src/market/Friends";
import {
    MarketTrait,
    MarketStage,
    MarketPersonTrait,
} from "../../src/market/market";
import { island, directory } from "../fixtures/worlds";

const join = vi.fn<() => Promise<WorldRequestResult>>();
const invite = vi.fn<() => Promise<WorldRequestResult>>();
const done = {
    outcome: WorldRequestOutcome.Done,
    refusal: null,
    message: null,
};
let canInvite = true;
let covered = false;
let buyerWorld: World | undefined;
let players = [{ name: "Ada", playerId: requirePlayerId("ada") }];
const create = vi.fn<() => Promise<WorldCreatedResult>>();
let listing: WorldDirectory;
let owner = true;
let status = WorldDirectoryStatus.Ready;
let here = island("ada", { ownerName: "Ada", name: "My world" });
const home = island("ben", { ownerName: "Ben", name: "My world" });
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useHeldWorld: () => here,
    useCanInvite: () => canInvite,
    openInvites: () => invite(),
    useWorldDirectory: () => ({ status, directory: listing, join, create }),
    useLoading: () => covered,
    useWorldRead: (read: (world: World) => unknown) =>
        read === readIslandPlayers ? players : buyerWorld && read(buyerWorld),
}));
vi.mock("../../src/hud/islandIdentity", async (original) => ({
    ...(await original<typeof import("../../src/hud/islandIdentity")>()),
    useSelfName: () => "Ben",
    useIsland: () => ({
        id: here.id,
        name: here.name,
        ownerName: here.ownerName,
        isOwner: owner,
        isVisiting: !owner,
        isPublic: false,
        home: owner ? null : (listing.mine[0] ?? null),
        isCreationAllowed: listing.rules.isCreationAllowed,
    }),
}));
beforeEach(() => {
    buyerWorld = undefined;
    covered = false;
    here = island("ada", { ownerName: "Ada", name: "My world" });
    players = [{ name: "Ada", playerId: requirePlayerId("ada") }];
    canInvite = owner = true;
    listing = directory({ mine: [here] });
    status = WorldDirectoryStatus.Ready;
    invite.mockResolvedValue(done);
    join.mockResolvedValue(done);
    create.mockResolvedValue({ ...done, worldId: home.id });
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

function show() {
    render(
        <Friends
            market={{
                ...MarketTrait.schema,
                started: true,
                built: 3,
                stocked: true,
            }}
        />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Friends/ }));
}

it("opens the app's invitations from a press, with a reason and another try on refusal", async () => {
    invite.mockResolvedValueOnce({
        outcome: WorldRequestOutcome.Refused,
        refusal: "busy",
        message: "Another sheet is open.",
    });
    show();
    expect(invite).not.toHaveBeenCalled();
    const open = () =>
        fireEvent.click(screen.getByRole("button", { name: "Invite friends" }));
    open();
    expect(await screen.findByText("Another sheet is open.")).toBeTruthy();
    open();
    await waitFor(() =>
        expect(screen.queryByText("Another sheet is open.")).toBeNull(),
    );
    expect(invite).toHaveBeenCalledTimes(2);
});

it("keeps the owner at home and distinguishes custom island names from defaults", () => {
    listing = directory({
        mine: [here],
        shared: [
            home,
            island("mae", { ownerName: "Mae", name: "Palm Cove" }),
            island("lee", { ownerName: "Lee", name: "Lee’s Island" }),
        ],
    });
    show();
    expect(screen.getByText("Ada's island")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Go home/ })).toBeNull();
    expect(
        screen.getByRole("button", { name: "Ben's island Visit" }),
    ).toBeTruthy();
    expect(
        screen.getByRole("button", { name: "Mae's island · Palm Cove Visit" }),
    ).toBeTruthy();
    expect(
        screen.getByRole("button", { name: "Lee's island Visit" }),
    ).toBeTruthy();
});

it("offers sign-in on the owner's trial without pretending a visit link exists", () => {
    canInvite = false;
    listing = directory({ mine: [{ ...here, expiresAt: 1_800_000_000_000 }] });
    show();
    expect(
        screen.getByRole("button", { name: /Sign in to invite/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Invite friends" })).toBeNull();
});

it("names the host and gives the visitor a job and a route home", async () => {
    owner = false;
    listing = directory({ mine: [home], recent: [here, home] });
    render(
        <Friends market={{ ...MarketTrait.schema, started: true, built: 3 }} />,
    );
    expect(screen.getByText(/Stock the lime stand/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Friends/ }));
    expect(screen.getAllByText(/Ada.s island/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Go home/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Go home/ }));
    await waitFor(() =>
        expect(join.mock.calls).toEqual([[{ worldId: home.id }]]),
    );
});

it("follows a friend, offers other shared and recent islands once, and skips closed places", async () => {
    const shared = island("maple");
    const recent = island("peach", { standing: WorldInfoStanding.Member });
    const friend = requirePlayerId("ben");
    listing = directory({
        mine: [here],
        friendsOnline: [
            { playerId: friend, name: "Ben", world: home },
            { playerId: requirePlayerId("lee"), name: "Lee", world: null },
        ],
        shared: [home, shared, recent],
        recent: [
            here,
            home,
            shared,
            recent,
            island("closed", { state: WorldInfoState.Deleted }),
        ],
    });
    show();
    expect(screen.queryByText(/closed island|Lee/i)).toBeNull();
    join.mockResolvedValueOnce({
        outcome: WorldRequestOutcome.Refused,
        refusal: "full",
        message: "That island is full.",
    });
    fireEvent.click(screen.getByRole("button", { name: /Ben/ }));
    expect(await screen.findByText("That island is full.")).toBeTruthy();
    expect(join.mock.calls).toEqual([[{ friend }]]);
    fireEvent.click(screen.getByRole("button", { name: /maple island/ }));
    await waitFor(() =>
        expect(join).toHaveBeenLastCalledWith({ worldId: shared.id }),
    );
    expect(screen.getByRole("button", { name: /peach island/ })).toBeTruthy();
});

it("shows a visitor the first job only once the cover has lifted", () => {
    owner = false;
    covered = true;
    const board = (
        <Friends market={{ ...MarketTrait.schema, started: false }} />
    );
    const { rerender } = render(board);
    expect(screen.queryByText(/coin pile/i)).toBeNull();
    covered = false;
    rerender(<Friends market={{ ...MarketTrait.schema, started: false }} />);
    expect(screen.getByText(/coin pile/i)).toBeTruthy();
});

testWorld(
    "points visitors at checkout only when a buyer joins the queue",
    ({ createTestWorld }) => {
        owner = false;
        const { world } = createTestWorld();
        buyerWorld = world;
        const market = {
            ...MarketTrait.schema,
            started: true,
            built: 3,
            stocked: true,
        };
        const { rerender } = render(<Friends market={market} />);
        expect(screen.getByText("Visiting Ada")).toBeTruthy();
        expect(screen.getByText("Stock the lime stand")).toBeTruthy();
        const shopper = world.spawn(
            MarketPersonTrait({ stage: MarketStage.Wait }),
        );
        rerender(<Friends market={market} />);
        expect(screen.getByText("Stock the lime stand")).toBeTruthy();
        shopper.set(MarketPersonTrait, {
            stage: MarketStage.Queue,
            isFirst: true,
        });
        rerender(<Friends market={market} />);
        expect(screen.getByText("Pack bags behind the till")).toBeTruthy();
        rerender(<Friends market={{ ...market, sales: 1 }} />);
        expect(screen.getByText("Pack bags behind the till")).toBeTruthy();
        shopper.set(MarketPersonTrait, {
            stage: MarketStage.Leave,
            isFirst: false,
        });
        rerender(<Friends market={{ ...market, sales: 2 }} />);
        expect(screen.getByText("Stock the lime stand")).toBeTruthy();
    },
);

it("names a new arrival and skips the players already on the island", () => {
    const { rerender } = render(<Friends market={MarketTrait.schema} />);
    expect(screen.queryByText(/Ada joined/)).toBeNull();
    players = [...players, { name: "Bea", playerId: requirePlayerId("bea") }];
    rerender(<Friends market={MarketTrait.schema} />);
    expect(screen.getByText("Bea joined")).toBeTruthy();
});

it("creates an island only when a visitor with no home asks", async () => {
    owner = false;
    listing = directory({});
    show();
    expect(create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Create my island/ }));
    await waitFor(() =>
        expect(join.mock.calls).toEqual([[{ worldId: home.id }]]),
    );
    expect(create).toHaveBeenCalledTimes(1);
});

it("never shows stale islands when the directory is unavailable", () => {
    status = WorldDirectoryStatus.Unavailable;
    listing = directory({ recent: [home] });
    canInvite = false;
    show();
    expect(screen.queryByRole("button", { name: /Ben/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Reload game" })).toBeTruthy();
});

it("keeps shared destinations and friends visible beyond the miniature limit", () => {
    const mine = Array.from({ length: 8 }, (_, index) =>
        island("home" + index),
    );
    const shared = Array.from({ length: 5 }, (_, index) =>
        island("crew" + index),
    );
    listing = directory({
        mine: [here, ...mine],
        shared,
        friendsOnline: [
            { playerId: requirePlayerId("ben"), name: "Ben", world: home },
        ],
        recent: shared,
    });
    show();
    expect(screen.getAllByRole("button", { name: /Visit/ })).toHaveLength(14);
    expect(screen.getByRole("button", { name: /Ben playing/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /crew4 island/ })).toBeTruthy();
});

it("names every friend on a shared island and on the way home", () => {
    owner = false;
    const cove = island("cove", { name: "Sunny Cove", ownerName: "Jo" });
    listing = directory({
        mine: [home],
        shared: [cove],
        friendsOnline: [
            { playerId: requirePlayerId("cara"), name: "Cara", world: cove },
            { playerId: requirePlayerId("lee"), name: "Lee", world: cove },
            { playerId: requirePlayerId("jon"), name: "Jon", world: home },
        ],
    });
    show();
    expect(
        screen.getByRole("button", {
            name: /Jo.*Sunny Cove.*Cara.*Lee.*Visit/,
        }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Go home.*Jon/ })).toBeTruthy();
});

it("names the owner on arrival and in the sheet after an island is renamed", () => {
    owner = false;
    here = island("ada", { ownerName: "Ada", name: "Peach Bay" });
    listing = directory({ mine: [home] });
    show();
    expect(screen.getByText(/Visiting Ada.*Peach Bay/)).toBeTruthy();
    expect(screen.getByText(/^Ada.*Peach Bay/)).toBeTruthy();
});
