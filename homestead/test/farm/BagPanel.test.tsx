// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, expect, onTestFinished, vi } from "vitest";
import {
    engineActions,
    takeInput,
    trackMovementKeys,
    useAction,
    useMenu,
    WorldProvider,
    type PanelProps,
    type WindowProps,
} from "@spawnite/engine";
import { requireAuthority, stepSeconds } from "@spawnite/engine/core";
import { InventoryStore, removeItem } from "@spawnite/engine/inventory";
import { launchPickups, usePickups } from "../../src/kits/diorama-village";
import { skillBarClass } from "../../src/combat/views/SkillBar";
import { BagPanel, FarmBagButton } from "../../src/farm/BagPanel";
import { FarmArea } from "../../src/farm/areas";
import { useBook } from "../../src/farm/bookStore";
import { minimapColumnRef } from "../../src/farm/prompt";
import { farmPickups, readPickupLanding } from "../../src/farm/Pickups";
import { FarmItem } from "../../src/farm/items";
import { TrackedGoodTrait } from "../../src/farm/guide";
import {
    give,
    it,
    openFarm,
    readPlot,
    ripeSeconds,
    sow,
    watchAnimations,
    type Farmyard,
} from "./farmyard";
import {
    connectPad,
    drawEveryControl,
    padButton,
    placeBoxes,
    pressPad,
} from "./pad";

//  A window and a panel live in the HUD layer, in the canvas; here they
//  draw in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
    Window: ({ open, title, children }: WindowProps) =>
        open ? (
            <section role="dialog" aria-label={title}>
                {children}
            </section>
        ) : null,
}));

//  jsdom lays nothing out, so a good's page has no size to place it by.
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

/** Counts the farmer's presses, as the page's interact hears them. */
function Presses({ onPress }: { onPress: () => void }) {
    useAction(engineActions.interact, { onPress });
    return null;
}

/** The bag's button with its tray, and the bag's keys, heard. */
function openHud(yard: Farmyard, onPress = () => undefined) {
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <InventoryStore>
                <FarmBagButton />
                <BagPanel />
                <Presses onPress={onPress} />
            </InventoryStore>
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    onTestFinished(() => useBook.setState({ isOpen: false, good: null }));
    return view;
}

/** The open tray, or null. */
const findTray = () => screen.queryByRole("group", { name: "Bag" });

/** The open tray, which must show. */
function requireTray() {
    const tray = findTray();
    if (!tray) throw new Error("The bag's tray is shut");
    return within(tray);
}

/** The tile of the good named `name`. */
const findTile = (name: string) =>
    requireTray().getByRole("button", { name: new RegExp(`^${name},`) });

/** The text `element` shows, without what only a reader hears. */
function readShownText(element: Element) {
    const shown = element.cloneNode(true) as Element;
    for (const unseen of shown.querySelectorAll(".sr-only")) unseen.remove();
    return shown.textContent;
}

/** Each tile's good and the count it shows, in the tray's order. */
function readTiles() {
    const tray = findTray();
    if (!tray) return [];
    return within(tray)
        .queryAllByRole("button")
        .map(
            (tile) =>
                `${tile.querySelector(".sr-only")?.textContent?.split(",")[0]} ${readShownText(tile)}`,
        );
}

/** One press of `code` on the page. */
function pressKey(code: string) {
    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code }));
    });
}

/** One press of `code` where the focus is, as the browser aims a key. */
function pressFocused(code: string) {
    const at = document.activeElement ?? document.body;
    act(() => {
        at.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
        at.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true }));
    });
}

/** Lays the tray's tiles out as the page does, which jsdom leaves at
 *  nought: 64 px squares, two to a row, in page order. */
function layOutTiles() {
    placeBoxes((element) => {
        const tray = findTray();
        if (!(element instanceof HTMLButtonElement) || !tray?.contains(element))
            return DOMRect.fromRect({ width: 1000, height: 1000 });
        const index = [...tray.querySelectorAll("button")].indexOf(element);
        return DOMRect.fromRect({
            x: (index % 2) * 70,
            y: Math.floor(index / 2) * 70,
            width: 64,
            height: 64,
        });
    });
}

/** Lays the screen, the bag's corner and the tray out as a play measures
 *  them, which jsdom leaves at nought: the screen `screenWidth` wide, the
 *  bag's row ending at `right` with its top at `top`, and the tray 294 px
 *  wide and `trayHeight` tall. */
function layOutBag({
    screenWidth,
    right,
    top,
    trayHeight,
}: Record<"screenWidth" | "right" | "top" | "trayHeight", number>) {
    const spies = [
        vi.spyOn(window, "innerWidth", "get").mockReturnValue(screenWidth),
        //  As the browser lays it out: a node under `hidden` has no box.
        vi
            .spyOn(HTMLElement.prototype, "offsetWidth", "get")
            .mockImplementation(function (this: HTMLElement) {
                return this.closest("[hidden]") ? 0 : 294;
            }),
        vi
            .spyOn(HTMLElement.prototype, "offsetHeight", "get")
            .mockReturnValue(trayHeight),
    ];
    onTestFinished(() => {
        for (const spy of spies) spy.mockRestore();
    });
    const row = DOMRect.fromRect({
        x: right - 44,
        y: top,
        width: 44,
        height: 44,
    });
    placeBoxes(() => row);
}

/** The tray's place in its group, which the page stands beside or takes. */
function requireTrayPlace() {
    const place = screen.queryByRole("group", {
        name: "Bag",
        hidden: true,
    })?.parentElement;
    if (!place?.parentElement) throw new Error("The bag's tray is shut");
    return { place, group: place.parentElement };
}

/** Watches what scrolls into view, which jsdom does not lay out. */
function watchScrolls() {
    Element.prototype.scrollIntoView = () => undefined;
    onTestFinished(() => {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
}

//  A good flies into the farmer, as Stardew Valley's and Minecraft's
//  drops do, never across the screen to the bag's button.
it(
    "lands a gathered good in the farmer while the bag's button stands",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        const view = openHud(yard);
        expect(view.getByRole("button", { name: "Bag" })).not.toBeNull();

        expect(readPickupLanding(FarmItem.Wood)).toBeNull();
        expect(readPickupLanding(FarmItem.Wheat)).toBeNull();
    },
);

it.for(["Tab", "KeyB"])(
    "opens the tray on %s and closes it on the same key",
    { timeout },
    async (code, { scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        openHud(yard);

        pressKey(code);
        expect(findTray()).not.toBeNull();

        pressKey(code);
        expect(findTray()).toBeNull();
    },
);

//  The browser aims a key at the focused tile, which keeps Tab from the
//  page's own keys.
it.for(["Tab", "KeyB"])(
    "closes the tray on %s from the tile its opening focused, once let go",
    { timeout },
    async (code, { scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        openHud(yard);

        pressKey("Tab");
        const tile = findTile("Wheat");
        expect(document.activeElement).toBe(tile);
        act(() => {
            tile.dispatchEvent(
                new KeyboardEvent("keydown", {
                    code: "Tab",
                    repeat: true,
                    bubbles: true,
                }),
            );
        });
        act(() => {
            tile.dispatchEvent(
                new KeyboardEvent("keyup", { code: "Tab", bubbles: true }),
            );
        });
        expect(findTray()).not.toBeNull();

        pressFocused(code);
        expect(findTray()).toBeNull();
    },
);

it(
    "opens the tray on a tap on its button and closes it on the next",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        const view = openHud(yard);
        const button = view.getByRole("button", { name: "Bag" });

        fireEvent.click(button);
        expect(findTray()).not.toBeNull();

        fireEvent.click(button);
        expect(findTray()).toBeNull();
    },
);

it(
    "starts a key's opening at the first tile, and walks the tiles with the arrow keys",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, {
            [FarmItem.Wheat]: 3,
            [FarmItem.Carrot]: 2,
            [FarmItem.Wood]: 1,
        });
        openHud(yard);
        layOutTiles();
        watchScrolls();

        pressKey("Tab");
        expect(document.activeElement).toBe(findTile("Wheat"));

        pressFocused("ArrowRight");
        expect(document.activeElement).toBe(findTile("Carrot"));
        pressFocused("ArrowDown");
        expect(document.activeElement).toBe(findTile("Wood"));
        //  At the bottom edge, it stays.
        pressFocused("ArrowDown");
        expect(document.activeElement).toBe(findTile("Wood"));
    },
);

//  A pad opens the bag on Y and holds the farmer still while it is open,
//  as Stardew Valley's inventory does: the d-pad walks the tiles, A opens
//  a good's page, and Y shuts it again.
it(
    "opens the tray on the pad's Y, walks its tiles on the d-pad, opens a page on A and closes on Y",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 3, [FarmItem.Carrot]: 2 });
        openHud(yard);
        layOutTiles();
        watchScrolls();
        drawEveryControl();
        const pad = await connectPad();

        await pressPad(pad, padButton.Y);
        const opened = document.activeElement;
        await pressPad(pad, padButton.DpadRight);
        const walked = document.activeElement;
        await pressPad(pad, padButton.A);
        const page = screen.queryByRole("region", { name: "Good" });
        await pressPad(pad, padButton.Y);

        expect({
            opened: opened === findTileOf(opened, "Wheat"),
            walked: walked === findTileOf(walked, "Carrot"),
            page: page?.textContent,
            shut: findTray(),
        }).toEqual({
            opened: true,
            walked: true,
            page: expect.stringContaining("Carrot"),
            shut: null,
        });
    },
);

/** Lays the open bag out on a 1280 px screen, which jsdom leaves at
 *  nought: the tray over the bag's button at the right, and the good's
 *  page left of it with its two presses along its foot. */
function layOutBagBeside() {
    layOutBag({ screenWidth: 1280, right: 1112, top: 650, trayHeight: 150 });
    const places: Record<string, [x: number, y: number]> = {
        Bag: [1068, 650],
        "Close the bag": [1100, 480],
        "Tree seed": [500, 300],
        "Woodlot, building": [500, 360],
        "Show me where, Wood": [500, 560],
        "Open Wood in the book": [700, 560],
    };
    placeBoxes((element) => {
        const [x, y] = !(element instanceof HTMLButtonElement)
            ? places.Bag
            : findTray()?.contains(element)
              ? [1000, 560]
              : (places[element.getAttribute("aria-label") ?? ""] ?? [0, 0]);
        return DOMRect.fromRect({ x, y, width: 44, height: 44 });
    });
}

it(
    "walks from a good's tile to its page's presses and back with the arrow keys",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wood]: 2 });
        openHud(yard);
        layOutBagBeside();
        watchScrolls();

        pressKey("Tab");
        const tile = findTile("Wood");
        fireEvent.click(tile);
        const walked: (string | null | undefined)[] = [];
        for (const code of ["ArrowLeft", "ArrowLeft"]) {
            pressFocused(code);
            walked.push(document.activeElement?.getAttribute("aria-label"));
        }
        pressFocused("ArrowRight");
        pressFocused("ArrowRight");

        expect(walked).toEqual([
            "Open Wood in the book",
            "Show me where, Wood",
        ]);
        expect(document.activeElement).toBe(tile);

        pressFocused("ArrowLeft");
        pressFocused("Tab");
        expect(findTray()).toBeNull();
    },
);

//  The page's pin is a press like any other on a pad: the d-pad walks
//  from the good's tile to it and A tracks the good, as the book's
//  "Show me where" is.
it(
    "tracks a good at its page's pin, reached on the d-pad and pressed on A",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wood]: 2 });
        openHud(yard);
        layOutBagBeside();
        watchScrolls();
        drawEveryControl();
        const pad = await connectPad();

        await pressPad(pad, padButton.Y);
        await pressPad(pad, padButton.A);
        await pressPad(pad, padButton.DpadLeft);
        await pressPad(pad, padButton.DpadLeft);
        const reached = document.activeElement?.getAttribute("aria-label");
        await pressPad(pad, padButton.A);
        await act(async () => stepSeconds(yard.farm, 0.1));

        expect({
            reached,
            tracked: yard.farm.world.get(TrackedGoodTrait)?.item,
        }).toEqual({ reached: "Show me where, Wood", tracked: FarmItem.Wood });
    },
);

/** Whether `element` is the tile of the good named `name`, read while
 *  the tray still shows. */
const findTileOf = (element: Element | null, name: string) =>
    element?.getAttribute("aria-label")?.startsWith(`${name},`) ||
    element?.querySelector(".sr-only")?.textContent?.startsWith(`${name},`)
        ? element
        : null;

it(
    "leaves the arrow keys to a control outside the open tray",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 3 });
        openHud(yard);
        layOutTiles();
        const tab = document.createElement("button");
        document.body.append(tab);
        onTestFinished(() => tab.remove());
        pressKey("Tab");

        tab.focus();
        const arrow = new KeyboardEvent("keydown", {
            code: "ArrowRight",
            bubbles: true,
            cancelable: true,
        });
        act(() => {
            tab.dispatchEvent(arrow);
        });
        expect(document.activeElement).toBe(tab);
    },
);

it(
    "leaves Tab, B and J to a panel over the open tray that takes the input, and stays open",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        openHud(yard);
        pressKey("Tab");

        const giveBack = takeInput();
        onTestFinished(giveBack);
        pressKey("Tab");
        pressKey("KeyB");
        pressKey("KeyJ");

        expect(findTray()).not.toBeNull();
    },
);

it(
    "takes the farmer's press while the tray is open, which takes no key from the game",
    { timeout },
    async ({ scene }) => {
        const onPress = vi.fn();
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        const view = openHud(yard, onPress);

        //  A tap opens it with the focus nowhere in it.
        fireEvent.click(view.getByRole("button", { name: "Bag" }));
        pressKey("Space");

        expect(findTray()).not.toBeNull();
        expect(onPress).toHaveBeenCalledOnce();
    },
);

it(
    "lays a tile for each good the bag holds in the groups' order, each with its count",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, {
            [FarmItem.Wood]: 2,
            [FarmItem.Bread]: 1,
            [FarmItem.Apple]: 4,
            [FarmItem.Wheat]: 3,
        });
        openHud(yard);

        pressKey("Tab");

        expect(readTiles()).toEqual([
            "Wheat 3",
            "Apple 4",
            "Bread 1",
            "Wood 2",
        ]);
        //  Every picture keeps a size of its own, inside its tile.
        for (const picture of findTray()?.querySelectorAll("img") ?? [])
            expect(picture.className).toMatch(
                /\bsize-\[44px\] .*object-contain/,
            );
    },
);

it(
    "tells a reader what a tile's sale waits on while enemies hold the farm",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene, undefined, {
            heldFrom: FarmArea.Stall,
        });
        give(yard, { [FarmItem.Wheat]: 3, [FarmItem.Wood]: 2 });
        openHud(yard);
        pressKey("Tab");

        for (const name of [
            "Wheat, 3 in the bag, sells for 2 coins, sale locked: Beat the farm's enemies",
            "Wood, 2 in the bag",
        ])
            expect(requireTray().getByRole("button", { name })).toBeTruthy();
    },
);

it(
    "names a tile's count and the stall's price to a reader, and keeps its face as the count changes",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 3, [FarmItem.Wood]: 2 });
        openHud(yard);
        pressKey("Tab");
        const wheat = requireTray().getByRole("button", {
            name: "Wheat, 3 in the bag, sells for 2 coins",
        });
        expect(
            requireTray().getByRole("button", { name: "Wood, 2 in the bag" }),
        ).toBeTruthy();
        const picture = wheat.querySelector("img");

        give(yard, { [FarmItem.Wheat]: 1 });
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);

        expect(
            requireTray().getByRole("button", {
                name: "Wheat, 4 in the bag, sells for 2 coins",
            }),
        ).toBe(wheat);
        //  A face keyed by a name that changed would leave and come back.
        expect(wheat.querySelector("img")).toBe(picture);
    },
);

//  jsdom lays nothing out, so these read the page's place in the DOM and
//  the measured place it is given. The shots read the boxes.
it(
    "stands a good's page beside the tray in its row, placed from the tray's own size",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3, [FarmItem.Wheat]: 2 });
        layOutBag({
            screenWidth: 1280,
            right: 1112,
            top: 650,
            trayHeight: 150,
        });
        openHud(yard);
        pressKey("Tab");

        fireEvent.click(findTile("Bread"));
        const page = screen.getByRole("region", { name: "Good" });
        const { place, group } = requireTrayPlace();
        expect(page.parentElement).toBe(group);
        expect(place.contains(page)).toBe(false);
        expect(place.hasAttribute("inert")).toBe(false);
        //  Its right edge stops 40 px short of the centre, 640: 210 px past
        //  the tray's 8 px gap, as tall as the room over the bag's row.
        expect(group.style.getPropertyValue("--page-shift")).toBe("210px");
        expect(group.style.getPropertyValue("--page-width")).toBe("352px");
        expect(group.style.getPropertyValue("--page-tallest")).toBe("626px");
    },
);

/** A box on the screen, in CSS pixels. */
type HudBox = Record<"left" | "right" | "top" | "bottom", number>;

/** Lays a skill row and the minimap's column out at their boxes, where
 *  every other box is the bag's row `layOutBag` gave. */
function layOutHudRow({ skillRow, map }: Record<"skillRow" | "map", HudBox>) {
    const bar = document.createElement("div");
    bar.className = skillBarClass;
    document.body.append(bar);
    const column = document.createElement("div");
    minimapColumnRef.current = column;
    //  The box `layOutBag` gives every node, read before these ones' own.
    const row = document.body.getBoundingClientRect();
    const toRect = ({ left, right, top, bottom }: HudBox) =>
        DOMRect.fromRect({
            x: left,
            y: top,
            width: right - left,
            height: bottom - top,
        });
    placeBoxes((element) => {
        if (element === bar) return toRect(skillRow);
        if (element === column) return toRect(map);
        return row;
    });
    onTestFinished(() => {
        bar.remove();
        minimapColumnRef.current = null;
    });
}

it(
    "stands the tray left of the minimap on a short, wide screen where more rows show there, its foot over the skill row",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, {
            [FarmItem.Wheat]: 2,
            [FarmItem.Carrot]: 2,
            [FarmItem.Corn]: 2,
            [FarmItem.Flour]: 2,
            [FarmItem.Bread]: 3,
        });
        //  A phone held sideways, 844x390, at twice the text size, as a
        //  play measures it.
        layOutBag({ screenWidth: 844, right: 698, top: 314, trayHeight: 154 });
        layOutHudRow({
            skillRow: { left: 291, right: 553, top: 270, bottom: 340 },
            map: { left: 680, right: 812, top: 32, bottom: 164 },
        });
        openHud(yard);
        pressKey("Tab");

        const { group } = requireTrayPlace();
        //  Left of the map's 8 px gap, 8 px over the skill row, and as
        //  tall as the room from the screen's 16 px margin.
        expect(group.style.right).toBe("26px");
        expect(group.style.marginBottom).toBe("52px");
        expect(group.style.getPropertyValue("--tray-tallest")).toBe("246px");
        expect(group.style.getPropertyValue("--tray-columns")).toBe("4");
        expect(screen.getByRole("group", { name: "Bag" }).className).toMatch(
            /\bmax-h-\(--tray-tallest\).*\bgrid-cols-\[repeat\(var\(--tray-columns,4\),64px\)\]/,
        );
    },
);

it(
    "keeps the tray 8 px over its row where the skill row stands clear of it",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3, [FarmItem.Wheat]: 2 });
        layOutBag({
            screenWidth: 1280,
            right: 1112,
            top: 650,
            trayHeight: 150,
        });
        layOutHudRow({
            skillRow: { left: 476, right: 804, top: 622, bottom: 676 },
            map: { left: 1132, right: 1264, top: 16, bottom: 148 },
        });
        openHud(yard);
        pressKey("Tab");

        const { group } = requireTrayPlace();
        expect(group.style.right).toBe("0px");
        expect(group.style.marginBottom).toBe("8px");
        expect(group.style.getPropertyValue("--tray-tallest")).toBe("626px");
    },
);

it(
    "stands a good's page in the tray's place on a short screen, and brings the tray back as it closes",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3, [FarmItem.Wheat]: 2 });
        //  A phone held sideways at 667x375 with the whole touch HUD: 113 px
        //  beside the tray and 78 px over it.
        layOutBag({ screenWidth: 667, right: 431, top: 330, trayHeight: 220 });
        openHud(yard);
        pressKey("Tab");

        fireEvent.click(findTile("Bread"));
        const page = screen.getByRole("region", { name: "Good" });
        const { place, group } = requireTrayPlace();
        //  Laid out still, so it keeps the group's box and its measure,
        //  but unseen and out of every press and the focus.
        expect(place.hasAttribute("inert")).toBe(true);
        expect(place.className).toMatch(/\binvisible\b/);
        expect(page.parentElement).toBe(group);
        expect(page.className).toMatch(/\babsolute right-0 bottom-0\b/);
        expect(group.style.getPropertyValue("--page-shift")).toBe("0px");
        expect(group.style.getPropertyValue("--page-width")).toBe("352px");
        expect(group.style.getPropertyValue("--page-tallest")).toBe("306px");

        fireEvent.click(
            within(page).getByRole("button", { name: "Back to the bag" }),
        );
        expect(screen.queryByRole("region", { name: "Good" })).toBeNull();
        expect(requireTrayPlace().place.hasAttribute("inert")).toBe(false);
    },
);

it(
    "follows the screen with a good's page open in the tray's place, as it shortens or turns",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3, [FarmItem.Wheat]: 2 });
        //  667x430: 133 px over the tray, short of a page's 160.
        layOutBag({ screenWidth: 667, right: 431, top: 385, trayHeight: 220 });
        openHud(yard);
        pressKey("Tab");
        fireEvent.click(findTile("Bread"));
        const { place, group } = requireTrayPlace();
        const tallest = () => group.style.getPropertyValue("--page-tallest");
        const resize = (layout: Parameters<typeof layOutBag>[0]) => {
            layOutBag(layout);
            act(() => {
                window.dispatchEvent(new Event("resize"));
            });
        };
        expect(tallest()).toBe("361px");

        resize({ screenWidth: 667, right: 431, top: 330, trayHeight: 220 });
        expect(tallest()).toBe("306px");
        expect(place.hasAttribute("inert")).toBe(true);

        //  Upright, 375x667: 368 px over the tray.
        resize({ screenWidth: 375, right: 367, top: 620, trayHeight: 220 });
        expect(place.hasAttribute("inert")).toBe(false);
        expect(screen.getByRole("region", { name: "Good" }).parentElement).toBe(
            group,
        );

        resize({ screenWidth: 667, right: 431, top: 330, trayHeight: 220 });
        expect(place.hasAttribute("inert")).toBe(true);
        expect(tallest()).toBe("306px");
    },
);

it(
    "takes the focus from a tile to the page in the tray's place, and back to the tile as the page closes",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3, [FarmItem.Wheat]: 2 });
        layOutBag({ screenWidth: 667, right: 431, top: 330, trayHeight: 220 });
        openHud(yard);
        pressKey("Tab");
        const bread = findTile("Bread");
        bread.focus();

        fireEvent.click(bread);
        const back = screen.getByRole("button", { name: "Back to the bag" });
        expect(document.activeElement).toBe(back);

        fireEvent.click(back);
        expect(document.activeElement).toBe(bread);
    },
);

it(
    "takes the focus to the first tile as a page in the tray's place closes on its good gone",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 2, [FarmItem.Bread]: 3 });
        layOutBag({ screenWidth: 667, right: 431, top: 330, trayHeight: 220 });
        openHud(yard);
        pressKey("Tab");
        const bread = findTile("Bread");
        bread.focus();
        fireEvent.click(bread);

        pay(yard, FarmItem.Bread, 3);
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);

        expect(screen.queryByRole("region", { name: "Good" })).toBeNull();
        expect(document.activeElement).toBe(findTile("Wheat"));
    },
);

it(
    "opens a tile's page beside the tray at a press, with its name, price and Show me where, and shuts it at the next",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3 });
        openHud(yard);
        pressKey("Tab");
        const bread = findTile("Bread");

        fireEvent.click(bread);
        const page = within(screen.getByRole("region", { name: "Good" }));
        expect(page.getByRole("heading", { name: "Bread" })).toBeTruthy();
        expect(page.getByText("20")).toBeTruthy();
        expect(
            page.getByRole("button", { name: "Show me where, Bread" }),
        ).toBeTruthy();
        expect(bread.getAttribute("aria-pressed")).toBe("true");

        fireEvent.click(bread);
        expect(screen.queryByRole("region", { name: "Good" })).toBeNull();
    },
);

it(
    "shows on a tracked good's page what the bag holds of it at the player's text size, three digits included",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 112 });
        openHud(yard);
        pressKey("Tab");
        await act(async () => {
            fireEvent.contextMenu(findTile("Bread"));
            stepSeconds(yard.farm, 0.1);
        });

        fireEvent.click(findTile("Bread"));
        const page = within(screen.getByRole("region", { name: "Good" }));
        //  In rem, as the page's text is, where the tile's count is not,
        //  and the tile keeps its pin.
        expect(page.getByText("×112").className).toMatch(/\btext-lg\b/);
        expect(findTile("Bread").textContent).toContain("tracked");
    },
);

it(
    "keeps the page's Show me where and book press below the part that scrolls, so a long page never hides them",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3 });
        openHud(yard);
        pressKey("Tab");
        fireEvent.click(findTile("Bread"));

        const page = screen.getByRole("region", { name: "Good" });
        //  jsdom lays nothing out, so the scrolling part is the box that
        //  takes the overflow class.
        const scrolling = within(page)
            .getByRole("heading", { name: "Bread" })
            .closest(".overflow-y-auto");
        expect(scrolling).not.toBeNull();
        for (const name of ["Show me where, Bread", "Open Bread in the book"]) {
            const action = within(page).getByRole("button", { name });
            expect(scrolling?.contains(action)).toBe(false);
        }
    },
);

it(
    "stands the page's presses under its head, in the part that scrolls, where under it they would leave its head no room",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Bread]: 3 });
        openHud(yard);
        pressKey("Tab");
        //  jsdom lays nothing out, so every box takes 60 px and the page
        //  measures no room of its own.
        const height = vi
            .spyOn(HTMLElement.prototype, "offsetHeight", "get")
            .mockReturnValue(60);
        onTestFinished(() => height.mockRestore());
        fireEvent.click(findTile("Bread"));

        const page = screen.getByRole("region", { name: "Good" });
        const heading = within(page).getByRole("heading", { name: "Bread" });
        const scrolling = heading.closest(".overflow-y-auto");
        const track = within(page).getByRole("button", {
            name: "Show me where, Bread",
        });
        expect(scrolling?.contains(track)).toBe(true);
        expect(
            heading.compareDocumentPosition(track) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(within(page).getByText("×3")).toBeDefined();
    },
);

it(
    "tracks a good at a right click on its tile, marks the tile while it is, and clears it at the next",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wood]: 2 });
        openHud(yard);
        pressKey("Tab");

        await act(async () => {
            fireEvent.contextMenu(findTile("Wood"));
            stepSeconds(yard.farm, 0.1);
        });
        expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBe(FarmItem.Wood);
        expect(findTile("Wood").textContent).toContain("tracked");

        await act(async () => {
            fireEvent.contextMenu(findTile("Wood"));
            stepSeconds(yard.farm, 0.1);
        });
        expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBeNull();
        expect(findTile("Wood").textContent).not.toContain("tracked");
    },
);

it(
    "tracks a good at Show me where on its page",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wood]: 2 });
        openHud(yard);
        pressKey("Tab");
        fireEvent.click(findTile("Wood"));

        await act(async () => {
            fireEvent.click(
                screen.getByRole("button", { name: "Show me where, Wood" }),
            );
            stepSeconds(yard.farm, 0.1);
        });

        expect(yard.farm.world.get(TrackedGoodTrait)?.item).toBe(FarmItem.Wood);
    },
);

it(
    "opens the good's page in the book from its page's book press, and shuts the tray",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 2 });
        openHud(yard);
        pressKey("Tab");
        fireEvent.click(findTile("Wheat"));

        fireEvent.click(
            screen.getByRole("button", { name: "Open Wheat in the book" }),
        );

        expect(useBook.getState()).toMatchObject({
            isOpen: true,
            good: FarmItem.Wheat,
        });
        expect(findTray()).toBeNull();
    },
);

it(
    "shuts the tray at a press outside it, never at one on a tile or its page",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 2 });
        openHud(yard);
        pressKey("Tab");

        fireEvent.pointerDown(findTile("Wheat"));
        fireEvent.click(findTile("Wheat"));
        fireEvent.pointerDown(screen.getByRole("heading", { name: "Wheat" }));
        expect(findTray()).not.toBeNull();

        fireEvent.pointerDown(document.body);
        expect(findTray()).toBeNull();
    },
);

it(
    "shuts the tray as the engine's menu opens over it",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 2 });
        openHud(yard);
        pressKey("Tab");
        onTestFinished(() => useMenu.getState().closeMenu());

        act(() => useMenu.getState().openMenu());

        expect(findTray()).toBeNull();
    },
);

it(
    "shuts the page with its tile once the last of its good leaves the bag",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 2, [FarmItem.Carrot]: 1 });
        openHud(yard);
        pressKey("Tab");
        fireEvent.click(findTile("Carrot"));

        act(() => pay(yard, FarmItem.Carrot, 1));
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);

        expect(screen.queryByRole("region", { name: "Good" })).toBeNull();
        expect(readTiles()).toEqual(["Wheat 2"]);
    },
);

it(
    "draws no fill bar, since the bag has no limit",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Carrot]: 5 });
        openHud(yard);

        pressKey("Tab");

        expect(requireTray().queryByRole("meter")).toBeNull();
    },
);

it(
    //  The farm's own steps; the page's frame loop has no harness a game's
    //  test reaches, so the play check proves it there.
    "grows the farm's crops on through its steps with the tray open",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        await sow(yard);
        give(yard, { [FarmItem.Wheat]: 1 });
        openHud(yard);

        pressKey("Tab");
        expect(findTray()).not.toBeNull();
        stepSeconds(yard.farm, ripeSeconds + 0.2);

        expect(readPlot(yard).state).toBe("ripe");
    },
);

/** `total` of `item` flying one apiece into the character, or out of it
 *  to a door where `isOut`. */
function fly(item: FarmItem, total: number, isOut = false) {
    launchPickups(farmPickups[item], {
        total,
        most: total,
        stepSeconds: 0.1,
        from: [0, 0, 0],
        to: isOut ? [5, 0, 0] : undefined,
    });
}

/** Lands the first `count` pickups in the air, or every one. */
function land(count?: number) {
    act(() =>
        usePickups.setState(({ flights }) => ({
            flights: count === undefined ? [] : flights.slice(count),
        })),
    );
}

/** Takes `count` of `item` out of the bag, as a payment does. */
function pay({ farm, character }: Farmyard, item: FarmItem, count: number) {
    removeItem(requireAuthority(farm.world), character, { item, count });
}

/** The tray open over `yard`. */
function openBag(yard: Farmyard) {
    openHud(yard);
    pressKey("Tab");
}

it(
    "shows no bag button and opens nothing on its key while the bag is empty, shows the button as the first good flies in, and closes and hides once the last is paid out",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = openHud(yard);
        const button = () => view.queryByRole("button", { name: "Bag" });

        expect(button()).toBeNull();
        pressKey("Tab");
        expect(findTray()).toBeNull();

        give(yard, { [FarmItem.Wheat]: 2 });
        act(() => fly(FarmItem.Wheat, 2));
        expect(button()).not.toBeNull();
        pressKey("Tab");
        expect(findTray()).not.toBeNull();

        land();
        act(() => pay(yard, FarmItem.Wheat, 2));
        act(() => fly(FarmItem.Wheat, 2, true));
        expect(button()).not.toBeNull();
        land();
        expect(button()).toBeNull();
        expect(findTray()).toBeNull();
    },
);

it(
    "counts a tile up as its goods land while the tray is open, bumping its count",
    { timeout },
    async ({ scene }) => {
        const animate = watchAnimations();
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Carrot]: 5 });
        fly(FarmItem.Carrot, 3);
        openBag(yard);

        expect(readTiles()).toEqual(["Carrot 2"]);
        land();

        expect(readTiles()).toEqual(["Carrot 5"]);
        expect(animate).toHaveBeenCalledOnce();
    },
);

it(
    "counts the last stack down as its payment flies out, and drops its tile once it has gone",
    { timeout },
    async ({ scene }) => {
        const animate = watchAnimations();
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 4, [FarmItem.Wood]: 1 });
        pay(yard, FarmItem.Wheat, 4);
        fly(FarmItem.Wheat, 4, true);
        openBag(yard);

        expect(readTiles()).toEqual(["Wheat 4", "Wood 1"]);
        land(2);
        expect(readTiles()).toEqual(["Wheat 2", "Wood 1"]);
        expect(animate).toHaveBeenCalledOnce();

        land();
        expect(readTiles()).toEqual(["Wood 1"]);
    },
);

it(
    "counts a part of a stack down as its payment flies out",
    { timeout },
    async ({ scene }) => {
        const animate = watchAnimations();
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 6 });
        pay(yard, FarmItem.Wheat, 4);
        fly(FarmItem.Wheat, 4, true);
        openBag(yard);

        expect(readTiles()).toEqual(["Wheat 6"]);
        land(2);
        expect(readTiles()).toEqual(["Wheat 4"]);
        land();

        expect(readTiles()).toEqual(["Wheat 2"]);
        expect(animate).toHaveBeenCalledTimes(2);
    },
);

it(
    "keeps a tile whose goods fly in while all of them fly out, until the last leaves",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        //  Three landed and three still flying in, then all six paid, with
        //  wood to keep the tray open.
        give(yard, { [FarmItem.Wheat]: 6, [FarmItem.Wood]: 1 });
        fly(FarmItem.Wheat, 3);
        pay(yard, FarmItem.Wheat, 6);
        fly(FarmItem.Wheat, 6, true);
        openBag(yard);

        expect(readTiles()).toEqual(["Wheat 3", "Wood 1"]);
        land(3);
        expect(readTiles()).toEqual(["Wheat 6", "Wood 1"]);

        land();
        expect(readTiles()).toEqual(["Wood 1"]);
    },
);

it(
    "keeps one good's tile while it flies out, though another flew in and was spent",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        //  The carrots fly in and are spent before they land, and the
        //  wheat's payment flies out: the wheat's tile still shows.
        give(yard, { [FarmItem.Wheat]: 2, [FarmItem.Carrot]: 3 });
        fly(FarmItem.Carrot, 3);
        pay(yard, FarmItem.Carrot, 3);
        pay(yard, FarmItem.Wheat, 2);
        fly(FarmItem.Wheat, 2, true);
        openBag(yard);

        expect(readTiles()).toEqual(["Wheat 2"]);
    },
);
