// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    readPlayerId,
    readTickRate,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import { addItem, openStorage } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Material, materialUnits } from "../../src/gathering/resources";
import { CraftingPane, CraftingPlace } from "../../src/lantern/CraftingPane";
import { spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable } from "./coveredTable";
import { markEveryPictureReady } from "../items/pictureStubs";

//  The crafting pane at the group's covered table, open, while its home's
//  night shuts the table: the table's recipes wait for the night to end.

//  The lanterns whose home night runs, which a test sets.
const closed = new Set<Entity>();
vi.mock("../../src/home/swept", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/home/swept")>()),
    isHomeBenchClosedForNight: (_world: unknown, lantern: Entity) =>
        closed.has(lantern),
}));
afterEach(() => closed.clear());

markEveryPictureReady();

const start = 1_800_000_000;

/** Ada 2 m from her group's home at the origin, its covered table open in
 *  her window, with 20 wood, and the place line and the pane drawn. */
function setUp(createTestWorld: CreateTestWorld) {
    const { world, step } = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(world, start);
    const character = spawnBareCharacter(world, {
        position: { x: 2, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const ada = addPlayer(world, { name: "Ada", controlled: character });
    const home = spawnTestLantern(world, {
        position: [0, 0, 0],
        level: 4,
        emptyAtSeconds: start + 86_400,
        planter: readPlayerId(ada),
    });
    const { table } = spawnCoveredTable(world, home);
    //  The room gives the table its window on the step.
    step();
    expect(openStorage(requireAuthority(world), character, table)).toBe(true);
    addItem(requireAuthority(world), character, {
        item: Material.Wood,
        count: 20 * materialUnits[Material.Wood],
    });
    const view = () =>
        render(
            <WorldProvider world={world}>
                <CraftingPlace />
                <CraftingPane />
            </WorldProvider>,
        );
    const answer = () => act(() => step(Math.ceil(readTickRate(world) / 4)));
    return { world, home, view, answer };
}

const roundsRow = () =>
    within(screen.getByRole("group", { name: "Recipes" })).getByRole("button", {
        name: /^Charcoal revolver rounds/,
    });

it("shuts the table for its home's night, and opens it again once the night ends", ({
    createTestWorld,
}) => {
    const { home, view, answer } = setUp(createTestWorld);
    answer();
    view();
    expect(screen.getByText(/^Tier II · /)).toBeInTheDocument();

    //  The bell rings: the table shuts for the night.
    closed.add(home);
    answer();
    expect(screen.getByText(/^Shut for the night · /)).toBeInTheDocument();
    //  Locked for the night, it folds with the other locked rows.
    fireEvent.click(
        within(screen.getByRole("group", { name: "Recipes" })).getByRole(
            "button",
            { name: /^\d+ more locked$/ },
        ),
    );
    expect(roundsRow()).toHaveAttribute(
        "aria-label",
        "Charcoal revolver rounds ×6, After the night",
    );

    //  The home's night ends: the table is the player's again.
    closed.delete(home);
    answer();
    expect(screen.getByText(/^Tier II · /)).toBeInTheDocument();
    expect(roundsRow()).not.toHaveAttribute(
        "aria-label",
        "Charcoal revolver rounds ×6, After the night",
    );
});
