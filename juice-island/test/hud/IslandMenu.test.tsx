// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    requireWorldId,
    WorldProvider,
    WorldStanding,
    type PlayerEntity,
} from "@spawnite/engine";
import {
    addPlayer,
    removePlayer,
    setHeldWorld,
    settleHeadlessScene,
    setWorldStanding,
} from "@spawnite/engine/testing";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { IslandMenu } from "../../src/hud/IslandMenu";
import {
    addContribution,
    IslandAction,
    writeIslandLog,
} from "../../src/records/islandRecord";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The island menu over an island with no room: everyone on it with the
//  bottles each loaded, the owner's controls for the owner alone, and the
//  log's fifty newest lines.
//  What the standings read answers in place of the stand-in's, where a
//  case sets it.
const lookup = vi.hoisted(() => ({
    override: null as null | {
        standings: undefined;
        access?: undefined;
        isFetching: boolean;
        refusal: string | null;
        message: string | null;
    },
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        useWorldStandings: (
            ...args: Parameters<typeof engine.useWorldStandings>
        ) => {
            const read = engine.useWorldStandings(...args);
            return lookup.override ?? read;
        },
    };
});

//  A room with no world names no owner, so the menu's one read of it
//  answers what each case sets.
const standing = vi.hoisted(() => ({ isOwner: false }));
vi.mock("../../src/hud/crew", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/crew")>()),
    useIsOwner: () => standing.isOwner,
}));

afterEach(async () => {
    //  The menu goes first, so it never reads the island's teardown.
    cleanup();
    standing.isOwner = false;
    lookup.override = null;
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** Ada's island with Ben on it, Ben's three bottles loaded, and the menu
 *  open. */
async function openMenu() {
    const { world, ada, island } = await mountIsland();
    //  The settle runs its work before it resolves.
    let ben!: PlayerEntity;
    await settleHeadlessScene(island, () => {
        ben = addPlayer(world, { name: "Ben" });
        addContribution(requireAuthority(world), world, ben, { bottles: 3 });
        useHud.setState({ sheet: Sheet.Menu });
    });
    render(
        <WorldProvider world={world}>
            <IslandMenu />
        </WorldProvider>,
    );
    return { world, ada, ben, island };
}

/** The row of the crew list or the log that names `text`. */
function findRow(text: string | RegExp) {
    const row = screen.getByText(text).closest("li");
    if (!row) throw new Error(`No row names ${String(text)}.`);
    return within(row);
}

it("lists everyone on the island with the bottles each loaded", async () => {
    await openMenu();

    expect(findRow("Ben").getByText("3")).not.toBeNull();
    expect(findRow("Ada").getByText("0")).not.toBeNull();
    expect(findRow("Ben").getByText("Crew")).not.toBeNull();
});

it("lists a helper who loaded bottles and left, apart from the crew", async () => {
    const { world } = await openMenu();
    act(() => {
        const cy = addPlayer(world, { name: "Cy" });
        addContribution(requireAuthority(world), world, cy, { bottles: 5 });
        removePlayer(world, cy);
    });

    const helpers = within(screen.getByRole("list", { name: "Helpers" }));
    expect(helpers.getByText("Cy")).not.toBeNull();
    expect(helpers.getByText("5")).not.toBeNull();
    expect(helpers.queryByText("Ben")).toBeNull();
    expect(
        within(screen.getByRole("list", { name: "Crew" })).queryByText("Cy"),
    ).toBeNull();
});

it("shows no Helpers while everyone who helped is on the island", async () => {
    await openMenu();

    expect(screen.queryByRole("list", { name: "Helpers" })).toBeNull();
});

it("shows no owner's controls to a member", async () => {
    await openMenu();

    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
});

it("shows the owner Remove on everyone but the owner", async () => {
    standing.isOwner = true;
    await openMenu();

    expect(
        findRow("Ben").getByRole("button", { name: "Remove Ben" }),
    ).not.toBeNull();
    expect(findRow("Ada").queryByRole("button", { name: /Remove/ })).toBeNull();
});

it("shows the owner Promote on a visitor alone", async () => {
    standing.isOwner = true;
    const { world } = await openMenu();
    act(() => {
        const cy = addPlayer(world, { name: "Cy" });
        setWorldStanding(world, cy, WorldStanding.Visitor);
    });

    expect(
        findRow("Cy").getByRole("button", { name: "Promote Cy" }),
    ).not.toBeNull();
    expect(
        findRow("Ben").queryByRole("button", { name: /Promote/ }),
    ).toBeNull();
    expect(
        findRow("Ada").queryByRole("button", { name: /Promote/ }),
    ).toBeNull();
});

it("shows the log's fifty newest lines, newest first", async () => {
    const { world, ada, ben } = await openMenu();
    const authority = requireAuthority(world);
    act(() => {
        writeIslandLog(authority, world, {
            player: ben,
            action: IslandAction.Placed,
            thing: "palm",
        });
        for (let line = 0; line < 59; line++)
            writeIslandLog(authority, world, {
                player: ada,
                action: IslandAction.Planted,
                thing: "lime",
            });
        writeIslandLog(authority, world, {
            player: ben,
            action: IslandAction.Bought,
            thing: "third-press",
        });
    });

    fireEvent.click(screen.getByRole("button", { name: "Log" }));

    const lines = within(screen.getByRole("list", { name: "Log" }))
        .getAllByRole("listitem")
        .map((line) => line.textContent);
    expect(lines).toHaveLength(50);
    expect(lines[0]).toMatch(/^Ben bought the third press/);
    expect(lines[1]).toMatch(/^Ada planted a lime tree/);
    expect(lines.some((line) => line?.includes("placed a palm"))).toBe(false);
});

it("opens a crew member's card over the menu, and the menu again as it closes", async () => {
    await openMenu();

    fireEvent.click(
        screen.getByRole("button", { name: /^Ben, member, on the island$/ }),
    );

    expect(screen.getByText("Sold 0 bottles this visit")).not.toBeNull();
    expect(screen.queryByRole("list", { name: "Crew" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByText("Sold 0 bottles this visit")).toBeNull();
    expect(screen.getByRole("list", { name: "Crew" })).not.toBeNull();
});

it("keeps an away crew member past the roster's first 100 who loaded bottles under Crew, with the owner's controls", async () => {
    standing.isOwner = true;
    const { world } = await openMenu();
    //  The development world's stand-in holds 150 roster entries, 100 a
    //  page: Member 120 is a member past the first page.
    act(() => {
        setHeldWorld(world, { id: requireWorldId("dev") });
        const away = addPlayer(world, {
            name: "Member 120",
            account: "dev-member-120",
        });
        addContribution(requireAuthority(world), world, away, { bottles: 7 });
        removePlayer(world, away);
    });

    const crew = within(await screen.findByRole("list", { name: "Crew" }));
    await waitFor(() => expect(crew.getByText("Member 120")).not.toBeNull());
    const row = findRow("Member 120");
    expect(row.getByText("7")).not.toBeNull();
    expect(row.getByText("Crew")).not.toBeNull();
    expect(
        row.getByRole("button", { name: "Remove Member 120" }),
    ).not.toBeNull();
    expect(
        screen.queryByRole("list", { name: "Helpers" }) &&
            within(screen.getByRole("list", { name: "Helpers" })).queryByText(
                "Member 120",
            ),
    ).toBeFalsy();
});

/** The menu over the development world, its stand-in holding 150 roster
 *  entries, with `name` (as `account`) having loaded bottles and left. */
async function openWithAwayHelper(name: string, account: string) {
    const opened = await openMenu();
    act(() => {
        setHeldWorld(opened.world, { id: requireWorldId("dev") });
        const away = addPlayer(opened.world, { name, account });
        addContribution(requireAuthority(opened.world), opened.world, away, {
            bottles: 4,
        });
        removePlayer(opened.world, away);
    });
    return opened;
}

it("places a helper neither in the crew nor among the helpers while the standings read waits, and in the crew once it answers", async () => {
    standing.isOwner = true;
    lookup.override = {
        standings: undefined,
        isFetching: true,
        refusal: null,
        message: null,
    };
    const { world } = await openWithAwayHelper("Member 130", "dev-member-130");
    expect(screen.queryByText("Member 130")).toBeNull();
    lookup.override = null;
    //  Any change to the island renders the menu again.
    act(() => {
        addPlayer(world, { name: "Dee" });
    });
    const crew = within(await screen.findByRole("list", { name: "Crew" }));
    await waitFor(() => expect(crew.getByText("Member 130")).not.toBeNull());
});

//  A refused read places no one by standing, so each who helped and is
//  not on the roster's pages read so far is listed under Helpers with the
//  bottles loaded, rather than nowhere.
it.each([
    { refusal: "too-many", isFetching: false },
    { refusal: "unavailable", isFetching: false },
    { refusal: "failed", isFetching: true },
])(
    "lists a helper among the helpers while the standings read is refused with $refusal",
    async ({ refusal, isFetching }) => {
        standing.isOwner = true;
        lookup.override = {
            standings: undefined,
            isFetching,
            refusal,
            message: null,
        };
        await openWithAwayHelper("Member 130", "dev-member-130");
        const helpers = within(
            await screen.findByRole("list", { name: "Helpers" }),
        );
        expect(helpers.getByText("Member 130")).not.toBeNull();
        expect(helpers.getByText("4")).not.toBeNull();
    },
);

it("lists a visitor who helped and left as a visitor the owner can remove, with no Promote, since promoting needs the room", async () => {
    standing.isOwner = true;
    await openWithAwayHelper("Member 900", "dev-member-900");
    const crew = within(await screen.findByRole("list", { name: "Crew" }));
    await waitFor(() => expect(crew.getByText("Member 900")).not.toBeNull());
    const row = findRow("Member 900");
    expect(row.getByText("Visitor")).not.toBeNull();
    expect(
        row.getByRole("button", { name: "Remove Member 900" }),
    ).not.toBeNull();
    expect(row.queryByRole("button", { name: /Promote/ })).toBeNull();
});
