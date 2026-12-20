// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { loadRapier } from "@spawnite/engine";
import { resetPageSave, resetPersistedStores } from "@spawnite/engine/testing";
import { app } from "../../src/app/app";

//  A map change's card lifts before the next map's first frame lands on
//  the canvas, which draws nothing between. Black behind the canvas keeps
//  that gap dark rather than the page's white.

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    preloadMap: () => undefined,
}));
//  The start scene stands in, so no map mounts the look's post stack,
//  which needs a started renderer.
vi.mock("../../src/scenes/FarmOrTown", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/FarmOrTown")>()),
    FarmOrTown: () => null,
}));

beforeAll(loadRapier);
afterEach(async () => {
    cleanup();
    await resetPageSave();
    resetPersistedStores();
    localStorage.clear();
});

it("paints black behind the game's canvas", async () => {
    render(app);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    expect(screen.getByTestId("canvas").style.background).toBe("black");
});
