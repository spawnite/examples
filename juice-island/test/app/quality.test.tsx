// @vitest-environment jsdom
import {
    defineGame,
    DeviceClass,
    Game,
    QualityLevel,
    Scene,
    useActiveQualityLevel,
    useQualityStore,
    useQualitySettings,
} from "@spawnite/engine";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { app } from "../../src/app/app";

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);
vi.mock("@react-three/drei", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeDrei(importOriginal),
);

afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    localStorage.clear();
});

it("starts a dense touch screen without a shadow atlas or smoothing pass", async () => {
    vi.stubEnv("GAME_ENGINE_VIEWS", "off");
    let store: ReturnType<typeof useQualityStore> | undefined;
    let cost: (number | QualityLevel)[] = [];
    function Probe() {
        store = useQualityStore();
        const settings = useQualitySettings();
        cost = [
            useActiveQualityLevel(),
            settings.shadowMapSize,
            settings.farShadowMapSize,
            settings.cachedShadowMapSize,
            settings.multisampling,
            settings.shadingLights,
        ];
        return null;
    }
    await act(async () => {
        render(
            <Game
                game={defineGame({ name: "market-quality", start: "market" })}
                quality={app.props.quality}
            >
                <Scene name="market" component={() => null} />
                <Probe />
            </Game>,
        );
    });
    await waitFor(() => expect(store).toBeDefined());
    if (!store) throw new Error("Missing quality store");
    const quality = store;
    await act(async () =>
        quality.getState().detectDevice({
            renderer: "Adreno 660",
            screenPixels: 1080 * 2400,
            coarsePointer: true,
            devicePixelRatio: 3,
        }),
    );
    expect(quality.getState().automatic?.deviceClass).toBe(DeviceClass.Touch);
    expect(cost).toEqual([QualityLevel.Low, 0, 0, 0, 0, 0]);
    expect(quality.getState().startPixelRatio).toBe(1.4);
});
