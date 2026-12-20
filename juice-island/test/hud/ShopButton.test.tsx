// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requireAuthority, setTrait, WorldProvider } from "@spawnite/engine";
import { BoatTrait } from "../../src/dock/boat";
import { findJuicery } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { ShopButton } from "../../src/hud/ShopButton";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The crate stands alone at rest, More over it the only other button in
//  its corner: what a player unlocks opens from the More sheet, not from
//  tiles beside the shop.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    await unmountIslands();
    document.body.replaceChildren();
});

const readLabels = () =>
    screen.getAllByRole("button").map((button) => button.ariaLabel);

it("stands the crate alone, whatever the player has unlocked", async () => {
    const { world } = await mountIsland();
    render(
        <WorldProvider world={world}>
            <ShopButton />
        </WorldProvider>,
    );
    expect(readLabels()).toEqual(["Shop"]);

    await act(async () => {
        const authority = requireAuthority(world);
        setTrait(authority, world.query(BoatTrait)[0], BoatTrait, {
            sailed: 2,
        });
        setTrait(authority, findJuicery(world)!, JuiceryTrait, {
            recipeBoard: true,
        });
        await Promise.resolve();
    });

    expect(readLabels()).toEqual(["Shop"]);
});
