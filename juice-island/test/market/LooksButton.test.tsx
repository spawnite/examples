// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LooksButton } from "../../src/market/Wallet";

const openShop = vi.hoisted(() => vi.fn());
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    openShop,
}));

afterEach(cleanup);

it("opens the engine's shop from the desktop corner", () => {
    render(<LooksButton />);
    fireEvent.click(screen.getByRole("button", { name: "Outfits and boats" }));
    expect(openShop).toHaveBeenCalledOnce();
});
