// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requireAuthority, WorldProvider } from "@spawnite/engine";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { Passport } from "../../src/hud/Passport";
import { writeStamps } from "../../src/records/islandRecord";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The passport at the player's own dock: a stamp for each island
//  where the player helped load a boat, from the
//  player's game-wide record.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

it("shows a stamp for each island in Ada's record", async () => {
    const { world, ada } = await mountIsland();
    writeStamps(requireAuthority(world), ada, [
        { world: "w1", name: "Mango Cay", atSeconds: 1_760_000_000 },
        { world: "w2", name: "Lime Rock", atSeconds: 1_760_100_000 },
    ]);
    useHud.setState({ sheet: Sheet.Passport });
    render(
        <WorldProvider world={world}>
            <Passport />
        </WorldProvider>,
    );

    const stamps = within(screen.getByRole("list", { name: "Stamps" }))
        .getAllByRole("listitem")
        .map((stamp) => stamp.textContent);
    expect(stamps).toHaveLength(2);
    expect(stamps[0]).toContain("Mango Cay");
    expect(stamps[1]).toContain("Lime Rock");
});

it("shows an empty passport with no stamps yet", async () => {
    const { world } = await mountIsland();
    useHud.setState({ sheet: Sheet.Passport });
    render(
        <WorldProvider world={world}>
            <Passport />
        </WorldProvider>,
    );

    expect(screen.queryByRole("list", { name: "Stamps" })).toBeNull();
    expect(screen.getByText("No stamps yet")).not.toBeNull();
});
