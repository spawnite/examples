// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useThree } from "@react-three/fiber";
import type { Mesh } from "three";
import {
    useSettings,
    WorldProvider,
    type InstancedModelProps,
} from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { afterEach, expect, vi } from "vitest";
import { ClearingShrink } from "../../src/forest/ClearingShrink";
import type { Clearing } from "../../src/gathering/clearing";
import { PlantSweep } from "../../src/lantern/PlantSweep";
import {
    beatGraceSeconds,
    burnSeconds,
    endPlantingBeat,
    readSweepArrival,
    startPlantingBeat,
    type PlantingBeat,
} from "../../src/lantern/sweepBeat";

//  A planting's clearing burns each young copy on the land as the
//  planting's ring of embers reaches it, on the planting's beat.

//  Where each ember burst played, as the page's particles take it, and
//  each draw of a shrink set, with whether it conceals, whether it is
//  ground cover and where its first copy stands.
const bursts = vi.hoisted(() => [] as unknown[]);
const mounts = vi.hoisted(() => ({
    count: 0,
    marks: [] as {
        conceals: boolean;
        groundCover: boolean;
        at: number | undefined;
    }[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { useEffect } = await import("react");
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        playSound: () => ({ stop: () => undefined }),
        useParticles: () => ({
            spawn: (_effect: unknown, { at }: { at: unknown }) =>
                bursts.push(at),
            follow: () => ({ stop: () => undefined }),
        }),
        InstancedModel: ({ instances, ...props }: InstancedModelProps) => {
            mounts.marks.push({
                conceals: "conceals" in props && props.conceals === true,
                groundCover: props.groundCover === true,
                at: instances[0]?.position[0],
            });
            useEffect(() => {
                mounts.count += 1;
            }, []);
            return (
                <>
                    {instances.map(({ position, scale }) => (
                        <mesh
                            key={position[0]}
                            name={`growth-${position[0]}`}
                            position={position}
                            scale={scale}
                        />
                    ))}
                </>
            );
        },
    };
});

afterEach(() => {
    bursts.length = 0;
    useSettings.setState({ reducedMotion: null });
});

/** Steps `page` to `seconds` from the start in frames of a tenth at most,
 *  moving each of `beats`' clocks with the frames as its planting's view
 *  does. A beat pushed later moves from then on. */
function createStepper(
    page: Awaited<ReturnType<typeof create>>,
    beats: PlantingBeat[] = [],
) {
    let at = 0;
    return async (seconds: number) => {
        while (at < seconds - 1e-9) {
            const step = Math.min(0.1, seconds - at);
            for (const beat of beats) beat.seconds += step;
            await act(() => page.advanceFrames(1, step));
            at += step;
        }
    };
}

it("burns each copy down at its foot as its planting's ring of embers reaches it, nearer first, and unmounts the completed clearing", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const beat = startPlantingBeat(world, 0, 0);
    let subscribers: () => number = () => -1;
    function WatchFrames() {
        const internal = useThree((state) => state.internal);
        subscribers = () => internal.subscribers.length;
        return null;
    }
    const renderer = await create(
        <WorldProvider world={world}>
            <WatchFrames />
            <ClearingShrink
                change={1}
                clearings={[{ x: 0, z: 0, radius: 20 }]}
                fresh={[{ x: 0, z: 0, radius: 20 }]}
                sets={[
                    {
                        id: "spruce",
                        model: "assets/forest/spruce-a.glb",
                        instances: [
                            { position: [1, 2, 0], scale: [2, 3, 4] },
                            { position: [19, 2, 0], scale: 2 },
                        ],
                    },
                ]}
            />
        </WorldProvider>,
    );
    const near = readSweepArrival(1, 20);
    const far = readSweepArrival(19, 20);
    const stepTo = createStepper(renderer, [beat]);
    try {
        expect(subscribers()).toBe(1);
        await act(() => renderer.advanceFrames(1, 0));
        await stepTo(near - 0.01);
        expect(
            renderer.scene.findByProps({ name: "growth-1" }).instance.scale.y,
        ).toBe(3);
        expect(bursts).toHaveLength(0);

        await stepTo(near + burnSeconds / 2);
        const nearCopy = renderer.scene.findByProps({
            name: "growth-1",
        }).instance;
        expect(nearCopy.scale.y).toBeLessThan(3);
        //  Its height goes faster than its width, into its own foot.
        expect(nearCopy.scale.y / 3).toBeLessThan(nearCopy.scale.x / 2);
        expect(
            nearCopy.getWorldPosition(nearCopy.position.clone()).y,
        ).toBeCloseTo(2);
        expect(
            renderer.scene.findByProps({ name: "growth-19" }).instance.scale.y,
        ).toBe(2);
        expect(bursts).toEqual([[1, 2.5, 0]]);

        await stepTo(near + burnSeconds + 0.05);
        expect(
            renderer.scene.findAllByProps({ name: "growth-1" }),
        ).toHaveLength(0);
        expect(
            renderer.scene.findAllByProps({ name: "growth-19" }),
        ).toHaveLength(1);

        await stepTo(far + burnSeconds + 0.05);
        expect(
            renderer.scene.findAllByProps({ name: "growth-19" }),
        ).toHaveLength(0);
        expect(bursts).toEqual([
            [1, 2.5, 0],
            [19, 2.5, 0],
        ]);
        expect(subscribers()).toBe(0);
    } finally {
        endPlantingBeat(world, beat);
        await renderer.unmount();
    }
});

it("reads its planting's clock, not its own frames, so a burn that starts late still meets the ring", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const beat = startPlantingBeat(world, 0, 0);
    beat.seconds = readSweepArrival(10, 20) - 0.05;
    const page = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home],
            fresh: [home],
            copyAt: 10,
        }),
    );
    try {
        await act(() => page.advanceFrames(1, 0));
        const copy = () => page.scene.findAllByProps({ name: "growth-10" });
        expect(copy()[0]?.instance.scale.y).toBe(1);
        await createStepper(page, [beat])(0.15);
        expect(copy()[0]?.instance.scale.y).toBeLessThan(1);
    } finally {
        endPlantingBeat(world, beat);
        await page.unmount();
    }
});

it("draws the land cleared, with no burn, where no planting plays on this page within the grace, as after a resync", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const page = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home],
            fresh: [home],
            copyAt: 1,
        }),
    );
    try {
        await act(() => page.advanceFrames(1, 0));
        const stepTo = createStepper(page);
        //  Whole and still while it waits for its planting.
        await stepTo(beatGraceSeconds - 0.05);
        expect(
            page.scene.findByProps({ name: "growth-1" }).instance.scale.y,
        ).toBe(1);
        await stepTo(beatGraceSeconds + 0.1);
        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(0);
        expect(bursts).toEqual([]);
    } finally {
        await page.unmount();
    }
});

it("burns from its planting's own seconds where the beat starts within the grace", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const page = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home],
            fresh: [home],
            copyAt: 1,
        }),
    );
    const beats: PlantingBeat[] = [];
    const stepTo = createStepper(page, beats);
    try {
        await act(() => page.advanceFrames(1, 0));
        await stepTo(0.3);
        //  The lantern's view takes the planting a few frames late, its
        //  beat already into the ring's run.
        const beat = startPlantingBeat(world, home.x, home.z);
        beat.seconds = readSweepArrival(1, 20) + burnSeconds / 2;
        beats.push(beat);
        await stepTo(0.35);
        const copy = page.scene.findByProps({ name: "growth-1" }).instance;
        expect(copy.scale.y).toBeGreaterThan(0);
        expect(copy.scale.y).toBeLessThan(0.6);
        expect(bursts).toEqual([[1, 0.5, 0]]);
    } finally {
        for (const beat of beats) endPlantingBeat(world, beat);
        await page.unmount();
    }
});

it("draws the land cleared at once for a player who asked for less motion, and when its planting's view goes", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    useSettings.setState({ reducedMotion: true });
    const still = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home],
            fresh: [home],
            copyAt: 1,
        }),
    );
    try {
        await act(() => still.advanceFrames(2, 1 / 30));
        expect(still.scene.findAllByProps({ name: "growth-1" })).toHaveLength(
            0,
        );
    } finally {
        await still.unmount();
    }
    useSettings.setState({ reducedMotion: null });
    const beat = startPlantingBeat(world, 0, 0);
    const page = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home],
            fresh: [home],
            copyAt: 19,
        }),
    );
    try {
        await act(() => page.advanceFrames(1, 0));
        await createStepper(page, [beat])(0.5);
        expect(page.scene.findAllByProps({ name: "growth-19" })).toHaveLength(
            1,
        );
        endPlantingBeat(world, beat);
        await act(() => page.advanceFrames(1, 0.05));
        expect(page.scene.findAllByProps({ name: "growth-19" })).toHaveLength(
            0,
        );
    } finally {
        await page.unmount();
    }
});

it("burns each sapling as its planting's ring of embers reaches it, on the one beat both read", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const beat = startPlantingBeat(world, 0, 0);
    const page = await create(
        <WorldProvider world={world}>
            <PlantSweep at={{ x: 0, y: 0, z: 0 }} beat={beat} />
            <ClearingShrink
                change={1}
                clearings={[home]}
                fresh={[home]}
                sets={[
                    {
                        id: "spruce",
                        model: "assets/forest/spruce-a.glb",
                        instances: [{ position: [10, 0, 0] }],
                    },
                ]}
            />
        </WorldProvider>,
    );
    try {
        const frame = 1 / 30;
        let seconds = 0;
        let burntAt: number | undefined;
        let front: number | undefined;
        while (seconds < 3 && burntAt === undefined) {
            //  The beat moves with the frame, as the lantern's view moves it.
            beat.seconds += frame;
            await act(() => page.advanceFrames(1, frame));
            seconds += frame;
            const copy = page.scene.findAllByProps({ name: "growth-10" })[0];
            if (!copy || copy.instance.scale.y < 1) {
                burntAt = seconds;
                //  The ring's front, its middle band, as drawn this frame.
                const ring = page.scene.findAll(
                    (node) => node.instance.name === "plant-ember-ring",
                )[0]?.instance as Mesh | undefined;
                front = ring?.visible
                    ? ring.geometry.getAttribute("position").getX(1)
                    : undefined;
            }
        }
        //  Within a couple of frames of the ring's arrival 10 m out,
        //  counted from the planting's first frame.
        expect(burntAt).toBeGreaterThan(readSweepArrival(10, 20) - 2 * frame);
        expect(burntAt).toBeLessThan(readSweepArrival(10, 20) + 3 * frame);
        //  The drawn ring stands at the copy as it starts to burn, within
        //  the front's travel over a frame or two.
        expect(front).toBeGreaterThan(9);
        expect(front).toBeLessThan(11.2);
    } finally {
        endPlantingBeat(world, beat);
        await page.unmount();
    }
});

interface ClearingUpdate {
    change: number;
    clearings: readonly Clearing[];
    fresh: readonly Clearing[];
    copyAt?: number;
    /** The cleared set's id, a kept one's or not. */
    setId?: string;
}

const home = { x: 0, z: 0, radius: 20 };
const neighbour = { x: 60, z: 0, radius: 20 };

const spruce = { id: "spruce", model: "assets/forest/spruce-a.glb" };

function drawClearing(
    world: World,
    { clearings, fresh, change, copyAt, setId = "spruce" }: ClearingUpdate,
    kept?: readonly (typeof spruce)[],
) {
    return (
        <WorldProvider world={world}>
            <ClearingShrink
                fresh={fresh}
                change={change}
                clearings={clearings}
                kept={kept}
                sets={
                    copyAt === undefined
                        ? []
                        : [
                              {
                                  id: setId,
                                  model: "assets/forest/spruce-a.glb",
                                  instances: [{ position: [copyAt, 0, 0] }],
                              },
                          ]
                }
            />
        </WorldProvider>
    );
}

it("keeps the first clearing shrinking when another home is planted", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const first = startPlantingBeat(world, home.x, home.z);
    const page = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home],
            fresh: [home],
            copyAt: 1,
        }),
    );
    try {
        await act(() => page.advanceFrames(1, 0));
        //  Into the first copy's burn: the ring reaches it 1 m out.
        const beats = [first];
        const stepTo = createStepper(page, beats);
        await stepTo(readSweepArrival(1, 20) + 0.05);
        const burning = page.scene.findByProps({ name: "growth-1" }).instance;
        const scale = burning.scale.y;
        const second = startPlantingBeat(world, neighbour.x, neighbour.z);
        beats.push(second);

        await page.update(
            drawClearing(world, {
                change: 2,
                clearings: [home, neighbour],
                fresh: [neighbour],
                copyAt: 61,
            }),
        );
        await stepTo(readSweepArrival(1, 20) + 0.15);
        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(1);
        expect(burning.scale.y).toBeLessThan(scale);
        expect(
            page.scene.findByProps({ name: "growth-61" }).instance.scale.y,
        ).toBe(1);
        endPlantingBeat(world, second);
    } finally {
        endPlantingBeat(world, first);
        await page.unmount();
    }
});

it("ends an active clearing only when its own home packs", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const beat = startPlantingBeat(world, home.x, home.z);
    const page = await create(
        drawClearing(world, {
            change: 1,
            clearings: [home, neighbour],
            fresh: [home],
            copyAt: 1,
        }),
    );
    try {
        await page.update(
            drawClearing(world, {
                change: 2,
                clearings: [home],
                fresh: [],
            }),
        );
        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(1);
        await page.update(
            drawClearing(world, { change: 3, clearings: [], fresh: [] }),
        );
        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(0);
    } finally {
        endPlantingBeat(world, beat);
        await page.unmount();
    }
});

it("hands a kept set each planting's copies, mounting nothing, and merges two plantings in it", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const page = await create(
        drawClearing(world, { change: 0, clearings: [], fresh: [] }, [spruce]),
    );
    const near = readSweepArrival(1, 20);
    const beats: PlantingBeat[] = [];
    const stepTo = createStepper(page, beats);
    try {
        const before = mounts.count;
        beats.push(startPlantingBeat(world, home.x, home.z));
        await page.update(
            drawClearing(
                world,
                { change: 1, clearings: [home], fresh: [home], copyAt: 1 },
                [spruce],
            ),
        );
        await act(() => page.advanceFrames(1, 0));
        await stepTo(near + 0.05);
        const first = page.scene.findByProps({ name: "growth-1" }).instance;
        const scale = first.scale.y;
        expect(scale).toBeLessThan(1);
        //  A second home planted while the first shrinks: both in the set.
        beats.push(startPlantingBeat(world, neighbour.x, neighbour.z));
        await page.update(
            drawClearing(
                world,
                {
                    change: 2,
                    clearings: [home, neighbour],
                    fresh: [neighbour],
                    copyAt: 61,
                },
                [spruce],
            ),
        );
        await stepTo(near + 0.15);
        expect(first.scale.y).toBeLessThan(scale);
        expect(
            page.scene.findByProps({ name: "growth-61" }).instance.scale.y,
        ).toBe(1);
        expect(mounts.count).toBe(before);
        await stepTo(near + 0.15 + near + burnSeconds + 0.1);
        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(0);
        expect(page.scene.findAllByProps({ name: "growth-61" })).toHaveLength(
            0,
        );
        expect(mounts.count).toBe(before);
    } finally {
        for (const beat of beats) endPlantingBeat(world, beat);
        await page.unmount();
    }
});

it("draws every shrink set concealing from its mount, kept or new, so no set's role turns as its copies fill and shrink", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    mounts.marks.length = 0;
    const page = await create(
        drawClearing(world, { change: 0, clearings: [], fresh: [] }, [spruce]),
    );
    const beats: PlantingBeat[] = [];
    const stepTo = createStepper(page, beats);
    try {
        //  The kept set fills, then a planting whose set no kept one
        //  names mounts its own beside it.
        beats.push(startPlantingBeat(world, home.x, home.z));
        await page.update(
            drawClearing(
                world,
                { change: 1, clearings: [home], fresh: [home], copyAt: 1 },
                [spruce],
            ),
        );
        await act(() => page.advanceFrames(1, 0));
        await stepTo(readSweepArrival(1, 20) + 0.05);
        beats.push(startPlantingBeat(world, neighbour.x, neighbour.z));
        await page.update(
            drawClearing(
                world,
                {
                    change: 2,
                    clearings: [home, neighbour],
                    fresh: [neighbour],
                    copyAt: 61,
                    setId: "pine",
                },
                [spruce],
            ),
        );
        await act(() => page.advanceFrames(1, 0));
        await stepTo(readSweepArrival(1, 20) + 0.15);

        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(1);
        expect(page.scene.findAllByProps({ name: "growth-61" })).toHaveLength(
            1,
        );
        //  Each draw of either set, empty or not, conceals.
        expect(mounts.marks.map(({ at }) => at)).toEqual(
            expect.arrayContaining([undefined, 1, 61]),
        );
        expect(mounts.marks.every(({ conceals }) => conceals)).toBe(true);
    } finally {
        for (const beat of beats) endPlantingBeat(world, beat);
        await page.unmount();
    }
});

it("draws a planting's copies in the commit that brings it, rendering the kept set once, and parts each shrink set as ground cover as its young set is, so a clearing that hid a copy still hides it", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    //  The young growth's look, ground cover as it stands outside the
    //  clearings.
    const young = {
        ...spruce,
        groundCover: true as const,
        collider: false as const,
    };
    const draw = (update: ClearingUpdate) => (
        <WorldProvider world={world}>
            <ClearingShrink
                change={update.change}
                clearings={update.clearings}
                fresh={update.fresh}
                kept={[young]}
                sets={
                    update.copyAt === undefined
                        ? []
                        : [
                              {
                                  ...young,
                                  id: update.setId ?? "spruce",
                                  instances: [
                                      { position: [update.copyAt, 0, 0] },
                                  ],
                              },
                          ]
                }
            />
        </WorldProvider>
    );
    const page = await create(draw({ change: 0, clearings: [], fresh: [] }));
    try {
        mounts.marks.length = 0;
        await page.update(
            draw({ change: 1, clearings: [home], fresh: [home], copyAt: 1 }),
        );
        //  One render of the kept set, holding the copy at full size.
        expect(mounts.marks.map(({ at }) => at)).toEqual([1]);
        expect(mounts.marks[0].groundCover).toBe(true);
        expect(
            page.scene.findByProps({ name: "growth-1" }).instance.scale.y,
        ).toBe(1);
        await act(() => page.advanceFrames(1, 0));
        await act(() => page.advanceFrames(1, 0.1));
        //  A set no kept one names mounts its own, as ground cover too.
        mounts.marks.length = 0;
        await page.update(
            draw({
                change: 2,
                clearings: [home, neighbour],
                fresh: [neighbour],
                copyAt: 61,
                setId: "pine",
            }),
        );
        const pine = mounts.marks.filter(({ at }) => at === 61);
        expect(pine.length).toBeGreaterThan(0);
        expect(pine.every(({ groundCover }) => groundCover)).toBe(true);
    } finally {
        await page.unmount();
    }
});

it("takes a packed home's copies away mid-burn while another home's burn goes on in the same kept set, mounting nothing", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const draw = (update: {
        change: number;
        clearings: readonly Clearing[];
        fresh: readonly Clearing[];
        copyAt?: number;
    }) => drawClearing(world, update, [spruce]);
    const page = await create(draw({ change: 0, clearings: [], fresh: [] }));
    const beats: PlantingBeat[] = [];
    const stepTo = createStepper(page, beats);
    const near = readSweepArrival(1, 20);
    try {
        beats.push(startPlantingBeat(world, home.x, home.z));
        await page.update(
            draw({ change: 1, clearings: [home], fresh: [home], copyAt: 1 }),
        );
        await act(() => page.advanceFrames(1, 0));
        await stepTo(0.2);
        beats.push(startPlantingBeat(world, neighbour.x, neighbour.z));
        await page.update(
            draw({
                change: 2,
                clearings: [home, neighbour],
                fresh: [neighbour],
                copyAt: 61,
            }),
        );
        const before = mounts.count;
        //  Both burn, the first ahead of the second.
        await stepTo(near + 0.25);
        const second = page.scene.findByProps({ name: "growth-61" }).instance;
        const first = page.scene.findByProps({ name: "growth-1" }).instance;
        expect(first.scale.y).toBeLessThan(second.scale.y);
        expect(second.scale.y).toBeLessThan(1);
        const secondScale = second.scale.y;
        //  The first home packs halfway through its burn.
        await page.update(
            draw({ change: 3, clearings: [neighbour], fresh: [] }),
        );
        expect(page.scene.findAllByProps({ name: "growth-1" })).toHaveLength(0);
        await stepTo(near + 0.3);
        expect(
            page.scene.findByProps({ name: "growth-61" }).instance.scale.y,
        ).toBeLessThan(secondScale);
        expect(mounts.count).toBe(before);
    } finally {
        for (const beat of beats) endPlantingBeat(world, beat);
        await page.unmount();
    }
});
