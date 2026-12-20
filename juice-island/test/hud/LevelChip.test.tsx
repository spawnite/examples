// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requireAuthority, setTrait, WorldProvider } from "@spawnite/engine";
import { findJuicery } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { useHud } from "../../src/hud/hudStore";
import { LevelChip } from "../../src/hud/LevelChip";
import { TapKind } from "../../src/controls/tap";
import { mountIsland, unmountIslands } from "./islandWorld";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

//  The level chip at its widest count says it whole. jsdom lays nothing
//  out, so the layout's proof is a still at 390x844, in the PR body.

afterEach(async () => {
    cleanup();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
});

it("says a level's widest count, 10/10, whole beside Lv. 1", async () => {
    const { world } = await mountIsland(undefined, 1);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        goalCount: 10,
    });
    render(
        <WorldProvider world={world}>
            <LevelChip />
        </WorldProvider>,
    );

    const chip = screen.getByLabelText(/Island level 1: 10 of 10/);
    expect(chip.textContent).toBe("Lv. 110/10");
});

it("selects the station its goal counts at, whose bubble buys the next level", async () => {
    const { world } = await mountIsland(undefined, 1);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        goalCount: 10,
    });
    render(
        <WorldProvider world={world}>
            <LevelChip />
        </WorldProvider>,
    );

    fireEvent.click(screen.getByLabelText(/Island level 1/));

    //  Level 2's goal counts fruit sold at the fruit stand.
    expect(useHud.getState().selection).toEqual({
        kind: TapKind.FruitStand,
        index: 0,
    });
});
