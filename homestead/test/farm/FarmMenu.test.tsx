// @vitest-environment jsdom
import { act, fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import {
    afterAll,
    afterEach,
    beforeEach,
    expect,
    onTestFinished,
    vi,
} from "vitest";
import {
    createGameWorld,
    trackMovementKeys,
    WorldProvider,
    type MenuItemProps,
    type ModalProps,
    type PanelProps,
    type PauseProps,
} from "@spawnite/engine";
import {
    addOrSetTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { InventoryStore } from "@spawnite/engine/inventory";
import { setWorldRole, WorldRole } from "@spawnite/engine/testing";
import { SwordCraftedTrait, swordStances } from "../../src/farm/benchWeapons";
import { farm } from "../../src/farm/farm.plugin";
import { FarmMenu } from "../../src/farm/FarmMenu";
import {
    comingBackLine,
    noAnswerLine,
    openTownDoor,
    TownDoorPicker,
} from "../../src/farm/TownDoorPicker";
import { doorAsks, doorCheckSeconds, townDoor } from "../../src/farm/townDoor";
import { TownDoorTrait } from "../../src/farm/townDoorTrait";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { MomentsTrait } from "../../src/farm/moments";
import { FarmCalendarTrait } from "../../src/farm/weather";
import { game } from "../../src/game";
import {
    give,
    holdSkillsOnFarm,
    it,
    openFarm,
    readCoins,
    type Farmyard,
} from "./farmyard";
import { padIds, takeUpPad } from "./pad";

/** The products the page's player owns, which the app's session holds on
 *  a page and no engine helper sets in a test. */
const owned = vi.hoisted(() => new Set<string>());
afterEach(() => owned.clear());
//  jsdom lays nothing out, so the card's scroll fade has no size to watch.
//  Each test stubs it again, as a touch test lets go of every stub.
beforeEach(() => {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
});
afterAll(() => vi.unstubAllGlobals());
/** Each command a row sends, passed on to the engine's own. */
const sendCommand = vi.hoisted(() => vi.fn());

//  The engine's menu draws a MenuItem as a row, Settings a SettingRow, and
//  a Modal and a Panel draw in the screen layer, which live in the Game;
//  here each draws in place, a Pause as a mark, a Settings row's button marked as Settings'. The door's
//  picker drags through the Game's drag layer, so its rows draw plain.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>().then(
        (engine) => {
            sendCommand.mockImplementation(engine.sendCommand);
            return engine;
        },
    )),
    sendCommand,
    useProducts: () => ({ owns: (key: string) => owned.has(key) }),
    MenuItem: ({ label, onPress }: MenuItemProps) => (
        <button type="button" onClick={onPress}>
            {label}
        </button>
    ),
    Modal: ({ open, title, children, actions }: ModalProps) =>
        open && (
            <section aria-label={title}>
                {children}
                {actions}
            </section>
        ),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
    Pause: ({ title }: PauseProps) => (
        <output aria-label="paused">{title}</output>
    ),
    Draggable: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DropTarget: ({ children }: { children: ReactNode }) => (
        <div>{children}</div>
    ),
}));

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 30_000;

function openMenu(yard: Farmyard) {
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <InventoryStore>
                <FarmMenu />
            </InventoryStore>
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    return view;
}

/** The sword the bench makes, as a craft leaves it. */
function craftSword(yard: Farmyard) {
    const { world } = yard.farm;
    addOrSetTrait(requireAuthority(world), world, SwordCraftedTrait, {
        crafts: 1,
    });
}

/** Each row of the open How to play card: its words, its key caps and its
 *  pad glyphs. */
function readCardRows(view: ReturnType<typeof openMenu>) {
    const card = view.getByRole("region", { name: "How to play" });
    return [...card.querySelectorAll("[role=listitem]")].map((row) => ({
        text: row.textContent,
        caps: [...row.querySelectorAll("kbd")].map((cap) => cap.textContent),
        glyphs: [...row.querySelectorAll("[data-gamepad-glyph]")].map((glyph) =>
            glyph.getAttribute("aria-label"),
        ),
    }));
}

/** The row of `rows` whose words start with `label`. */
const findRow = (rows: ReturnType<typeof readCardRows>, label: string) =>
    rows.find((row) => row.text?.startsWith(label));

/** A click, then a step for the command it sent. */
function press(yard: Farmyard, button: HTMLElement) {
    act(() => void fireEvent.click(button));
    stepSeconds(yard.farm, 0.05);
}

it(
    "starts a new farm from the menu's Game card only on the confirm's second press",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, {}, 40);
        const view = openMenu(yard);
        //  No Settings row holds it: the menu's own Game row does.
        expect(view.queryByRole("button", { name: "New farm" })).toBeNull();
        press(yard, view.getByRole("button", { name: "Game" }));
        press(yard, view.getByRole("button", { name: "New farm" }));
        expect(view.getByRole("region", { name: "Start a new farm?" }));
        expect(readCoins(yard)).toBe(40);
        press(yard, view.getByRole("button", { name: "Keep this farm" }));
        expect(view.queryByRole("region")).toBeNull();
        expect(readCoins(yard)).toBe(40);

        press(yard, view.getByRole("button", { name: "Game" }));
        press(yard, view.getByRole("button", { name: "New farm" }));
        press(yard, view.getByRole("button", { name: "Start over" }));

        expect(readCoins(yard)).toBe(0);
        expect(view.queryByRole("region")).toBeNull();
    },
);

it(
    "says on the Game card what a new farm takes back, and the farm's day",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const { world } = yard.farm;
        setTrait(requireAuthority(world), world, FarmCalendarTrait, {
            day: 11,
        });
        const view = openMenu(yard);
        press(yard, view.getByRole("button", { name: "Game" }));

        const card = view.getByRole("region", { name: "Game" });
        expect(card.textContent).toContain("Day 12 of this farm");
        expect(card.textContent).toContain(
            "You lose this farm's land, buildings, tools, coins and bag.",
        );
        //  The dialog's first focus goes to its first button, so a stray
        //  press closes the card.
        expect(
            [...card.querySelectorAll("button")].map(
                (button) => button.textContent,
            ),
        ).toEqual(["Back", "New farm"]);
    },
);

it(
    "lists the farm's keys on the How to play card",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, { [FarmItem.Wheat]: 1 });
        const view = openMenu(yard);
        //  The engine's own Controls row opens the key settings.
        expect(view.queryByRole("button", { name: "Controls" })).toBeNull();

        press(yard, view.getByRole("button", { name: "How to play" }));

        const card = view.getByRole("region", { name: "How to play" });
        const caps = [...card.querySelectorAll("kbd")].map(
            (cap) => cap.textContent,
        );
        expect(caps).toEqual(
            expect.arrayContaining(["W", "A", "S", "D", "Space", "Q", "E"]),
        );
        expect(caps).toEqual(expect.arrayContaining(["1", "2", "3", "Esc"]));
        const rowCaps = (label: string) =>
            [
                ...(within(card)
                    .getByText(label)
                    .closest('[role="listitem"]')
                    ?.querySelectorAll("kbd") ?? []),
            ].map((cap) => cap.textContent);
        //  A crop sign and the board are never at hand together, so both
        //  pick on the same three keys.
        expect({
            crop: rowCaps("Choose a plot's crop at its stake"),
            board: rowCaps("Fill a request at the board"),
        }).toEqual({ crop: ["1", "2", "3"], board: ["1", "2", "3"] });
        //  A press plate reads Click on a computer, and Space works too.
        expect(rowCaps("Dig, plant, water, harvest, build")).toEqual([
            "Click",
            "Space",
        ]);
        //  The bag's, the book's and the map's keys are their actions'.
        expect({
            bag: rowCaps("Bag"),
            book: rowCaps("Book"),
            map: rowCaps("Map"),
        }).toEqual({ bag: ["Tab", "B"], book: ["J"], map: ["M"] });
        expect([
            ...farm.actions.toggleBag.keys,
            ...farm.actions.toggleBook.keys,
            ...farm.actions.toggleMap.keys,
        ]).toEqual(["Tab", "KeyB", "KeyJ", "KeyM"]);
    },
);

/** A touch screen's main pointer, which jsdom has no media query for. */
const stubTouch = () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query === "(pointer: coarse)",
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
};

/** The Bag, Book and Map rows on an empty bag, a carrying one and the
 *  glade, which wakes to a clean screen. */
const readTileRows = async (
    scene: Parameters<typeof openFarm>[0],
    { pad = false } = {},
) => {
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    if (pad) {
        onTestFinished(trackMovementKeys(window, world));
        await takeUpPad();
    }
    const view = openMenu(yard);
    press(yard, view.getByRole("button", { name: "How to play" }));
    const readLabels = () =>
        ["Bag", "Book", "Map"].filter((label) =>
            findRow(readCardRows(view), label),
        );
    const empty = readLabels();
    give(yard, { [FarmItem.Wheat]: 1 });
    stepSeconds(yard.farm, 0.05);
    await act(async () => undefined);
    const carrying = readLabels();
    //  The card reads the map alone, so no step runs the glade's roads on
    //  the farm's world.
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    await act(async () => undefined);
    return { empty, carrying, glade: readLabels() };
};

it(
    "leaves the bag, the book and the map off the touch card wherever the HUD holds their tiles back",
    { timeout },
    async ({ scene }) => {
        stubTouch();
        expect(await readTileRows(scene)).toEqual({
            empty: ["Book", "Map"],
            carrying: ["Bag", "Book", "Map"],
            glade: ["Bag"],
        });
    },
);

it(
    "keeps the bag's, the book's and the map's buttons on the card in the glade while a pad is in hand on a touch screen",
    { timeout },
    async ({ scene }) => {
        stubTouch();
        //  Each has a pad button, so a pad needs no tile, as a key does.
        expect(await readTileRows(scene, { pad: true })).toEqual({
            empty: ["Book", "Map"],
            carrying: ["Bag", "Book", "Map"],
            glade: ["Bag", "Book", "Map"],
        });
    },
);

//  J and M open the book and the map without their tiles, and Tab and B
//  open no empty bag.
it(
    "keeps the book's and the map's keys on the card in the glade, and the bag's while it holds anything",
    { timeout },
    async ({ scene }) => {
        expect(await readTileRows(scene)).toEqual({
            empty: ["Book", "Map"],
            carrying: ["Bag", "Book", "Map"],
            glade: ["Bag", "Book", "Map"],
        });
    },
);

it(
    "lists the sword's attack, its stance key and the dodge on the How to play card once the bench has made the sword",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = openMenu(yard);
        press(yard, view.getByRole("button", { name: "How to play" }));
        const before = readCardRows(view);

        craftSword(yard);
        stepSeconds(yard.farm, 0.05);
        await act(async () => undefined);
        const rows = readCardRows(view);

        expect(findRow(before, "Attack")).toBeUndefined();
        expect(findRow(before, "Dodge")).toBeUndefined();
        expect(findRow(rows, "Attack")?.caps).toEqual(["Click"]);
        expect(findRow(rows, "Ready or put away the sword")?.caps).toEqual(
            swordStances.inputs.stance.keys.map((code) =>
                code.replace(/^Key/, ""),
            ),
        );
        expect(findRow(rows, "Dodge")?.text).toBe(
            "DodgeStep away before it swings",
        );
    },
);

it(
    "lists the multi slash and the spin on their keys and pad buttons on the How to play card, and the dash as the dodge",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        onTestFinished(holdSkillsOnFarm());
        craftSword(yard);
        onTestFinished(trackMovementKeys(window, yard.farm.world));
        const view = openMenu(yard);
        press(yard, view.getByRole("button", { name: "How to play" }));
        const rows = readCardRows(view);
        await takeUpPad();
        press(yard, view.getByRole("button", { name: "Back" }));
        press(yard, view.getByRole("button", { name: "How to play" }));
        const padRows = readCardRows(view);

        expect({
            slash: findRow(rows, "Multi slash")?.caps,
            spin: findRow(rows, "Spin")?.caps,
            cut: findRow(rows, "Dash cut"),
            dash: findRow(rows, "Dash")?.caps,
        }).toEqual({
            slash: ["F"],
            spin: ["R"],
            cut: undefined,
            dash: ["Shift"],
        });
        expect({
            slash: findRow(padRows, "Multi slash")?.glyphs,
            spin: findRow(padRows, "Spin")?.glyphs,
            dash: findRow(padRows, "Dash")?.glyphs,
        }).toEqual({
            slash: ["Right bumper"],
            spin: ["Right trigger"],
            dash: ["B button"],
        });
    },
);

it(
    "lists the horse's call on the How to play card once the player owns the horse",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = openMenu(yard);
        press(yard, view.getByRole("button", { name: "How to play" }));
        const before = view.getByRole("region", {
            name: "How to play",
        }).textContent;

        owned.add("horse");
        view.rerender(
            <WorldProvider world={yard.farm.world}>
                <InventoryStore>
                    <FarmMenu />
                </InventoryStore>
            </WorldProvider>,
        );
        const card = view.getByRole("region", { name: "How to play" });
        const caps = [...card.querySelectorAll("kbd")].map(
            (cap) => cap.textContent,
        );

        expect(before).not.toContain("Call the horse");
        expect(card.textContent).toContain("Call the horse");
        expect(caps).toContain("H");
    },
);

it(
    "draws the gestures and no key caps on the How to play card under a finger",
    { timeout },
    async ({ scene }) => {
        stubTouch();
        const yard = await openFarm(scene);
        craftSword(yard);
        give(yard, { [FarmItem.Wheat]: 1 });
        const view = openMenu(yard);

        press(yard, view.getByRole("button", { name: "How to play" }));

        const card = view.getByRole("region", { name: "How to play" });
        expect(card.querySelectorAll("kbd")).toHaveLength(0);
        //  A finger swings on the Attack button whatever the stance.
        expect(card.textContent).not.toContain("Ready or put away the sword");
        for (const gesture of [
            "Tap the ground or drag the stick",
            "Tap the prompt",
            "Twist two fingers",
            "Pinch",
            "Tap a crop",
            "Tap Fill",
            "Tap the corner button",
            "Tap Attack",
            "Step away before it swings",
            "Tap the bag",
            "Tap the book",
            "Tap the map",
        ])
            expect(card.textContent).toContain(gesture);
    },
);

/** The glyphs a card row's line draws: the d-pad that steps onto a card,
 *  the button that chooses and the one that leaves, as each pad lays them
 *  out. */
const cardRowGlyphs = {
    xbox: ["D-pad left", "D-pad up", "D-pad right", "A button", "B button"],
    nintendo: ["D-pad left", "D-pad up", "D-pad right", "B button", "A button"],
};

//  A pad has a stick, its buttons and Start, so the card lists what they
//  do, each with its glyph, and leaves out what only a key or a finger
//  does.
it(
    "lists the pad's controls on the How to play card while a pad is in hand",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        onTestFinished(holdSkillsOnFarm());
        craftSword(yard);
        onTestFinished(trackMovementKeys(window, yard.farm.world));
        const view = openMenu(yard);
        await takeUpPad();

        press(yard, view.getByRole("button", { name: "How to play" }));

        const card = view.getByRole("region", { name: "How to play" });
        const rows = [...card.querySelectorAll("[role=listitem]")].map(
            (row) => ({
                text: row.textContent,
                glyphs: [...row.querySelectorAll("[data-gamepad-glyph]")].map(
                    (glyph) => glyph.getAttribute("aria-label"),
                ),
            }),
        );
        expect(rows).toEqual([
            { text: expect.stringMatching(/^Move/), glyphs: ["Left stick"] },
            { text: "WalkPush the stick part way", glyphs: [] },
            {
                text: expect.stringMatching(
                    /^Dig, plant, water, harvest, build/,
                ),
                glyphs: ["A button"],
            },
            {
                text: expect.stringContaining(
                    "Choose a plot's crop at its stake",
                ),
                glyphs: cardRowGlyphs.xbox,
            },
            {
                text: expect.stringContaining("Fill a request at the board"),
                glyphs: cardRowGlyphs.xbox,
            },
            {
                text: expect.stringContaining(
                    "Choose at a counter, the forge, a bench or a signpost",
                ),
                glyphs: cardRowGlyphs.xbox,
            },
            { text: expect.stringMatching(/^Attack/), glyphs: ["X button"] },
            { text: "DodgeStep away before it swings", glyphs: [] },
            { text: expect.stringMatching(/^Dash/), glyphs: ["B button"] },
            {
                text: expect.stringMatching(/^Multi slash/),
                glyphs: ["Right bumper"],
            },
            {
                text: expect.stringMatching(/^Spin/),
                glyphs: ["Right trigger"],
            },
            { text: expect.stringMatching(/^Book/), glyphs: ["Left trigger"] },
            { text: expect.stringMatching(/^Map/), glyphs: ["View button"] },
            {
                text: expect.stringMatching(/^This menu/),
                glyphs: ["Menu button"],
            },
        ]);
    },
);

//  A Nintendo pad chooses on its right-hand button, which it labels A, and
//  leaves on the lower one, labelled B, so the card rows name them so.
it(
    "draws the card rows' buttons in a Nintendo pad's glyphs",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        onTestFinished(trackMovementKeys(window, yard.farm.world));
        const view = openMenu(yard);
        await takeUpPad(padIds.nintendo);

        press(yard, view.getByRole("button", { name: "How to play" }));

        const card = view.getByRole("region", { name: "How to play" });
        const row = [...card.querySelectorAll("[role=listitem]")].find((item) =>
            item.textContent?.startsWith("Fill a request"),
        );
        const glyphs = [
            ...(row?.querySelectorAll("[data-gamepad-glyph]") ?? []),
        ];
        expect(glyphs.map((glyph) => glyph.getAttribute("aria-label"))).toEqual(
            cardRowGlyphs.nintendo,
        );
        //  A phone's narrow card wraps the line between its steps, never
        //  between a glyph and what it does.
        const steps = glyphs.map((glyph) =>
            glyph.closest(".whitespace-nowrap"),
        );
        expect({
            words: steps.map(
                (step) => step?.textContent?.match(/to [a-z ]+$/)?.[0],
            ),
            stepCount: new Set(steps).size,
            isWrapping:
                steps[0]?.parentElement?.classList.contains("flex-wrap"),
        }).toEqual({
            words: [
                "to a card",
                "to a card",
                "to a card",
                "to choose",
                "to leave",
            ],
            stepCount: 3,
            isWrapping: true,
        });
    },
);

it(
    "starts a replay of the lessons from the How to play card, whose button then reads to stop it",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = openMenu(yard);
        const readReplay = () => yard.farm.world.get(MomentsTrait)?.replay;
        expect(
            view.queryByRole("button", { name: "Replay lessons" }),
        ).toBeNull();

        press(yard, view.getByRole("button", { name: "How to play" }));
        press(yard, view.getByRole("button", { name: "Replay lessons" }));
        await act(async () => undefined);
        expect(readReplay()).toEqual([]);

        press(
            yard,
            view.getByRole("button", { name: "Stop replaying lessons" }),
        );
        await act(async () => undefined);
        expect(readReplay()).toBeNull();
        expect(view.getByRole("button", { name: "Replay lessons" }));
    },
);

/** Gives `yard`'s page a teleporter, as the app gives a published page,
 *  that refuses each move and keeps what it was asked. */
it("opens the door's picker from the menu, and goes to town on its press", () => {
    //  A page a room seats, where the room takes the player on.
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    setWorldRole(world, WorldRole.Page);
    const view = render(
        <WorldProvider world={world}>
            <FarmMenu />
            <TownDoorPicker />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    const visit = () =>
        act(
            () =>
                void fireEvent.click(
                    view.getByRole("button", { name: "Visit the town" }),
                ),
        );
    const pressButton = (name: string) =>
        act(() => void fireEvent.click(view.getByRole("button", { name })));

    visit();
    pressButton("Close");
    expect(sendCommand).not.toHaveBeenCalledWith(
        world,
        farm.commands.goToTown,
        {},
    );

    visit();
    //  A world with no farmer holds nothing to pack.
    pressButton("Go with nothing");
    expect(sendCommand).toHaveBeenCalledWith(world, farm.commands.goToTown, {});
});

it(
    "lets the farm run while the player packs, and holds it from Go on",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        give(yard, {}, 40);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <TownDoorPicker />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        act(openTownDoor);
        expect(view.queryByRole("status", { name: "paused" })).toBeNull();

        act(() => {
            fireEvent.click(view.getByRole("button", { name: "Go to town" }));
        });
        expect(view.getByRole("status", { name: "paused" })).toBeTruthy();
    },
);

it(
    "holds the picker with a line to act on while a send has no answer, and stops checking once it never left",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const writeDoor = (isUnsent: boolean) =>
            addOrSetTrait(
                requireAuthority(yard.farm.world),
                yard.player,
                TownDoorTrait,
                {
                    id: "door-lost",
                    asks: doorAsks,
                    unanswered: isUnsent ? 0 : 1,
                    isSettling: true,
                    isUnsent,
                },
            );
        //  jsdom runs its animation frames on Node's setInterval, so a
        //  frame asked for under the fake clock runs only on it: the fake
        //  timers run out before the real ones come back, or every later
        //  frame of the worker waits forever.
        const endFakeTimers = () => {
            if (!vi.isFakeTimers()) return;
            act(() => void vi.runAllTimers());
            vi.useRealTimers();
        };
        /** The picker over the door, and the checks it sent in 3 checks'
         *  time. */
        const openPicker = (isUnsent: boolean) => {
            writeDoor(isUnsent);
            vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
            onTestFinished(endFakeTimers);
            sendCommand.mockClear();
            const view = render(
                <WorldProvider world={yard.farm.world}>
                    <TownDoorPicker />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            act(openTownDoor);
            act(() => void vi.advanceTimersByTime(3 * doorCheckSeconds * 1000));
            const checks = sendCommand.mock.calls.filter(
                ([, command]) => command === townDoor.commands.checkDoor,
            ).length;
            return { view, checks };
        };

        //  The settle went out and the platform has not answered.
        const asking = openPicker(false);
        expect(asking.view.getByText(noAnswerLine)).toBeInTheDocument();
        expect(asking.checks).toBe(3);
        asking.view.unmount();
        endFakeTimers();

        const lost = openPicker(true);
        expect(lost.view.getByText(comingBackLine)).toBeInTheDocument();
        expect(lost.checks).toBe(0);
        expect(lost.view.queryByRole("button", { name: "Close" })).toBeNull();
        expect(
            lost.view.getByRole("button", { name: "Coming back…" }),
        ).toBeDisabled();
        expect(lost.view.getByRole("status", { name: "paused" })).toBeTruthy();
    },
);

it(
    "leaves Visit the town out of a page with nothing to take the player there",
    { timeout },
    async ({ scene }) => {
        //  A test's page has no app to take the player.
        const view = openMenu(await openFarm(scene));
        expect(
            view.queryByRole("button", { name: "Visit the town" }),
        ).toBeNull();
    },
);
