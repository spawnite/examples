import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/?gameMap=forest-edge");
});

it("keeps the map selected by a test or script", async () => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
    window.history.replaceState(null, "", "/?gameMap=valley");
    vi.resetModules();

    await import("./setup");

    expect(process.env.SCENE_GAME_MAP).toBe("valley");
    expect(new URLSearchParams(window.location.search).get("gameMap")).toBe(
        "valley",
    );
});
