// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { ReactNode } from "react";
import { GroundKind } from "@spawnite/engine";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OuterScenery } from "../../../src/kits/diorama-village";

const holds: boolean[] = [];
//  The page's frames, run by hand so a test sees the moment between a
//  frame and the task after it.
const frames: (() => void)[] = [];
let heightReads = 0;

//  A map 8 by 6 cells of a metre, flat at a metre, with no trees of its own.
const surface = {
    kind: GroundKind.Blocks,
    width: 8,
    depth: 6,
    version: 0,
    map: { cells: Array(6).fill("aaaaaaaa"), seed: 3, props: {} },
    isGroundAt: () => true,
    readHeightAt: () => {
        heightReads++;
        return 1;
    },
    findWaterAt: () => null,
    subscribe: () => () => undefined,
};

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Views: ({ children }: { children: ReactNode }) => children,
    LeafCards: () => null,
    useLandscapeEntity: () => ({}),
    useLandscapeLevel: () => ({ interior: false }),
    useTrait: () => ({ surface }),
    usePixelTexture: () => ({ map: null }),
    useLoadingHold: (_name: string, isHolding: boolean) => {
        holds.push(isHolding);
    },
}));
vi.mock(
    "../../../src/kits/diorama-village/kitMesh",
    async (importOriginal) => ({
        ...(await importOriginal<object>()),
        KitMesh: () => <group name="kit-mesh" />,
    }),
);

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
        "requestAnimationFrame",
        (run: () => void) => frames.push(run) - 1,
    );
    vi.stubGlobal("cancelAnimationFrame", (index: number) => {
        frames[index] = () => undefined;
    });
    holds.length = 0;
    frames.length = 0;
    heightReads = 0;
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const countMeshes = (view: Awaited<ReturnType<typeof create>>) =>
    view.scene.findAll((node) => node.props.name === "kit-mesh").length;

it("builds the scenery in a task after the next frame, holding the load until it lands", async () => {
    const view = await create(<OuterScenery />);
    await act(async () => {
        await vi.runAllTimersAsync();
    });

    //  Mounted, and no frame yet: nothing read or drawn, the load held.
    expect(heightReads).toBe(0);
    expect(countMeshes(view)).toBe(0);
    expect(holds.at(-1)).toBe(true);

    //  The frame runs: the build waits for the task after it.
    await act(async () => {
        for (const frame of frames.splice(0)) frame();
    });
    expect(heightReads).toBe(0);
    expect(countMeshes(view)).toBe(0);

    await act(async () => {
        await vi.runAllTimersAsync();
    });

    expect(heightReads).toBeGreaterThan(0);
    expect(countMeshes(view)).toBeGreaterThan(1);
    expect(holds.at(-1)).toBe(false);
    await view.unmount();
});
