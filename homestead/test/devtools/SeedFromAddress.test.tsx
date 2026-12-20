// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createGameWorld, defineGame } from "@spawnite/engine/core";
import { attachDevtools } from "@spawnite/engine/devtools";
import {
    loadAddressSeed,
    SeedFromAddress,
} from "../../src/devtools/SeedFromAddress";
import { loadSeed, Seed } from "../../src/devtools/seeds";

//  The seed's own load, which seeds.test.ts proves lands on each map, is
//  stood in for: this file proves when the address's seed starts it.
vi.mock("../../src/devtools/seeds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/devtools/seeds")>()),
    createPageSeedDriver: () => ({
        settle: async () => undefined,
        showMap: async () => undefined,
    }),
    loadSeed: vi.fn(async () => "Loaded."),
}));

const cleanups: (() => void)[] = [];
afterEach(() => {
    cleanup();
    for (const each of cleanups.splice(0)) each();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.mocked(loadSeed).mockClear();
    window.history.replaceState(null, "", "/");
});

it("loads no seed from a built page's address, leaving the address as it stands", async () => {
    vi.stubEnv("DEV", false);
    window.history.replaceState(null, "", "/?start=village");

    await expect(loadAddressSeed()).resolves.toBeUndefined();

    expect(window.location.search).toBe("?start=village");
    expect(loadSeed).not.toHaveBeenCalled();
});

it("loads the address's seed once the game attaches, when the devtools mount first", async () => {
    window.history.replaceState(null, "", "/?start=village");
    const errors = vi.spyOn(console, "error");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    render(<SeedFromAddress />);
    await act(async () => undefined);
    expect(loadSeed).not.toHaveBeenCalled();

    const world = createGameWorld(
        defineGame({ name: "glade", start: "glade" }),
    );
    cleanups.push(() => world.destroy());
    await act(async () => {
        cleanups.push(attachDevtools({ world, input: {} }));
    });

    await vi.waitFor(() => expect(window.location.search).toBe(""));
    expect(loadSeed).toHaveBeenCalledOnce();
    expect(vi.mocked(loadSeed).mock.calls[0]?.[1]).toBe(Seed.Village);
    expect(errors).not.toHaveBeenCalled();
});
