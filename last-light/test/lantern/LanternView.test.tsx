// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    PointLightObject,
    useLoading,
    useSettings,
    WorldProvider,
} from "@spawnite/engine";
import {
    CaughtUpTrait,
    createQuery,
    emitEvent,
    readGameSeconds,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { StrictMode, useEffect, useState, type Ref } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LanternView } from "../../src/lantern/LanternView";
import {
    addFuel,
    LanternTrait,
    readTankSeconds,
} from "../../src/lantern/lantern";
import { setGroupRecord } from "../../src/group/group";
import {
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    nightSeconds,
} from "../../src/night/clock";
import { DeepSound } from "../../src/deep/sounds";
import { openNight } from "../night/scene";
import { lanternWarmth } from "@spawnite/assets/sounds";
import { changeTickRate, drainEvents } from "@spawnite/engine/testing";
import { drawPosesForTest } from "@spawnite/engine/testing/page";
import { EmberBankedEvent } from "../../src/night/embers";
import { LanternRaisedEvent, raiseLevel } from "../../src/lantern/levels";
import { riseLeadSeconds, riseSwellSeconds } from "../../src/lantern/riseBeat";
import { useResultCardShowing } from "../../src/hud/resultCard";
import { keepWaitingResults } from "../../src/hud/waitingResults";
import { SiegeTrait } from "../../src/night/siege";
import {
    bankArrivalSeconds,
    bankTrailSeconds,
} from "../../src/lantern/feedBeat";
import { plantSound } from "../../src/lantern/PlantSweep";
import { readPostRise } from "../../src/lantern/plantBeat";
import { findPlantingBeat, plantSweep } from "../../src/lantern/sweepBeat";
import { StandIn } from "../standIn";

//  A lantern answers its feed on every page that draws it: the flame
//  stands taller and its light burns brighter a moment, then settle, and
//  the feed's sound plays from the lantern.

const played = vi.hoisted(() => [] as { sound: string; position: unknown }[]);
//  Each warm bed the lantern registers, caught as it draws.
const beds = vi.hoisted(() => [] as { url: string }[]);
//  Each sound the engine plays, as its planting plays one.
const sounds = vi.hoisted(() => [] as { url: string; position: unknown }[]);
vi.mock("../../src/deep/sounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/deep/sounds")>()),
    playDeepSound: (sound: string, position?: unknown) =>
        played.push({ sound, position }),
}));

//  The flame a plain card; a node test has no image to load its atlas.
//  The module's other exports stay its own.
vi.mock("../../src/lantern/PaintedFlame", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/lantern/PaintedFlame")
    >()),
    PaintedFlame: () => <mesh name="flame" />,
}));

//  The lamp's light a bare light object: its pool is the Game's, which a
//  view test does not mount.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        AmbienceZone: (props: { url: string }) => {
            beds.push(props);
            return null;
        },
        playSound: (url: string, options: { position?: unknown }) => {
            sounds.push({ url, position: options.position });
            return { stop: () => undefined };
        },
        useParticles: () => ({
            spawn: () => undefined,
            follow: () => ({ stop: () => undefined }),
        }),
        //  Holds whether the light is a cue on its object, which a test
        //  reads back: a Game's light pool reads the prop.
        PointLight: ({
            ref,
            intensity,
            cue,
        }: {
            ref?: Ref<InstanceType<typeof engine.PointLightObject>>;
            intensity?: number;
            cue?: boolean;
        }) => (
            <primitive
                ref={ref}
                object={Object.assign(new engine.PointLightObject(), {
                    intensity,
                    userData: { cue },
                })}
            />
        ),
    };
});

const post = new Group().add(
    new Mesh(
        new BoxGeometry(0.29, 0.29, 0.29),
        new MeshBasicMaterial({ name: "lantern-glass" }),
    ),
);
vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        () => ({ scene: post }),
    ),
);

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
    played.length = 0;
    beds.length = 0;
    sounds.length = 0;
    useResultCardShowing.setState({ isShowing: false });
    useLoading.setState({ ready: false });
});

//  A minute into the night, where a lamp throws its whole light.
const nightStart = cycleSeconds - nightSeconds + 60;
const lanternRecords = createQuery(LanternTrait);

type Rendered = Awaited<ReturnType<typeof create>>;

/** The flame's height share and the light's intensity after `frames`
 *  frames. */
async function readLamp(renderer: Rendered, frames: number) {
    await act(() => Promise.resolve());
    await renderer.advanceFrames(frames, 1 / 60);
    const flame = renderer.scene.findAll(
        (node) => node.instance.name === "flame",
    )[0]?.instance as Mesh | undefined;
    let scale = 1;
    flame?.traverseAncestors((parent) => {
        scale *= parent.scale.y;
    });
    const light = renderer.scene.findAll(
        (node) => node.instance instanceof PointLightObject,
    )[0]?.instance as PointLightObject | undefined;
    return { scale, intensity: light?.intensity ?? 0 };
}

it("swells the flame and its light as the lantern is fed, plays the feed from it, and settles", async () => {
    const night = await openNight({ second: nightStart });
    const lantern: Entity | undefined = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    //  A level-3 tank with 20 h left, so the tank has room for
    //  embers and the lamp burns above low.
    const group = lantern.get(LanternTrait)?.group;
    if (!group) throw new Error("The night's lantern has no group.");
    setGroupRecord(authority, group, { level: 3 });
    setTrait(authority, lantern, LanternTrait, {
        emptyAtSeconds: readUnixSeconds(night.world) + 20 * 3_600,
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const before = await readLamp(renderer, 2);
    expect(before.scale).toBe(1);
    expect(before.intensity).toBeGreaterThan(0);

    await act(async () => {
        addFuel(authority, lantern, 2, readUnixSeconds(night.world));
    });
    //  A still frame first, as a held page draws one: the swell waits for
    //  time to pass rather than ending.
    await act(() => Promise.resolve());
    await renderer.advanceFrames(1, 0);
    const fed = await readLamp(renderer, 10);
    expect(fed.scale).toBeGreaterThan(1.3);
    expect(fed.intensity).toBeGreaterThan(before.intensity * 1.5);
    expect(played).toEqual([
        { sound: DeepSound.Fed, position: expect.anything() },
    ]);

    const settled = await readLamp(renderer, 150);
    expect(settled.scale).toBe(1);
    expect(settled.intensity).toBeCloseTo(before.intensity, 5);
}, 60_000);

it("swells the flame and its light a step as each of its own night's banked embers reaches the lamp, on the game's clock, and plays no feed", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    const siege = spawn(authority, {
        traits: [SiegeTrait({ lantern })],
    });
    const elsewhere = spawn(authority, {
        traits: [SiegeTrait({ lantern: null })],
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const before = await readLamp(renderer, 2);
    const bank = (on: Entity) =>
        act(() => {
            emitEvent(
                authority,
                EmberBankedEvent,
                { by: null, count: 3, x: 4, y: 0, z: 0 },
                { entity: on },
            );
            drainEvents(night.world);
        });
    //  Another lantern's bank swells nothing here.
    bank(elsewhere);
    night.step(bankArrivalSeconds + 0.1);
    expect((await readLamp(renderer, 1)).scale).toBe(1);
    bank(siege);
    //  Held still while the embers fly, however many frames draw.
    expect((await readLamp(renderer, 20)).scale).toBe(1);
    night.step(bankArrivalSeconds + 0.04);
    const first = await readLamp(renderer, 1);
    expect(first.scale).toBeGreaterThan(1);
    //  Stepped up as the other two land.
    night.step(2 * bankTrailSeconds + 0.08);
    const banked = await readLamp(renderer, 1);
    expect(banked.scale).toBeGreaterThan(first.scale + 0.3);
    expect(banked.scale).toBeGreaterThan(1.8);
    expect(banked.intensity).toBeGreaterThan(before.intensity * 1.5);
    expect(played).toEqual([]);
    night.step(3);
    const settled = await readLamp(renderer, 1);
    expect(settled.scale).toBe(1);
    expect(settled.intensity).toBeCloseTo(before.intensity, 5);
}, 60_000);

it("keeps the first bank's swell when a second bank lands on it", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    const siege = spawn(authority, {
        traits: [SiegeTrait({ lantern })],
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const bank = () =>
        act(() => {
            emitEvent(
                authority,
                EmberBankedEvent,
                { by: null, count: 3, x: 4, y: 0, z: 0 },
                { entity: siege },
            );
            drainEvents(night.world);
        });
    bank();
    night.step(0.3);
    const first = (await readLamp(renderer, 1)).scale;
    expect(first).toBeGreaterThan(1.3);
    //  A second bank, whose embers are still in flight for 0.2 s.
    bank();
    for (let tenth = 0; tenth < 4; tenth++) {
        night.step(0.05);
        expect((await readLamp(renderer, 1)).scale).toBeGreaterThan(
            first - 0.05,
        );
    }
}, 60_000);

/** A drawn lantern of a level-3 home with an hour of fuel left, and its
 *  group's rise to the next level; with a stand-in body where `isDrawn`
 *  asks, so a test's draw finds a view. */
async function openRise(second: number, { isDrawn = false } = {}) {
    const night = await openNight({ second });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    const group = lantern.get(LanternTrait)?.group;
    if (!group) throw new Error("The night's lantern has no group.");
    setGroupRecord(authority, group, { level: 3 });
    setTrait(authority, lantern, LanternTrait, {
        emptyAtSeconds: readUnixSeconds(night.world) + readTankSeconds(3) / 2,
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
            {isDrawn && <StandIn entity={lantern} />}
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const before = await readLamp(renderer, 2);
    const raise = () =>
        act(() => {
            raiseLevel(
                authority,
                lantern,
                ["ada"],
                readUnixSeconds(night.world),
            );
            drainEvents(night.world);
        });
    return { night, renderer, before, raise, authority, lantern };
}

//  The lantern rises as the night ends, behind the result card, so the
//  page shows the moment once nothing covers the world.
//  The light swells by the lamp share: past the night's light by more than
//  16 at night, past the dusk's own at its start, and none by day. Through
//  the dusk the share itself rises over the rise's seconds, so there the
//  light settles under its peak, where the share has moved to.
it.each([
    ["by night, its light with it", nightStart, 16, true],
    [
        "at the dusk's start, its light by the share",
        dawnSeconds + daySeconds,
        0,
        false,
    ],
    ["by day, its light still none", dawnSeconds + daySeconds / 2, null, true],
])(
    "swells the flame as the lantern rises, plays one sound and no feed, and settles, %s",
    async (_when, second, lightGain, isShareSteady) => {
        const { night, renderer, before, raise } = await openRise(second);
        raise();
        night.step(riseLeadSeconds / 2);
        expect((await readLamp(renderer, 1)).scale).toBe(1);
        expect(played).toEqual([]);
        night.step(riseLeadSeconds);
        await readLamp(renderer, 1);
        expect(played).toEqual([
            { sound: DeepSound.Raised, position: expect.anything() },
        ]);
        night.step(0.7);
        const peak = await readLamp(renderer, 1);
        expect(peak.scale).toBeGreaterThan(1.8);
        if (lightGain === null) expect(peak.intensity).toBe(0);
        else
            expect(peak.intensity).toBeGreaterThan(
                before.intensity + lightGain,
            );
        night.step(riseSwellSeconds);
        const settled = await readLamp(renderer, 2);
        expect(settled.scale).toBe(1);
        if (isShareSteady)
            expect(settled.intensity).toBeCloseTo(before.intensity, 5);
        else expect(settled.intensity).toBeLessThan(peak.intensity);
        expect(played).toHaveLength(1);
    },
    60_000,
);

it("holds the rise's moment while the night's card stands, and starts it as the card goes", async () => {
    const { night, renderer, raise } = await openRise(nightStart);
    //  The card opens on the frame after the rise, as the page draws it.
    raise();
    act(() => useResultCardShowing.setState({ isShowing: true }));
    night.step(8);
    expect((await readLamp(renderer, 3)).scale).toBe(1);
    expect(played).toEqual([]);
    act(() => useResultCardShowing.setState({ isShowing: false }));
    await readLamp(renderer, 1);
    expect(played).toEqual([
        { sound: DeepSound.Raised, position: expect.anything() },
    ]);
    night.step(0.7);
    expect((await readLamp(renderer, 1)).scale).toBeGreaterThan(1.8);
}, 60_000);

it("holds the rise's moment while its own night's result waits behind another night, whatever waits elsewhere", async () => {
    const { night, renderer, raise, lantern, authority } =
        await openRise(nightStart);
    const other = spawn(authority, {
        traits: [LanternTrait({ group: null })],
    });
    keepWaitingResults(night.world, [lantern, other]);
    raise();
    night.step(8);
    expect((await readLamp(renderer, 3)).scale).toBe(1);
    expect(played).toEqual([]);
    keepWaitingResults(night.world, [other]);
    await readLamp(renderer, 1);
    expect(played).toEqual([
        { sound: DeepSound.Raised, position: expect.anything() },
    ]);
    night.step(0.7);
    expect((await readLamp(renderer, 1)).scale).toBeGreaterThan(1.8);
}, 60_000);

it("plays a feed again after a rise, and a rise of another lantern moves nothing here", async () => {
    const { night, renderer, raise, authority, lantern } =
        await openRise(nightStart);
    const other = spawn(authority, {
        traits: [LanternTrait({ group: null })],
    });
    act(() => {
        emitEvent(
            authority,
            LanternRaisedEvent,
            { level: 4, roster: [] },
            { entity: other },
        );
        drainEvents(night.world);
    });
    night.step(1);
    expect((await readLamp(renderer, 1)).scale).toBe(1);
    expect(played).toEqual([]);

    raise();
    night.step(1);
    await readLamp(renderer, 1);
    night.step(riseSwellSeconds);
    await readLamp(renderer, 1);
    setTrait(authority, lantern, LanternTrait, {
        emptyAtSeconds: readUnixSeconds(night.world) + 20 * 3_600,
    });
    await readLamp(renderer, 2);
    addFuel(authority, lantern, 2, readUnixSeconds(night.world));
    await readLamp(renderer, 2);
    expect(played.map(({ sound }) => sound)).toEqual([
        DeepSound.Raised,
        DeepSound.Fed,
    ]);
}, 60_000);

//  A lantern's lamp lights the ground characters walk round the post, so
//  it is a cue the art rule keeps at every level, Minimum's empty light
//  pool too.
it("draws its lamp as a cue, lit at every quality level", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    await act(() => Promise.resolve());
    const light = renderer.scene.findAll(
        (node) => node.instance instanceof PointLightObject,
    )[0]?.instance as PointLightObject | undefined;
    expect(light?.userData.cue).toBe(true);
}, 60_000);

it("plays no feed as a held lantern's clock jumps ahead, its fuel left standing", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    const now = readUnixSeconds(night.world);
    //  A night that holds the tank's clock through the jump.
    spawn(authority, { traits: [SiegeTrait({ lantern })] });
    setTrait(authority, lantern, LanternTrait, {
        emptyAtSeconds: now + 20 * 3_600,
        pausedAtSeconds: now,
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    await readLamp(renderer, 2);
    await act(async () => {
        night.jumpUnix(6 * 3_600);
    });
    await readLamp(renderer, 5);
    expect(lantern.get(LanternTrait)?.pausedAtSeconds).toBe(now);
    expect(played).toEqual([]);
}, 60_000);

it("plays nothing and swells nothing as a lantern is first drawn", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    await act(() => Promise.resolve());
    await renderer.advanceFrames(5, 1 / 60);
    expect(played).toEqual([]);
}, 60_000);

it("plays its warm bed while it burns, and never one for an empty lantern, from its first draw", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    setTrait(authority, lantern, LanternTrait, {
        emptyAtSeconds: readUnixSeconds(night.world) - 60,
    });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(beds).toEqual([]);

    await act(async () => {
        setTrait(authority, lantern, LanternTrait, {
            emptyAtSeconds: readUnixSeconds(night.world) + 3 * 86_400,
        });
    });
    await act(() => renderer.advanceFrames(3, 1 / 60));
    expect(beds.at(-1)?.url).toBe(lanternWarmth);
}, 60_000);

/** The night's lantern drawn once the page has played a few frames, its
 *  tank `fuelSeconds` from full, and a read of its post's height over its
 *  foot. */
async function plantLater(
    fuelSeconds: number,
    {
        isGroupLate = false,
        isCaughtUp = false,
        planter = "planter",
        isStrict = false,
    } = {},
) {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    const now = readUnixSeconds(night.world);
    const record = lantern.get(LanternTrait)!;
    const level = 1 as const;
    setTrait(authority, lantern, LanternTrait, {
        ...record,
        group: isGroupLate ? null : record.group,
        emptyAtSeconds: now + readTankSeconds(level) - fuelSeconds,
        pausedAtSeconds: -1,
        planter,
    });
    //  As a replica marks one a welcome or a resync brought.
    if (isCaughtUp) lantern.add(CaughtUpTrait);
    /** The group the page receives after the lantern. */
    const resolveGroup = () =>
        setTrait(authority, lantern, LanternTrait, { group: record.group });
    let setShown: (isShown: boolean) => void = () => undefined;
    function Later() {
        const [isShown, set] = useState(false);
        setShown = set;
        return isShown ? <LanternView entity={lantern!} /> : null;
    }
    const show = () => setShown(true);
    const tree = (
        <WorldProvider world={night.world}>
            <Later />
        </WorldProvider>
    );
    //  React replays the effects of a subtree placed under a StrictMode
    //  that mounted first, as a dev page's root is, and of each view that
    //  mounts in it later.
    let replays = 0;
    function ReplayProbe() {
        useEffect(() => {
            replays += 1;
        }, []);
        return null;
    }
    const renderer = await create(isStrict ? <StrictMode /> : tree);
    if (isStrict) {
        await renderer.update(
            <StrictMode>
                <ReplayProbe />
                {tree}
            </StrictMode>,
        );
        if (replays !== 2) throw new Error("StrictMode replayed no effect.");
    }
    unmount = () => renderer.unmount();
    //  The page has drawn its first playable frame before the lantern
    //  comes.
    await renderer.advanceFrames(3, 1 / 60);
    useLoading.setState({ ready: true });
    await act(async () => show());
    const postHeight = () =>
        (
            renderer.scene.findAll(
                (node) => node.instance.name === "lantern-moment",
            )[0]?.instance as Group | undefined
        )?.position.y ?? Number.NaN;
    /** The view drawn again, as a remount draws it. */
    const drawAgain = async () => {
        await act(async () => setShown(false));
        await act(async () => setShown(true));
    };
    /** The tank filled to the brim, as a feed or a rise fills it. */
    const fill = () =>
        setTrait(authority, lantern, LanternTrait, {
            emptyAtSeconds:
                readUnixSeconds(night.world) + readTankSeconds(level),
        });
    const { position } = lantern.get(TransformTrait)!;
    /** The ring of embers its planting runs, if one stands. */
    const ring = () =>
        renderer.scene.findAll(
            (node) => node.instance.name === "plant-ember-ring",
        )[0]?.instance;
    /** Its planting's beat, which the land's burn reads, if one plays. */
    const beat = () => findPlantingBeat(night.world, position.x, position.z);
    return {
        renderer,
        postHeight,
        resolveGroup,
        drawAgain,
        fill,
        position,
        ring,
        beat,
    };
}

it("rises the post and catches the flame as the page sees the lantern planted, its light whole from the press", async () => {
    const { renderer, postHeight } = await plantLater(0);
    const pressed = await readLamp(renderer, 1);
    expect(postHeight()).toBeLessThan(-1);
    expect(pressed.scale).toBeLessThan(0.05);
    const settled = await readLamp(renderer, 40);
    expect(postHeight()).toBe(0);
    expect(settled.scale).toBeCloseTo(1);
    //  The light the rules give stands from the press: the moment moves
    //  only the post and the flame's card.
    expect(pressed.intensity).toBeCloseTo(settled.intensity);
    expect(settled.intensity).toBeGreaterThan(0);
}, 60_000);

it("plays the planting's sound once at the press and runs its ring of embers on the planting's beat as the flame catches", async () => {
    const { renderer, position, ring, beat, drawAgain } = await plantLater(0);
    await readLamp(renderer, 1);
    expect(sounds).toEqual([
        {
            url: plantSound,
            position: [position.x, position.y + 0.3, position.z],
        },
    ]);
    expect(beat()).toBeDefined();
    //  The ring stands while the beat runs; `PlantSweep.test.tsx` checks
    //  its look.
    const caught = Math.ceil((plantSweep.delaySeconds + 0.3) * 60);
    await readLamp(renderer, caught);
    expect(ring()).toBeDefined();
    expect(beat()?.seconds).toBeCloseTo(caught / 60, 6);
    const end =
        plantSweep.delaySeconds + plantSweep.seconds + plantSweep.fadeSeconds;
    await readLamp(renderer, Math.ceil(end * 60) + 2 - caught);
    //  The view takes the ring's end with its next update.
    await readLamp(renderer, 1);
    expect(beat()).toBeUndefined();
    expect(ring()).toBeUndefined();
    //  Drawn again, as a view mounts again, it plays nothing more.
    await drawAgain();
    await readLamp(renderer, 2);
    expect(sounds).toHaveLength(1);
    expect(beat()).toBeUndefined();
}, 60_000);

it("runs the post, the flame and the ring on the planting's one clock under a dev page's StrictMode, and ends it as the view goes", async () => {
    const { renderer, postHeight, ring, beat } = await plantLater(0, {
        isStrict: true,
    });
    await readLamp(renderer, 1);
    expect(sounds).toHaveLength(1);
    //  The press's frame stands at the clock's start, and each frame on
    //  moves the one clock the post and the ring read.
    await readLamp(renderer, 10);
    expect(beat()?.seconds).toBeCloseTo(10 / 60, 6);
    expect(postHeight()).toBeLessThan(0);
    expect(postHeight()).toBeCloseTo(readPostRise(beat()!.seconds), 6);
    //  Midway through the flame's catch the flame stands part grown and
    //  the ring has started, both on the beat's seconds.
    const catching = await readLamp(renderer, 11);
    expect(beat()?.seconds).toBeCloseTo(21 / 60, 6);
    expect(catching.scale).toBeGreaterThan(0.1);
    expect(catching.scale).toBeLessThan(0.9);
    expect(ring()?.visible).toBe(true);
    const caught = Math.ceil((plantSweep.delaySeconds + 0.3) * 60);
    await readLamp(renderer, caught - 21);
    expect(beat()?.isOver).toBe(false);
    expect(beat()?.seconds).toBeCloseTo(caught / 60, 6);
    expect(postHeight()).toBe(0);
    expect(ring()).toBeDefined();
    //  The view going mid-sweep ends its planting: the land draws cleared.
    const playing = beat();
    await act(async () => renderer.unmount());
    unmount = undefined;
    expect(playing?.isOver).toBe(true);
    expect(beat()).toBeUndefined();
}, 60_000);

it("draws a lantern first drawn with its fuel burnt standing and lit", async () => {
    const { renderer, postHeight, beat } = await plantLater(30);
    const lamp = await readLamp(renderer, 1);
    expect(postHeight()).toBe(0);
    expect(lamp.scale).toBeCloseTo(1);
    expect(sounds).toEqual([]);
    expect(beat()).toBeUndefined();
}, 60_000);

it("draws a lantern that streams in before the page's first playable frame standing, as a later joiner sees it", async () => {
    const night = await openNight({ second: nightStart });
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const lamp = await readLamp(renderer, 1);
    const post = renderer.scene.findAll(
        (node) => node.instance.name === "lantern-moment",
    )[0]?.instance as Group;
    expect(post.position.y).toBe(0);
    expect(lamp.scale).toBeCloseTo(1);
}, 60_000);

it("stands a lantern it drew before once a feed fills its tank and its view draws again", async () => {
    const { renderer, postHeight, drawAgain, fill } = await plantLater(30);
    await readLamp(renderer, 1);
    fill();
    await drawAgain();
    const lamp = await readLamp(renderer, 1);
    expect(postHeight()).toBe(0);
    expect(lamp.scale).toBeCloseTo(1);
}, 60_000);

it("plays a planting's moment once, and stands the lantern when its view draws again", async () => {
    const { renderer, postHeight, drawAgain } = await plantLater(0);
    await readLamp(renderer, 1);
    expect(postHeight()).toBeLessThan(-1);
    await drawAgain();
    await readLamp(renderer, 1);
    expect(postHeight()).toBe(0);
}, 60_000);

it("starts a planting's moment as its group arrives after the lantern, while it is fresh", async () => {
    const { renderer, postHeight, resolveGroup } = await plantLater(0, {
        isGroupLate: true,
    });
    await readLamp(renderer, 5);
    resolveGroup();
    const pressed = await readLamp(renderer, 1);
    expect(postHeight()).toBeLessThan(-1);
    expect(pressed.scale).toBeLessThan(0.05);
    await readLamp(renderer, 40);
    expect(postHeight()).toBe(0);
}, 60_000);

it("stands a planted lantern settled from the press where the player asked for less motion", async () => {
    useSettings.setState({ reducedMotion: true });
    try {
        const { renderer, postHeight, ring, beat } = await plantLater(0);
        const lamp = await readLamp(renderer, 1);
        expect(postHeight()).toBe(0);
        expect(lamp.scale).toBeCloseTo(1);
        //  The planting still sounds, and the land draws cleared.
        expect(sounds).toHaveLength(1);
        expect(beat()).toBeUndefined();
        expect(ring()).toBeUndefined();
    } finally {
        useSettings.setState({ reducedMotion: undefined });
    }
}, 60_000);

it.each([
    ["a replica caught up on, as a resync brings it", { isCaughtUp: true }],
    ["a fixture a scene placed, which nobody planted", { planter: "" }],
])(
    "stands a full lantern drawn first on a playing page that is %s",
    async (_, options) => {
        const { renderer, postHeight, beat } = await plantLater(0, options);
        const lamp = await readLamp(renderer, 1);
        expect(postHeight()).toBe(0);
        expect(lamp.scale).toBeCloseTo(1);
        expect(sounds).toEqual([]);
        expect(beat()).toBeUndefined();
    },
    60_000,
);

/** The flame's height share on each of two frames drawn at 120 Hz with no
 *  step of the room's between them, `night` stepping at a room's 20 steps
 *  a second. */
async function readTwoDrawnFrames(
    night: Awaited<ReturnType<typeof openNight>>,
    renderer: Rendered,
) {
    const read = async () => {
        await act(async () => {
            drawPosesForTest(night.world, { seconds: 1 / 120 });
            await renderer.advanceFrames(1, 1 / 120);
        });
        return (await readLamp(renderer, 0)).scale;
    };
    //  Each read starts just after a step, so both fall inside it.
    await act(() =>
        vi.waitFor(() => drawPosesForTest(night.world, { seconds: 0 })),
    );
    return [await read(), await read()];
}

/** `night` stepping at a room's 20 steps a second, as the game plays. */
function stepAtRoomRate(night: Awaited<ReturnType<typeof openNight>>) {
    changeTickRate(night.world, {
        atSeconds: readGameSeconds(night.world) + 0.05,
        tickRate: 20,
    });
    night.step(0.2);
}

it("grows a bank's swell on every frame between the room's steps, as the embers' flight runs", async () => {
    const night = await openNight({ second: nightStart });
    stepAtRoomRate(night);
    const lantern = night.world.queryFirst(lanternRecords);
    if (!lantern) throw new Error("The night holds no lantern.");
    const authority = requireAuthority(night.world);
    const siege = spawn(authority, { traits: [SiegeTrait({ lantern })] });
    const renderer = await create(
        <WorldProvider world={night.world}>
            <LanternView entity={lantern} />
            <StandIn entity={lantern} />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    await readLamp(renderer, 2);
    act(() => {
        emitEvent(
            authority,
            EmberBankedEvent,
            { by: null, count: 3, x: 4, y: 0, z: 0 },
            { entity: siege },
        );
        drainEvents(night.world);
    });
    //  Into the landed embers' swell, which moves on every frame.
    night.step(bankArrivalSeconds + 0.05);
    const [first, second] = await readTwoDrawnFrames(night, renderer);
    expect(first).toBeGreaterThan(1);
    expect(Math.abs(second - first)).toBeGreaterThan(1e-3);
}, 60_000);

it("grows a rise's swell on every frame between the room's steps", async () => {
    const { night, renderer, raise } = await openRise(nightStart, {
        isDrawn: true,
    });
    stepAtRoomRate(night);
    raise();
    night.step(riseLeadSeconds + 0.05);
    await readLamp(renderer, 1);
    //  Into the swell's growth, which moves on every frame.
    night.step(0.2);
    const [first, second] = await readTwoDrawnFrames(night, renderer);
    expect(first).toBeGreaterThan(1);
    expect(Math.abs(second - first)).toBeGreaterThan(1e-3);
}, 60_000);
