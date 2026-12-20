// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, onTestFinished, vi } from "vitest";
import {
    GamepadButton,
    Slot,
    trackMovementKeys,
    WorldProvider,
    type PanelProps,
} from "@spawnite/engine";
import { FarmItem } from "../../src/farm/items";
import { topLeftOrder, topRightOrder } from "../../src/farm/prompt";
import { foundryOrder, readShipCoins } from "../../src/farm/quay";
import { ShipCard, ShipOrderPanel } from "../../src/farm/ShipCard";
import { it as farmIt, openFarm } from "./farmyard";
import { drawEveryControl, padButton, pressPad, takeUpPad } from "./pad";

//  A panel lives in the HUD layer, in the canvas; here it draws in place
//  and names its slot and its order.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: (props: PanelProps) => (
        <section data-slot={props.slot} data-order={props.order}>
            {props.children}
        </section>
    ),
}));

it("lays the foundry's order out as a tile per crate under its title and sail hour, and what a full ship pays", () => {
    const view = render(
        <ShipCard
            ship={{
                order: foundryOrder.name,
                loaded: { [FarmItem.CopperOre]: 8, [FarmItem.Coal]: 1 },
                sailsAtHours: 21,
            }}
        />,
    );
    onTestFinished(view.unmount);
    expect(screen.getByText("Foundry")).not.toBeNull();
    expect(screen.getByText("Sails 21:00")).not.toBeNull();
    expect(screen.getByText("8/8")).not.toBeNull();
    expect(screen.getByText("1/4")).not.toBeNull();
    expect(screen.getAllByRole("meter")).toHaveLength(4);
    //  The pay is one number, what a full ship pays, with no count of what
    //  loading has paid so far.
    expect(
        screen.getByText(String(readShipCoins(foundryOrder))),
    ).not.toBeNull();
    expect(view.container.textContent).not.toMatch(/paid|Full ship/);
    expect(view.container.textContent).not.toContain(
        `/${readShipCoins(foundryOrder)}`,
    );
});

it("stands the ship's order in the goal plate's column, under the goal, and under the coins with it on an upright phone at large text", async () => {
    //  An upright phone: jsdom answers no media query of its own.
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("max-width: 639px"),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const root = document.documentElement;
    onTestFinished(() => void root.style.removeProperty("font-size"));
    const ship = {
        order: foundryOrder.name,
        loaded: {},
        sailsAtHours: 21,
    };
    const readPlace = () => {
        const panel = screen
            .getByText("Foundry")
            .closest<HTMLElement>("[data-slot]");
        return { slot: panel?.dataset.slot, order: panel?.dataset.order };
    };

    const view = render(<ShipOrderPanel ship={ship} />);
    onTestFinished(view.unmount);
    expect(readPlace()).toEqual({
        slot: Slot.TopLeft,
        order: String(topLeftOrder.ship),
    });

    root.style.fontSize = "32px";
    view.rerender(<ShipOrderPanel ship={{ ...ship }} />);
    await act(async () => undefined);
    expect(readPlace()).toEqual({
        slot: Slot.TopRight,
        order: String(topRightOrder.ship),
    });
});

it("draws each good on one line with no bar at large text, so the order stays short beside the controls", async () => {
    const root = document.documentElement;
    onTestFinished(() => void root.style.removeProperty("font-size"));
    root.style.fontSize = "32px";
    const view = render(
        <ShipCard
            ship={{
                order: foundryOrder.name,
                loaded: { [FarmItem.CopperOre]: 8 },
                sailsAtHours: 21,
            }}
        />,
    );
    onTestFinished(view.unmount);
    await act(async () => undefined);
    expect(screen.queryAllByRole("meter")).toHaveLength(0);
    //  The good's name and its count share one line.
    const count = screen.getByText("8/8");
    expect(count.parentElement?.textContent).toMatch(/^Copper ore\s*8\/8$/);
    expect(screen.getByText("Sails 21:00")).not.toBeNull();
});

/** Draws an upright phone at large text, where the ship's order takes the
 *  whole row under the coins. */
function standUprightAtLargeText() {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("max-width: 639px"),
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));
    onTestFinished(() => void vi.unstubAllGlobals());
    const root = document.documentElement;
    onTestFinished(() => void root.style.removeProperty("font-size"));
    root.style.fontSize = "32px";
}

const loadedFoundry = {
    order: foundryOrder.name,
    loaded: { [FarmItem.CopperOre]: 8 },
    sailsAtHours: 21,
};

/** Renders the ship's order as an upright phone at large text draws it,
 *  where the card takes the whole row under the coins. */
async function renderWholeRow() {
    standUprightAtLargeText();
    const view = render(<ShipOrderPanel ship={loadedFoundry} />);
    onTestFinished(view.unmount);
    await act(async () => undefined);
}

it("folds the ship's order to one line where it takes the whole row, and opens the goods beside the line and folds them again at a press", async () => {
    await renderWholeRow();
    const show = screen.getByRole("button", { name: "Show the ship's order" });
    //  Folded: the order, what is loaded of all it asks, and its hour.
    const asked = Object.values(foundryOrder.items).reduce(
        (sum, count) => sum + count,
        0,
    );
    expect(show.textContent).toBe(`Foundry8/${asked}21:00`);
    expect(screen.queryByText("Copper ore")).toBeNull();

    fireEvent.click(show);
    const hide = screen.getByRole("button", { name: "Hide the ship's order" });
    //  The goods read as the card's own content, not as the button's name.
    const good = screen.getByText("Copper ore");
    expect(hide.contains(good)).toBe(false);

    fireEvent.click(hide);
    expect(screen.queryByText("Copper ore")).toBeNull();
    expect(
        screen.getByRole("button", { name: "Show the ship's order" }),
    ).not.toBeNull();
});

it("lets go of the focus a pointer's press gave the fold, so Space stays the game's load", async () => {
    await renderWholeRow();
    const pressWithPointer = (name: string) => {
        const button = screen.getByRole("button", { name });
        fireEvent.pointerDown(button, { pointerType: "mouse" });
        button.focus();
        fireEvent.click(button);
        return button;
    };
    const opened = pressWithPointer("Show the ship's order");
    expect(screen.getByText("Copper ore")).not.toBeNull();
    expect(document.activeElement).not.toBe(opened);

    const folded = pressWithPointer("Hide the ship's order");
    expect(screen.queryByText("Copper ore")).toBeNull();
    expect(document.activeElement).not.toBe(folded);
});

it("keeps the focus a keyboard gave the fold, so the next key folds it again", async () => {
    await renderWholeRow();
    const button = screen.getByRole("button", {
        name: "Show the ship's order",
    });
    //  A key's press on a focused button is a click with no pointer before it.
    button.focus();
    fireEvent.click(button);
    expect(screen.getByText("Copper ore")).not.toBeNull();
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    expect(screen.queryByText("Copper ore")).toBeNull();
    expect(document.activeElement).toBe(button);
});

//  A desktop at 200% text stood the whole order beside the goal plate,
//  where it reached down over the berth's press plate and the farmer.
it("folds the ship's order to one line beside the goal plate at large text on a wide screen", async () => {
    const root = document.documentElement;
    onTestFinished(() => void root.style.removeProperty("font-size"));
    root.style.fontSize = "32px";
    const view = render(<ShipOrderPanel ship={loadedFoundry} />);
    onTestFinished(view.unmount);
    await act(async () => undefined);
    const panel = screen
        .getByText("Foundry")
        .closest<HTMLElement>("[data-slot]");

    expect({
        slot: panel?.dataset.slot,
        isFolded: screen.queryByText("Copper ore") === null,
    }).toEqual({ slot: Slot.TopLeft, isFolded: true });
    expect(
        screen.getByRole("button", { name: "Show the ship's order" }),
    ).not.toBeNull();
});

it("shows the whole order with no fold beside the goal plate at a browser's default text size", () => {
    const view = render(
        <ShipOrderPanel
            ship={{ order: foundryOrder.name, loaded: {}, sailsAtHours: 21 }}
        />,
    );
    onTestFinished(view.unmount);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Copper ore")).not.toBeNull();
});

//  A pad reaches the folded line as it reaches every card row: the d-pad
//  steps onto it, A opens and folds the order, and B steps out, so A at
//  the berth stays the load.
farmIt(
    "opens and folds the ship's folded order with a pad alone, and steps out on B",
    { timeout: 60_000 },
    async ({ scene }) => {
        const { farm: game } = await openFarm(scene);
        onTestFinished(trackMovementKeys(window, game.world));
        drawEveryControl();
        Element.prototype.scrollIntoView = () => undefined;
        onTestFinished(() => {
            Reflect.deleteProperty(Element.prototype, "scrollIntoView");
        });
        standUprightAtLargeText();
        const view = render(
            <WorldProvider world={game.world}>
                <ShipOrderPanel ship={loadedFoundry} />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        const pad = await takeUpPad();
        const isOpen = () => screen.queryByText("Copper ore") !== null;
        //  The line keeps room for A's badge beside the d-pad's cross, so
        //  the badge the row draws in its corner covers no word at any
        //  text size: the cross snaps to 18 px steps, the badge does not.
        const kept = [
            ...screen
                .getByRole("button", { name: "Show the ship's order" })
                .querySelectorAll("[data-gamepad-glyph]"),
        ].map((glyph) => glyph.getAttribute("data-gamepad-glyph"));

        await pressPad(pad, padButton.DpadUp);
        const stood = document.activeElement?.getAttribute("aria-label");
        await pressPad(pad, padButton.A);
        const opened = isOpen();
        await pressPad(pad, padButton.A);
        const folded = !isOpen();
        await pressPad(pad, padButton.B);
        const isLeft = !view.container.contains(document.activeElement);

        expect({ kept, stood, opened, folded, isLeft }).toEqual({
            kept: [GamepadButton.DpadLeft, GamepadButton.South],
            stood: "Show the ship's order",
            opened: true,
            folded: true,
            isLeft: true,
        });
    },
);
