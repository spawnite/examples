// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    BoxGeometry,
    Group,
    InstancedMesh,
    Mesh,
    MeshStandardMaterial,
} from "three";
import {
    GroundMark,
    type GroundMarkViewProps,
    useLoading,
} from "@spawnite/engine";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "../../src/models";
import { lobbySailboat } from "../../src/lobby/LobbySailboat";
import { bareSwayingTree } from "../../src/views/orchardTrees";
import {
    layCarriedBatches,
    WarmFirstDraws,
} from "../../src/views/WarmFirstDraws";

/** The views drawn and the carried models loaded since the test began. */
const drawn = vi.hoisted(() => ({
    views: [] as {
        isWarm: boolean;
        name: string;
        material: unknown;
        animation: unknown;
    }[],
    loaded: [] as string[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const { createContext, createElement, use } = await import("react");
    const three = await import("three");
    const Warm = createContext(false);
    //  One scene a file, as the loader's cache hands back.
    const scenes = new Map<string, InstanceType<typeof three.Group>>();
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        WarmCopies: ({ children }: { children?: unknown }) =>
            createElement(Warm, { value: true }, children as never),
        GroundMarkView: ({ shape }: GroundMarkViewProps) => {
            drawn.views.push({
                isWarm: use(Warm),
                name: shape,
                material: undefined,
                animation: undefined,
            });
            return null;
        },
        ModelView: (props: {
            name: string;
            material?: unknown;
            animation?: unknown;
        }) => {
            drawn.views.push({
                isWarm: use(Warm),
                name: props.name,
                material: props.material,
                animation: props.animation,
            });
            return null;
        },
        InstancedModel: (props: { model: string; material?: unknown }) => {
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
    drawn.loaded.length = 0;
});

it("holds nothing under the loading screen, so the load pays for no copy", async () => {
    useLoading.setState({ ready: false });
    const page = await create(<WarmFirstDraws />);
    expect(drawn.views).toEqual([]);
    expect(drawn.loaded).toEqual([]);
    await act(async () => page.unmount());
});

/** What a new island's load holds. */
const atLoad = [
    {
        isWarm: true,
        name: GroundMark.Pulse,
        material: undefined,
        animation: undefined,
    },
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

/** The distinct views drawn since the test began. */
function readDrawn() {
    const seen = new Map(drawn.views.map((view) => [view.name, view]));
    return [...seen.values()];
}

it("warms only the first playable frame's group throughout play", async () => {
    vi.useFakeTimers();
    const page = await create(<WarmFirstDraws />);
    const first = readDrawn();
    expect(first).toEqual(expect.arrayContaining(atLoad));
    expect(first).toHaveLength(atLoad.length);
    await act(async () => vi.advanceTimersByTime(15_000));
    expect(readDrawn()).toEqual(first);
    expect(drawn.loaded).toEqual([expect.stringContaining("crate")]);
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
