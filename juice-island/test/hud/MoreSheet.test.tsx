// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    WorldProvider,
    WorldRequestOutcome,
    type WorldId,
    type WorldRequestResult,
} from "@spawnite/engine";
import { BoatState, BoatTrait } from "../../src/dock/boat";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { Sheet, useHud } from "../../src/hud/hudStore";
import type { Island } from "../../src/hud/islandIdentity";
import { MoreButton } from "../../src/hud/MoreButton";
import {
    Destination,
    MoreSheet,
    readMoreGroups,
    type MoreState,
} from "../../src/hud/MoreSheet";
import { useLobby } from "../../src/lobby/lobbyStore";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The island's destinations stand on the More sheet, which the HUD's More
//  button opens, in five groups: each one two taps from the island.

//  The platform's join, which a page outside an app refuses; a case that
//  sails sets it to answer done.
const directory = vi.hoisted(() => ({
    join: null as null | (() => Promise<WorldRequestResult>),
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        useWorldDirectory: () => {
            const worlds = engine.useWorldDirectory();
            return directory.join
                ? { ...worlds, join: directory.join }
                : worlds;
        },
    };
});

//  A room with no world names no owner and seats no visitor, so the rows'
//  reads of the player's standing answer what each case sets.
const standing = vi.hoisted(() => ({ isOwner: true, isVisitor: false }));
vi.mock("../../src/hud/crew", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/crew")>()),
    useIsOwner: () => standing.isOwner,
    useIsVisitor: () => standing.isVisitor,
}));

const held = vi.hoisted(() => ({ island: null as Island | null }));
vi.mock("../../src/hud/islandIdentity", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/islandIdentity")>()),
    useIsland: () => held.island,
}));

const bensIsland: Island = {
    id: "ben-1" as WorldId,
    name: "Ben's Island",
    ownerName: "Ben",
    isOwner: false,
    isPublic: false,
    isVisiting: true,
    home: null,
    isCreationAllowed: true,
};

/** Every row on: the state the sheet is at its fullest in. */
const everyRow: MoreState = {
    isDockOpen: true,
    isIslandOpen: true,
    isChoosing: true,
    isTasksOpen: true,
    isRecipesOpen: true,
    hasSeenRecipes: false,
    fair: "Lime Fair: 2d 4h left",
    isOwner: true,
    isVisitor: false,
    homeName: null,
    isMakingAllowed: false,
};

afterEach(async () => {
    standing.isOwner = true;
    standing.isVisitor = false;
    held.island = null;
    directory.join = null;
    useLobby.setState(useLobby.getInitialState(), true);
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** The island's More button and its sheet, the sheet open by a tap. */
async function openMore() {
    const mounted = await mountIsland();
    render(
        <WorldProvider world={mounted.world}>
            <MoreButton />
            <MoreSheet />
        </WorldProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /^More/ }));
    return mounted;
}

/** The sheet's groups, each with its rows, as the page shows them. */
function readSheet() {
    return Object.fromEntries(
        screen.getAllByRole("region").map((group) => [
            group.getAttribute("aria-label"),
            within(group)
                .getAllByRole("button")
                .map((button) => button.textContent),
        ]),
    );
}

it("groups every row in the sheet's five groups, in order", () => {
    const groups = readMoreGroups(everyRow);

    expect(
        groups.map((group) => [
            group.title,
            group.rows.map((row) => row.destination),
        ]),
    ).toEqual([
        [
            "Orders",
            [Destination.BoatOrder, Destination.NextBoat, Destination.Tasks],
        ],
        ["Making", [Destination.Recipes, Destination.Fair]],
        [
            "Collection",
            [Destination.Book, Destination.Passport, Destination.Looks],
        ],
        ["People", [Destination.Invite, Destination.Crew]],
        ["Travel", [Destination.Islands]],
    ]);
});

it("leaves out a group with no row the player may use", () => {
    const groups = readMoreGroups({
        ...everyRow,
        isRecipesOpen: false,
        fair: null,
    });

    expect(groups.map((group) => group.title)).not.toContain("Making");
});

it("leaves out the boat order and the bottle book below the levels that open them", () => {
    const groups = readMoreGroups({
        ...everyRow,
        isDockOpen: false,
        isIslandOpen: false,
        isChoosing: false,
        isTasksOpen: false,
    });

    const destinations = groups.flatMap((group) =>
        group.rows.map((each) => each.destination),
    );
    expect(destinations).not.toContain(Destination.BoatOrder);
    expect(destinations).not.toContain(Destination.Book);
    expect(destinations).toContain(Destination.Passport);
});

it("lists a fresh island's destinations on the sheet a tap on More opens", async () => {
    await openMore();

    expect(useHud.getState().sheet).toBe(Sheet.More);
    expect(readSheet()).toEqual({
        Orders: ["Boat order"],
        Collection: ["Bottle book", "Passport", "Outfits and boats"],
        People: ["Invite friends", "Crew and island"],
        Travel: ["Other islands"],
    });
});

it("shows a visitor no passport and no boat to choose", async () => {
    standing.isOwner = false;
    standing.isVisitor = true;
    const { world } = await openMore();
    await act(async () => {
        setTrait(
            requireAuthority(world),
            world.query(BoatTrait)[0],
            BoatTrait,
            {
                state: BoatState.Away,
                sailed: 2,
            },
        );
        await Promise.resolve();
    });

    const rows = Object.values(readSheet()).flat();
    expect(rows).not.toContain("Passport");
    expect(rows).not.toContain("Next boat");
});

it.each([
    ["Boat order", Sheet.Status],
    ["Bottle book", Sheet.Book],
    ["Passport", Sheet.Passport],
    ["Invite friends", Sheet.Invite],
    ["Crew and island", Sheet.Menu],
])("opens %s's sheet in place of the More sheet", async (row, sheet) => {
    await openMore();

    fireEvent.click(screen.getByRole("button", { name: row }));

    expect(useHud.getState().sheet).toBe(sheet);
});

it("opens the lobby from Other islands, closing the sheet", async () => {
    await openMore();

    fireEvent.click(screen.getByRole("button", { name: "Other islands" }));

    expect(useLobby.getState().isOpen).toBe(true);
    expect(useHud.getState().sheet).toBe(Sheet.None);
});

it("gives a visitor with an island of their own the way home, named", async () => {
    standing.isOwner = false;
    held.island = {
        ...bensIsland,
        home: { id: "ada-1", name: "Ada's Island" } as Island["home"],
    };
    await openMore();

    expect(readSheet().Travel).toEqual([
        "Other islands",
        "Go home to Ada's Island",
    ]);
});

it("offers a visitor with no island of their own to make one", async () => {
    standing.isOwner = false;
    held.island = bensIsland;
    await openMore();

    fireEvent.click(screen.getByRole("button", { name: "Make your island" }));

    expect(useHud.getState()).toMatchObject({
        sheet: Sheet.Invite,
        isNaming: true,
    });
});

it("offers no new island to a visitor the platform lets make none", async () => {
    standing.isOwner = false;
    held.island = { ...bensIsland, isCreationAllowed: false };
    await openMore();

    expect(readSheet().Travel).toEqual(["Other islands"]);
});

it("offers the owner on the owner's own island no way home", async () => {
    held.island = {
        ...bensIsland,
        isOwner: true,
        isVisiting: false,
        home: { id: "ada-1", name: "Ada's Island" } as Island["home"],
    };
    await openMore();

    expect(readSheet().Travel).toEqual(["Other islands"]);
});

it("sails home as the lobby sails, so the home island opens on itself", async () => {
    directory.join = vi.fn(() =>
        Promise.resolve({
            outcome: WorldRequestOutcome.Done,
            refusal: null,
            message: null,
        }),
    );
    standing.isOwner = false;
    held.island = {
        ...bensIsland,
        home: { id: "ada-1", name: "Ada's Island" } as Island["home"],
    };
    await openMore();

    await act(async () => {
        fireEvent.click(
            screen.getByRole("button", { name: "Go home to Ada's Island" }),
        );
        await Promise.resolve();
    });

    expect(directory.join).toHaveBeenCalledWith({ worldId: "ada-1" });
    expect(useHud.getState().sheet).toBe(Sheet.None);
    expect(useLobby.getState().isOpen).toBe(false);
});

it("opens the lobby with the platform's line when the way home is refused", async () => {
    directory.join = () =>
        Promise.resolve({
            outcome: WorldRequestOutcome.Refused,
            refusal: "full",
            message: "Ada's Island is full.",
        });
    standing.isOwner = false;
    held.island = {
        ...bensIsland,
        home: { id: "ada-1", name: "Ada's Island" } as Island["home"],
    };
    await openMore();

    await act(async () => {
        fireEvent.click(
            screen.getByRole("button", { name: "Go home to Ada's Island" }),
        );
        await new Promise((resolve) => setTimeout(resolve));
    });

    expect(useLobby.getState()).toMatchObject({
        isOpen: true,
        refusal: "Ada's Island is full.",
    });
    expect(useHud.getState().sheet).toBe(Sheet.None);
});

it("opens the next boat's offers from their row under the boat order once the crew chooses", async () => {
    const { world } = await openMore();
    expect(readSheet().Orders).toEqual(["Boat order"]);

    await act(async () => {
        setTrait(
            requireAuthority(world),
            world.query(BoatTrait)[0],
            BoatTrait,
            {
                state: BoatState.Away,
                sailed: 2,
            },
        );
        await Promise.resolve();
    });
    expect(readSheet().Orders.slice(0, 2)).toEqual(["Boat order", "Next boat"]);
    fireEvent.click(screen.getByRole("button", { name: "Next boat" }));

    expect(useHud.getState().sheet).toBe(Sheet.Offers);
});

it("marks the recipe board New on its row and on the More button until the player opens it", async () => {
    const { world } = await openMore();
    await act(async () => {
        setTrait(
            requireAuthority(world),
            world.query(JuiceryTrait)[0],
            JuiceryTrait,
            {
                recipeBoard: true,
            },
        );
        await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "More: new" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Recipes: new" }));

    expect(useHud.getState().sheet).toBe(Sheet.Recipes);
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy();
    useHud.getState().openMore();
    expect(await screen.findByRole("button", { name: "Recipes" })).toBeTruthy();
});
