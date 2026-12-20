// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { Mesh, Texture, type Object3D } from "three";
import { afterEach, describe, expect, vi } from "vitest";
import { game } from "../../../src/game";
import { Side } from "../../../src/rules/sides";
import { PointEffectPreview } from "../../../src/views/effects/PointEffectPreview";
import { bloomTiming } from "../../../src/views/effects/pearlBloom";
import {
    pointEffects,
    PointEffectName,
} from "../../../src/views/effects/pointEffectDefinitions";

//  Node paints no canvas, so the cards' sprites are blank.
vi.mock("../../../src/views/effects/effectSprites", async (importOriginal) => {
    const sprites =
        await importOriginal<
            typeof import("../../../src/views/effects/effectSprites")
        >();
    const blank = new Texture();
    return Object.fromEntries(
        Object.keys(sprites).map((name) => [name, () => blank]),
    );
});
vi.mock("../../../src/views/carEffects/carFireSprite", () => {
    const blank = new Texture();
    return { readFireLick: () => blank, readGreyFireLick: () => blank };
});
//  The ball's hide, spied on: a preview never takes a ball.
const ballHides = vi.hoisted(() => ({ noted: 0, cued: 0 }));
vi.mock("../../../src/views/effects/pointBall", async (importOriginal) => {
    const real =
        await importOriginal<
            typeof import("../../../src/views/effects/pointBall")
        >();
    return {
        ...real,
        hideBallAfterPoint: (
            ...args: Parameters<typeof real.hideBallAfterPoint>
        ) => {
            ballHides.noted += 1;
            return real.hideBallAfterPoint(...args);
        },
        cueBallHide: (...args: Parameters<typeof real.cueBallHide>) => {
            ballHides.cued += 1;
            return real.cueBallHide(...args);
        },
    };
});
//  The preview's cues, spied on: node plays no sound. The preloads are
//  counted by hand, since the module preloads as it loads, before a test
//  clears its spies.
const cues = vi.hoisted(() => {
    const spied = {
        preloads: 0,
        preloadPointCues: () => {
            spied.preloads += 1;
        },
        playPointPreviewCue: vi.fn(),
    };
    return spied;
});
vi.mock("../../../src/sound/courtSounds", () => ({
    preloadPointCues: cues.preloadPointCues,
    playPointPreviewCue: cues.playPointPreviewCue,
}));

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    vi.unstubAllGlobals();
});

const at = { x: 3, y: 1.15, z: -4 };
//  Frames at 60 a second that outlast the bloom at the default pause.
const pastBloom = Math.ceil(bloomTiming.seconds * 60) + 10;

function readShown(name: string) {
    const found = renderer?.scene.findAll(
        (node) => node.instance.name === name,
    );
    const mesh: Object3D | undefined = found?.[0]?.instance;
    if (!mesh) throw new Error(`No ${name}.`);
    return mesh;
}

describe("a point effect's preview", () => {
    it("plays the effect its key names once each time its count changes, where it is told, and never takes a ball", async ({
        createTestWorld,
    }) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        ballHides.noted = 0;
        ballHides.cued = 0;
        cues.playPointPreviewCue.mockClear();
        const { world } = createTestWorld({ plugins: game.plugins });
        const preview = (playCount: number, effectKey = "pearlBloom") => (
            <WorldProvider world={world}>
                <PointEffectPreview
                    effectKey={effectKey}
                    side={Side.Orange}
                    position={at}
                    playCount={playCount}
                />
            </WorldProvider>
        );
        renderer = await create(preview(0));
        const mounted = renderer;
        await act(() => mounted.advanceFrames(10, 1 / 60));
        //  At 0 nothing plays, and the cues loaded as the module did.
        expect(readShown("pearl-bloom-pearl").visible).toBe(false);
        expect(cues.preloads).toBeGreaterThan(0);
        expect(cues.playPointPreviewCue).not.toHaveBeenCalled();
        await act(() => mounted.update(preview(1)));
        await act(() => mounted.advanceFrames(6, 1 / 60));
        const pearl = readShown("pearl-bloom-pearl");
        expect(pearl.visible).toBe(true);
        expect(pearl.position.toArray()).toEqual([at.x, at.y, at.z]);
        expect(readShown("pearl-bloom-petals").visible).toBe(true);
        //  Past its seconds it is gone, and stays gone with no new count.
        await act(() => mounted.advanceFrames(pastBloom, 1 / 60));
        expect(readShown("pearl-bloom-pearl").visible).toBe(false);
        expect(readShown("pearl-bloom-petals").visible).toBe(false);
        await act(() => mounted.update(preview(1)));
        await act(() => mounted.advanceFrames(6, 1 / 60));
        expect(readShown("pearl-bloom-petals").visible).toBe(false);
        //  A new count plays it again.
        await act(() => mounted.update(preview(2)));
        await act(() => mounted.advanceFrames(6, 1 / 60));
        expect(readShown("pearl-bloom-petals").visible).toBe(true);
        expect(ballHides).toEqual({ noted: 0, cued: 0 });
        //  One cue for each play, the bloom's, where it plays.
        expect(cues.playPointPreviewCue).toHaveBeenCalledTimes(2);
        expect(cues.playPointPreviewCue).toHaveBeenLastCalledWith(
            pointEffects[PointEffectName.PearlBloom].sound,
            expect.objectContaining(at),
        );
    });

    it("holds the open flower in inspection before and after a single replay", async ({
        createTestWorld,
    }) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        cues.playPointPreviewCue.mockClear();
        const { world } = createTestWorld({ plugins: game.plugins });
        const preview = (playCount: number) => (
            <WorldProvider world={world}>
                <PointEffectPreview
                    effectKey="pearlBloom"
                    position={at}
                    side={Side.Blue}
                    playCount={playCount}
                    ballRadius={at.y}
                    idleAge={0.85}
                />
            </WorldProvider>
        );
        renderer = await create(preview(0));
        const mounted = renderer;
        await act(() => mounted.advanceFrames(10, 1 / 60));
        const petals = readShown("pearl-bloom-petals");
        const pearl = readShown("pearl-bloom-pearl");
        expect(pearl.visible).toBe(true);
        expect(petals.visible).toBe(true);
        // The pearl swells beyond the ball. Keep the whole sphere above the studio floor.
        expect(pearl.position.toArray()).toEqual([at.x, pearl.scale.x, at.z]);
        const radius = pearl.scale.x;
        expect(cues.playPointPreviewCue).not.toHaveBeenCalled();
        await act(() => mounted.update(preview(1)));
        await act(() => mounted.advanceFrames(90, 1 / 60));
        expect(pearl.visible).toBe(false);
        await act(() => mounted.advanceFrames(pastBloom, 1 / 60));
        expect(petals.visible).toBe(true);
        expect(pearl.visible).toBe(true);
        expect(pearl.scale.x).toEqual(radius);
        expect(cues.playPointPreviewCue).toHaveBeenCalledOnce();
    });

    it("plays nothing late when its key changes back to an effect it played", async ({
        createTestWorld,
    }) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        const { world } = createTestWorld({ plugins: game.plugins });
        const preview = (effectKey: string) => (
            <WorldProvider world={world}>
                <PointEffectPreview
                    effectKey={effectKey}
                    side={Side.Blue}
                    position={at}
                    playCount={1}
                    isSounded={false}
                />
            </WorldProvider>
        );
        renderer = await create(preview("pearlBloom"));
        const mounted = renderer;
        await act(() => mounted.advanceFrames(100, 1 / 60));
        //  To the stock sand fan and back, with no new count.
        await act(() => mounted.update(preview("")));
        await act(() => mounted.advanceFrames(3, 1 / 60));
        await act(() => mounted.update(preview("pearlBloom")));
        await act(() => mounted.advanceFrames(6, 1 / 60));
        expect(readShown("pearl-bloom-petals").visible).toBe(false);
    });

    it.for([
        { name: "the pearl bloom", effectKey: "pearlBloom" },
        { name: "the sand fan", effectKey: "" },
    ])(
        "keeps $name's meshes hidden while it is idle, even one something else showed",
        async ({ effectKey }, { createTestWorld }) => {
            vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
            const { world } = createTestWorld({ plugins: game.plugins });
            renderer = await create(
                <WorldProvider world={world}>
                    <PointEffectPreview
                        effectKey={effectKey}
                        side={Side.Blue}
                        position={at}
                        playCount={0}
                        isSounded={false}
                    />
                </WorldProvider>,
            );
            const mounted = renderer;
            await act(() => mounted.advanceFrames(3, 1 / 60));
            const meshes = mounted.scene.findAll(
                (node) => node.instance instanceof Mesh,
            );
            expect(meshes.length).toBeGreaterThan(0);
            //  As a pass over the scene that shows hidden parts and puts
            //  them back out of order would leave them.
            for (const node of meshes) node.instance.visible = true;
            await act(() => mounted.advanceFrames(1, 1 / 60));
            expect(meshes.filter((node) => node.instance.visible).length).toBe(
                0,
            );
        },
    );

    it("plays again on a count that returns to one it played after a reset to 0", async ({
        createTestWorld,
    }) => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        const { world } = createTestWorld({ plugins: game.plugins });
        const preview = (playCount: number) => (
            <WorldProvider world={world}>
                <PointEffectPreview
                    effectKey="pearlBloom"
                    side={Side.Orange}
                    position={at}
                    playCount={playCount}
                    isSounded={false}
                />
            </WorldProvider>
        );
        renderer = await create(preview(1));
        const mounted = renderer;
        await act(() => mounted.advanceFrames(pastBloom, 1 / 60));
        expect(readShown("pearl-bloom-petals").visible).toBe(false);
        await act(() => mounted.update(preview(0)));
        await act(() => mounted.advanceFrames(3, 1 / 60));
        await act(() => mounted.update(preview(1)));
        await act(() => mounted.advanceFrames(6, 1 / 60));
        expect(readShown("pearl-bloom-petals").visible).toBe(true);
    });
});

it("plays the inspection on entry and repeats silently unless a sheet is in front", async ({
    createTestWorld,
}) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { world } = createTestWorld({ plugins: game.plugins });
    cues.playPointPreviewCue.mockClear();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let allowed = true;
    try {
        renderer = await create(
            <WorldProvider world={world}>
                <PointEffectPreview
                    effectKey="pearlBloom"
                    position={at}
                    side={Side.Orange}
                    playCount={0}
                    idleAge={0.85}
                    canReplay={() => allowed}
                />
            </WorldProvider>,
        );
        const mounted = renderer;
        const pearl = readShown("pearl-bloom-pearl");
        for (const [index, show] of [true, false, true].entries()) {
            allowed = show;
            if (index > 0) vi.advanceTimersByTime(5000);
            await act(() => mounted.advanceFrames(90, 1 / 60));
            expect(pearl.visible).toBe(!show);
            await act(() => mounted.advanceFrames(pastBloom, 1 / 60));
            expect(pearl.visible).toBe(true);
        }
        expect(cues.playPointPreviewCue).not.toHaveBeenCalled();
    } finally {
        vi.useRealTimers();
    }
});
