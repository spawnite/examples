// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, expect, onTestFinished, vi } from "vitest";
import {
    trackMovementKeys,
    WorldProvider,
    type GameSettingRow,
    type PageActionHandle,
    type PanelProps,
    type WindowProps,
} from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { InventoryStore } from "@spawnite/engine/inventory";
import {
    BuildStageTrait,
    GoalPieces,
    GoalPlate,
} from "../../src/kits/diorama-village";
import { BagPanel, FarmBagButton } from "../../src/farm/BagPanel";
import { BookButton } from "../../src/farm/BookButton";
import { BookPanel } from "../../src/farm/BookPanel";
import {
    forgetChapterEnds,
    openRoute,
    routeLabel,
} from "../../src/farm/bookStore";
import {
    findGuideWaypoint,
    GuideStep,
    GuideTrait,
    isCelebrating,
    readGuideStep,
    TrackedGoodTrait,
    TrackedStepTrait,
    villageCheer,
} from "../../src/farm/guide";
import { FarmArea } from "../../src/farm/areas";
import { StallTrait } from "../../src/farm/plot";
import { counterSidePosition } from "../../src/scenes/Farm";
import { bookBuildings } from "../../src/farm/buildings";
import { FarmMap } from "../../src/farm/maps";
import { routeMapNames } from "../../src/farm/RouteCards";
import { RouteEnd } from "../../src/farm/RouteEnd";
import { readPiece } from "../../src/farm/countLooks";
import { FarmItem, itemNames, itemOrder } from "../../src/farm/items";
import { HouseRepairTrait, VillageHouse } from "../../src/farm/houses";
import { bakery, mill, villageBakery } from "../../src/farm/workshops";
import { farm } from "../../src/farm/farm.plugin";
import { openWorkingFarm } from "./farmJobYard";
import {
    findNearest,
    findWorkshop,
    give,
    it,
    openFarm,
    openMap,
    openVillage,
    press,
    readPosition,
    repairHouse,
    ripen,
    sow,
    standAt,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { placeBoxes } from "./pad";
import { holdBuildCosts } from "./guideYard";
import { forgeEveryTool, openGalleryDoor } from "./harbourYard";
import { MineFindsTrait, shelfRules } from "../../src/farm/mineFinds";

/** Keys a test binds to an action in place of the game's, by its name, as
 *  a player's own `controls()` keys would. */
const rebound = vi.hoisted(() => new Map<string, readonly string[]>());

//  A window and a panel live in the HUD layer, in the canvas, and the
//  Settings panel draws its rows: here each draws in place, a toggle as a
//  checkbox.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        readBoundKeys: (action: PageActionHandle) =>
            rebound.get(action.name) ?? engine.readBoundKeys(action),
        Panel: ({ children }: Pick<PanelProps, "children">) => (
            <div>{children}</div>
        ),
        SettingRow: (row: GameSettingRow) =>
            "value" in row && typeof row.value === "boolean" ? (
                <input
                    type="checkbox"
                    aria-label={row.label}
                    checked={row.value}
                    onChange={(event) => row.onChange(event.target.checked)}
                />
            ) : null,
        Window: ({ open, title, className, children }: WindowProps) =>
            open ? (
                <section
                    role="dialog"
                    aria-label={title}
                    className={className}
                    data-window
                >
                    {children}
                </section>
            ) : null,
    };
});

//  jsdom lays nothing out, so the book's scroll fade has no size to watch.
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe = vi.fn();
        disconnect = vi.fn();
    },
);
afterAll(() => vi.unstubAllGlobals());

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** The book, its button and the bag, their keys heard. */
function openHud(yard: Farmyard) {
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <InventoryStore>
                <BookButton />
                <BookPanel />
                <RouteEnd />
                <FarmBagButton />
                <BagPanel />
            </InventoryStore>
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** One press of `code` on the page. */
function pressKey(code: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code }));
    });
}

const findBook = () => screen.queryByRole("dialog", { name: "Book" });

/** The book's dialog, which must show. */
function requireBook() {
    const book = findBook();
    if (!book) throw new Error("the book does not show");
    return within(book);
}

/** Whether the open book draws on the farm's solid plate rather than the
 *  see-through wood. */
const isBookSolid = () => {
    const classes = findBook()?.classList;
    if (!classes) throw new Error("the book does not show");
    return classes.contains("bg-[#2a1a10]");
};

/** A good's name from its button's, which its price or count follows. */
const readName = (label: string | null) => label?.split(",")[0];

/** A good's button by its name, whatever its price or count says. */
const goodName = (name: string) => new RegExp(`^${name}(,|$)`);

/** The names of the goods the Goods tab shows locked. */
const readLockedGoods = () =>
    requireBook()
        .getAllByRole("listitem")
        .filter((card) => within(card).queryByRole("img", { name: "Locked" }))
        .map((card) =>
            readName(
                within(card).getByRole("button").getAttribute("aria-label"),
            ),
        );

it(
    "opens on J to every good, the ones the farm cannot make yet locked",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");

        expect(
            requireBook()
                .getAllByRole("listitem")
                .map((card) =>
                    readName(
                        within(card)
                            .getByRole("button")
                            .getAttribute("aria-label"),
                    ),
                ),
        ).toEqual(itemOrder.map((item) => itemNames[item].one));
        expect(readLockedGoods()).toEqual(
            itemOrder
                .filter(
                    (item) =>
                        ![
                            FarmItem.Wheat,
                            FarmItem.Wood,
                            FarmItem.Stone,
                            FarmItem.TreeSeed,
                        ].includes(item),
                )
                .map((item) => itemNames[item].one),
        );

        pressKey("KeyJ");
        expect(findBook()).toBeNull();
    },
);

it.for([
    { name: "Copper ore", price: 10 },
    { name: "Iron ore", price: 15 },
])(
    "shows $name's price with a lock and what its sale waits on, then the price alone once the foundry opens",
    { timeout },
    async ({ name, price }, { scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        fireEvent.click(screen.getByRole("button", { name: "Book" }));
        const card = () =>
            requireBook().getByRole("button", { name: goodName(name) });
        expect(card().getAttribute("aria-label")).not.toMatch(/coins/);
        fireEvent.click(card());
        const page = () => requireBook();
        expect(page().getByText(String(price))).toBeTruthy();
        expect(page().getByRole("img", { name: "Locked" })).toBeTruthy();
        expect(page().getByText("Forge the three tools")).toBeTruthy();
        expect(page().queryByText("Ships")).toBeNull();

        openMap(yard, FarmMap.Harbour);
        forgeEveryTool(yard);
        await act(async () => stepSeconds(yard.farm, 0.1));
        expect(page().queryByText("Forge the three tools")).toBeNull();
        expect(page().getByText("Open the gallery")).toBeTruthy();
        expect(page().queryByText("Ships")).toBeNull();

        openGalleryDoor(yard);
        await act(async () => stepSeconds(yard.farm, 0.1));
        expect(page().queryByText("Open the gallery")).toBeNull();
        expect(page().queryByRole("img", { name: "Locked" })).toBeNull();
        expect(page().getByText(String(price))).toBeTruthy();
        expect(page().getByText("Ships")).toBeTruthy();
        fireEvent.click(page().getByRole("button", { name: "Back" }));
        expect(card().getAttribute("aria-label")).toContain(`${price} coins`);
    },
);

it(
    "shows a fossil's price with a lock and the shelf it waits on, then the price alone once the shelf is full",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        fireEvent.click(screen.getByRole("button", { name: "Book" }));
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Fossil") }),
        );
        const price = String(shelfRules.fossilPrice);
        expect(requireBook().getByText(price)).toBeTruthy();
        expect(requireBook().getByRole("img", { name: "Locked" })).toBeTruthy();
        expect(requireBook().getByText("Fill the fossil shelf")).toBeTruthy();

        const { world } = yard.farm;
        setTrait(requireAuthority(world), world, MineFindsTrait, {
            shelf: shelfRules.places,
        });
        await act(async () => stepSeconds(yard.farm, 0.1));
        expect(requireBook().queryByText("Fill the fossil shelf")).toBeNull();
        expect(requireBook().queryByRole("img", { name: "Locked" })).toBeNull();
        expect(requireBook().getByText(price)).toBeTruthy();
    },
);

it(
    "opens from its button, and a good's page shows bread's step on one line and the first thing it waits on",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        fireEvent.click(screen.getByRole("button", { name: "Book" }));
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );

        const book = requireBook();
        expect(book.getByRole("heading", { name: "Bread" })).toBeTruthy();
        expect(book.getByRole("group", { name: "Bakery" }).textContent).toBe(
            "Flour×2→Bakery30 s",
        );
        //  The whole price left, over the stages that pay it.
        expect(book.getByText("Build the mill in 5 stages")).toBeTruthy();
        //  The village's oven bakes it, a road away.
        expect(
            book.queryByRole("button", { name: "Bread pudding" }),
        ).toBeNull();

        fireEvent.click(book.getByRole("button", { name: "Flour" }));
        expect(
            requireBook().getByText("The stall doesn't buy flour"),
        ).toBeTruthy();

        fireEvent.click(requireBook().getByRole("button", { name: "Back" }));
        fireEvent.click(requireBook().getByRole("button", { name: "Back" }));
        expect(requireBook().getAllByRole("listitem")).toHaveLength(
            itemOrder.length,
        );
    },
);

it(
    "walks a pastry's page down its inputs to the plot, and back the way it came",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        const readHeading = () =>
            requireBook().getByRole("heading", { level: 3 }).textContent;
        const press = (name: string) =>
            fireEvent.click(
                requireBook().getByRole("button", { name: goodName(name) }),
            );

        pressKey("KeyJ");
        press("Bread pudding");
        const walked = [readHeading()];
        for (const name of ["Bread", "Flour", "Wheat"]) {
            press(name);
            walked.push(readHeading());
        }
        for (let back = 0; back < 3; back += 1) {
            press("Back");
            walked.push(readHeading());
        }

        expect(walked).toEqual([
            "Bread pudding",
            "Bread",
            "Flour",
            "Wheat",
            "Flour",
            "Bread",
            "Bread pudding",
        ]);
        press("Back");
        expect(requireBook().getAllByRole("listitem")).toHaveLength(
            itemOrder.length,
        );
    },
);

it(
    "names the stages a partly built mill's bill has left",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const site = findWorkshop(yard, mill.name);
        setTrait(requireAuthority(yard.farm.world), site, BuildStageTrait, {
            stage: 1,
        });
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Flour") }),
        );
        expect(
            requireBook().getByText("Build the mill, 4 stages left"),
        ).toBeTruthy();

        act(() => {
            setTrait(requireAuthority(yard.farm.world), site, BuildStageTrait, {
                stage: 4,
            });
            stepSeconds(yard.farm, 0.1);
        });
        expect(
            requireBook().getByText("Build the mill, 1 stage left"),
        ).toBeTruthy();
    },
);

it(
    "names the next workshop once the mill stands, and unlocks bread once both do",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        standWorkshopBuilt(yard, mill.name);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );
        expect(
            requireBook().getByText("Build the bakery in 5 stages"),
        ).toBeTruthy();

        act(() => {
            standWorkshopBuilt(yard, bakery.name);
            stepSeconds(yard.farm, 0.1);
        });
        expect(requireBook().queryByText(/^Build the/)).toBeNull();
    },
);

it(
    "opens a good's page from the book press on its bag tile's page",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 3 });
        openHud(yard);

        pressKey("Tab");
        fireEvent.click(
            within(screen.getByRole("group", { name: "Bag" })).getByRole(
                "button",
                { name: /^Wheat,/ },
            ),
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Open Wheat in the book" }),
        );

        expect(
            requireBook().getByRole("heading", { name: "Wheat" }),
        ).toBeTruthy();
    },
);

it(
    "tracks a good at Show me where on its page, and clears it at the next press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wood]: 2 });
        openHud(yard);
        pressKey("Tab");
        fireEvent.click(
            within(screen.getByRole("group", { name: "Bag" })).getByRole(
                "button",
                { name: /^Wood,/ },
            ),
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Open Wood in the book" }),
        );

        await act(async () => {
            fireEvent.click(
                requireBook().getByRole("button", {
                    name: "Show me where, Wood",
                }),
            );
            stepSeconds(yard.farm, 0.1);
        });
        expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBe(FarmItem.Wood);

        await act(async () => {
            fireEvent.click(
                requireBook().getByRole("button", {
                    name: "Show me where, Wood: tracked, press again to clear",
                }),
            );
            stepSeconds(yard.farm, 0.1);
        });
        expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBeNull();
    },
);

it(
    "opens a good's page from a press on a goal's count, and leaves the coins a picture",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        render(
            <GoalPieces
                chain={[
                    [readPiece("coin", 4, 60), readPiece(FarmItem.Wood, 1, 2)],
                ]}
            />,
        );

        expect(screen.queryByRole("button", { name: "Coins" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Wood, 1 of 2" }));

        expect(
            requireBook().getByRole("heading", { name: "Wood" }),
        ).toBeTruthy();
    },
);

it(
    "names a good's price and lock to a reader on its card",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");

        const book = requireBook();
        expect(
            book.getByRole("button", { name: "Bread, 20 coins, locked" }),
        ).toBeTruthy();
        expect(
            book.getByRole("button", { name: "Wheat, 2 coins" }),
        ).toBeTruthy();
        expect(book.getByRole("button", { name: "Wood" })).toBeTruthy();
    },
);

it(
    "locks a good's sale on its card while enemies hold the farm, with no lock on one it never buys",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene, undefined, {
            heldFrom: FarmArea.Stall,
        });
        openHud(yard);

        pressKey("KeyJ");

        const card = requireBook().getByRole("button", {
            name: "Wheat, 2 coins, sale locked: Beat the farm's enemies",
        });
        expect(within(card).getByLabelText("Sale locked")).toBeTruthy();
        expect(
            requireBook().getByRole("button", { name: "Wood" }),
        ).toBeTruthy();
    },
);

it(
    "keeps the way back from a good the lock card's bill opens",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );
        fireEvent.click(
            requireBook().getByRole("button", { name: "Wood, 0 of 2" }),
        );
        expect(
            requireBook().getByRole("heading", { name: "Wood" }),
        ).toBeTruthy();
        fireEvent.click(requireBook().getByRole("button", { name: "Back" }));

        expect(
            requireBook().getByRole("heading", { name: "Bread" }),
        ).toBeTruthy();
    },
);

it(
    "names a village good's lock on one line, with no chapter row",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Carrot") }),
        );

        const book = requireBook();
        expect(book.getByText("After the farm")).toBeTruthy();
        expect(book.queryByText("Get the farm running")).toBeNull();
    },
);

it(
    "names the chapter before a mine good's road, then the entrance once the mine is open",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Coal") }),
        );
        expect(requireBook().getByText("After the harbour")).toBeTruthy();

        act(() => {
            openMap(yard, FarmMap.Village);
            openMap(yard, FarmMap.Harbour);
            openMap(yard, FarmMap.Mine);
            stepSeconds(yard.farm, 0.1);
        });
        expect(requireBook().getByText("Open a mine entrance")).toBeTruthy();

        act(() => {
            openMap(yard, FarmMap.MineInside);
            stepSeconds(yard.farm, 0.1);
        });
        expect(requireBook().queryByText(/^Open a mine|^After the/)).toBeNull();
    },
);

it(
    "opens the book on J from the open bag, in the bag's place",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        openHud(yard);

        pressKey("KeyB");
        expect(screen.queryByRole("group", { name: "Bag" })).not.toBeNull();
        pressKey("KeyJ");

        expect(findBook()).not.toBeNull();
        expect(screen.queryByRole("group", { name: "Bag" })).toBeNull();
    },
);

it(
    "names the maps of the oaks on wood's page, the village's sure 2 apart",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Wood") }),
        );

        const village = requireBook().getByRole("group", {
            name: "Oaks, village",
        });
        expect(within(village).getByText("×2")).toBeTruthy();
        const others = requireBook().getByRole("group", {
            name: "Oaks, farm and harbour",
        });
        expect(within(others).getByText("×1–2")).toBeTruthy();
    },
);

it(
    "closes the book as the bag opens, so one window holds the keys",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        pressKey("KeyB");
        //  An empty bag opens nothing, so the book stays.
        expect(screen.queryByRole("group", { name: "Bag" })).toBeNull();
        expect(findBook()).not.toBeNull();

        act(() => give(yard, { [FarmItem.Wheat]: 1 }));
        pressKey("KeyB");

        expect(screen.queryByRole("group", { name: "Bag" })).not.toBeNull();
        expect(findBook()).toBeNull();
    },
);

it(
    "starts a fresh trail when a good outside the book opens its page",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        render(<GoalPieces chain={[[readPiece(FarmItem.Wood, 1, 2)]]} />);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );
        fireEvent.click(screen.getByRole("button", { name: "Wood, 1 of 2" }));
        fireEvent.click(requireBook().getByRole("button", { name: "Back" }));

        expect(requireBook().getAllByRole("listitem")).toHaveLength(
            itemOrder.length,
        );
    },
);

it.for(["KeyJ", "Tab"])(
    "closes the open book on %s, as Tab and B close the bag, and opens no bag",
    { timeout },
    async (code, { scene }) => {
        openHud(await openFarm(scene));

        pressKey("KeyJ");
        pressKey(code);

        expect(findBook()).toBeNull();
        expect(screen.queryByRole("group", { name: "Bag" })).toBeNull();
    },
);

it(
    "closes the book on Tab though the bag is bound elsewhere",
    { timeout },
    async ({ scene }) => {
        rebound.set(farm.actions.toggleBag.name, ["KeyB"]);
        onTestFinished(() => rebound.clear());
        openHud(await openFarm(scene));

        pressKey("KeyJ");
        pressKey("Tab");
        expect(findBook()).toBeNull();
    },
);

/** Where the open book's controls stand: its tabs in a row at the top,
 *  then each list's buttons three to a row in page order, a list inside
 *  another's one to a row, and a control in no list on a row of its own.
 *  jsdom lays nothing out, so this stands in for the page. */
function readBookBoxes() {
    const boxes = new Map<Element, DOMRect>();
    const book = findBook();
    if (!book) return boxes;
    const box = (x: number, y: number) =>
        DOMRect.fromRect({ x, y, width: 80, height: 40 });
    let line = 0;
    let column = 0;
    let list: Element | null = null;
    const tabs = within(book).getByRole("group", { name: "Book sections" });
    for (const button of book.querySelectorAll("button")) {
        if (tabs.contains(button)) {
            boxes.set(button, box(boxes.size * 100, 0));
            continue;
        }
        const own = button.closest("[role=list]");
        const columns =
            own && !own.parentElement?.closest("[role=list]") ? 3 : 1;
        if (!own || own !== list || column >= columns) {
            line++;
            column = 0;
            list = own;
        }
        boxes.set(button, box(column * 100, line * 60));
        column++;
    }
    return boxes;
}

/** Lays the open book's controls out as `readBookBoxes` reads them. */
function layOutBook() {
    placeBoxes(
        (element) =>
            readBookBoxes().get(element) ??
            DOMRect.fromRect({ width: 1000, height: 10_000 }),
    );
}

/** Watches what scrolls into view, which jsdom does not lay out: each
 *  element asked to, in order. */
function watchScrolls() {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
        scrolled.push(this);
    };
    onTestFinished(() => {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    return scrolled;
}

/** One press of `code` where the focus is, as the browser aims a key. */
function pressFocused(code: string) {
    const at = document.activeElement ?? document.body;
    act(() => {
        at.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
        at.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true }));
    });
}

/** The name of the control the focus stands on. */
const readFocused = () =>
    readName(
        document.activeElement?.getAttribute("aria-label") ??
            document.activeElement?.textContent ??
            null,
    );

it(
    "walks the open book's tabs and goods with the arrow keys from the Goods tab, staying at an edge and a short row's end",
    { timeout },
    async ({ scene }) => {
        openHud(await openFarm(scene));
        layOutBook();
        const scrolled = watchScrolls();
        pressKey("KeyJ");
        const goods = requireBook().getByRole("button", { name: "Goods" });

        //  BookFocus.test.tsx sees the engine's window take this focus.
        act(() => goods.focus());

        //  At the top and the left edge, it stays.
        pressFocused("ArrowUp");
        pressFocused("ArrowLeft");
        expect(readFocused()).toBe("Goods");
        pressFocused("ArrowRight");
        pressFocused("ArrowRight");
        expect(readFocused()).toBe("Route");
        pressFocused("ArrowDown");
        expect(readFocused()).toBe("Corn");
        //  Down to the crops' short second row, at its nearest.
        pressFocused("ArrowDown");
        expect(readFocused()).toBe("Pear");
        //  Past the short row's end, it stays.
        pressFocused("ArrowRight");
        expect(readFocused()).toBe("Pear");
        pressFocused("ArrowDown");
        expect(readFocused()).toBe("Milk");
        pressFocused("ArrowUp");
        pressFocused("ArrowUp");
        expect(readFocused()).toBe("Carrot");
        pressFocused("ArrowLeft");
        expect(readFocused()).toBe("Wheat");
        //  Each control it reaches is the one scrolled into view.
        expect(scrolled.at(-1)).toBe(document.activeElement);

        //  Enter and Space reach the focused good, which the browser
        //  presses.
        const wheat = document.activeElement;
        if (!wheat) throw new Error("no good holds the focus");
        expect(fireEvent.keyDown(wheat, { key: "Enter", code: "Enter" })).toBe(
            true,
        );
        expect(fireEvent.keyDown(wheat, { key: " ", code: "Space" })).toBe(
            true,
        );
    },
);

it(
    "starts the walk at the page's first control once the good the focus stood on opens its page",
    { timeout },
    async ({ scene }) => {
        openHud(await openFarm(scene));
        layOutBook();
        watchScrolls();
        pressKey("KeyJ");
        const wood = requireBook().getByRole("button", {
            name: goodName("Wood"),
        });
        act(() => wood.focus());

        fireEvent.click(wood);
        expect(document.activeElement).toBe(document.body);
        pressFocused("ArrowDown");

        expect(document.activeElement).toBe(
            requireBook().getByRole("button", { name: "Back" }),
        );
    },
);

it(
    "walks down from the tabs into the Buildings list's goods",
    { timeout },
    async ({ scene }) => {
        openHud(await openFarm(scene));
        layOutBook();
        watchScrolls();
        pressKey("KeyJ");
        const buildings = requireBook().getByRole("button", {
            name: "Buildings",
        });
        fireEvent.click(buildings);
        act(() => buildings.focus());

        pressFocused("ArrowDown");

        const list = requireBook().getAllByRole("list")[0];
        expect(list.contains(document.activeElement)).toBe(true);
        expect(document.activeElement?.tagName).toBe("BUTTON");
    },
);

/** A window over the open panel, such as the shop, with its one
 *  control focused; gone once the test ends. */
function focusWindowOver() {
    const over = document.createElement("section");
    over.setAttribute("role", "dialog");
    const control = document.createElement("button");
    over.append(control);
    document.body.append(over);
    onTestFinished(() => over.remove());
    control.focus();
    return control;
}

/** Presses each of `codes` on `control`, and whether any was taken. */
function pressOn(control: Element, codes: readonly string[]) {
    return codes.some((code) => {
        const key = new KeyboardEvent("keydown", {
            code,
            bubbles: true,
            cancelable: true,
        });
        act(() => {
            control.dispatchEvent(key);
        });
        return key.defaultPrevented;
    });
}

it(
    "leaves Tab, J and B to a window over the open book, which stays open",
    { timeout },
    async ({ scene }) => {
        openHud(await openFarm(scene));
        pressKey("KeyJ");

        const control = focusWindowOver();
        expect(pressOn(control, ["Tab", "KeyJ", "KeyB"])).toBe(false);

        expect(findBook()).not.toBeNull();
        expect(screen.queryByRole("group", { name: "Bag" })).toBeNull();
    },
);

it(
    "leaves the arrow keys to a control outside the open book, such as a menu's over it",
    { timeout },
    async ({ scene }) => {
        openHud(await openFarm(scene));
        layOutBook();
        watchScrolls();
        const tab = document.createElement("button");
        document.body.append(tab);
        onTestFinished(() => tab.remove());
        pressKey("KeyJ");

        tab.focus();
        const arrow = new KeyboardEvent("keydown", {
            code: "ArrowRight",
            bubbles: true,
            cancelable: true,
        });
        act(() => {
            tab.dispatchEvent(arrow);
        });
        expect(arrow.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(tab);
    },
);

it(
    "keeps the arrow keys from the farmer while the book is open",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        watchScrolls();
        const { x, y, z } = readPosition(yard.character);

        pressKey("KeyJ");
        act(() => {
            window.dispatchEvent(
                new KeyboardEvent("keydown", { code: "ArrowUp" }),
            );
        });
        stepSeconds(yard.farm, 0.5);
        act(() => {
            window.dispatchEvent(
                new KeyboardEvent("keyup", { code: "ArrowUp" }),
            );
        });

        expect(readPosition(yard.character)).toMatchObject({ x, y, z });
    },
);

it(
    "shows the best paying open order alone, and the rest a press away",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        const readOrders = () =>
            requireBook()
                .queryAllByRole("group", { name: /'s order$/ })
                .map((order) => order.textContent);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );
        //  Bram and Wren ask for none before they and their workshops
        //  stand, as the board pins none.
        expect(readOrders()).toEqual([]);

        act(() => {
            standWorkshopBuilt(yard, mill.name);
            standWorkshopBuilt(yard, bakery.name);
            stepSeconds(yard.farm, 0.1);
        });
        //  The harbour's and the village's boards ask nothing before
        //  their roads open.
        expect(readOrders()).toEqual(["Bram wants5134"]);
        expect(
            requireBook().getByRole("button", { name: "2 more orders" }),
        ).toBeTruthy();

        act(() => {
            openMap(yard, FarmMap.Village);
            openMap(yard, FarmMap.Harbour);
            stepSeconds(yard.farm, 0.1);
        });
        //  An order of a map other than the farm names it.
        expect(readOrders()).toEqual(["Merrow at the harbour wants8240"]);
        fireEvent.click(
            requireBook().getByRole("button", { name: "4 more orders" }),
        );
        expect(readOrders()).toHaveLength(5);
        //  The press's button goes, so the keyboard lands on what it
        //  revealed.
        expect(document.activeElement).toBe(
            requireBook().getByRole("group", { name: "More orders" }),
        );

        fireEvent.click(requireBook().getByRole("button", { name: "Back" }));
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Pear") }),
        );
        expect(readOrders()).toEqual([]);
    },
);

it(
    "names what a good is made into once the map that makes it opens",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        const isShown = (words: string) =>
            requireBook().queryByText(words) !== null;
        const readUses = () => ({
            pudding: isShown("Bread pudding"),
            ships: isShown("Ships"),
        });

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Wheat") }),
        );
        //  The farm's own next step, though the mill does not stand yet.
        expect(isShown("Flour")).toBe(true);
        fireEvent.click(requireBook().getByRole("button", { name: "Back" }));
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );
        expect(readUses()).toEqual({ pudding: false, ships: false });

        act(() => {
            openMap(yard, FarmMap.Village);
            stepSeconds(yard.farm, 0.1);
        });
        expect(readUses()).toEqual({ pudding: true, ships: false });

        act(() => {
            openMap(yard, FarmMap.Harbour);
            stepSeconds(yard.farm, 0.1);
        });
        expect(readUses()).toEqual({ pudding: true, ships: true });
    },
);

it(
    "names wood on the tree seed's page once the village road opens",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Tree seed") }),
        );
        //  The farm's own oaks give wood, but none of them grows from a seed.
        expect(requireBook().queryByText("Wood")).toBeNull();

        act(() => {
            openMap(yard, FarmMap.Village);
            stepSeconds(yard.farm, 0.1);
        });
        expect(requireBook().queryByText("Wood")).not.toBeNull();
    },
);

/** The names of the cards in the list named `name`. */
const readCards = (name: string) =>
    within(requireBook().getByRole("list", { name }))
        .getAllByRole("listitem")
        .filter(
            (card) => card.parentElement?.getAttribute("aria-label") === name,
        )
        .map((card) => card.getAttribute("aria-label"));

it(
    "lists every building the game declares on the Buildings tab, by map",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        act(() => {
            openMap(yard, FarmMap.Village);
            openMap(yard, FarmMap.Harbour);
        });

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: "Buildings" }),
        );

        const shown = [FarmMap.Farm, FarmMap.Village, FarmMap.Harbour].flatMap(
            (map) => readCards(routeMapNames[map]),
        );
        expect(shown).toEqual(
            bookBuildings.map(({ name, unbuiltName }) => unbuiltName ?? name),
        );
    },
);

it(
    "names a house by what stands beside it until its villager moves in",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        openHud(yard);
        act(() => openMap(yard, FarmMap.Village));
        const openBuildings = () => {
            pressKey("KeyJ");
            fireEvent.click(
                requireBook().getByRole("button", { name: "Buildings" }),
            );
            return readCards("Village").slice(0, 4);
        };

        expect(openBuildings()).toEqual([
            "House by the board",
            "House by the woodlot",
            "House by the well",
            "House by the road",
        ]);
        pressKey("KeyJ");
        await repairHouse(yard, VillageHouse.Farmhand);
        expect(openBuildings()[0]).toBe("Rowan's house");
    },
);

it(
    "shows a building's next stage's bill, and a map not open as one line",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        act(() => {
            standWorkshopBuilt(yard, mill.name);
            stepSeconds(yard.farm, 0.1);
        });

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: "Buildings" }),
        );

        const book = requireBook();
        expect(readCards("Farm")).toEqual([
            "Mill",
            "Bakery",
            "Cottage",
            "Meadow plot",
        ]);
        const farm = within(book.getByRole("list", { name: "Farm" }));
        const readRow = (name: string) =>
            farm.getByRole("listitem", { name }).textContent;
        expect(readRow("Mill")).toBe("MillMakes flourBuilt");
        //  The next stage's bill once, each part by what it takes.
        expect(readRow("Bakery")).toBe("BakeryStage 1 of 5161");
        expect(readRow("Cottage")).toBe("CottageHouses Hazel0/20 trust");
        //  The trust is the neighbours', the goal plate's, not the resident's.
        expect(
            within(farm.getByRole("listitem", { name: "Cottage" })).getByRole(
                "meter",
                { name: "Trust" },
            ),
        ).toBeTruthy();
        expect(readRow("Meadow plot")).toBe("Meadow plotA second plot100");
        expect(book.queryByRole("list", { name: "Village" })).toBeNull();
        expect(book.getByText("After the farm")).toBeTruthy();
    },
);

it(
    "opens a building's entry from its card on a good's page",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(
            requireBook().getByRole("button", { name: goodName("Bread") }),
        );
        fireEvent.click(
            requireBook().getByRole("button", { name: "Bakery, building" }),
        );

        const book = requireBook();
        expect(book.getByRole("list", { name: "Farm" })).toBeTruthy();
        expect(
            book
                .getByRole("listitem", { name: "Bakery" })
                .getAttribute("aria-current"),
        ).toBe("true");
    },
);

it(
    "shows the route: the farm now with its steps by name, and the maps past it ahead",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);

        pressKey("KeyJ");
        fireEvent.click(requireBook().getByRole("button", { name: "Route" }));

        const route = within(
            requireBook().getByRole("list", { name: "Route" }),
        );
        const card = (name: string) =>
            route.getByRole("listitem", { name }).textContent;
        expect(card("Farm")).toBe(
            "FarmNowGet the farm running●Sell a harvest○Build the mill○Build the bakery○Win the neighbours' trust○Hire Hazel",
        );
        expect(card("Village")).toBe(
            "VillageGet the village runningOpens when the farm runs",
        );
        expect(card("Harbour")).toBe(
            "HarbourGet the harbour runningOpens when the village runs",
        );
        //  Like the village and the harbour, the shut mine lists no steps
        //  before the player reaches the harbour.
        expect(card("Mine")).toBe(
            "MineBring ore to the smithOpens when the harbour runs",
        );
    },
);

it(
    "opens the route from the plate's face, and a good's page from its count",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        openHud(yard);
        render(
            <GoalPlate
                title="Build the mill"
                gain="Flour, for bread at 20 a loaf"
                counts={[readPiece(FarmItem.Wood, 1, 2)]}
                onPress={openRoute}
                pressLabel={routeLabel}
            />,
        );

        fireEvent.click(screen.getByRole("button", { name: routeLabel }));
        expect(requireBook().getByRole("list", { name: "Route" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Wood, 1 of 2" }));
        expect(
            requireBook().getByRole("heading", { name: "Wood" }),
        ).toBeTruthy();
    },
);

const chapterEndName = "Farm complete";

/** The farm's chapter-end window, or null where none shows. */
const findChapterEnd = () =>
    screen.queryByRole("dialog", { name: chapterEndName });

/** Steps the farm `seconds` and lets the HUD read it. */
function stepHud(yard: Farmyard, seconds: number) {
    act(() => stepSeconds(yard.farm, seconds));
}

it(
    "shows the route on its own as Hazel's handshake opens the road, and keeps it past the cheer and a scene change",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openWorkingFarm(scene);
        onTestFinished(forgetChapterEnds);
        const farmHud = openHud(yard);
        stepHud(yard, villageCheer.leadSeconds + 0.2);

        const end = findChapterEnd();
        if (!end) throw new Error("the farm's chapter end does not show");
        const shown = within(end);
        expect(
            shown.getByText("Next: the village. The road is open."),
        ).toBeTruthy();
        const route = within(shown.getByRole("list", { name: "Route" }));
        expect(
            route.getByRole("listitem", { name: "Farm" }).textContent,
        ).toMatch(/Complete$/);
        expect(
            route.getByRole("listitem", { name: "Village" }).textContent,
        ).toMatch(
            /^VillageNow.*Hire Rowan.*Hire Alder.*Build the village bakery.*Hire Elsie.*Let the cart run.*Fill the pastry order/,
        );
        expect(
            route.getByRole("listitem", { name: "Mine" }).textContent,
        ).toMatch(/Opens when the harbour runs$/);

        //  A walk down the road unmounts the farm's HUD; the cheer ends
        //  before the next map's HUD mounts.
        farmHud.unmount();
        stepHud(yard, villageCheer.waitSeconds + 1);
        openHud(yard);
        stepHud(yard, 0.1);
        const kept = findChapterEnd();
        if (!kept) throw new Error("the chapter end went with the HUD");

        fireEvent.click(within(kept).getByRole("button", { name: "Continue" }));
        stepHud(yard, 0.1);
        expect(findChapterEnd()).toBeNull();
    },
);

it(
    "keeps the chapter end shut once the player keeps trading, through a scene that mounts mid-cheer",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openWorkingFarm(scene);
        onTestFinished(forgetChapterEnds);
        const farmHud = openHud(yard);
        stepHud(yard, villageCheer.leadSeconds + 0.2);
        const end = findChapterEnd();
        if (!end) throw new Error("the farm's chapter end does not show");

        fireEvent.click(within(end).getByRole("button", { name: "Continue" }));
        farmHud.unmount();
        openHud(yard);
        stepHud(yard, 0.1);

        expect(isCelebrating(yard.farm.world)).toBe(true);
        expect(findChapterEnd()).toBeNull();
    },
);

/** The village's card on the book's Route tab, which must show. */
const requireVillageCard = () =>
    within(
        within(requireBook().getByRole("list", { name: "Route" })).getByRole(
            "listitem",
            { name: "Village" },
        ),
    );

/** Opens the book's Route tab with J and returns the village's card. */
function openVillageRoute() {
    pressKey("KeyJ");
    fireEvent.click(requireBook().getByRole("button", { name: "Route" }));
    return requireVillageCard();
}

/** The village at Alder's house's repair, Rowan's steps behind the
 *  chain, with the book and its keys. */
async function openVillageBook(yard: Farmyard) {
    holdBuildCosts(yard);
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, GuideTrait, {
        step: GuideStep.RepairWoodcutter,
    });
    stepHud(yard, 0.1);
    openHud(yard);
}

const readPressed = (yard: Farmyard) =>
    yard.farm.world.get(TrackedStepTrait)?.end ?? null;

it(
    "guides to a step pressed on the Route tab, closing the book, shows it guided, and stops at a second press",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await openVillageBook(yard);

        fireEvent.click(
            openVillageRoute().getByRole("button", {
                name: "Build the village bakery",
            }),
        );
        expect(findBook()).toBeNull();
        stepHud(yard, 0.1);
        expect(readPressed(yard)).toBe(GuideStep.BuildVillageBakery);

        //  The plate leads to the pressed step, so the route marks it current.
        const card = openVillageRoute();
        const guided = card.getByRole("button", {
            name: "Build the village bakery, current step",
        });
        expect(guided.getAttribute("aria-pressed")).toBe("true");
        expect(card.queryByRole("button", { name: /current step/ })).toBe(
            guided,
        );
        fireEvent.click(guided);
        stepHud(yard, 0.1);
        expect(findBook()).not.toBeNull();
        expect(readPressed(yard)).toBeNull();
        expect(
            requireVillageCard()
                .getByRole("button", { name: "Build the village bakery" })
                .getAttribute("aria-pressed"),
        ).toBeNull();
    },
);

it(
    "says what a step waits on, and guides to that",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await openVillageBook(yard);

        fireEvent.click(
            openVillageRoute().getByRole("button", {
                name: "Hire Elsie, waits on Repair the house by the well",
            }),
        );
        stepHud(yard, 0.1);
        expect(readPressed(yard)).toBe(GuideStep.HireBaker);
        expect(
            findGuideWaypoint(yard.farm.world)?.entity.get(HouseRepairTrait)
                ?.house,
        ).toBe(VillageHouse.Baker);
    },
);

it(
    "reads a done step as done, with no press",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await openVillageBook(yard);

        const card = openVillageRoute();
        expect(card.queryByRole("button", { name: /^Hire Rowan/ })).toBeNull();
        const row = card
            .getAllByRole("listitem")
            .find((item) => item.textContent === "Hire Rowan");
        if (!row) throw new Error("Rowan's hire does not read as done");
        expect(within(row).getByLabelText("Done")).toBeTruthy();
    },
);

/** The farm's card on the book's Route tab, opened with J. */
function openFarmRoute() {
    pressKey("KeyJ");
    fireEvent.click(requireBook().getByRole("button", { name: "Route" }));
    return within(
        within(requireBook().getByRole("list", { name: "Route" })).getByRole(
            "listitem",
            { name: "Farm" },
        ),
    );
}

it(
    "marks the first sale's step done, the mill's current and the rest later",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await ripen(yard);
        await sow(yard);
        await standAt(yard, counterSidePosition);
        press(yard, findNearest(yard, StallTrait));
        stepHud(yard, 0.1);
        expect(readGuideStep(yard.farm.world)).toBe(GuideStep.Gather);
        openHud(yard);

        const card = openFarmRoute();
        const sold = card
            .getAllByRole("listitem")
            .find((item) => item.textContent === "Sell a harvest");
        if (!sold) throw new Error("the sale's step does not read as done");
        expect(within(sold).getByLabelText("Done")).toBeTruthy();
        expect(
            card.getByRole("button", { name: /^Build the mill, current step/ }),
        ).toBeTruthy();
        const later = card.getByRole("button", { name: /^Build the bakery,/ });
        expect(later.textContent).toBe("○Build the bakery");
    },
);

it(
    "reaches a step with the keyboard as a button of the page's own",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await openVillageBook(yard);

        const step = openVillageRoute().getByRole("button", {
            name: "Let the cart run, waits on Repair the house by the road",
        });
        //  A browser's own button takes Enter and Space as a click, and
        //  Tab stops on it while nothing disables it.
        expect(step.tagName).toBe("BUTTON");
        expect(step.hasAttribute("disabled")).toBe(false);
        expect(step.tabIndex).toBe(0);
        act(() => step.focus());
        expect(document.activeElement).toBe(step);
        //  Neither the book nor the game's keys take Enter or Space from
        //  the focused step, so the browser's own press reaches it.
        expect(fireEvent.keyDown(step, { key: "Enter", code: "Enter" })).toBe(
            true,
        );
        expect(fireEvent.keyDown(step, { key: " ", code: "Space" })).toBe(true);
        expect(findBook()).not.toBeNull();
    },
);

it(
    "guides to a step tapped on a phone, closing the book",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await openVillageBook(yard);

        const step = openVillageRoute().getByRole("button", {
            name: "Build the village bakery",
        });
        fireEvent.pointerDown(step, { pointerType: "touch" });
        fireEvent.pointerUp(step, { pointerType: "touch" });
        fireEvent.click(step);
        stepHud(yard, 0.1);

        expect(findBook()).toBeNull();
        expect(readPressed(yard)).toBe(GuideStep.BuildVillageBakery);
        expect(findGuideWaypoint(yard.farm.world)?.entity).toBe(
            findWorkshop(yard, villageBakery.name),
        );
    },
);

it(
    "names a farm step waiting only on a step before the one its name says",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const authority = requireAuthority(yard.farm.world);
        setTrait(authority, yard.farm.world, GuideTrait, {
            step: GuideStep.BuildMill,
        });
        stepHud(yard, 0.1);
        openHud(yard);
        pressKey("KeyJ");
        fireEvent.click(requireBook().getByRole("button", { name: "Route" }));
        const farmCard = within(
            within(
                requireBook().getByRole("list", { name: "Route" }),
            ).getByRole("listitem", { name: "Farm" }),
        );

        expect(
            farmCard.getByRole("button", {
                name: "Build the mill, current step",
            }),
        ).toBeTruthy();
        expect(
            farmCard.getByRole("button", {
                name: /^Build the bakery, waits on /,
            }),
        ).toBeTruthy();
    },
);

it(
    "walks down from the Route tab through the steps' buttons",
    { timeout: 60_000 },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await openVillageBook(yard);
        layOutBook();
        watchScrolls();

        const card = openVillageRoute();
        const steps = card
            .getAllByRole("button")
            .map((step) => step.getAttribute("aria-label"));
        act(() => requireBook().getByRole("button", { name: "Route" }).focus());
        pressFocused("ArrowDown");
        expect(document.activeElement?.getAttribute("aria-label")).toBe(
            steps[0],
        );
        pressFocused("ArrowDown");
        expect(document.activeElement?.getAttribute("aria-label")).toBe(
            steps[1],
        );
    },
);

it(
    "draws the book see-through until Solid book turns it solid, and keeps the choice",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const first = openHud(yard);
        const solidBook = () =>
            screen.getByRole("checkbox", { name: "Solid book" });
        pressKey("KeyJ");
        expect(solidBook()).toHaveProperty("checked", false);
        expect(findBook()?.classList.contains("bg-[#2a1a10]/85")).toBe(true);
        expect(isBookSolid()).toBe(false);

        fireEvent.click(solidBook());
        expect(isBookSolid()).toBe(true);

        first.unmount();
        openHud(yard);
        pressKey("KeyJ");
        expect(solidBook()).toHaveProperty("checked", true);
        expect(isBookSolid()).toBe(true);

        //  The page keeps the row for the game, so it goes back to its
        //  default for the tests after this one.
        fireEvent.click(solidBook());
        expect(isBookSolid()).toBe(false);
    },
);
