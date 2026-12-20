// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    createGroundSurface,
    GroundTrait,
    TransformTrait,
    useLoadingHold,
    WorldProvider,
    type World,
} from "@spawnite/engine";
import { useDevtools } from "@spawnite/engine/devtools";
import {
    setTraitForTest,
    setWorldRole,
    test,
    WorldRole,
} from "@spawnite/engine/testing";
import { heightfieldMapSchema, terrainMap } from "@spawnite/schema";
import { StrictMode, type ComponentProps, type ReactNode } from "react";
import { Ray, Vector3 } from "three";
import { afterAll, afterEach, expect, vi } from "vitest";
import { GatheringNodes } from "../../src/gathering/GatheringNodes";
import { GatherTrees, placeGatherTree } from "../../src/gathering/GatherTrees";
import {
    listForestSites,
    listForestSitesOn,
    placeSite,
} from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/resources";
import type { SwingClick } from "../../src/gathering/SwingClick";
import {
    findKeptPageScatter,
    keepPageScatter,
} from "../../src/gathering/scatter";

let capturedAim: ComponentProps<typeof SwingClick>["findAimed"] | undefined;
let captureAim = false;

const { workers, TestWorker } = vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
    const workers: TestWorker[] = [];
    class TestWorker {
        postMessage = vi.fn();
        terminate = vi.fn();
        onmessage: ((event: MessageEvent) => void) | null = null;
        onmessageerror: (() => void) | null = null;

        constructor() {
            workers.push(this);
        }

        reply(data: unknown) {
            this.onmessage?.(new MessageEvent("message", { data }));
        }
    }
    return { workers, TestWorker };
});

vi.mock("../../src/forest/forest.worker.ts?worker&inline", () => ({
    default: TestWorker,
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const { Children, isValidElement } = await import("react");
    return {
        ...engine,
        useLoadingHold: vi.fn(engine.useLoadingHold),
        useAuthorityEffect: () => undefined,
        Views: ({ children }: { children: ReactNode }) =>
            captureAim
                ? Children.toArray(children).find(
                      (child) =>
                          isValidElement<{ findAimed?: unknown }>(child) &&
                          child.props.findAimed,
                  )
                : null,
    };
});
vi.mock("../../src/gathering/SwingClick", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/gathering/SwingClick")
    >()),
    SwingClick: ({ findAimed }: ComponentProps<typeof SwingClick>) => {
        capturedAim = findAimed;
        return null;
    },
}));
vi.mock("../../src/gathering/forestSites", async (importOriginal) => {
    const sites =
        await importOriginal<
            typeof import("../../src/gathering/forestSites")
        >();
    return { ...sites, listForestSitesOn: vi.fn(sites.listForestSitesOn) };
});
vi.mock("../../src/gathering/scatter", async (importOriginal) => {
    const scatter =
        await importOriginal<typeof import("../../src/gathering/scatter")>();
    return { ...scatter, keepPageScatter: vi.fn(scatter.keepPageScatter) };
});
vi.mock("../../src/gathering/StashChest", () => ({
    StashChest: () => null,
}));
vi.mock("../../src/gathering/GatherTrees", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/gathering/GatherTrees")
    >()),
    GatherTrees: ({ trees }: ComponentProps<typeof GatherTrees>) => (
        <group name={trees.map(({ id }) => id).join(",")} />
    ),
}));

const extra = [{ id: "test-trunk", kind: NodeKind.Blackwood, x: 15, z: 15 }];
const makeSurface = (seed: number, size = 64) =>
    createGroundSurface(
        heightfieldMapSchema.parse({
            ...terrainMap,
            seed,
            size,
            hills: { ...terrainMap.hills, amplitude: 0 },
            sea: -10,
        }),
    );
const held = () =>
    useDevtools
        .getState()
        .readPendingLoads()
        .some(({ name }) => name === "the forest's gathering sites");

function listOnPage(surface: ReturnType<typeof makeSurface>) {
    return listForestSites(
        {
            readHeight: (x, z) => surface.readHeightAt({ x, z }),
            readSlope: (x, z) => surface.readSlopeAt({ x, z }),
            readNormal: (x, z, out) => surface.readNormalAt({ x, z }, out),
            half: surface.size / 2,
        },
        surface.sea,
    );
}

function expectedScatter(surface: ReturnType<typeof makeSurface>) {
    return [
        ...listOnPage(surface),
        ...extra.map((site) =>
            placeSite(site, (x, z) => surface.readHeightAt({ x, z })),
        ),
    ];
}

function Page({ world }: { world: World }) {
    return (
        <StrictMode>
            <WorldProvider world={world}>
                <GatheringNodes sites={extra} />
            </WorldProvider>
        </StrictMode>
    );
}

afterAll(() => vi.unstubAllEnvs());
afterEach(() => {
    workers.length = 0;
    capturedAim = undefined;
    captureAim = false;
    vi.mocked(listForestSitesOn).mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test("holds the page until the worker's sites and the hand-placed nodes render", async ({
    world,
}) => {
    vi.stubGlobal("Worker", TestWorker);
    setWorldRole(world, WorldRole.Page);
    const surface = makeSurface(23);
    world.spawn(GroundTrait({ surface }));
    const page = await create(<Page world={world} />);
    try {
        const worker = workers.at(-1);
        expect(worker).toBeDefined();
        expect(worker?.postMessage).toHaveBeenCalledExactlyOnceWith({
            sites: { map: surface.map, terrain: surface.terrain },
        });
        expect(held()).toBe(true);
        expect(findKeptPageScatter(world)?.sites ?? []).toEqual([]);
        expect(page.scene.children[0]?.instance.name).toBe("");

        const sites = listOnPage(surface);
        await act(async () => worker?.reply({ sites }));
        expect(findKeptPageScatter(world)?.sites).toEqual(
            expectedScatter(surface),
        );
        expect(page.scene.children[0]?.instance.name.split(",")).toContain(
            "test-trunk",
        );
        expect(worker?.terminate).toHaveBeenCalledOnce();
        expect(held()).toBe(false);
    } finally {
        await page.unmount();
    }
});

test("lists synchronously when the first surface is replaced before its answer", async ({
    world,
}) => {
    vi.stubGlobal("Worker", TestWorker);
    setWorldRole(world, WorldRole.Page);
    const oldSurface = makeSurface(23);
    const ground = world.spawn(GroundTrait({ surface: oldSurface }));
    const page = await create(<Page world={world} />);
    try {
        const oldWorker = workers.at(-1);
        const newSurface = makeSurface(24);
        await act(async () =>
            setTraitForTest(ground, GroundTrait, { surface: newSurface }),
        );
        expect(oldWorker).toBeDefined();
        expect(oldWorker?.terminate).toHaveBeenCalledOnce();
        expect(workers.at(-1)).toBe(oldWorker);
        expect(findKeptPageScatter(world)?.sites).toEqual(
            expectedScatter(newSurface),
        );
        expect(held()).toBe(false);
        const mark = vi.spyOn(performance, "mark");
        await act(async () =>
            oldWorker?.reply({ sites: listOnPage(oldSurface) }),
        );
        expect(mark).not.toHaveBeenCalled();
        expect(findKeptPageScatter(world)?.sites).toEqual(
            expectedScatter(newSurface),
        );
        expect(held()).toBe(false);
    } finally {
        await page.unmount();
    }
});

test("keeps the scatter available through material and height edits after the first answer", async ({
    world,
}) => {
    vi.stubGlobal("Worker", TestWorker);
    setWorldRole(world, WorldRole.Page);
    const surface = makeSurface(23, 256);
    const ground = world.spawn(GroundTrait({ surface }));
    const page = await create(<Page world={world} />);
    try {
        const worker = workers.at(-1);
        await act(async () => worker?.reply({ sites: listOnPage(surface) }));
        expect(findKeptPageScatter(world)?.sites).toEqual(
            expectedScatter(surface),
        );
        expect(held()).toBe(false);
        const workerCount = workers.length;
        const paints = {
            size: surface.size,
            cell: surface.cell,
            materials: ["dirt"],
            paint: Array.from({ length: surface.segments }, () =>
                Array(surface.segments).fill("0").join(" "),
            ),
        };
        const materialEdit = createGroundSurface(surface.map, paints);
        const heightEdit = createGroundSurface(surface.map, {
            ...paints,
            height: Array.from({ length: surface.segments + 1 }, () =>
                Array(surface.segments + 1)
                    .fill("3")
                    .join(" "),
            ),
        });
        expect(listOnPage(heightEdit)[0]?.y).toBeCloseTo(
            (listOnPage(surface)[0]?.y ?? Number.NaN) + 3,
        );
        vi.mocked(useLoadingHold).mockClear();
        vi.mocked(keepPageScatter).mockClear();
        for (const replacement of [materialEdit, heightEdit, surface]) {
            await act(async () =>
                setTraitForTest(ground, GroundTrait, { surface: replacement }),
            );
            expect
                .soft(findKeptPageScatter(world)?.sites)
                .toEqual(expectedScatter(replacement));
            expect.soft(held()).toBe(false);
        }
        expect.soft(workers).toHaveLength(workerCount);
        expect
            .soft(useLoadingHold)
            .not.toHaveBeenCalledWith("the forest's gathering sites", true);
        const published = vi
            .mocked(keepPageScatter)
            .mock.calls.map(([, scatter]) => scatter.sites);
        expect(published).toEqual(
            [materialEdit, heightEdit, surface].map(expectedScatter),
        );
    } finally {
        await page.unmount();
    }
});

test.for([
    [
        "reports an error",
        (worker: InstanceType<typeof TestWorker>) =>
            worker.reply({ error: "job failed" }),
    ],
    [
        "sends a malformed reply",
        (worker: InstanceType<typeof TestWorker>) =>
            worker.reply({ sites: null }),
    ],
    [
        "cannot deliver a reply",
        (worker: InstanceType<typeof TestWorker>) => worker.onmessageerror?.(),
    ],
    ["times out", () => vi.advanceTimersByTime(120_000)],
] as const)(
    "lists on the page in a later task when the worker %s",
    async ([, fail], { world }) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        vi.stubGlobal("Worker", TestWorker);
        const warn = vi
            .spyOn(console, "warn")
            .mockImplementation(() => undefined);
        setWorldRole(world, WorldRole.Page);
        const surface = makeSurface(23);
        world.spawn(GroundTrait({ surface }));
        const page = await create(<Page world={world} />);
        try {
            const worker = workers.at(-1);
            expect(worker).toBeDefined();
            if (!worker) return;
            await act(async () => fail(worker));
            expect(held()).toBe(true);
            expect(findKeptPageScatter(world)?.sites ?? []).toEqual([]);
            expect(
                warn.mock.calls.filter(([message]) =>
                    String(message).startsWith(
                        "Last Light's sites worker failed.",
                    ),
                ),
            ).toHaveLength(1);
            await act(async () => vi.runAllTimersAsync());
            expect(findKeptPageScatter(world)?.sites).toEqual(
                expectedScatter(surface),
            );
            expect(held()).toBe(false);
            expect(worker.terminate).toHaveBeenCalledOnce();
        } finally {
            await page.unmount();
        }
    },
);

test("lists synchronously when the page lacks a worker", async ({ world }) => {
    vi.stubGlobal("Worker", undefined);
    setWorldRole(world, WorldRole.Page);
    const surface = makeSurface(23);
    world.spawn(GroundTrait({ surface }));
    const page = await create(<Page world={world} />);
    try {
        expect(workers).toHaveLength(0);
        expect(held()).toBe(false);
        expect(findKeptPageScatter(world)?.sites).toEqual(
            expectedScatter(surface),
        );
    } finally {
        await page.unmount();
    }
});

test("does not allocate a second tree index for the page's aim radius", async ({
    world,
}) => {
    vi.stubGlobal("Worker", TestWorker);
    setWorldRole(world, WorldRole.Page);
    const surface = makeSurface(23);
    world.spawn(GroundTrait({ surface }));
    const extraTree = placeGatherTree(
        placeSite(extra[0], (x, z) => surface.readHeightAt({ x, z })),
        (x, z) => surface.readHeightAt({ x, z }),
    );
    if (!extraTree) throw new Error("Expected the hand-placed tree to stand.");
    const page = await create(<Page world={world} />);
    let radiusEntries = 0;
    const remember = Map.prototype.set;
    // oxlint-disable-next-line eslint/no-extend-native -- Observe existing caches without retaining their keys in production. Restored below.
    Map.prototype.set = function (key, value) {
        if (key === extraTree.id && value === extraTree.radius) radiusEntries++;
        return remember.call(this, key, value);
    };
    try {
        await act(async () =>
            workers.at(-1)?.reply({ sites: listOnPage(surface) }),
        );
        expect(page.scene.children[0]?.instance.name.split(",")).toContain(
            extraTree.id,
        );
        expect(radiusEntries).toBe(0);
    } finally {
        // oxlint-disable-next-line eslint/no-extend-native -- Restore the native method after the observation.
        Map.prototype.set = remember;
        await page.unmount();
    }
});

test("click aims at the marked tree's current model radius rather than the fallback radius", async ({
    world,
}) => {
    captureAim = true;
    vi.stubGlobal("Worker", TestWorker);
    setWorldRole(world, WorldRole.Page);
    const surface = makeSurface(23);
    const ground = world.spawn(GroundTrait({ surface }));
    const makeSites = (height: number) => [
        placeSite(
            {
                id: "front-tree",
                kind: NodeKind.MarkedTree,
                x: 10,
                z: 10,
                tree: { height, age: 0.8, pick: 0.3 },
            },
            () => 0,
        ),
        placeSite(
            {
                id: "rear-tree",
                kind: NodeKind.MarkedTree,
                x: 10.8,
                z: 11.2,
                tree: { height: 24, age: 0.8, pick: 0.3 },
            },
            () => 0,
        ),
    ];
    const body = world.spawn(TransformTrait);
    setTraitForTest(body, TransformTrait, (previous) => ({
        ...previous,
        position: new Vector3(10.5, 0, 10.6),
    }));
    const clickAt = (offset: number) => {
        if (!capturedAim)
            throw new Error("Gathering's click view did not mount.");
        const target = capturedAim(
            new Ray(new Vector3(10 + offset, 1, 5), new Vector3(0, 0, 1)),
            body,
        );
        return target && "id" in target ? target.id : null;
    };
    const page = await create(<Page world={world} />);
    try {
        const sites = makeSites(36);
        const front = placeGatherTree(sites[0], () => 0);
        // The ray at 0.65 misses the fallback 0.55 m cylinder but hits this tree.
        expect(front?.radius).toBeGreaterThan(0.65);
        expect(front?.radius).toBeLessThan(1.2);
        await act(async () => workers.at(-1)?.reply({ sites }));
        expect(clickAt(0.65)).toBe("front-tree");
        expect(clickAt(1.2)).toBe("rear-tree");

        const replacement = makeSurface(24);
        vi.mocked(listForestSitesOn).mockReturnValue(makeSites(8));
        await act(async () =>
            setTraitForTest(ground, GroundTrait, { surface: replacement }),
        );
        expect(clickAt(0.65)).toBe("rear-tree");
        expect(clickAt(0.1)).toBe("front-tree");
    } finally {
        await page.unmount();
    }
});
