import {
    defineGame,
    DeviceClass,
    type FixedQualityLevel,
    Game,
    QualityLevel,
    type QualitySettings,
    Scene,
    useActiveQualityLevel,
    useQualitySettings,
    useQualityStore,
} from "@spawnite/engine";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../../src/app/app";
import { playLens } from "../../src/scenes/forestEdgeCamera";

//  jsdom has no WebGL, and the views are off while the Game mounts: see
//  https://wiki.spawnite.com/engine/testing/headless/#a-whole-game-in-jsdom
vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);
vi.mock("@react-three/drei", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeDrei(importOriginal),
);

const mediumAndHighLevels = [
    { name: "Medium", level: QualityLevel.Medium },
    { name: "High", level: QualityLevel.High },
] as const;

const lowAndMinimumLevels = [
    { name: "Minimum", level: QualityLevel.Minimum },
    { name: "Low", level: QualityLevel.Low },
] as const;

//  Each level as the game draws it: the engine's defaults with the game's
//  own values laid over them, read inside a Game as a player's page reads
//  them once the quality row picks the level.
const resolvedLevels = {} as Record<FixedQualityLevel, QualitySettings>;
let qualityStore: ReturnType<typeof useQualityStore> | undefined;
let settings: QualitySettings | undefined;
let activeLevel: FixedQualityLevel | undefined;

function ReadQuality() {
    qualityStore = useQualityStore();
    settings = useQualitySettings();
    activeLevel = useActiveQualityLevel();
    return null;
}

async function mountQuality() {
    vi.stubEnv("GAME_ENGINE_VIEWS", "off");
    await act(async () => {
        render(
            <Game
                game={defineGame({ name: "last-light-quality", start: "rows" })}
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

function unmountQuality() {
    cleanup();
    qualityStore = undefined;
}

function clearQuality() {
    unmountQuality();
    vi.unstubAllEnvs();
    localStorage.clear();
}

beforeAll(async () => {
    const { setLevel } = (await mountQuality()).getState();
    for (const { level } of [...lowAndMinimumLevels, ...mediumAndHighLevels]) {
        await act(async () => setLevel(level));
        if (!settings) throw new Error("No quality settings.");
        resolvedLevels[level] = settings;
    }
    clearQuality();
});

const graphicsCard = "NVIDIA GeForce RTX 4070 SUPER";
const computer = "Intel UHD Graphics 620";
const fullHd = 1920 * 1080;
const ultraHd = 3840 * 2160;

describe("Automatic quality", () => {
    afterEach(clearQuality);

    //  The 3D resolution row starts at this ratio over High's capped one:
    //  50% on a 2x screen and 100% on a 1x one.
    it("starts a computer with no recent card at the ratio Low drew", async () => {
        const store = await mountQuality();

        await act(async () =>
            store.getState().detectDevice({
                renderer: computer,
                screenPixels: fullHd,
                coarsePointer: false,
                devicePixelRatio: 2,
            }),
        );

        const state = store.getState();
        expect([state.automatic?.deviceClass, state.startPixelRatio]).toEqual([
            DeviceClass.Computer,
            1,
        ]);
    });

    it.each([
        {
            deviceClass: DeviceClass.GraphicsCard,
            renderer: graphicsCard,
            level: QualityLevel.Medium,
        },
        {
            deviceClass: DeviceClass.Computer,
            renderer: computer,
            level: QualityLevel.Low,
        },
        {
            deviceClass: DeviceClass.GraphicsCardLargeScreen,
            renderer: graphicsCard,
            screenPixels: ultraHd,
            level: QualityLevel.Medium,
        },
        {
            deviceClass: DeviceClass.Touch,
            renderer: "Apple GPU",
            coarsePointer: true,
            level: QualityLevel.Low,
        },
        {
            deviceClass: DeviceClass.Software,
            renderer: "SwiftShader",
            level: QualityLevel.Minimum,
        },
    ])(
        "picks the starting level for $deviceClass",
        async ({
            deviceClass,
            renderer,
            screenPixels = fullHd,
            coarsePointer = false,
            level,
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

            expect(store.getState().automatic?.deviceClass).toBe(deviceClass);
            expect(activeLevel).toBe(level);
        },
    );

    it("keeps a returning player's choice of High", async () => {
        const firstVisit = await mountQuality();
        await act(async () =>
            firstVisit.getState().setLevel(QualityLevel.High),
        );
        unmountQuality();

        const nextVisit = await mountQuality();
        await act(async () =>
            nextVisit.getState().detectDevice({
                renderer: computer,
                screenPixels: fullHd,
                coarsePointer: false,
                devicePixelRatio: 1,
            }),
        );

        expect(activeLevel).toBe(QualityLevel.High);
    });
});

//  The depth pre-pass cost Last Light's frame more than it saved on a
//  desktop RTX 4070 SUPER and an RTX 2070, as the game's performance page
//  says.

it("draws High without the depth pre-pass", () => {
    expect(app.props.quality.levels[QualityLevel.High].depthPrepass).toBe(
        false,
    );
});

it("draws Medium without the depth pre-pass", () => {
    expect(app.props.quality.levels[QualityLevel.Medium].depthPrepass).toBe(
        false,
    );
});

//  Parts no blind reader saw on shot pairs at 3440x1440, priced on an
//  RTX 2070.

it("draws Medium without ambient occlusion", () => {
    expect(app.props.quality.levels[QualityLevel.Medium].ambientOcclusion).toBe(
        false,
    );
});

it.each([...lowAndMinimumLevels, ...mediumAndHighLevels])(
    "draws $name without live sun cascades",
    ({ level }) => {
        expect(resolvedLevels[level].shadowMapSize).toBe(0);
    },
);

it.each(mediumAndHighLevels)(
    "draws $name without ground detail",
    ({ level }) => {
        expect(app.props.quality.levels[level].groundDetail).toBe(false);
    },
);

//  With live cascades restored, the cached map holds the still shade while
//  the screen corner at 0.8 of the cascades' reach stays inside 0.9 of the
//  cached square's half side, with the eye's distance from the square's
//  centre on top, which may reach the cover, a sixth of the half side,
//  before a new square draws: the engine's `findHoldLoss` and `readCover` in
//  `packages/engine/src/render/cachedShadowMap.ts`. Past it the shade falls
//  to the cascades, and Medium's 60 m drew 20% brighter than High at
//  3440x1440, with the mark "the view reaches past the square".

/** Metres the view reaches past the eye toward where the last cascade of
 *  `shadowDistance` starts to fade, at a lens of `fieldOfView` degrees
 *  across 16:9, which a wider screen keeps in height. */
function readSight(
    shadowDistance: number,
    fieldOfView: number,
    aspect: number,
) {
    const tall = Math.tan((fieldOfView * Math.PI) / 360) * (9 / 16);
    const wide = tall * aspect;
    return 0.8 * shadowDistance * Math.sqrt(1 + tall * tall + wide * wide);
}

const screens = [
    { name: "3440x1440", aspect: 3440 / 1440 },
    { name: "1920x1080", aspect: 1920 / 1080 },
];

//  The cached map checks the view's reach again if a rollback restores
//  the cascades.
const heldLevels = [
    { name: "Medium's 1024 rollback", level: QualityLevel.Medium },
    { name: "High's 2048 rollback", level: QualityLevel.High },
] as const;

it.each(
    heldLevels.flatMap((level) =>
        screens.map((screen) => ({ ...level, screen })),
    ),
)(
    "keeps the cached shadow's hold at $name on $screen.name through the play lens",
    ({ level, screen }) => {
        const { shadowDistance, cachedShadowDistance } =
            app.props.quality.levels[level];
        const sight = readSight(
            shadowDistance,
            playLens.fieldOfView,
            screen.aspect,
        );
        const cover = cachedShadowDistance / 6;
        expect(sight + cover).toBeLessThan(0.9 * cachedShadowDistance);
    },
);

//  At every level the leaves lay their depth first, as the game's
//  performance page prices it, so Minimum costs the card no more than Low
//  at the same pixels.
it.each([...lowAndMinimumLevels, ...mediumAndHighLevels])(
    "sets $name's cut pre-pass budget to 32",
    ({ level }) => {
        expect(resolvedLevels[level].cutoutDepthPrepassDraws).toBe(32);
    },
);
