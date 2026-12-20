// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import type { Object3D } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePetalFall, type PetalFallOptions } from "../../src/farm/petalFall";

//  The engine's follow and its handle are pinned by their own tests; the
//  mock counts each handle's stops, since a second stop orphans an emitter.

const stops = new Map<Object3D, number>();
const playing = () => [...stops.values()].filter((count) => count === 0);

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useParticles: () => ({
        spawn: () => undefined,
        follow: (_effect: unknown, parent: Object3D) => {
            stops.set(parent, 0);
            return {
                stop: () => stops.set(parent, (stops.get(parent) ?? 0) + 1),
            };
        },
    }),
}));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
    vi.useRealTimers();
    stops.clear();
});

const fall = {
    at: { x: 1, y: 2, z: 3 },
    seconds: 2,
} satisfies PetalFallOptions;

async function mountFall() {
    let start: (options: PetalFallOptions) => void = () => undefined;
    function Falls() {
        start = usePetalFall();
        return null;
    }
    const renderer = await create(<Falls />);
    const anchors = () => renderer.scene.instance.children;
    return {
        renderer,
        start: (options: PetalFallOptions) => start(options),
        anchors,
    };
}

it("stops each fall once after its seconds and takes its anchor out", async () => {
    const { start, anchors, renderer } = await mountFall();
    for (let step = 0; step < 3; step += 1) start(fall);
    expect(playing()).toHaveLength(3);
    expect(anchors()).toHaveLength(3);
    expect(anchors()[0].position.toArray()).toEqual([1, 2, 3]);
    vi.advanceTimersByTime(fall.seconds * 1000);
    expect(anchors()).toHaveLength(0);
    vi.advanceTimersByTime(60_000);
    await renderer.unmount();
    expect([...stops.values()]).toEqual([1, 1, 1]);
});

it("ends every fall still playing as its view leaves", async () => {
    const { start, renderer } = await mountFall();
    start(fall);
    const scene = renderer.scene.instance;
    await act(async () => renderer.unmount());
    vi.advanceTimersByTime(60_000);
    expect([...stops.values()]).toEqual([1]);
    expect(scene.children).toHaveLength(0);
});
