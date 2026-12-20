// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useSettings, WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { afterEach, expect, vi } from "vitest";
import {
    PlantSweep,
    plantSound,
    playPlanting,
} from "../../src/lantern/PlantSweep";
import {
    endPlantingBeat,
    findPlantingBeat,
    readSweepArrival,
    startPlantingBeat,
    sweepEndSeconds,
} from "../../src/lantern/sweepBeat";

//  A lantern's planting on the page that takes it: its sound once from
//  where it stands, then a ring of embers that runs out and fades on the
//  planting's beat. `test/lantern/LanternView.test.tsx` checks which
//  lanterns the page takes a planting for, and the view's clock.

const sounds = vi.hoisted(() => [] as { url: string; position: unknown }[]);
const embers = vi.hoisted(() => ({ count: 0 }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: (url: string, options: { position?: unknown }) => {
        sounds.push({ url, position: options.position });
        return { stop: () => undefined };
    },
    useParticles: () => ({
        spawn: () => {
            embers.count++;
        },
        follow: () => ({ stop: () => undefined }),
    }),
}));

afterEach(() => {
    sounds.length = 0;
    embers.count = 0;
    useSettings.setState({ reducedMotion: null });
});

const at = { x: 4, y: 0, z: -2 };

it("plays the planting's sound from the lantern's foot and starts its beat there", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const beat = playPlanting(world, at);
    expect(sounds).toEqual([
        { url: plantSound, position: [at.x, at.y + 0.3, at.z] },
    ]);
    expect(beat).toBeDefined();
    expect(findPlantingBeat(world, at.x, at.z)).toBe(beat);
    expect(beat?.seconds).toBe(0);
});

it("plays the sound and starts no beat for a player who asked for less motion, so the land draws cleared", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    useSettings.setState({ reducedMotion: true });
    expect(playPlanting(world, at)).toBeNull();
    expect(sounds).toHaveLength(1);
    expect(findPlantingBeat(world, at.x, at.z)).toBeUndefined();
});

it("draws its ring of embers on the beat's seconds, from the flame's catch to its fade, and moves the beat not at all", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const beat = startPlantingBeat(world, at.x, at.z);
    const renderer = await create(
        <WorldProvider world={world}>
            <PlantSweep at={at} beat={beat} />
        </WorldProvider>,
    );
    const ring = () =>
        renderer.scene.findAll(
            (node) => node.instance.name === "plant-ember-ring",
        )[0]?.instance;
    try {
        await act(() => renderer.advanceFrames(3, 1 / 30));
        //  Unlit while the flame has not caught, and the beat stands where
        //  the lantern's view left it.
        expect(ring()?.visible).toBe(false);
        expect(beat.seconds).toBe(0);
        beat.seconds = readSweepArrival(10, 20);
        await act(() => renderer.advanceFrames(1, 1 / 30));
        expect(ring()?.visible).toBe(true);
        expect(embers.count).toBeGreaterThan(0);
        beat.seconds = sweepEndSeconds;
        await act(() => renderer.advanceFrames(1, 1 / 30));
        expect(ring()?.visible).toBe(false);
        expect(beat.seconds).toBe(sweepEndSeconds);
    } finally {
        endPlantingBeat(world, beat);
        await renderer.unmount();
    }
});
