// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { StrictMode } from "react";
import { DataTexture, Texture } from "three";
import { expect, onTestFinished, vi } from "vitest";
import {
    useLoading,
    WorldProvider,
    type InstancedModelProps,
} from "@spawnite/engine";
import { stepSeconds } from "@spawnite/engine/core";
import { test } from "@spawnite/engine/testing";
import { ForestDressing } from "../../src/forest/ForestDressing";
import {
    fillForestCanopy,
    type CanopySource,
} from "../../src/forest/forestCanopy";
import { game } from "../../src/game";
import { forestEdge } from "../../src/maps/forestEdgeBiome";
import { ForestEdge } from "../../src/scenes/ForestEdge";
import {
    burnSeconds,
    endPlantingBeat,
    readSweepArrival,
    startPlantingBeat,
} from "../../src/lantern/sweepBeat";
import { spawnTestLantern } from "../group/fixtures";

//  A page's dressing writes the canopy once a mount. A dev page renders
//  under StrictMode, which calls a render's memos twice, so the write
//  stands outside them. The page loads no model or image here.
const drawn = vi.hoisted(() => ({
    rows: [] as InstancedModelProps[],
    images: new Set<string>(),
    spawnParticle: vi.fn(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    loadImageTexture: (url: string) => {
        drawn.images.add(url);
        return new Texture();
    },
    InstancedModel: (props: InstancedModelProps) => {
        drawn.rows.push(props);
        return null;
    },
    useParticles: () => ({
        spawn: drawn.spawnParticle,
        follow: vi.fn(),
    }),
}));

const it = test.extend("plugins", () => game.plugins);

it(
    "writes the page's canopy once as a dev page mounts the dressing",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        //  The forest edge's ground, which the page's dressing plants on.
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        const write = vi.fn<(source: CanopySource) => void>();
        fillForestCanopy({
            options: { texture: new DataTexture(), size: [1, 1] },
            write,
            install: vi.fn(),
            setFelled: vi.fn(),
            bakeQueued: vi.fn(),
        });

        const page = await create(
            <StrictMode>
                <WorldProvider world={world}>
                    <ForestDressing />
                </WorldProvider>
            </StrictMode>,
        );
        //  The dressing plants in a task after the page's mount.
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

        expect(write).toHaveBeenCalledOnce();
        await act(async () => page.unmount());
    },
);

it(
    "burns a sapling on a home's new land on its planting's beat",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        const mounted = await scene(ForestEdge, world);
        drawn.rows.length = 0;
        const page = await create(
            <WorldProvider world={world}>
                <ForestDressing />
            </WorldProvider>,
        );
        try {
            await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
            //  The page plays once its scene's own homes stand, so only a
            //  home planted after reads fresh.
            await act(async () => stepSeconds(mounted, 0.1));
            useLoading.setState({ ready: true });
            const youngSpruce = "assets/forest/spruce-young-b-v2.glb";
            const spruce = drawn.rows.find(
                ({ model, instances }) =>
                    model === youngSpruce && instances.length > 0,
            )?.instances[0];
            if (!spruce) throw new Error("The plot needs a young spruce.");
            //  The planting's beat halfway through the burn of a sapling
            //  at the lantern's foot, as the lantern's view would hold it.
            const [x, , z] = spruce.position;
            const beat = startPlantingBeat(world, x, z);
            beat.seconds = readSweepArrival(0, 20) + burnSeconds / 2;
            onTestFinished(() => endPlantingBeat(world, beat));
            await act(async () => {
                spawnTestLantern(world, { position: spruce.position });
                stepSeconds(mounted, 0.1);
            });
            await act(() => page.advanceFrames(1, 0));
            drawn.rows.length = 0;
            //  The beat moves on with the frame, as the lantern's view moves it.
            beat.seconds += 0.05;
            await act(() => page.advanceFrames(1, 0.05));
            const shrinking = drawn.rows
                .filter(
                    ({ model, static: isStatic }) =>
                        model === youngSpruce && isStatic === false,
                )
                .flatMap(({ instances }) => instances)
                .find(({ position }) => position === spruce.position);
            const originalScale = spruce.scale ?? 1;
            const height =
                typeof originalScale === "number"
                    ? originalScale
                    : originalScale[1];
            expect(
                Array.isArray(shrinking?.scale)
                    ? shrinking.scale[1]
                    : undefined,
            ).toBeLessThan(height);
        } finally {
            useLoading.setState({ ready: false });
            drawn.spawnParticle.mockReset();
            await page.unmount();
        }
    },
);

it(
    "plants the forest once as a dev page mounts the dressing",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        //  The planting lists the fallen logs once, and nothing else does, so
        //  its reads count the plantings.
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        const listFallenLogs = vi.spyOn(forestEdge, "listFallenLogs");

        const page = await create(
            <StrictMode>
                <WorldProvider world={world}>
                    <ForestDressing />
                </WorldProvider>
            </StrictMode>,
        );
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

        expect(listFallenLogs).toHaveBeenCalledOnce();
        //  The dead wood's painted maps are asked for as the forest starts,
        //  before any of its models loads.
        expect(drawn.images).toContain("assets/floor/painted-cover.webp");
        expect(drawn.images).toContain(
            "assets/forest/deadwood-bark-painted.webp",
        );
        await act(async () => page.unmount());
        listFallenLogs.mockRestore();
    },
);

it(
    "mounts no stand cohort with no trees, since each still costs every pass",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        //  Seven kinds, four burns and two foot chars make 56 stand
        //  cohorts, most empty away from the Deep.
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        drawn.rows.length = 0;

        const page = await create(
            <WorldProvider world={world}>
                <ForestDressing />
            </WorldProvider>,
        );
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

        //  The young growth's shrink sets stand empty between plantings
        //  on purpose, so a planting mounts none; they draw no copies, the
        //  other sets' cohorts stand only where trees do.
        const isShrink = (row: InstancedModelProps) => row.static === false;
        const empty = drawn.rows
            .filter((row) => row.instances.length === 0 && !isShrink(row))
            .map(({ model }) => model);
        expect(empty).toEqual([]);
        //  The stand still stands: its living kinds draw their trees.
        const stand = drawn.rows.filter(({ model }) =>
            String(model).startsWith("assets/forest/spruce-"),
        );
        expect(stand.length).toBeGreaterThan(4);
        expect(
            stand.reduce((sum, { instances }) => sum + instances.length, 0),
        ).toBeGreaterThan(1000);
        await act(async () => page.unmount());
    },
);
