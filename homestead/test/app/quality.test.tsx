// @vitest-environment jsdom
import {
    defineGame,
    DeviceClass,
    type FixedQualityLevel,
    Game,
    QualityLevel,
    Scene,
    useActiveQualityLevel,
    useQualityStore,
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

let qualityStore: ReturnType<typeof useQualityStore> | undefined;
let activeLevel: FixedQualityLevel | undefined;

function ReadQuality() {
    qualityStore = useQualityStore();
    activeLevel = useActiveQualityLevel();
    return null;
}

async function mountQuality() {
    vi.stubEnv("GAME_ENGINE_VIEWS", "off");
    await act(async () => {
        render(
            <Game
                game={defineGame({ name: "homestead-quality", start: "rows" })}
                quality={app.props.quality}
            >
                <Scene name="rows" component={() => null} />
                <ReadQuality />
            </Game>,
        );
    });
    await waitFor(() => expect(qualityStore).toBeDefined());
    if (!qualityStore) throw new Error("No quality store.");
    return qualityStore;
}

afterEach(() => {
    cleanup();
    qualityStore = undefined;
    vi.unstubAllEnvs();
    localStorage.clear();
});

const graphicsCard = "NVIDIA GeForce RTX 4070 SUPER";

it.each([
    {
        deviceClass: DeviceClass.Touch,
        renderer: "Apple GPU",
        coarsePointer: true,
        level: QualityLevel.Medium,
        pixelRatio: 1,
    },
    {
        deviceClass: DeviceClass.Computer,
        renderer: "Intel UHD Graphics 620",
        level: QualityLevel.Medium,
        pixelRatio: 1.5,
    },
    {
        deviceClass: DeviceClass.GraphicsCard,
        renderer: graphicsCard,
        level: QualityLevel.High,
        pixelRatio: undefined,
    },
    {
        deviceClass: DeviceClass.GraphicsCardLargeScreen,
        renderer: graphicsCard,
        screenPixels: 3840 * 2160,
        level: QualityLevel.Medium,
        pixelRatio: undefined,
    },
    {
        deviceClass: DeviceClass.Software,
        renderer: "SwiftShader",
        level: QualityLevel.Minimum,
        pixelRatio: 0.75,
    },
])(
    "starts $deviceClass at $level",
    async ({
        deviceClass,
        renderer,
        screenPixels = 1920 * 1080,
        coarsePointer = false,
        level,
        pixelRatio,
    }) => {
        const store = await mountQuality();

        await act(async () =>
            store.getState().detectDevice({
                renderer,
                screenPixels,
                coarsePointer,
                devicePixelRatio: 1,
            }),
        );

        const state = store.getState();
        expect([
            state.automatic?.deviceClass,
            activeLevel,
            state.startPixelRatio,
        ]).toEqual([deviceClass, level, pixelRatio]);
    },
);
