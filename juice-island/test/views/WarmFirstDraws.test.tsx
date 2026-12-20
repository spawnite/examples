// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Mesh,
    MeshStandardMaterial,
} from "three";
import { useLoading } from "@spawnite/engine";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../src/models";
import { lobbySailboat } from "../../src/lobby/LobbySailboat";
import { pressFrameModels } from "../../src/views/IslandStructures";
import { bareSwayingTree } from "../../src/views/orchardTrees";
import {
    layCarriedBatches,
    WarmFirstDraws,
} from "../../src/views/WarmFirstDraws";

//  The island's first plant, carry and boat, and the lobby's boat, each
//  built a program with the frame waiting. A hidden copy of each, drawn as
//  the real one draws, builds them off the frame from the first playable
//  frame, and the next level's, the boat's deckhand and the first press's
//  frame, a model at a time from a moment later.

/** Each model drawn, whether inside the warm copies, with its material
 *  and clip, each view mounted and unmounted, and each model a carried
 *  batch loaded. */
const drawn = vi.hoisted(() => ({
    views: [] as {
        isWarm: boolean;
        name: string;
        material: unknown;
        animation: unknown;
    }[],
    mounted: [] as string[],
    unmounted: [] as string[],
    loaded: [] as string[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createContext, createElement, use, useEffect } =
        await import("react");
    const three = await import("three");
    const Warm = createContext(false);
    //  One scene a file, as the loader's cache hands back.
    const scenes = new Map<string, InstanceType<typeof three.Group>>();
    /** Logs a view's mount and unmount. */
    const useLogMount = (name: string) =>
        useEffect(() => {
            drawn.mounted.push(name);
            return () => void drawn.unmounted.push(name);
        }, [name]);
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        WarmCopies: ({ children }: { children?: unknown }) =>
            createElement(Warm, { value: true }, children as never),
        ModelView: (props: {
            name: string;
            material?: unknown;
            animation?: unknown;
        }) => {
            useLogMount(props.name);
            drawn.views.push({
                isWarm: use(Warm),
                name: props.name,
                material: props.material,
                animation: props.animation,
            });
            return null;
        },
        InstancedModel: (props: { model: string; material?: unknown }) => {
            useLogMount(props.model);
            drawn.views.push({
                isWarm: use(Warm),
                name: props.model,
                material: props.material,
                animation: undefined,
            });
            return null;
        },
        useModel: (url: string) => {
            if (!scenes.has(url)) {
                drawn.loaded.push(url);
                scenes.set(url, new three.Group());
            }
            return { scene: scenes.get(url) };
        },
    };
});

beforeEach(() => {
    useLoading.setState({ ready: true });
});

afterEach(() => {
    vi.useRealTimers();
    useLoading.setState({ ready: false });
    drawn.views.length = 0;
    drawn.mounted.length = 0;
    drawn.unmounted.length = 0;
    drawn.loaded.length = 0;
});

it("holds nothing under the loading screen, so the load pays for no copy", async () => {
    useLoading.setState({ ready: false });
    const page = await create(<WarmFirstDraws level={2} />);
    expect(drawn.views).toEqual([]);
    expect(drawn.loaded).toEqual([]);
    await act(async () => page.unmount());
});

/** What a new island's load holds. */
const atLoad = [
    {
        isWarm: true,
        name: "lime-tree",
        material: bareSwayingTree,
        animation: undefined,
    },
    {
        isWarm: true,
        name: "sailboat",
        material: lobbySailboat.material,
        animation: undefined,
    },
];

/** The first boat's deckhand, which the level before the dock's holds. */
const deckhand = {
    isWarm: true,
    name: "deckhand",
    material: undefined,
    animation: "idle",
};

/** The first press's frame, a batch a model, which the level before the
 *  Juicery's holds. */
const pressFrame = pressFrameModels.map((name) => ({
    isWarm: true,
    name,
    material: undefined,
    animation: undefined,
}));

/** The distinct views drawn since the test began. */
function readDrawn() {
    const seen = new Map(drawn.views.map((view) => [view.name, view]));
    return [...seen.values()];
}

/** Advances to `ms` after the first playable frame, a step's wait at a
 *  time so each step renders and sets the next one's timer, and reads
 *  what is drawn there. */
async function readDrawnAt(ms: number) {
    while (Date.now() < ms)
        await act(async () =>
            vi.advanceTimersByTime(Math.min(500, ms - Date.now())),
        );
    return readDrawn();
}

it("holds a new island's first sights hidden, in the material the real one draws with, and the first press's frame a model at a time after them", async () => {
    vi.useFakeTimers({ now: 0 });
    const page = await create(<WarmFirstDraws level={1} />);
    const first = await readDrawnAt(9_999);
    expect(first).toEqual(expect.arrayContaining(atLoad));
    expect(first).toHaveLength(atLoad.length);
    expect(drawn.loaded).toEqual([expect.stringContaining("crate")]);
    for (const [step, part] of pressFrame.entries()) {
        const before = await readDrawnAt(10_000 + step * 500 - 1);
        expect(before).not.toContainEqual(part);
        const at = await readDrawnAt(10_000 + step * 500);
        expect(at).toEqual(
            expect.arrayContaining([
                ...atLoad,
                ...pressFrame.slice(0, step + 1),
            ]),
        );
        expect(at).toHaveLength(atLoad.length + step + 1);
    }
    await act(async () => page.unmount());
});

it("holds the deckhand from the level before the one that opens the dock, after the first sights and ahead of the press's frame", async () => {
    vi.useFakeTimers({ now: 0 });
    const page = await create(<WarmFirstDraws level={2} />);
    expect(await readDrawnAt(9_999)).not.toContainEqual(deckhand);
    const at = await readDrawnAt(10_000);
    expect(at).toEqual(expect.arrayContaining([...atLoad, deckhand]));
    expect(at).toHaveLength(atLoad.length + 1);
    const all = await readDrawnAt(10_000 + pressFrame.length * 500);
    expect(all).toEqual(
        expect.arrayContaining([...atLoad, deckhand, ...pressFrame]),
    );
    expect(all).toHaveLength(atLoad.length + 1 + pressFrame.length);
    await act(async () => page.unmount());
});

it("queues the deckhand behind the press's frame when the level 2 buy opens the dock next, and keeps the frame mounted", async () => {
    vi.useFakeTimers({ now: 0 });
    const page = await create(<WarmFirstDraws level={1} />);
    await readDrawnAt(10_000 + pressFrame.length * 500);
    await act(async () => page.update(<WarmFirstDraws level={2} />));
    const bought = Date.now();
    await readDrawnAt(bought + 499);
    expect(drawn.mounted).not.toContain(deckhand.name);
    expect(await readDrawnAt(bought + 500)).toContainEqual(deckhand);
    expect(drawn.mounted.filter((name) => name === deckhand.name)).toEqual([
        deckhand.name,
    ]);
    expect(drawn.unmounted).toEqual([]);
    await act(async () => page.unmount());
});

it("lays a carried model as the carrying plugin's batch draws it: instanced, casting, in what it wears", () => {
    const scene = new Group();
    const geometry = new BoxGeometry();
    const material = new MeshStandardMaterial();
    scene.add(new Mesh(geometry, material));
    const [batch, ...rest] = layCarriedBatches("crate", scene);
    expect(rest).toEqual([]);
    expect(batch).toBeInstanceOf(InstancedMesh);
    expect(batch?.geometry).toBe(geometry);
    expect(batch?.material).toBe(material);
    expect(batch?.castShadow).toBe(true);
    expect(batch?.receiveShadow).toBe(true);
    batch?.dispose();
});
