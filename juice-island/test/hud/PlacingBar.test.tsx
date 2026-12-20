// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requireAuthority, stepWorld, WorldProvider } from "@spawnite/engine";
import { destroy, spawn } from "@spawnite/engine/core";
import { PieceTrait, StoredPieceTrait } from "@spawnite/engine/building";
import { palm } from "../../src/land/building";
import { Placing, useHud } from "../../src/hud/hudStore";
import { PlacingBar } from "../../src/hud/PlacingBar";
import { TapKind } from "../../src/controls/tap";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The bar while the build tool holds a palm: its confirm button says what
//  a click does, and Take out ends once the island's storage is empty,
//  whoever took the last palm out.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    cleanup();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

it("names its confirm button Take out, shows Turn, and ends once the last stored palm is gone", async () => {
    const { world } = await mountIsland();
    const stored = spawn(requireAuthority(world), palm, {
        traits: [
            PieceTrait({ piece: "palm", isStored: true }),
            StoredPieceTrait(),
        ],
    });
    stepWorld(world);
    useHud.setState({ placing: Placing.Retrieve });
    render(
        <WorldProvider world={world}>
            <PlacingBar />
        </WorldProvider>,
    );
    expect(screen.getByRole("button", { name: "Take out" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn" })).toBeTruthy();

    act(() => {
        destroy(requireAuthority(world), stored);
        stepWorld(world);
    });
    expect(useHud.getState().placing).toBe(Placing.None);
});

it("names its confirm button Store and shows no Turn while storing", async () => {
    const { world } = await mountIsland();
    useHud.setState({ placing: Placing.Store });
    render(
        <WorldProvider world={world}>
            <PlacingBar />
        </WorldProvider>,
    );
    expect(screen.getByRole("button", { name: "Store" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn" })).toBeNull();
});

it("closes an open bubble as the build tool takes the taps, so its Buy cannot take one while a palm is placed", () => {
    useHud.getState().select({ kind: TapKind.Socket, index: 2 });
    useHud.getState().place(Placing.Move);
    expect(useHud.getState().selection).toBeNull();
});
