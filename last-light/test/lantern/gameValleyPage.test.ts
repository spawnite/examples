import { afterEach, expect, it, vi } from "vitest";

//  A page reads its map from its address: `?gameMap=` where it names one,
//  else the map of the scene `?scene=` asks for where the engine reads it,
//  on a dev page or under `?profile`, else the
//  valley, the game's start. The module reads it once, as it loads.

afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
    vi.resetModules();
});

async function readPageMap(address: string) {
    window.history.replaceState(null, "", address);
    vi.resetModules();
    const { gameMap } = await import("../../src/lantern/valley");
    return gameMap;
}

it("opens the valley on a page whose address names nothing", async () => {
    expect(await readPageMap("/")).toBe("valley");
});

it("opens the forest edge on a page whose address names its map", async () => {
    expect(await readPageMap("/?gameMap=forest-edge")).toBe("forest-edge");
});

it("opens the map of the scene a dev page names", async () => {
    vi.stubGlobal("__GAME_ENGINE_DEV__", true);
    expect(await readPageMap("/?scene=night")).toBe("forest-edge");
    expect(await readPageMap("/?scene=valley")).toBe("valley");
});

//  The engine's rule for when the address counts: a deployed page reads
//  ?scene= only under ?profile, as the engine opens the scene then.
it("opens the map of the scene a deployed page names under ?profile alone", async () => {
    expect(await readPageMap("/?scene=night")).toBe("valley");
    expect(await readPageMap("/?profile&scene=night")).toBe("forest-edge");
});
