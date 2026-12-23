// @vitest-environment jsdom
import { act, fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { isInputTaken, takeInput, type PanelProps } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { FarmItem } from "../../src/farm/items";
import {
    TradeOutcome,
    type TradeOffers,
    type TradeStock,
} from "../../src/town/trade";
import { TradeWindow } from "../../src/town/TradeWindow";

//  The HUD layer and dnd-kit live in a Game; here the sheet draws in
//  place, and its drags and drops are plain boxes.
//  `takeInput` is spied, so a test reads what the plate keeps.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        takeInput: vi.fn(engine.takeInput),
        Panel: ({ children }: Pick<PanelProps, "children">) => (
            <div>{children}</div>
        ),
        Draggable: ({ children }: { children: React.ReactNode }) => (
            <div>{children}</div>
        ),
        DropTarget: ({ children }: { children: React.ReactNode }) => (
            <div>{children}</div>
        ),
    };
});

const bag: TradeStock = {
    goods: [
        { item: FarmItem.Wheat, count: 40 },
        { item: FarmItem.Egg, count: 6 },
    ],
    coins: 2,
};

/** The window over `yours` against an empty offer, its calls spied. */
function openWindow(
    yours: TradeStock,
    isYourReady = false,
    outcome?: TradeOutcome,
    coins = bag.coins,
) {
    const trade: TradeOffers = {
        yours,
        theirs: { goods: [], coins: 0 },
        isYourReady,
        isTheirReady: false,
    };
    const onOfferChange = vi.fn();
    const onReadyChange = vi.fn();
    const onClose = vi.fn();
    const view = render(
        <TradeWindow
            partnerName="Maple"
            trade={trade}
            bag={{ ...bag, coins }}
            onOfferChange={onOfferChange}
            onReadyChange={onReadyChange}
            onCancel={() => undefined}
            outcome={outcome}
            onClose={onClose}
        />,
    );
    onTestFinished(view.unmount);
    return { view, onOfferChange, onReadyChange, onClose };
}

describe("TradeWindow", () => {
    it("offers a bag good's whole stack at a tap, and takes it back", () => {
        const { view, onOfferChange } = openWindow({ goods: [], coins: 0 });
        const inBag = within(view.getByRole("group", { name: "Bag" }));
        fireEvent.click(inBag.getByRole("button", { name: "Wheat, 40" }));
        expect(onOfferChange).toHaveBeenLastCalledWith({
            goods: [{ item: FarmItem.Wheat, count: 40 }],
            coins: 0,
        });

        view.unmount();
        const offered = openWindow({
            goods: [{ item: FarmItem.Egg, count: 2 }],
            coins: 0,
        });
        const yours = within(
            offered.view.getByRole("group", { name: "Your offer" }),
        );
        fireEvent.click(yours.getByRole("button", { name: "Egg, 2" }));
        expect(offered.onOfferChange).toHaveBeenLastCalledWith({
            goods: [],
            coins: 0,
        });
    });

    it("steps an offered good by one, up to what the bag holds", () => {
        const { view, onOfferChange } = openWindow({
            goods: [{ item: FarmItem.Egg, count: 6 }],
            coins: 0,
        });
        const yours = within(view.getByRole("group", { name: "Your offer" }));
        expect(
            yours.getByRole("button", { name: "One Egg more" }),
        ).toBeDisabled();
        fireEvent.click(yours.getByRole("button", { name: "One Egg fewer" }));
        expect(onOfferChange).toHaveBeenLastCalledWith({
            goods: [{ item: FarmItem.Egg, count: 5 }],
            coins: 0,
        });
    });

    it("shows the chips the bag can pay for, and dims those past what is left", () => {
        const all = "Add all coins";
        const table: [
            held: number,
            offered: number,
            on: string[],
            off: string[],
        ][] = [
            [0, 0, [], []],
            [1, 0, ["Add 1 coin", all], []],
            [4, 0, ["Add 1 coin", all], []],
            [4, 4, [], ["Add 1 coin", all]],
            [5, 0, ["Add 5 coins", all], []],
            [30, 0, ["Add 5 coins", "Add 20 coins", all], []],
            [60, 0, ["Add 5 coins", "Add 20 coins", "Add 50 coins", all], []],
            [60, 50, ["Add 5 coins", all], ["Add 20 coins", "Add 50 coins"]],
            [
                1000,
                0,
                [
                    "Add 5 coins",
                    "Add 20 coins",
                    "Add 50 coins",
                    "Add 1000 coins",
                    all,
                ],
                [],
            ],
        ];
        for (const [held, offered, on, off] of table) {
            const { view } = openWindow(
                { goods: [], coins: offered },
                false,
                undefined,
                held,
            );
            const chips = view.queryAllByRole("button", {
                name: /^Add /,
            });
            const readNames = (isOff: boolean) =>
                chips
                    .filter((chip) => chip.hasAttribute("disabled") === isOff)
                    .map((chip) => chip.getAttribute("aria-label"));
            const row = `${offered} offered of ${held}`;
            expect(readNames(false), row).toEqual(on);
            expect(readNames(true), row).toEqual(off);
            view.unmount();
        }
    });

    it("adds a chip's coins, every coin left at All, and clears them", () => {
        const { view, onOfferChange } = openWindow(
            { goods: [], coins: 20 },
            false,
            undefined,
            67,
        );
        for (const [name, coins] of [
            ["Add 5 coins", 25],
            ["Add all coins", 67],
            ["Clear coins", 0],
        ] as const) {
            fireEvent.click(view.getByRole("button", { name }));
            expect(onOfferChange, name).toHaveBeenLastCalledWith({
                goods: [],
                coins,
            });
        }
    });

    it("offers a typed amount at Enter, whole and capped at the coins owned", () => {
        const { view, onOfferChange } = openWindow(
            { goods: [], coins: 20 },
            false,
            undefined,
            150,
        );
        const field = view.getByRole("textbox", { name: "Coins to offer" });
        expect(field).toHaveValue("20");
        for (const [typed, coins] of [
            ["123", 123],
            ["999", 150],
            ["12.5", 12],
        ] as const) {
            fireEvent.change(field, { target: { value: typed } });
            fireEvent.keyDown(field, { key: "Enter" });
            expect(onOfferChange, typed).toHaveBeenLastCalledWith({
                goods: [],
                coins,
            });
        }
    });

    it("keeps the offer when the typed text is no number", () => {
        const { view, onOfferChange } = openWindow(
            { goods: [], coins: 20 },
            false,
            undefined,
            150,
        );
        const field = view.getByRole("textbox", { name: "Coins to offer" });
        fireEvent.change(field, { target: { value: "lots" } });
        fireEvent.blur(field);
        expect(onOfferChange).not.toHaveBeenCalled();
        expect(field).toHaveValue("20");
    });

    it("marks the player ready at the main button, and takes it back", () => {
        const notReady = openWindow({ goods: [], coins: 0 });
        fireEvent.click(notReady.view.getByRole("button", { name: "Ready" }));
        expect(notReady.onReadyChange).toHaveBeenLastCalledWith(true);
        notReady.view.unmount();

        const ready = openWindow({ goods: [], coins: 0 }, true);
        fireEvent.click(
            ready.view.getByRole("button", { name: "Change offer" }),
        );
        expect(ready.onReadyChange).toHaveBeenLastCalledWith(false);
    });

    it("locks a ready player's offer: no tap, no key, no chip", () => {
        const { view, onOfferChange } = openWindow(
            { goods: [{ item: FarmItem.Egg, count: 2 }], coins: 1 },
            true,
        );
        const inBag = within(view.getByRole("group", { name: "Bag" }));
        expect(inBag.queryByRole("button", { name: "Wheat, 40" })).toBeNull();
        const yours = within(view.getByRole("group", { name: "Your offer" }));
        expect(yours.queryByRole("button", { name: "Egg, 2" })).toBeNull();
        for (const name of [
            "One Egg fewer",
            "One Egg more",
            "Add 1 coin",
            "Add all coins",
            "Clear coins",
        ]) {
            const key = yours.getByRole("button", { name });
            expect(key).toBeDisabled();
            fireEvent.click(key);
        }
        expect(
            yours.getByRole("textbox", { name: "Coins to offer" }),
        ).toBeDisabled();
        expect(onOfferChange).not.toHaveBeenCalled();
    });

    it("shows a done trade with its coins apart, and keeps it open", () => {
        vi.useFakeTimers();
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const { view, onClose } = openWindow(
            { goods: [{ item: FarmItem.Egg, count: 2 }], coins: 5 },
            true,
            TradeOutcome.Done,
        );
        const gave = within(view.getByRole("group", { name: "You gave" }));
        expect(gave.getByRole("img", { name: "Egg, 2" })).toBeInTheDocument();
        expect(gave.getByRole("img", { name: "5 coins" })).toBeInTheDocument();
        expect(gave.getByRole("list", { name: "Goods" })).not.toContainElement(
            gave.getByRole("img", { name: "5 coins" }),
        );
        //  A gift brings nothing in, and still says the trade went through.
        expect(view.queryByRole("group", { name: "You got" })).toBeNull();
        expect(
            view.getByRole("group", { name: "Trade done" }),
        ).toBeInTheDocument();
        expect(view.queryByRole("button", { name: "Cancel" })).toBeNull();
        act(() => {
            vi.advanceTimersByTime(60_000);
        });
        expect(onClose).not.toHaveBeenCalled();
    });

    it("closes a done trade at Done alone, not at a stray tap", () => {
        vi.useFakeTimers();
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const { view, onClose } = openWindow(
            { goods: [{ item: FarmItem.Egg, count: 2 }], coins: 0 },
            true,
            TradeOutcome.Done,
        );
        const done = view.getByRole("button", { name: "Done" });
        //  Done is inert until it has grown in, so an early Tab, South
        //  or click presses nothing; then it takes the focus.
        expect(done.closest("[inert]")).not.toBeNull();
        expect(done).not.toHaveFocus();
        act(() => {
            vi.advanceTimersByTime(1_100);
        });
        expect(done.closest("[inert]")).toBeNull();
        expect(done).toHaveFocus();
        fireEvent.click(window);
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(done);
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("holds the input while a done trade stands, walking kept, and lets go at its close", () => {
        vi.mocked(takeInput).mockClear();
        const { view, onClose } = openWindow(
            { goods: [{ item: FarmItem.Egg, count: 2 }], coins: 0 },
            true,
            TradeOutcome.Done,
        );
        expect(isInputTaken()).toBe(true);
        const done = view.getByRole("button", { name: "Done" });
        //  The walk keys and stick still reach the town, and the gamepad's
        //  focus stays on Done.
        expect(takeInput).toHaveBeenCalledExactlyOnceWith({
            keepInputs: [characters.inputs.move],
            root: done.parentElement,
        });
        //  A held Enter from Ready repeats into nothing; a fresh one goes on.
        expect(
            fireEvent.keyDown(done, {
                key: "Enter",
                code: "Enter",
                repeat: true,
            }),
        ).toBe(false);
        expect(fireEvent.keyDown(done, { key: "Enter", code: "Enter" })).toBe(
            true,
        );
        //  Back closes nothing: Done alone does.
        fireEvent.keyDown(window, { key: "Backspace", code: "Backspace" });
        expect(onClose).not.toHaveBeenCalled();
        view.unmount();
        expect(isInputTaken()).toBe(false);
    });

    it("keeps a cancelled trade's notice standing through a tap", () => {
        vi.useFakeTimers();
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const { onClose } = openWindow(
            { goods: [], coins: 0 },
            false,
            TradeOutcome.Cancelled,
        );
        fireEvent.click(window);
        expect(onClose).not.toHaveBeenCalled();
        act(() => {
            vi.advanceTimersByTime(2_000);
        });
        expect(onClose).toHaveBeenCalledOnce();
    });
});
