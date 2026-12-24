// @vitest-environment jsdom
import {
    render,
    screen,
    fireEvent,
    cleanup,
    act,
} from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { MarketTrait } from "../../src/market/market";
import { readShownSpot } from "../../src/market/guidance/shown";
import { marketSpots } from "../../src/market/layout";
import { UpgradeBoard } from "../../src/market/UpgradeBoard";

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

function openBoard(built: number, nearby: boolean) {
    const market = {
        ...MarketTrait.schema,
        built,
        coins: 72,
        treeLevel: 1,
        cashierLevel: 1,
        pressLevel: 1,
        treePaid: 0,
        pressPaid: 0,
        cashierPaid: 0,
    };
    const onHold = vi.fn();
    const board = (atHut: boolean) => (
        <UpgradeBoard market={{ ...market }} nearby={atHut} onHold={onHold} />
    );
    const { rerender } = render(board(nearby));
    const toggle = screen.queryByRole("button", { name: /Upgrades/ });
    expect(toggle).toBeTruthy();
    if (toggle) fireEvent.click(toggle);
    return {
        onHold,
        market,
        refresh: (atHut = true) => rerender(board(atHut)),
    };
}

it("previews benefits without taking money before both final purchases", () => {
    const { market, refresh } = openBoard(7, true);
    expect(screen.queryByText("4 → 5 limes")).toBeTruthy();
    expect(screen.queryByText("3 → 2.7 s/cycle")).toBeTruthy();
    expect(screen.queryByText("1.5 → 1.3 s/bag")).toBeTruthy();
    expect(
        screen.queryByRole("button", { name: /Hold to upgrade/ }),
    ).toBeNull();
    market.built = 8;
    refresh();
    expect(
        screen.queryByText("Buy 1 more thing in the market to unlock"),
    ).toBeTruthy();
    market.built = 9;
    refresh(false);
    expect(
        screen.queryByText(/Stand on the arrow mat at the hut/),
    ).toBeTruthy();
    expect(
        screen.queryByRole("button", { name: /Hold to upgrade/ }),
    ).toBeNull();
});

it("keeps a shared deposit on its quoted level and stops when a friend finishes", async () => {
    vi.useFakeTimers();
    const { market, refresh, onHold } = openBoard(9, true);
    const button = screen.getByRole("button", {
        name: /Hold to upgrade trees/i,
    });
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    expect(onHold.mock.calls).toEqual([["tree", 1, true]]);
    market.treePaid = 72;
    refresh();
    expect(screen.queryByText("78")).toBeTruthy();
    await act(() => vi.advanceTimersByTime(125));
    expect(onHold.mock.calls.at(-1)).toEqual(["tree", 1, true]);
    market.treeLevel = 2;
    market.treePaid = 0;
    refresh();
    expect(onHold.mock.calls.at(-1)).toEqual(["tree", 1, false]);
    const count = onHold.mock.calls.length;
    await act(() => vi.advanceTimersByTime(400));
    expect(onHold).toHaveBeenCalledTimes(count);
});

it("releases on key up, pointer cancellation, leaving and closing", () => {
    const { onHold, refresh } = openBoard(9, true);
    const press = () =>
        screen.getByRole("button", { name: /Hold to upgrade press/i });
    fireEvent.keyDown(press(), { key: " " });
    fireEvent.keyUp(press(), { key: " " });
    fireEvent.pointerDown(press(), { button: 0, pointerId: 1 });
    fireEvent.pointerCancel(press(), { pointerId: 1 });
    fireEvent.keyDown(press(), { key: "Enter" });
    refresh(false);
    refresh(true);
    fireEvent.keyDown(press(), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onHold.mock.calls).toEqual(
        Array.from({ length: 4 }, () => [
            ["press", 1, true],
            ["press", 1, false],
        ]).flat(),
    );
});

it("shows the size of each display for the crew and offers a shared expansion", () => {
    const { market, refresh, onHold } = openBoard(9, true);
    market.capacity = 7;
    refresh();
    expect(screen.queryByText("7 → 8 slots each")).toBeTruthy();
    const button = screen.getByRole("button", {
        name: /Hold to upgrade displays/i,
    });
    fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(button, { pointerId: 1 });
    expect(onHold.mock.calls).toEqual([
        ["display", 1, true],
        ["display", 1, false],
    ]);
});

it("keeps the cheapest remaining offer visible outside the hut after the ninth purchase", () => {
    const { market, refresh } = openBoard(9, false);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Displays +1")).toBeTruthy();
    expect(screen.queryByText("120")).toBeTruthy();
    market.pressPaid = 115;
    refresh(false);
    expect(screen.queryByText("Press 2.7s")).toBeTruthy();
    expect(screen.queryByText("65")).toBeTruthy();
    market.treeLevel =
        market.displayLevel =
        market.pressLevel =
        market.cashierLevel =
            4;
    refresh(false);
    expect(screen.queryByText("Upgraded")).toBeTruthy();
});

it("counts completed upgrades after construction and explains each unit", () => {
    const { market, refresh } = openBoard(8, false);
    expect(screen.queryByText("Market 8/9")).toBeTruthy();
    market.built = 9;
    refresh(false);
    expect(screen.queryByText("Hut upgrades 0/12")).toBeTruthy();
    expect(screen.queryByText("Tree capacity")).toBeTruthy();
    expect(screen.queryByText("3 → 2.7 s/cycle")).toBeTruthy();
    expect(screen.queryByText("1.5 → 1.3 s/bag")).toBeTruthy();
    market.treeLevel = 3;
    market.cashierLevel = 2;
    market.pressPaid = 90;
    refresh();
    expect(screen.queryByText("Hut upgrades 3/12")).toBeTruthy();
});

it.each([100, 650])(
    "stops paying on a drag after %i ms until a fresh press",
    async (delay) => {
        vi.useFakeTimers();
        const { onHold } = openBoard(9, true);
        const price = screen.getByRole("button", {
            name: /Hold to upgrade displays/i,
        });
        vi.spyOn(price, "getBoundingClientRect").mockReturnValue(
            new DOMRect(0, 0, 90, 48),
        );
        const start = { button: 0, pointerId: 1, clientX: 45, clientY: 24 };
        fireEvent.pointerDown(price, start);
        await act(() => vi.advanceTimersByTime(delay));
        expect(onHold.mock.calls.at(-1)).toEqual(["display", 1, true]);
        fireEvent.pointerMove(price, { ...start, clientY: 10 });
        expect(onHold.mock.calls.at(-1)).toEqual(["display", 1, false]);
        const stopped = onHold.mock.calls.length;
        fireEvent.pointerMove(price, start);
        await act(() => vi.advanceTimersByTime(500));
        fireEvent.pointerUp(price, start);
        expect(onHold).toHaveBeenCalledTimes(stopped);
        fireEvent.pointerDown(price, start);
        expect(onHold.mock.calls.at(-1)).toEqual(["display", 1, true]);
    },
);

it.each(["trees", "press", "displays", "cashier"])(
    "allows a steady hold on %s until the pointer slips outside",
    async (name) => {
        vi.useFakeTimers();
        const { onHold } = openBoard(9, true);
        const price = screen.getByRole("button", {
            name: new RegExp("Hold to upgrade " + name, "i"),
        });
        vi.spyOn(price, "getBoundingClientRect").mockReturnValue(
            new DOMRect(0, 0, 90, 48),
        );
        const start = { button: 0, pointerId: 1, clientX: 5, clientY: 24 };
        fireEvent.pointerDown(price, start);
        fireEvent.pointerMove(price, { ...start, clientX: 6 });
        await act(() => vi.advanceTimersByTime(600));
        expect(onHold.mock.calls.length).toBeGreaterThan(1);
        expect(onHold.mock.calls.at(-1)?.[2]).toBe(true);
        fireEvent.pointerMove(price, { ...start, clientX: -1 });
        expect(onHold.mock.calls.at(-1)?.[2]).toBe(false);
    },
);

it("announces the remaining price after a friend's deposit", () => {
    const { market, refresh } = openBoard(9, true);
    const price = screen.getByRole("button", { name: "Hold to upgrade Trees" });
    expect(price.getAttribute("aria-description")).toBe("150 coins remaining");
    market.treePaid = 72;
    refresh();
    expect(price.getAttribute("aria-description")).toBe("78 coins remaining");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    refresh(false);
    const offer = screen.getByRole("button", { name: /Upgrades.*Trees/ });
    expect(offer.getAttribute("aria-description")).toBe("78 coins remaining");
});

it("quotes the press by cycle for a crew making multiple bottles", () => {
    const { market, refresh } = openBoard(9, true);
    market.players = 4;
    refresh();
    expect(screen.queryByText("3 → 2.7 s/cycle")).toBeTruthy();
    market.pressLevel = 4;
    refresh();
    expect(screen.queryByText("2.1 s/cycle")).toBeTruthy();
});

it("updates the closed quote in place until another track costs less", () => {
    const { market, refresh } = openBoard(9, false);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const offer = screen.getByRole("button", { name: /Upgrades.*Displays/ });
    const label = offer.getAttribute("aria-label");
    const display = screen.getByText("Displays +1");
    for (const paid of [10, 20, 30]) {
        market.displayPaid = paid;
        refresh(false);
        expect(offer.getAttribute("aria-label")).toBe(label);
        expect(screen.getByText("Displays +1")).toBe(display);
        expect(screen.getByText(String(120 - paid))).toBeTruthy();
        expect(offer.getAttribute("aria-description")).toBe(
            `${120 - paid} coins remaining`,
        );
    }
    market.pressPaid = 115;
    refresh(false);
    expect(screen.getByRole("button", { name: /Upgrades.*Press/ })).toBe(offer);
    expect(offer.getAttribute("aria-description")).toBe("65 coins remaining");
    refresh(true);
    expect(offer.hasAttribute("aria-description")).toBe(false);
});

it("says what a player can buy now, what it does and where to stand", () => {
    const { market, refresh } = openBoard(7, false);
    market.paid = 10;
    refresh(false);
    expect(
        screen.queryByText("Stand on a mat in the market to buy"),
    ).toBeTruthy();
    expect(screen.queryByText("Bigger tray")).toBeTruthy();
    expect(screen.queryByText("Carry 5 at a time")).toBeTruthy();
    expect(screen.queryByText("62")).toBeTruthy();
    expect(screen.queryByText("Shelf stocker")).toBeTruthy();
    expect(screen.queryByText("96")).toBeTruthy();
    expect(
        screen.queryByText("Buy 2 more things in the market to unlock"),
    ).toBeTruthy();
    fireEvent.click(
        screen.getByRole("button", { name: "Show me: Shelf stocker" }),
    );
    expect(readShownSpot({ x: 0, y: 0 }, 0)).toBe(marketSpots.runner);
    expect(screen.queryByText("Carry 5 at a time")).toBeNull();
});

it("points to the hut once its upgrades are for sale", () => {
    openBoard(9, false);
    fireEvent.click(screen.getByRole("button", { name: "Show me: Hut" }));
    expect(readShownSpot({ x: 0, y: 0 }, 0)).toBe(marketSpots.basket);
});
