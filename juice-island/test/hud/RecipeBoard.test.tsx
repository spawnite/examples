// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    readTrait,
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { addCargo } from "@spawnite/engine/carrying";
import {
    EastHopperTrait,
    PressTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { lime, orange } from "../../src/juice/cargo";
import { Recipe } from "../../src/juice/recipes";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { RecipeBoard } from "../../src/hud/RecipeBoard";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

//  The recipe board over an island with no room: a member learns a blend
//  for the island and sets a press to it, a learn above a tenth of the
//  treasury asks first, and a visitor reads the board and sets nothing.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

/** The island's world, as `mountIsland` makes it. */
type World = Awaited<ReturnType<typeof mountIsland>>["world"];

afterEach(async () => {
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** The island with its board open, `coins` in the treasury, Ada
 *  visiting where `visiting` names the island, and the board's sheet
 *  shown. */
async function openBoard(coins: number, visiting?: Visiting) {
    const { world } = await mountIsland(visiting);
    const authority = requireAuthority(world);
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins });
    setTrait(authority, world.query(JuiceryTrait)[0], JuiceryTrait, {
        recipeBoard: true,
        orangeOrchard: true,
    });
    useHud.setState({ sheet: Sheet.Recipes });
    render(
        <WorldProvider world={world}>
            <RecipeBoard />
        </WorldProvider>,
    );
    await settle(world);
    return world;
}

/** Steps the world as the room answers a command, and lets the board
 *  read it. */
async function settle(world: World) {
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });
}

/** The recipe card named `name`. */
function findCard(name: string) {
    const card = screen.getAllByText(name).at(-1)?.parentElement;
    if (!card) throw new Error(`No card named ${name}.`);
    return within(card);
}

const findWestPress = (world: World) =>
    world
        .query(PressTrait)
        .find((entity) => readTrait(entity, PressTrait)?.press === 0)!;
const findEastHopper = (world: World) =>
    world
        .query(EastHopperTrait)
        .find((entity) => readTrait(entity, EastHopperTrait)?.press === 0)!;
const readWestPress = (world: World) =>
    readTrait(findWestPress(world), PressTrait)!;

it("learns Citrus Twist for the island and sets the west press to it", async () => {
    const world = await openBoard(5000);

    fireEvent.click(
        findCard("Citrus Twist").getByRole("button", { name: /Learn/ }),
    );
    await settle(world);
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(
        5000 - 240,
    );

    fireEvent.click(
        findCard("Citrus Twist").getByRole("button", { name: "Use" }),
    );
    await settle(world);
    expect(readWestPress(world).recipe).toBe(Recipe.CitrusTwist);
    expect(findCard("Citrus Twist").getByText("In use")).not.toBeNull();
});

it("names the orange orchard under a blend's button until the island buys it", async () => {
    const world = await openBoard(5000);
    setTrait(
        requireAuthority(world),
        world.query(JuiceryTrait)[0],
        JuiceryTrait,
        {
            orangeOrchard: false,
        },
    );
    await settle(world);

    const button = findCard("Citrus Twist").getByRole("button", {
        name: "Needs Orange orchard",
    });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.textContent).not.toContain("Needs");
    expect(
        findCard("Citrus Twist")
            .getByText("Needs Orange orchard")
            .closest("button"),
    ).toBeNull();
});

it("greys a blend's button short of coins with its price alone, and writes no refusal", async () => {
    await openBoard(10);

    const button = findCard("Sunrise Punch").getByRole("button", {
        name: "Not enough coins",
    });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.textContent).toMatch(/^[\d,]+$/);
    expect(screen.queryByText("Not enough coins")).toBeNull();
});

it("asks before learning a blend above a tenth of the treasury", async () => {
    await openBoard(1000);

    fireEvent.click(
        findCard("Sunrise Punch").getByRole("button", { name: /Learn/ }),
    );

    expect(screen.getByText("Spends 48% of the treasury")).not.toBeNull();
});

it("says what the west press waits for to start a batch", async () => {
    const world = await openBoard(5000);
    fireEvent.click(
        findCard("Citrus Twist").getByRole("button", { name: /Learn/ }),
    );
    await settle(world);
    fireEvent.click(
        findCard("Citrus Twist").getByRole("button", { name: "Use" }),
    );
    await settle(world);

    const west = findWestPress(world);
    addCargo(requireAuthority(world), west, [{ cargo: lime }, { cargo: lime }]);
    await settle(world);

    expect(screen.getByText(/Needs 1 orange/)).not.toBeNull();
});

it("shows a visitor on a player's island every recipe, and Members set on each", async () => {
    await openBoard(5000, { isPublic: false });

    //  Plain juice and each blend.
    expect(screen.getAllByText("Members set")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: "Use" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Learn/ })).toBeNull();
});

it("shows Mangrove Cooler locked with the trail's pages filed, and no price to learn it", async () => {
    await openBoard(5000);

    const card = findCard("Mangrove Cooler");
    expect(card.getByText("Pages on the trail: 0 of 3")).not.toBeNull();
    expect(card.queryByRole("button", { name: /Learn/ })).toBeNull();
});

it("names the blend a vat still pours after the press is set to another", async () => {
    const world = await openBoard(10_000);
    for (const name of ["Citrus Twist", "Sunrise Punch"]) {
        fireEvent.click(findCard(name).getByRole("button", { name: /Learn/ }));
        await settle(world);
    }
    fireEvent.click(
        findCard("Citrus Twist").getByRole("button", { name: "Use" }),
    );
    await settle(world);
    const authority = requireAuthority(world);
    addCargo(authority, findWestPress(world), [
        { cargo: lime },
        { cargo: lime },
    ]);
    addCargo(authority, findEastHopper(world), [{ cargo: orange }]);
    await settle(world);

    fireEvent.click(
        findCard("Sunrise Punch").getByRole("button", { name: "Use" }),
    );
    await settle(world);

    expect(
        screen.getByText("Citrus Twist: 3 left, then Sunrise Punch"),
    ).not.toBeNull();
});
