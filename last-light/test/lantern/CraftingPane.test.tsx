// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import {
    readPlayerId,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    openStorage,
    removeItem,
    useInventoryWindow,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { addToPurse } from "../../src/gathering/purse";
import { Material, materialUnits } from "../../src/gathering/resources";
import { WeaponId } from "../../src/weapons/arms";
import { BenchItem, benchUnlocks } from "../../src/lantern/bench";
import {
    CraftingPane,
    CraftingPlace,
    readSelected,
} from "../../src/lantern/CraftingPane";
import { readCraftQueue } from "../../src/lantern/craftQueue";
import { spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable } from "./coveredTable";
import { markEveryPictureReady } from "../items/pictureStubs";

//  The Tab window's crafting pane: a search field, the recipe list, the
//  selected recipe's need and have, the amount, Craft, and the queue.

markEveryPictureReady();

const start = 1_800_000_000;

/** Ada at `x`, her level-4 home lantern at the origin with a crafting
 *  table under a roof 3 m east of it unless `hasTable` is false, open in
 *  her window where `isOpen` says, `wood` in her bag, and the pane drawn,
 *  opened on `lead` where given. */
function setUp(
    createTestWorld: CreateTestWorld,
    x: number,
    wood = 80,
    lead?: BenchItem,
    {
        hasTable = true,
        isOpen = false,
    }: { hasTable?: boolean; isOpen?: boolean } = {},
) {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, start);
    const character = spawnBareCharacter(made.world, {
        position: { x, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const ada = addPlayer(made.world, { name: "Ada", controlled: character });
    const lantern = spawnTestLantern(made.world, {
        position: [0, 0, 0],
        level: 4,
        emptyAtSeconds: start + 86_400,
        planter: readPlayerId(ada),
    });
    const table = hasTable
        ? spawnCoveredTable(made.world, lantern).table
        : null;
    //  The room gives the table its window on the step.
    made.step();
    if (table && isOpen)
        expect(
            openStorage(requireAuthority(made.world), character, table),
        ).toBe(true);
    addItem(requireAuthority(made.world), character, {
        item: Material.Wood,
        count: wood,
    });
    render(
        <WorldProvider world={made.world}>
            <CraftingPane lead={lead} />
        </WorldProvider>,
    );
    /** Steps a quarter second, so a sent command is answered. */
    const answer = () =>
        act(() => made.step(Math.ceil(readTickRate(made.world) / 4)));
    return { ...made, character, player: ada, answer };
}

/** Unfolds the locked recipes the list folds into one line. */
function unfold(line: RegExp) {
    fireEvent.click(
        within(screen.getByRole("group", { name: "Recipes" })).getByRole(
            "button",
            { name: line },
        ),
    );
}

it("finds the bandage by typing, and names where a locked row is made", ({
    createTestWorld,
}) => {
    setUp(createTestWorld, 200, 80, undefined, { hasTable: false });
    const search = screen.getByRole("textbox", { name: "Search recipes" });
    expect(search).toHaveAttribute("placeholder", "Search recipes");
    const recipes = screen.getByRole("group", { name: "Recipes" });
    //  200 m from home, no table of the group is in sight: what is made at
    //  one folds into a line.
    unfold(/^\d+ more locked$/);
    expect(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    ).toHaveTextContent("Needs a crafting table");
    fireEvent.change(search, { target: { value: "ban" } });
    expect(
        within(recipes)
            .getAllByRole("button")
            .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["Bandage"]);
    //  An input's name finds every recipe that takes it.
    fireEvent.change(search, { target: { value: "blackwood" } });
    expect(
        within(recipes).getByRole("button", {
            name: /^Double-action revolver/,
        }),
    ).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(within(recipes).queryAllByRole("button")).toEqual([]);
    expect(recipes).toHaveTextContent("No recipe matches");
});

it("says on every row made at a table that it waits for one away from it, the level and the gun where it is selected, and to build one where the group has none", ({
    createTestWorld,
}) => {
    setUp(createTestWorld, 200);
    const recipes = screen.getByRole("group", { name: "Recipes" });
    unfold(/^\d+ more locked$/);
    for (const name of [/^Charcoal revolver rounds/, /^Double-action revolver/])
        expect(
            within(recipes).getByRole("button", { name }),
        ).toHaveAccessibleName(/, At your crafting table$/);
    //  A row that also waits for a level names both.
    expect(
        within(recipes).getByRole("button", { name: /^Tonic/ }),
    ).toHaveAccessibleName("Tonic, At your crafting table · Level 5");
    //  What the player can make here leads the list: the pick and the
    //  bandage, made anywhere.
    expect(
        within(recipes)
            .getAllByRole("button")
            .slice(0, 2)
            .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["Pick", "Bandage"]);
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    );
    const recipe = screen.getByRole("region", { name: "Recipe" });
    expect(recipe).toHaveTextContent("Stand at your crafting table to make it");
    expect(screen.queryByRole("button", { name: /^Craft/ })).toBeNull();
    fireEvent.click(within(recipes).getByRole("button", { name: /^Tonic/ }));
    expect(recipe).toHaveTextContent("At your crafting table, from level 5");
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Double-action revolver/,
        }),
    );
    expect(recipe).toHaveTextContent(
        "At your crafting table, with the Revolver in your bag",
    );
});

it("tells a player in reach of the group's table, with it not open, to press E there", ({
    createTestWorld,
}) => {
    setUp(createTestWorld, 2);
    const recipes = screen.getByRole("group", { name: "Recipes" });
    unfold(/^\d+ more locked$/);
    expect(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    ).toHaveAccessibleName(/, Open your crafting table$/);
    expect(
        within(recipes).getByRole("button", { name: /^Tonic/ }),
    ).toHaveAccessibleName("Tonic, Open your crafting table · Level 5");
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    );
    expect(screen.getByRole("region", { name: "Recipe" })).toHaveTextContent(
        "Press E at your crafting table to make it",
    );
    expect(screen.queryByRole("button", { name: /^Craft/ })).toBeNull();
});

it("sends a player with no table of the group in sight to make it at a table under the home's roof", ({
    createTestWorld,
}) => {
    setUp(createTestWorld, 2, 80, undefined, { hasTable: false });
    const recipes = screen.getByRole("group", { name: "Recipes" });
    unfold(/^\d+ more locked$/);
    expect(
        within(recipes).getByRole("button", { name: /^Tonic/ }),
    ).toHaveAccessibleName("Tonic, Needs a crafting table · Level 5");
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    );
    const recipe = screen.getByRole("region", { name: "Recipe" });
    expect(recipe).toHaveTextContent(
        "Make it at a crafting table under your home's roof",
    );
    fireEvent.click(within(recipes).getByRole("button", { name: /^Tonic/ }));
    expect(recipe).toHaveTextContent(
        "Make it at a crafting table under your home's roof, from level 5",
    );
});

it("at the table, says the level a row opens at or the gun it refits, and counts the gun a refit takes", ({
    createTestWorld,
}) => {
    const { world, character, answer } = setUp(
        createTestWorld,
        2,
        80,
        undefined,
        {
            isOpen: true,
        },
    );
    const recipes = screen.getByRole("group", { name: "Recipes" });
    const recipe = screen.getByRole("region", { name: "Recipe" });
    unfold(/^\d+ more locked$/);
    fireEvent.click(within(recipes).getByRole("button", { name: /^Tonic/ }));
    expect(recipe).toHaveTextContent("Needs lantern level 5");
    for (const material of [Material.Charcoal, Material.Sulfur])
        addItem(requireAuthority(world), character, {
            item: material,
            count: 5 * materialUnits[material],
        });
    answer();
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    );
    for (let at = 0; at < 4; at += 1)
        fireEvent.click(screen.getByRole("button", { name: "More" }));
    //  The output counts every batch.
    expect(recipe).toHaveTextContent("Charcoal revolver rounds ×30");
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Double-action revolver/,
        }),
    );
    expect(recipe).toHaveTextContent("Needs the Revolver in your bag");
    addItem(requireAuthority(world), character, {
        item: WeaponId.Revolver,
        count: 1,
    });
    answer();
    const gun = within(recipe).getByRole("row", { name: /Revolver, refit/ });
    expect(gun).toHaveTextContent(/1\s*1/);
    //  A refit makes one, whatever amount was picked before.
    expect(screen.getByRole("status", { name: "Amount" })).toHaveTextContent(
        "1",
    );
    expect(screen.getByRole("button", { name: "More" })).toBeDisabled();
    expect(recipe).toHaveTextContent("Refit: trades your Revolver");
    expect(
        screen.getByRole("button", { name: "Craft 1 Double-action revolver" }),
    ).toBeInTheDocument();
});

it("steps the amount with more, fewer and the most the bag affords, shows the need and have and what it does, then queues five and cancels them", ({
    createTestWorld,
}) => {
    const { character, answer } = setUp(createTestWorld, 200, 80);
    const recipes = screen.getByRole("group", { name: "Recipes" });
    fireEvent.click(within(recipes).getByRole("button", { name: /^Bandage/ }));
    const recipe = screen.getByRole("region", { name: "Recipe" });
    expect(recipe).toHaveTextContent("Heals 10 at once and 25 over 10 s");
    const wood = within(recipe).getByRole("row", { name: /Wood/ });
    const amount = screen.getByRole("status", { name: "Amount" });
    expect(wood).toHaveTextContent(/12\s*80/);
    expect(screen.getByRole("button", { name: "Fewer" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Max 6" }));
    expect(amount).toHaveTextContent("6");
    expect(wood).toHaveTextContent(/72\s*80/);
    //  No more than the bag affords.
    expect(screen.getByRole("button", { name: "More" })).toBeDisabled();
    //  Minus, the number, plus and the most are the only ways to say how
    //  many, as Rust's stepper.
    expect(screen.queryByRole("button", { name: "Make 5" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fewer" }));
    expect(amount).toHaveTextContent("5");
    expect(wood).toHaveTextContent(/60\s*80/);
    //  A row not selected is never pressed false, which Button dims.
    expect(
        within(recipes).getByRole("button", { name: /^Pick/ }),
    ).not.toHaveAttribute("aria-pressed");
    fireEvent.click(screen.getByRole("button", { name: "Craft 5 Bandage" }));
    answer();
    expect(countItem(character, Material.Wood)).toBe(20);
    const queue = screen.getByRole("list", { name: "Queue" });
    const cancel = within(queue).getByRole("button", {
        name: "Cancel Bandage",
    });
    fireEvent.click(cancel);
    answer();
    expect(countItem(character, Material.Wood)).toBe(80);
    expect(readCraftQueue(character).orders).toEqual([]);
});

it("takes the focus to the selected row as it opens, so the arrows and Enter work at once, and a held Enter crafts once", ({
    createTestWorld,
}) => {
    const { character, answer } = setUp(createTestWorld, 2);
    const recipes = screen.getByRole("group", { name: "Recipes" });
    const pressed = () =>
        within(recipes)
            .getAllByRole("button")
            .find((row) => row.getAttribute("aria-pressed") === "true");
    //  The pick leads, the first row this bag can make.
    expect(pressed()?.getAttribute("aria-label")).toBe("Pick");
    expect(document.activeElement).toBe(pressed());
    const target = document.activeElement as Element;
    fireEvent.keyDown(target, { key: "ArrowDown", code: "ArrowDown" });
    expect(pressed()?.getAttribute("aria-label")).not.toBe("Pick");
    fireEvent.keyDown(target, { key: "ArrowUp", code: "ArrowUp" });
    expect(pressed()?.getAttribute("aria-label")).toBe("Pick");
    //  Right and left step the amount from the list, as Rust's stepper.
    const amount = screen.getByRole("status", { name: "Amount" });
    fireEvent.keyDown(target, { key: "ArrowRight", code: "ArrowRight" });
    expect(amount).toHaveTextContent("2");
    fireEvent.keyDown(target, { key: "ArrowLeft", code: "ArrowLeft" });
    expect(amount).toHaveTextContent("1");
    fireEvent.keyDown(target, { key: "Enter", code: "Enter" });
    for (let held = 0; held < 3; held++)
        fireEvent.keyDown(target, {
            key: "Enter",
            code: "Enter",
            repeat: true,
        });
    answer();
    expect(readCraftQueue(character).orders).toMatchObject([
        { item: BenchItem.Pick, count: 1 },
    ]);
});

it("opens on the first hour's recipe, such as the bandage its step asks for, and keeps the player's own pick after", ({
    createTestWorld,
}) => {
    setUp(createTestWorld, 2, 80, BenchItem.Bandage);
    const recipes = screen.getByRole("group", { name: "Recipes" });
    const pressed = () =>
        within(recipes)
            .getAllByRole("button")
            .find((row) => row.getAttribute("aria-pressed") === "true");
    //  The pick would lead here, the first row this bag can make.
    expect(pressed()?.getAttribute("aria-label")).toBe("Bandage");
    expect(document.activeElement).toBe(pressed());
    fireEvent.click(within(recipes).getByRole("button", { name: /^Pick/ }));
    expect(pressed()?.getAttribute("aria-label")).toBe("Pick");
});

it.for([
    {
        case: "the opening, which takes the lead over the first open row",
        picked: null,
        lead: BenchItem.Bandage,
        shown: [BenchItem.Tonic, BenchItem.Pick, BenchItem.Bandage],
        selected: BenchItem.Bandage,
    },
    {
        case: "the opening with a lead the list hides",
        picked: null,
        lead: BenchItem.Bandage,
        shown: [BenchItem.Tonic, BenchItem.Pick],
        selected: BenchItem.Pick,
    },
    {
        case: "a pick the list shows",
        picked: BenchItem.Tonic,
        lead: BenchItem.Bandage,
        shown: [BenchItem.Tonic, BenchItem.Pick, BenchItem.Bandage],
        selected: BenchItem.Tonic,
    },
    {
        case: "a pick a search hides, which falls to the first open row and never the lead",
        picked: BenchItem.Tonic,
        lead: BenchItem.Bandage,
        shown: [BenchItem.Pick, BenchItem.Bandage],
        selected: BenchItem.Pick,
    },
    {
        case: "a search with no row",
        picked: BenchItem.Tonic,
        lead: BenchItem.Bandage,
        shown: [],
        selected: undefined,
    },
])("selects on $case", ({ picked, lead, shown, selected }) => {
    const rows = shown.map((item) => {
        const row = benchUnlocks.find((unlock) => unlock.item === item);
        if (!row) throw new Error(`No row ${item}.`);
        return row;
    });
    expect(
        readSelected({
            shown: rows,
            picked,
            lead,
            //  Tonic waits for a level here.
            isOpen: (unlock) => unlock.item !== BenchItem.Tonic,
        })?.item,
    ).toBe(selected);
});

it("moves in the list with the arrow keys and crafts on Enter from the search field", ({
    createTestWorld,
}) => {
    const { world, character, answer } = setUp(createTestWorld, 2);
    const search = screen.getByRole("textbox", { name: "Search recipes" });
    fireEvent.change(search, { target: { value: "a" } });
    const options = () =>
        within(screen.getByRole("group", { name: "Recipes" })).getAllByRole(
            "button",
        );
    const selected = () =>
        options().find(
            (option) => option.getAttribute("aria-pressed") === "true",
        );
    act(() => search.focus());
    const first = selected();
    const down = new KeyboardEvent("keydown", {
        key: "ArrowDown",
        code: "ArrowDown",
        bubbles: true,
        cancelable: true,
    });
    act(() => {
        search.dispatchEvent(down);
    });
    //  The walk's listener sees the arrow taken.
    expect(down.defaultPrevented).toBe(true);
    expect(selected()).not.toBe(first);
    fireEvent.keyDown(search, { key: "ArrowUp", code: "ArrowUp" });
    expect(selected()).toBe(first);
    //  Tab closes the window from the field too, as it does from play,
    //  rather than moving the focus as a form's field does.
    act(() => useInventoryWindow.setState({ isOpen: true }));
    fireEvent.keyDown(search, { key: "Tab", code: "Tab" });
    expect(useInventoryWindow.getState().isOpen).toBe(false);
    fireEvent.change(search, { target: { value: "bandage" } });
    fireEvent.keyDown(search, { key: "Enter", code: "Enter" });
    answer();
    expect(readCraftQueue(character).orders).toMatchObject([
        { item: BenchItem.Bandage, count: 1 },
    ]);
    //  The queue's head counts down in the pane, with a rim round its
    //  cell that fills as it is made.
    act(() => {
        setUnixSeconds(world, readUnixSeconds(world) + 2);
    });
    answer();
    const head = within(screen.getByRole("list", { name: "Queue" })).getByRole(
        "listitem",
        { name: "1 Bandage" },
    );
    expect(head).toHaveTextContent("2 s");
    expect(head.querySelector(".cooldown-rim")).not.toBeNull();
});

it("counts as ready only what one batch can be queued of now, and names a refused order's shortfall for every batch it asked", async ({
    createTestWorld,
}) => {
    const { world, character, answer } = setUp(createTestWorld, 200, 4);
    render(
        <WorldProvider world={world}>
            <CraftingPlace />
        </WorldProvider>,
    );
    //  Four wood: the bandage is open in the field but not ready.
    expect(screen.getByText(/^In the field · /)).toHaveTextContent(
        "In the field · 0 ready",
    );
    act(() => {
        addItem(requireAuthority(world), character, {
            item: Material.Wood,
            count: 56,
        });
    });
    answer();
    //  The bandage and the pick, both made anywhere.
    expect(screen.getByText(/^In the field · /)).toHaveTextContent(
        "In the field · 2 ready",
    );
    fireEvent.click(
        within(screen.getByRole("group", { name: "Recipes" })).getByRole(
            "button",
            { name: /^Bandage/ },
        ),
    );
    //  Five asked, then the bag spent down to one batch's before the room
    //  reads the order.
    for (let at = 0; at < 4; at += 1)
        fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Craft 5 Bandage" }));
    act(() => {
        removeItem(requireAuthority(world), character, {
            item: Material.Wood,
            count: 48,
        });
    });
    answer();
    //  The refusal comes back through the command's promise.
    await act(() => Promise.resolve());
    expect(readCraftQueue(character).orders).toEqual([]);
    expect(screen.getByRole("region", { name: "Crafting" })).toHaveTextContent(
        "Needs 48 more wood",
    );
});

it("keeps the recipe it crafted selected when the craft reorders the list, so a second Enter never makes another", ({
    createTestWorld,
}) => {
    const { character, answer } = setUp(createTestWorld, 2, 36);
    const target = document.activeElement as Element;
    expect(target).toHaveAttribute("aria-label", "Pick");
    fireEvent.keyDown(target, { key: "Enter", code: "Enter" });
    answer();
    //  Twelve wood left: the bandage now leads the list, the pick stays
    //  the one selected, and Enter makes nothing it cannot afford.
    fireEvent.keyDown(document.activeElement as Element, {
        key: "Enter",
        code: "Enter",
    });
    answer();
    expect(readCraftQueue(character).orders).toMatchObject([
        { item: BenchItem.Pick, count: 1 },
    ]);
    expect(countItem(character, Material.Wood)).toBe(12);
});

it("keeps the recipe a search fell back to when a craft reorders the results", ({
    createTestWorld,
}) => {
    //  In the field, where the pick and the bandage are made.
    const { character, answer } = setUp(createTestWorld, 200, 36);
    const recipes = screen.getByRole("group", { name: "Recipes" });
    unfold(/^\d+ more locked$/);
    fireEvent.click(
        within(recipes).getByRole("button", {
            name: /^Charcoal revolver rounds/,
        }),
    );
    //  The search hides the rounds: the pick, first open, is selected.
    const search = screen.getByRole("textbox", { name: "Search recipes" });
    search.focus();
    fireEvent.change(search, { target: { value: "wood" } });
    expect(
        within(recipes).getByRole("button", { pressed: true }),
    ).toHaveAttribute("aria-label", "Pick");
    fireEvent.keyDown(search, { key: "Enter", code: "Enter" });
    answer();
    //  Twelve wood left: the bandage leads the results, the pick stays.
    expect(
        within(recipes).getByRole("button", { pressed: true }),
    ).toHaveAttribute("aria-label", "Pick");
    fireEvent.keyDown(search, { key: "Enter", code: "Enter" });
    answer();
    expect(readCraftQueue(character).orders).toMatchObject([
        { item: BenchItem.Pick, count: 1 },
    ]);
    expect(countItem(character, Material.Wood)).toBe(12);
});

it("counts a refit as ready only when the bag holds its materials too, beside its gun or tool", ({
    createTestWorld,
}) => {
    const { world, character } = setUp(createTestWorld, 2, 12, undefined, {
        isOpen: true,
    });
    addItem(requireAuthority(world), character, {
        item: BenchItem.Pick,
        count: 1,
    });
    render(
        <WorldProvider world={world}>
            <CraftingPlace />
        </WorldProvider>,
    );
    //  The blackwood pick's refit holds the pick but not its own cost, so
    //  it waits with the rows short of materials.
    expect(screen.getByText(/^Tier II · /)).toHaveTextContent(
        "Tier II · 0 ready",
    );
    expect(
        within(screen.getByRole("group", { name: "Recipes" }))
            .getAllByRole("button")
            .slice(0, 1)
            .map((row) => row.getAttribute("aria-label")),
    ).not.toEqual([expect.stringMatching(/^Blackwood pick/)]);
});

it("keeps queued order cells steady without an AnimatePresence swap when a batch lands", ({
    createTestWorld,
}) => {
    const { world, step, character, answer } = setUp(
        createTestWorld,
        200,
        20 * materialUnits[Material.Wood],
    );
    const recipes = screen.getByRole("group", { name: "Recipes" });
    fireEvent.click(within(recipes).getByRole("button", { name: /^Bandage/ }));
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Craft 2 Bandage" }));
    answer();
    //  Queue a second order behind it so we verify both the decrementing head
    //  cell and the trailing order stay steady when the first bandage lands.
    fireEvent.click(screen.getByRole("button", { name: "Fewer" }));
    fireEvent.click(screen.getByRole("button", { name: "Craft 1 Bandage" }));
    answer();
    const queue = screen.getByRole("list", { name: "Queue" });
    const items = within(queue).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveAttribute("aria-label", "2 Bandage");
    const headButton = within(items[0]).getByRole("button");
    const secondButton = within(items[1]).getByRole("button");
    const headContent = headButton.querySelector(":scope > span");
    const secondContent = secondButton.querySelector(":scope > span");
    expect(headButton).toHaveAttribute("aria-label", "Cancel Bandage");
    //  The first bandage lands and the second begins: exactly one content span
    //  survives in place (no exiting popLayout duplicate) with the updated count.
    act(() => {
        setUnixSeconds(world, readUnixSeconds(world) + 4);
        step();
    });
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    const afterItems = within(queue).getAllByRole("listitem");
    expect(afterItems[0]).toHaveAttribute("aria-label", "1 Bandage");
    const headSpans = within(afterItems[0])
        .getByRole("button")
        .querySelectorAll(":scope > span");
    expect(headSpans).toHaveLength(1);
    expect(headSpans[0]).toBe(headContent);
    expect(headSpans[0]).toHaveTextContent("×1");
    const secondSpans = within(afterItems[1])
        .getByRole("button")
        .querySelectorAll(":scope > span");
    expect(secondSpans).toHaveLength(1);
    expect(secondSpans[0]).toBe(secondContent);
});

it("reads an ember need against every ember the player has, then how they split, and says nothing of what a craft paid", ({
    createTestWorld,
}) => {
    const { world, character, player, answer } = setUp(
        createTestWorld,
        2,
        80,
        BenchItem.SingleShotRifle,
        { isOpen: true },
    );
    const writer = requireAuthority(world);
    addItem(writer, character, { item: Material.Ember, count: 5 });
    addToPurse(writer, player, 20);
    answer();
    const recipe = screen.getByRole("region", { name: "Recipe" });
    const ember = within(recipe).getByRole("row", { name: "Ember" });
    //  What it costs, then all the player has, then the split under them.
    expect(ember).toHaveTextContent(/^Ember\s*27\s*25/);
    expect(
        within(recipe).getByRole("row", { name: "Ember carried and banked" }),
    ).toHaveTextContent("5 carried · 20 banked");
    addToPurse(writer, player, 10);
    answer();
    fireEvent.click(screen.getByRole("button", { name: "Craft 1 Rifle" }));
    answer();
    expect(screen.queryByText(/^Paid /)).toBeNull();
    expect(
        within(recipe).getByRole("row", { name: "Ember carried and banked" }),
    ).toHaveTextContent("0 carried · 8 banked");
});
