// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { MarketTrait } from "../../src/market/market";
import { Wallet } from "../../src/market/Wallet";

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(cleanup);

it("keeps the balance and sales rate visible before the first hire", () => {
    const market = {
        ...MarketTrait.schema,
        coins: 13,
        lastMinute: 0,
        rate: 0,
    };
    const { rerender } = render(<Wallet market={market} />);
    expect(screen.getByRole("button").textContent).toContain("13");
    expect(screen.getByText("0/min")).toBeTruthy();
    rerender(
        <Wallet market={{ ...market, built: 3, lastMinute: 24, rate: 21 }} />,
    );
    expect(screen.queryByText("21/min")).toBeTruthy();
});

it("opens the shared accounts with actual sales, unswept cash and staffed production limits", () => {
    const market = {
        ...MarketTrait.schema,
        coins: 42,
        tillCoins: 18,
        built: 7,
        players: 2,
        lastMinute: 30,
        rate: 26,
    };
    render(<Wallet market={market} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByText("30 coins")).toBeTruthy();
    expect(screen.queryByText("0.5 coins/s")).toBeTruthy();
    expect(screen.queryByText("18 coins")).toBeTruthy();
    expect(screen.queryByText("64 limes/min")).toBeTruthy();
    expect(screen.queryByText("40 bottles/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("18 coins")).toBeNull();
});

it("shows the waiting pile separately from spendable coins and quotes both units before building", () => {
    const market = { ...MarketTrait.schema, coins: 10, tillCoins: 12 };
    const { rerender } = render(<Wallet market={market} />);
    expect(screen.queryByText("12 at till")).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByText("3 per lime")).toBeTruthy();
    expect(screen.queryByText("6 per bottle")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    rerender(<Wallet market={{ ...market, coins: 22, tillCoins: 0 }} />);
    expect(screen.queryByText("12 at till")).toBeNull();
    expect(
        screen.getByRole("button", { name: /Wallet, 22 coins/ }),
    ).toBeTruthy();
});

it("quotes a pop at the case and adds production only when the freezer opens", () => {
    const market = { ...MarketTrait.schema, built: 11, players: 2 };
    const { rerender } = render(<Wallet market={market} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByText("9 per pop")).toBeTruthy();
    expect(screen.queryByText("24 pops/min")).toBeNull();
    rerender(<Wallet market={{ ...market, built: 12 }} />);
    expect(screen.queryByText("24 pops/min")).toBeTruthy();
});

it("quotes oranges at the empty bin and counts only planted trees at the current crew size", () => {
    const market = { ...MarketTrait.schema, built: 13, players: 2 };
    const { rerender } = render(<Wallet market={market} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByText("6 per orange")).toBeTruthy();
    expect(screen.queryByText("Orchard")).toBeNull();
    rerender(<Wallet market={{ ...market, built: 14, orangeTrees: 2 }} />);
    expect(screen.queryByText("64 oranges/min")).toBeTruthy();
    rerender(
        <Wallet
            market={{ ...market, built: 15, orangeTrees: 3, players: 1 }}
        />,
    );
    expect(screen.queryByText("48 oranges/min")).toBeTruthy();
});
