// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { Component, type ReactNode } from "react";
import { Texture } from "three";
import { expect, vi } from "vitest";
import {
    GroundTrait,
    readTrait,
    requireHeightfieldSurface,
    WorldProvider,
} from "@spawnite/engine";
import { test } from "@spawnite/engine/testing";
import { ForestDressing } from "../../src/forest/ForestDressing";
import { plantDirectly } from "../../src/forest/forestWorker";
import type { DressingPlanting } from "../../src/forest/forestTransfer";
import { game } from "../../src/game";
import { ForestEdge } from "../../src/scenes/ForestEdge";

//  The dressing's hold on the loading screen as its planting ends: it lifts
//  once the planting stands, whether the worker answered or failed into the
//  page's own planting, and a planting that throws fails the scene rather
//  than holding the screen. How the worker's job ends is
//  forestWorker.test.ts's; this file stands its answer in.
const seen = vi.hoisted(() => ({
    holds: [] as boolean[],
    images: new Set<string>(),
    plantings: 0,
    answer: undefined as
        | {
              resolve: (planting: unknown) => void;
              reject: (error: Error) => void;
          }
        | undefined,
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useLoadingHold: (
            name: string,
            isHolding: boolean,
            options?: Parameters<typeof engine.useLoadingHold>[2],
        ) => {
            if (name === "the forest's dressing") seen.holds.push(isHolding);
            engine.useLoadingHold(name, isHolding, options);
        },
        InstancedModel: () => null,
        //  The page loads no image here.
        loadImageTexture: (url: string) => {
            seen.images.add(url);
            return new Texture();
        },
    };
});
vi.mock("../../src/forest/forestWorker", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/forest/forestWorker")>()),
    plantInWorker: () =>
        new Promise((resolve, reject) => {
            seen.plantings++;
            seen.answer = { resolve, reject };
        }),
}));

/** Keeps the error its content threw. */
class Caught extends Component<
    { onError: (error: Error) => void; children: ReactNode },
    { error?: Error }
> {
    override state: { error?: Error } = {};
    static getDerivedStateFromError(error: Error) {
        return { error };
    }
    override componentDidCatch(error: Error) {
        this.props.onError(error);
    }
    override render() {
        return this.state.error ? null : this.props.children;
    }
}

const it = test.extend("plugins", () => game.plugins);

it(
    "lifts its hold once the planting stands, a worker's failure planted on the page included",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        seen.holds.length = 0;
        const page = await create(
            <WorldProvider world={world}>
                <ForestDressing />
            </WorldProvider>,
        );
        //  Held while the worker plants.
        expect(seen.answer).toBeDefined();
        expect(seen.holds.at(-1)).toBe(true);
        //  The dead wood's painted maps are asked for while the planting is
        //  pending, before any of its models mounts.
        expect(seen.images).toContain("assets/floor/painted-cover.webp");
        expect(seen.images).toContain(
            "assets/forest/deadwood-bark-painted.webp",
        );
        //  The worker failed, and the page planted on its own thread: the
        //  answer is that planting.
        const surface = requireHeightfieldSurface(
            readTrait(world.query(GroundTrait)[0], GroundTrait)!.surface,
        );
        const planting: DressingPlanting = plantDirectly(surface);
        await act(async () => seen.answer?.resolve(planting));
        expect(seen.holds.at(-1)).toBe(false);
        await act(async () => page.unmount());
    },
);

it(
    "fails the scene, not the screen, when the page's own planting throws",
    { timeout: 120_000 },
    async ({ scene, createTestWorld }) => {
        const { world } = createTestWorld({ plugins: game.plugins });
        await scene(ForestEdge, world);
        seen.holds.length = 0;
        const caught: Error[] = [];
        const page = await create(
            <WorldProvider world={world}>
                <Caught onError={(error) => caught.push(error)}>
                    <ForestDressing />
                </Caught>
            </WorldProvider>,
        );
        expect(seen.holds.at(-1)).toBe(true);
        const error = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        await act(async () =>
            seen.answer?.reject(new Error("the page's planting threw")),
        );
        error.mockRestore();
        expect(caught.map(({ message }) => message)).toEqual([
            "the page's planting threw",
        ]);
        await act(async () => page.unmount());
        //  The failure is forgotten: the scene's next mount plants again.
        const planted = seen.plantings;
        const again = await create(
            <WorldProvider world={world}>
                <ForestDressing />
            </WorldProvider>,
        );
        expect(seen.plantings).toBe(planted + 1);
        await act(async () => again.unmount());
    },
);
