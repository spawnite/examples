// @vitest-environment node
import { readFile } from "node:fs/promises";
import { useThree } from "@react-three/fiber";
import { act, create } from "@react-three/test-renderer";
import { type ReactNode } from "react";
import {
    readyRendererForTest,
    Replicas,
    WorldProvider,
} from "@spawnite/engine";
import {
    drainEvents,
    hearStreamedEvent,
    readWritableWorld,
} from "@spawnite/engine/testing";
import {
    addOrSetTrait,
    DamagedEvent,
    dealDamage,
    destroy,
    dumpKey,
    emitEvent,
    DownedTrait,
    HealthTrait,
    isRelevant,
    NetworkEntitiesTrait,
    readControlled,
    readGameSeconds,
    readGameSecondsAfter,
    setTrait,
    spawn,
    TargetableTrait,
    type Entity,
} from "@spawnite/engine/core";
import { startCast } from "@spawnite/engine/abilities";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { ashenStrain } from "@spawnite/assets/sounds";
import { Group, Vector3, type InstancedBufferGeometry, type Mesh } from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { shadeAnchors } from "../../src/creatures/anchors";
import { ShadeHerd } from "../../src/creatures/ShadeHerd";
import { brandCharge } from "../../src/creatures/casterCues";
import {
    creatureFiles,
    HeavyClip,
    RunnerClip,
    runnerKind,
    ThrowerClip,
    WardenClip,
    type BakedKind,
} from "../../src/creatures/kinds";
import { PineBossTrait, PineBossTurnTrait } from "../../src/pine/eventTrait";
import { pineBossBetween, pineKneel } from "../../src/pine/bossRules";
import { kneelEmbers } from "../../src/pine/bossGlow";
import { wardenZoneData } from "../../src/weapons/wardenZones";
import { ShadeHitTrait } from "../../src/creatures/flinch";
import { HitSide } from "../../src/creatures/shadeHits";
import { bakeShade } from "../../src/creatures/shadeBake";
import { ringPastPost, runnerRingLift } from "../../src/effects/shadeBursts";
import { shadeRecords } from "../../src/creatures/shadeMaterials";
import { CreatureZone } from "../../src/weapons/cores";
import {
    brandCore,
    brandHalo,
    runnerRings,
} from "../../src/effects/effectFiles";
import { heavyClaw, throwerBrand } from "../../src/night/claw";
import {
    runnerBurstClearSeconds,
    RunnerBurstEvent,
    SiegeShadeTrait,
    SiegeTrait,
} from "../../src/night/siege";
import { blowSeconds } from "../../src/night/table";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { game } from "../../src/game";
import "../../src/night/NightViews";
import { RunnerBursts } from "../../src/creatures/RunnerBursts";
import { readShadeVoiceUrl, ShadeVoice } from "../../src/creatures/shadeVoices";
import { burstSeenReach } from "../../src/room";
import { spawnTestLantern } from "../group/fixtures";

//  The thrower's and the heavy's herd on the common's rig, on a page the
//  room streams them to: the clip each plays as the room's blow and the
//  thrower's channel run, and the brand charging in the thrower's hand.

const models = new Map<string, GLTF>();
const standIns = new Map<string, { scene: Group }>();

vi.mock("../../src/creatures/kinds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/creatures/kinds")>()),
    herdWarmSeconds: 0.1,
}));

vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        (_loader, url) => {
            const name = String(url).split("/").pop() ?? "";
            const model = models.get(name) ??
                standIns.get(name) ?? { scene: new Group() };
            standIns.set(name, model);
            return model;
        },
    ),
);

//  The effects the herd plays, caught: each played at a point, and each
//  on an object with whether it stopped. A test renderer mounts no
//  scene's `Particles`.
const { spawned, followed, spawner } = vi.hoisted(() => {
    const caught: {
        effect: object;
        at: { x: number; y: number; z: number };
    }[] = [];
    const riding: {
        effect: object;
        rider: { scale: { x: number } };
        isStopped: boolean;
    }[] = [];
    return {
        spawned: caught,
        followed: riding,
        spawner: {
            spawn: (
                effect: object,
                { at }: { at: { x: number; y: number; z: number } },
            ) => caught.push({ effect, at: { ...at } }),
            follow: (effect: object, rider: { scale: { x: number } }) => {
                const ride = { effect, rider, isStopped: false };
                riding.push(ride);
                return {
                    stop: () => {
                        ride.isStopped = true;
                    },
                    setColor: () => undefined,
                    setRateMultiplier: () => undefined,
                    setScale: () => undefined,
                };
            },
        },
    };
});
//  The one-shots the page plays, caught by their file and options.
const sounded = vi.hoisted(
    () => [] as { url: string; options: Record<string, unknown> }[],
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useParticles: () => spawner,
    playSound: (url: string, options: Record<string, unknown> = {}) => {
        sounded.push({ url, options });
        return { stop: () => undefined, isPlaying: () => true };
    },
    preloadSound: () => undefined,
}));

const fileName = (kind: BakedKind) =>
    creatureFiles[kind].file.split("/").pop() ?? "";

beforeAll(async () => {
    for (const kind of [
        ShadeKind.Shade,
        ShadeKind.Caster,
        ShadeKind.Breaker,
        ShadeKind.Warden,
        runnerKind,
    ] as const) {
        const file = await readFile(
            new URL(
                `../../public/${creatureFiles[kind].file}`,
                import.meta.url,
            ),
        );
        models.set(
            fileName(kind),
            await new GLTFLoader().parseAsync(
                file.buffer.slice(
                    file.byteOffset,
                    file.byteOffset + file.byteLength,
                ),
                "",
            ),
        );
    }
});

let room: TestRoom | undefined;
afterEach(async () => {
    sounded.length = 0;
    spawned.length = 0;
    followed.length = 0;
    await room?.close();
    room = undefined;
});

/** The first row of `clip` in `kind`'s baked texture. */
function readClipRow(kind: BakedKind, clip: string) {
    const model = models.get(fileName(kind));
    if (!model) throw new Error(`No ${fileName(kind)} loaded.`);
    return bakeShade(model.scene, model.animations, creatureFiles[kind]).clips[
        clip
    ]?.firstRow;
}

/** The clip row the first creature of `kind` draws at. */
function readDrawnRow(scene: Group, kind: BakedKind) {
    const mesh = scene.getObjectByName(`${kind} core`) as Mesh;
    return (mesh.geometry as InstancedBufferGeometry)
        .getAttribute(shadeRecords.clip)
        .getX(0);
}

/** Creatures `kind`'s herd draws this frame, near and far. */
function readDrawnCount(scene: Group, kind: BakedKind) {
    return [`${kind} core`, `${kind} core far`].reduce((sum, name) => {
        const mesh = scene.getObjectByName(name) as Mesh | undefined;
        if (!mesh) throw new Error(`The herd has no ${name}.`);
        return sum + (mesh.geometry as InstancedBufferGeometry).instanceCount;
    }, 0);
}

/** The spark's strength the first creature of `kind` draws with. */
function readDrawnSpark(scene: Group, kind: BakedKind) {
    const mesh = scene.getObjectByName(`${kind} core`) as Mesh;
    return (mesh.geometry as InstancedBufferGeometry)
        .getAttribute(shadeRecords.spark)
        .getW(0);
}

/** Mounts the herds of `kinds`, `kind`'s alone by default, on Ada's page,
 *  with `creature` the room spawns. */
async function mount(
    kind: BakedKind,
    spawnOne: (adas: Entity) => Promise<Entity>,
    kinds: readonly BakedKind[] = [kind],
    beside: ReactNode = null,
) {
    if (!room) throw new Error("No room stands.");
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const creature = await spawnOne(adas);
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <RunnerBursts />
            {kinds.map((each) => (
                <ShadeHerd key={each} kind={each} />
            ))}
            {beside}
        </WorldProvider>,
    );
    await act(() => renderer.advanceFrames(3, 1 / 60));
    const scene = renderer.scene.instance as unknown as Group;
    return { renderer, creature, scene, adas, page: ada };
}

it.each([
    [ShadeKind.Caster, throwerBrand, ThrowerClip.Throw],
    [ShadeKind.Breaker, heavyClaw, HeavyClip.Blow],
] as const)(
    "plays the %s's blow clip through the room's wind-up",
    async (kind, blow, clip) => {
        room = await startTestRoom({ game });
        const stood = room;
        const { renderer, creature, scene, adas } = await mount(kind, (adas) =>
            stood.runAuthoritativeSystem((step) =>
                spawn(step, {
                    position: [1.6, 0, 0],
                    scale: readShadeScale(kind),
                    traits: [
                        ...createShadeTraits(kind, adas),
                        HealthTrait({ current: 60, maximum: 60 }),
                        TargetableTrait,
                    ],
                }),
            ),
        );
        try {
            const refusal = await stood.runAuthoritativeSystem((step) =>
                startCast(step, creature, blow, { target: adas }),
            );
            expect(refusal).toBeUndefined();
            //  A third into the wind-up, past the play's fade, as the room
            //  steps it: the thrower draws from the room's records.
            await stood.play(0.4);
            await act(() => renderer.advanceFrames(10, 1 / 60));
            expect(readDrawnRow(scene, kind)).toBe(readClipRow(kind, clip));
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

/** Frames of the warden's fall into its kneel, at the herd's 30 a second:
 *  the clip's own length, as its zones' timeline ends. */
const kneelFrames = 30 * (wardenZoneData.timelines.kneel.at(-1)?.[0] ?? 0);

//  The kneel lasts `pineKneel.seconds` and falls over `kneelFrames`. The
//  page mounts its herd 0.5 s after the room spawns the warden, and draws
//  it 3 frames at 60 a second later.
it.each([
    [
        "during the hold, settled in the kneel it began 10 s ago, never easing into it again",
        pineKneel.seconds - 10,
    ],
    [
        "during the drop, where the room's stands, and plays the rest of it",
        pineKneel.seconds + 0.2,
    ],
] as const)(
    "shows a warden that kneels when a page first draws it %s",
    async (_, endsAfterSeconds) => {
        room = await startTestRoom({ game });
        const stood = room;
        //  A herd that would start a clip at a random moment starts it at 0.
        const random = vi.spyOn(Math, "random").mockReturnValue(0);
        const { renderer, scene } = await mount(ShadeKind.Warden, (adas) =>
            stood.runAuthoritativeSystem((step) =>
                spawn(step, {
                    position: [4, 0, 0],
                    scale: readShadeScale(ShadeKind.Warden),
                    traits: [
                        ...createShadeTraits(ShadeKind.Warden, adas),
                        PineBossTrait({
                            kneelEndsAtSeconds: readGameSecondsAfter(
                                step,
                                endsAfterSeconds,
                            ),
                            kneels: 1,
                        }),
                        HealthTrait({ current: 600, maximum: 600 }),
                        TargetableTrait,
                    ],
                }),
            ),
        );
        random.mockRestore();
        try {
            const kneelRow = readClipRow(ShadeKind.Warden, WardenClip.Kneel);
            const read = () => {
                const mesh = scene.getObjectByName(
                    `${ShadeKind.Warden} core`,
                ) as Mesh;
                const record = (
                    mesh.geometry as InstancedBufferGeometry
                ).getAttribute(shadeRecords.clip);
                return [record.getX(0), record.getZ(0)];
            };
            expect(kneelRow).toBeDefined();
            expect(read()[0]).toBe(kneelRow);
            //  Its embers stand where the kneel's own time puts them: a
            //  coal's through the hold, still dulling through the drop.
            const spark = readDrawnSpark(scene, ShadeKind.Warden);
            if (endsAfterSeconds < pineKneel.seconds)
                expect(spark).toBeCloseTo(kneelEmbers.light, 3);
            else {
                expect(spark).toBeGreaterThan(kneelEmbers.light);
                expect(spark).toBeLessThan(1);
            }
            const frames: number[] = [];
            for (let step = 0; step < 6; step++) {
                frames.push(read()[1]);
                await act(() => renderer.advanceFrames(1, 1 / 60));
            }
            if (endsAfterSeconds < pineKneel.seconds)
                for (const frame of frames)
                    expect(frame).toBeGreaterThanOrEqual(kneelFrames);
            else {
                //  The room began the kneel 0.3 s before the mount, 0.35 s
                //  before the first draw: frame 10.5, give or take the
                //  stream's ticks.
                expect(frames[0]).toBeGreaterThan(7);
                expect(frames[0]).toBeLessThan(14);
                expect(frames[5]).toBeGreaterThan(frames[0]);
            }
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

/** A warden the room stands 4 m out at full health, mounted on a page,
 *  with the row of the clip the page draws it on and the frame in it. */
async function mountWarden() {
    room = await startTestRoom({ game });
    const stood = room;
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    const mounted = await mount(ShadeKind.Warden, (adas) =>
        stood.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [4, 0, 0],
                scale: readShadeScale(ShadeKind.Warden),
                traits: [
                    ...createShadeTraits(ShadeKind.Warden, adas),
                    PineBossTrait,
                    PineBossTurnTrait,
                    HealthTrait({ current: 600, maximum: 600 }),
                    TargetableTrait,
                ],
            }),
        ),
    );
    random.mockRestore();
    const read = () => {
        const mesh = mounted.scene.getObjectByName(
            `${ShadeKind.Warden} core`,
        ) as Mesh;
        const record = (mesh.geometry as InstancedBufferGeometry).getAttribute(
            shadeRecords.clip,
        );
        return { row: record.getX(0), frame: record.getZ(0) };
    };
    /** The room's 20 steps a second for `ticks` steps, each drained to the
     *  page as its frame loop drains them, and what the page drew after
     *  each. The page draws a change the room makes one tick on, as its
     *  stream brings it: `play(n).slice(1)` reads from that tick. */
    const play = async (ticks: number) => {
        const drawn: { row: number; frame: number }[] = [];
        for (let tick = 0; tick < ticks; tick++) {
            await stood.play(0.05);
            drainEvents(mounted.page.world);
            await act(() => mounted.renderer.advanceFrames(3, 1 / 60));
            drawn.push(read());
        }
        return drawn;
    };
    return { ...mounted, stood, read, play };
}

const kneelRow = () => readClipRow(ShadeKind.Warden, WardenClip.Kneel);
const flinchRows = () =>
    [HeavyClip.HitLeft, HeavyClip.HitRight].map((clip) =>
        readClipRow(ShadeKind.Warden, clip),
    );

/** The room's meter-meeting hit on `creature` from `adas`, and the kneel it
 *  starts, in one step. */
const meetMeter = (stood: TestRoom, creature: Entity, adas: Entity) =>
    stood.runAuthoritativeSystem((step) => {
        dealDamage(step, creature, { amount: 1, source: adas });
        setTrait(step, creature, PineBossTrait, {
            kneelEndsAtSeconds: readGameSecondsAfter(step, pineKneel.seconds),
            kneels: 1,
        });
    });

//  The Pine's Warden's notice is its roar, which the page plays for the
//  roar's own length, past the heavy notice's 0.4 s.
it("plays the Pine's Warden's roar past a heavy notice's length", async () => {
    const { renderer, stood, creature, play } = await mountWarden();
    try {
        await stood.runAuthoritativeSystem((step) =>
            addOrSetTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        const drawn = (await play(20)).slice(1);
        const roarRow = readClipRow(ShadeKind.Warden, WardenClip.Roar);
        //  0.6 s to 0.95 s into the roar, past the notice's 0.4 s.
        for (const { row } of drawn.slice(11, 18)) expect(row).toBe(roarRow);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  Only a stopped strike staggers the Warden: a hit plays no flinch on any
//  page, however slowly it draws, and its next roar plays as the room
//  starts it, as the zones judge it.
it("plays no flinch on the Pine's Warden's hit, and its next roar as the room starts it", async () => {
    const { renderer, stood, creature, adas, page, read } = await mountWarden();
    /** The room's `ticks` steps with one page frame of 1/60 s each: a
     *  page's own timers at a third of the room's rate. */
    const playSlow = async (ticks: number) => {
        for (let tick = 0; tick < ticks; tick++) {
            await stood.play(0.05);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(1, 1 / 60));
        }
    };
    try {
        await stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 1, source: adas }),
        );
        //  1.5 s on, at a third of the room's frame rate.
        for (let tick = 0; tick < 30; tick++) {
            await playSlow(1);
            expect(flinchRows()).not.toContain(read().row);
        }
        await stood.runAuthoritativeSystem((step) =>
            addOrSetTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await playSlow(4);
        expect(read().row).toBe(readClipRow(ShadeKind.Warden, WardenClip.Roar));
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The Warden's health is a meter, raised as a job starts and drained by
//  it, so a page that hears the raise and the hits in one delivery, over a
//  health it last drew at the floor, plays no death and tears no wound.
it("plays no death and no wound on the Pine's Warden as a meter rises and empties in one delivery", async () => {
    const { renderer, stood, creature, adas, scene, page, play } =
        await mountWarden();
    const setHealth = (current: number, maximum: number) =>
        stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, HealthTrait, { current, maximum }),
        );
    const readWound = () =>
        (
            (scene.getObjectByName(`${ShadeKind.Warden} core`) as Mesh)
                .geometry as InstancedBufferGeometry
        )
            .getAttribute(shadeRecords.fading)
            .getW(0);
    const deathRow = readClipRow(ShadeKind.Warden, WardenClip.Death);
    try {
        await setHealth(1, 1);
        await play(10);
        await setHealth(21, 21);
        await stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, {
                amount: 20,
                zone: CreatureZone.Core,
                baseAmount: 20,
                appliedZoneScale: 1,
                source: adas,
            }),
        );
        expect(creature.get(HealthTrait)?.current).toBe(1);
        //  Both sends reach the page before its next frame.
        await stood.play(0.15);
        drainEvents(page.world);
        const drawn = await play(20);
        expect(drawn.map(({ row }) => row)).not.toContain(deathRow);
        expect(readWound()).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The warden's flames are one more draw over its near body, on the same
//  records and bones, and the other kinds draw none.
it("draws the warden's flames as one draw over its near body, and no other kind's", async () => {
    room = await startTestRoom({ game });
    const stood = room;
    const others = [ShadeKind.Shade, ShadeKind.Caster, ShadeKind.Breaker];
    const { renderer, scene } = await mount(
        ShadeKind.Warden,
        (adas) =>
            stood.runAuthoritativeSystem((step) =>
                spawn(step, {
                    position: [4, 0, 0],
                    scale: readShadeScale(ShadeKind.Warden),
                    traits: [
                        ...createShadeTraits(ShadeKind.Warden, adas),
                        HealthTrait({ current: 600, maximum: 600 }),
                        TargetableTrait,
                    ],
                }),
            ),
        [ShadeKind.Warden, ...others],
    );
    try {
        const body = scene.getObjectByName(`${ShadeKind.Warden} core`) as Mesh;
        const flame = scene.getObjectByName(
            `${ShadeKind.Warden} flame`,
        ) as Mesh;
        expect(flame).toBeDefined();
        expect(flame.geometry).toBe(body.geometry);
        expect(flame.castShadow).toBe(false);
        for (const kind of others) {
            expect(scene.getObjectByName(`${kind} core`)).toBeDefined();
            expect(scene.getObjectByName(`${kind} flame`)).toBeUndefined();
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The kneel is the warden's answer to the hit that meets its meter: the
//  page plays its whole fall from its first frame, with no flinch before
//  it, and a shot through the kneel lifts it out of nothing.
it("drops a warden into its kneel from the fall's first frame on the hit that meets its meter, and holds it through later shots", async () => {
    const { renderer, stood, creature, adas, play } = await mountWarden();
    try {
        await meetMeter(stood, creature, adas);
        const drawn = await play(Math.ceil(kneelFrames / 30 / 0.05) + 5);
        expect(drawn.some(({ row }) => flinchRows().includes(row))).toBe(false);
        const fall = drawn.slice(1);
        expect(fall[0].row).toBe(kneelRow());
        //  One room step and the stream's tick in, never past a fifth of
        //  the fall.
        expect(fall[0].frame).toBeLessThan(kneelFrames / 5);
        expect(fall.at(-1)?.frame).toBeGreaterThanOrEqual(kneelFrames - 1);
        await stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 0, source: adas }),
        );
        const held = await play(10);
        for (const { row, frame } of held) {
            expect(row).toBe(kneelRow());
            expect(frame).toBeGreaterThanOrEqual(kneelFrames - 1);
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The death clip starts on its feet, so a Warden that dies on its knee, as
//  a won event leaves it, comes apart on the knee rather than standing up
//  to fall.
it("comes apart on its knee where a warden dies kneeling", async () => {
    const { renderer, stood, creature, adas, scene, play } =
        await mountWarden();
    /** The share of its death the page draws, 0 while it lives. */
    const readDeath = () =>
        (
            (scene.getObjectByName(`${ShadeKind.Warden} core`) as Mesh)
                .geometry as InstancedBufferGeometry
        )
            .getAttribute(shadeRecords.state)
            .getZ(0);
    try {
        await meetMeter(stood, creature, adas);
        await play(Math.ceil(kneelFrames / 30 / 0.05) + 5);
        expect(readDeath()).toBe(0);
        await stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, HealthTrait, { current: 0 }),
        );
        for (const { row, frame } of await play(10)) {
            expect(row).toBe(kneelRow());
            expect(frame).toBeGreaterThanOrEqual(kneelFrames - 1);
        }
        expect(readDeath()).toBeGreaterThan(0);
        expect(creature.isAlive() && !creature.has(DownedTrait)).toBe(false);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  A hit just before the meter is met plays no flinch, and the kneel that
//  follows plays from the fall's start, never its tail.
it("drops a warden hit just before its meter is met into its kneel's fall from the start, with no flinch between", async () => {
    const { renderer, stood, creature, adas, play } = await mountWarden();
    try {
        await stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 1, source: adas }),
        );
        const before = await play(5);
        expect(before.some(({ row }) => flinchRows().includes(row))).toBe(
            false,
        );
        await meetMeter(stood, creature, adas);
        const fall = (await play(7)).slice(1);
        expect(fall.every(({ row }) => row === kneelRow())).toBe(true);
        expect(fall[0].frame).toBeLessThan(kneelFrames / 5);
        expect(fall.at(-1)!.frame).toBeGreaterThan(fall[0].frame);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The kneel shows on the warden's body on the kneel's own time: its
//  embers flare as the room starts it, a hit just before it or not, dull
//  to a coal's through the hold, and flare once more as it rises, whatever
//  clip takes the rise over.
it("flares a warden's embers as its kneel starts after a hit and as it rises into a roar, and holds a coal's between", async () => {
    const { renderer, stood, creature, adas, scene, play } =
        await mountWarden();
    const spark = () => readDrawnSpark(scene, ShadeKind.Warden);
    /** The page's spark after each of the room's next `ticks` steps. */
    const sparks = async (ticks: number) => {
        const read: number[] = [];
        for (let tick = 0; tick < ticks; tick++) {
            await play(1);
            read.push(spark());
        }
        return read;
    };
    const fallSeconds = kneelFrames / 30;
    try {
        //  A hit, its own flare spent, then the meter's kneel.
        await stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 1, source: adas }),
        );
        await play(9);
        await stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, PineBossTrait, {
                kneelEndsAtSeconds: readGameSecondsAfter(
                    step,
                    pineKneel.seconds,
                ),
                kneels: 1,
            }),
        );
        expect(Math.max(...(await sparks(4)))).toBeGreaterThan(1.2);
        await play(Math.ceil(fallSeconds / 0.05));
        expect(spark()).toBeCloseTo(kneelEmbers.light, 3);
        //  The room clears the kneel and roars in the same step: early, so
        //  the rise reads from the clear, not from the end it had.
        await play(10);
        await stood.runAuthoritativeSystem((step) => {
            setTrait(step, creature, PineBossTrait, {
                kneelEndsAtSeconds: -1,
                kneels: 1,
            });
            addOrSetTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            });
        });
        const rise = await sparks(6);
        expect(Math.max(...rise)).toBeGreaterThan(1.2);
        await play(30);
        expect(spark()).toBeCloseTo(1, 3);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  A shot the kneel holds to nothing flares as a plain hit over the
//  kneel's ash, never a weak spot's gold, which says the hit told, and so
//  does one while no meter stands; one that takes health flares gold.
it("flares no gold on a weak-spot shot the kneel or a standing Warden with no meter holds to nothing, and gold on one that takes health", async () => {
    const { renderer, stood, creature, adas, scene, play } =
        await mountWarden();
    const gold = () =>
        (
            (scene.getObjectByName(`${ShadeKind.Warden} core`) as Mesh)
                .geometry as InstancedBufferGeometry
        )
            .getAttribute(shadeRecords.wind)
            .getW(0);
    /** The gold over the room's next six steps, the stream's tick in. */
    const golds = async () => {
        const read: number[] = [];
        for (let tick = 0; tick < 6; tick++) {
            await play(1);
            read.push(gold());
        }
        return read;
    };
    const shoot = (amount: number) =>
        stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, {
                amount,
                zone: CreatureZone.Core,
                baseAmount: amount,
                appliedZoneScale: 1,
                source: adas,
            }),
        );
    try {
        await stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, PineBossTrait, {
                kneelEndsAtSeconds: readGameSecondsAfter(
                    step,
                    pineKneel.seconds,
                ),
                kneels: 1,
            }),
        );
        await play(Math.ceil(kneelFrames / 30 / 0.05) + 2);
        //  The game's hit rule holds it to nothing through the kneel.
        await shoot(10);
        expect(creature.get(HealthTrait)?.current).toBe(600);
        expect(Math.max(...(await golds()))).toBe(0);
        await stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, PineBossTrait, {
                kneelEndsAtSeconds: -1,
                kneels: 1,
            }),
        );
        await play(10);
        await shoot(10);
        expect(Math.max(...(await golds()))).toBeGreaterThan(0);
        await stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, HealthTrait, { current: 1, maximum: 1 }),
        );
        await play(10);
        await shoot(10);
        expect(creature.get(HealthTrait)?.current).toBe(1);
        expect(Math.max(...(await golds()))).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  A page that first draws a heavy or a guardian after a stumble the room
//  noted, whose event it never heard, plays the stumble on from the room's
//  hit: at its first step, in its middle and at its last, from each side,
//  and not once it is over. The stumble's first and last frames hold the
//  same zones on both sides, so only the hit tells them. The Warden's
//  noted stagger is `ShadeHerd.test.tsx`'s.
it.each(
    [ShadeKind.Breaker, ShadeKind.Guardian].flatMap((kind) =>
        (
            [
                [HitSide.Left, 0.01],
                [HitSide.Right, 0.01],
                [HitSide.Left, 0.5],
                [HitSide.Right, 0.5],
                [HitSide.Left, 0.76],
                [HitSide.Right, 0.76],
                [HitSide.Left, 1.2],
            ] as const
        ).map(([side, age]) => [kind, side, age] as const),
    ),
)(
    "starts a %s a page first draws mid-flinch on the room's flinch, from the %s %s s in",
    async (kind, side, age) => {
        room = await startTestRoom({ game });
        const stood = room;
        const random = vi.spyOn(Math, "random").mockReturnValue(0);
        const { renderer, scene } = await mount(kind, (adas) =>
            stood.runAuthoritativeSystem((step) =>
                spawn(step, {
                    position: [4, 0, 0],
                    scale: readShadeScale(kind),
                    traits: [
                        ...createShadeTraits(kind, adas),
                        HealthTrait({ current: 600, maximum: 600 }),
                        TargetableTrait,
                        //  The hit as the night's flinch notes it, which this
                        //  room, running no night, does not: `age` seconds
                        //  before the page first draws, 0.5 s on.
                        ShadeHitTrait({
                            atSeconds: readGameSeconds(step) + 0.5 - age,
                            side,
                        }),
                    ],
                }),
            ),
        );
        random.mockRestore();
        try {
            const mesh = scene.getObjectByName(`${kind} core`) as Mesh;
            const record = (
                mesh.geometry as InstancedBufferGeometry
            ).getAttribute(shadeRecords.clip);
            const [struck, other] = (
                side === HitSide.Left
                    ? [HeavyClip.HitLeft, HeavyClip.HitRight]
                    : [HeavyClip.HitRight, HeavyClip.HitLeft]
            ).map((clip) => readClipRow(kind, clip));
            const row = record.getX(0);
            const frame = record.getZ(0);
            expect(row).not.toBe(other);
            if (age < 0.1) {
                expect(row).toBe(struck);
                expect(frame).toBeLessThan(5);
            } else if (age < 0.6) {
                //  Frame 15 of 25, give or take a room step and the page's
                //  first frames.
                expect(row).toBe(struck);
                expect(frame).toBeGreaterThan(12);
                expect(frame).toBeLessThan(19);
            }
            //  At its last step the page plays its last frames or has left
            //  it, never the flinch from its start.
            else if (age < 1) {
                if (row === struck) expect(frame).toBeGreaterThan(20);
            }
            //  Once the flinch is over, the page draws no flinch at all.
            else expect(row).not.toBe(struck);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it("charges the brand in the thrower's hand through its wind-up, and lets it go at the release", async () => {
    room = await startTestRoom({ game });
    const stood = room;
    const { renderer, creature, adas } = await mount(ShadeKind.Caster, (adas) =>
        stood.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [1.6, 0, 0],
                scale: readShadeScale(ShadeKind.Caster),
                traits: [
                    ...createShadeTraits(ShadeKind.Caster, adas),
                    HealthTrait({ current: 60, maximum: 60 }),
                    TargetableTrait,
                ],
            }),
        ),
    );
    const charging = () =>
        followed.filter(
            ({ effect, isStopped }) =>
                !isStopped && (effect === brandCore || effect === brandHalo),
        );
    try {
        await stood.runAuthoritativeSystem((step) =>
            startCast(step, creature, throwerBrand, { target: adas }),
        );
        await stood.play(0.4);
        await act(() => renderer.advanceFrames(20, 1 / 60));
        expect(charging()).toHaveLength(2);
        //  Grown past the brand it holds at rest, a third into the wind-up.
        const core = charging().find(({ effect }) => effect === brandCore);
        expect(core?.rider.scale.x).toBeGreaterThan(brandCharge.from);
        await stood.play(blowSeconds.thrower.windUp);
        await act(() => renderer.advanceFrames(4, 1 / 60));
        expect(charging()).toEqual([]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

/** A runner the room spawns as its night does, its siege's beside it, in
 *  its own herd beside the common's. It stands at the origin, where a
 *  test renderer leaves its anchor. */
async function mountRunner(beside: ReactNode = null) {
    room = await startTestRoom({ game });
    const stood = room;
    let siege: Entity | undefined;
    const mounted = await mount(
        runnerKind,
        (adas) =>
            stood.runAuthoritativeSystem((step) => {
                siege = spawn(step, {
                    position: [0, 0, 0],
                    traits: [SiegeTrait],
                });
                return spawn(step, {
                    position: [0, 0, 0],
                    traits: [
                        ...createShadeTraits(ShadeKind.Shade, adas, 1, {
                            isRunner: true,
                        }),
                        SiegeShadeTrait({ siege, isRunner: true }),
                        HealthTrait({ current: 60, maximum: 60 }),
                        TargetableTrait,
                    ],
                });
            }),
        [ShadeKind.Shade, runnerKind],
        beside,
    );
    if (!siege) throw new Error("No siege stands.");
    //  A test renderer's frames drain no events, as a page's frame loop
    //  does: the page keeps its events for its views once drained, and the
    //  test drains them by hand from here on.
    drainEvents(mounted.page.world);
    return { ...mounted, stood, siege };
}

it("draws a runner in the runner's herd alone, never in the common's whose kind it shares", async () => {
    const { renderer, scene } = await mountRunner();
    try {
        expect(readDrawnCount(scene, runnerKind)).toBe(1);
        expect(readDrawnCount(scene, ShadeKind.Shade)).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

/** Plants the room's runner `creature`, to burst `fuseLeft` seconds on. */
async function plant(
    stood: TestRoom,
    creature: Entity,
    fuseLeft: number,
): Promise<void> {
    await stood.runAuthoritativeSystem((step) =>
        setTrait(step, creature, SiegeShadeTrait, {
            burstAtSeconds: readGameSeconds(step) + fuseLeft,
        }),
    );
}

/** The room's burst of each of `creatures` at `siege`, as a burst that
 *  ends the night takes every planted runner: all taken in one step, the
 *  burst's event at `at`, the first's place. */
async function burst(
    stood: TestRoom,
    siege: Entity,
    creatures: readonly Entity[],
    at = { x: 0, y: 0, z: 0 },
) {
    await stood.runAuthoritativeSystem((step) => {
        for (const creature of creatures) destroy(step, creature);
        emitEvent(
            step,
            RunnerBurstEvent,
            {
                ...at,
                clearAtSeconds: readGameSecondsAfter(
                    step,
                    runnerBurstClearSeconds,
                ),
            },
            { entity: siege },
        );
    });
}

/** Whether `effect` is one of the runner's rings. */
const isRing = (effect: object) =>
    runnerRings.some((ring) => ring.effect === effect);

/** The ring bursts the page played, where each spread. */
const readRings = () =>
    spawned.filter(({ effect }) => isRing(effect)).map(({ at }) => at);

//  The room tells every page of a burst with its event, where the runner
//  stood, and the page plays it there; a runner the room takes with no
//  event only goes.
it("plays the runner's burst where the room says it burst, and stops drawing it", async () => {
    const { renderer, scene, stood, creature, page, siege } =
        await mountRunner();
    try {
        await plant(stood, creature, 0.4);
        await stood.play(0.5);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        expect(readRings()).toEqual([]);
        await burst(stood, siege, [creature], { x: 0.4, y: 0, z: 0 });
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(readRings()).toEqual([{ x: 0.4, y: runnerRingLift, z: 0 }]);
        //  It goes as any creature the room takes, a moment on.
        await act(() => renderer.advanceFrames(20, 1 / 60));
        expect(readDrawnCount(scene, runnerKind)).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("plays only the fresh ring when a page drains two staggered bursts together", async () => {
    const { renderer, stood, page, siege } = await mountRunner();
    try {
        await burst(stood, siege, [], { x: 1, y: 0, z: 0 });
        await stood.play(0.7);
        await burst(stood, siege, [], { x: 1.6, y: 0, z: 0 });
        await stood.play(0.1);
        expect(readRings()).toEqual([]);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(readRings()).toEqual([{ x: 1.6, y: runnerRingLift, z: 0 }]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("keeps a late ring clear of the next nearby burst on a later frame", async () => {
    const { renderer, stood, page, siege } = await mountRunner();
    const at = (x: number) => ({ x, y: 0, z: 0 });
    const ringsAt = () => readRings().map(({ x }) => x);
    try {
        await burst(stood, siege, [], at(1));
        await stood.play(0.25);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(ringsAt()).toEqual([1]);

        // Room time has cleared the first ring, but the page just drew it.
        await stood.play(0.5);
        await burst(stood, siege, [], at(1.6));
        await burst(stood, siege, [], at(4));
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(ringsAt()).toEqual([1, 4]);

        // Once the page has simulated the ring's full life, reuse its place.
        await act(() => renderer.advanceFrames(45, 1 / 60));
        await stood.play(0.7);
        await burst(stood, siege, [], at(1.6));
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(ringsAt()).toEqual([1, 4, 1.6]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  A runner other planted runners pushed out bursts farther from its
//  post, and its ring still passes it: the post of the siege the event
//  names, at the origin here, and never a nearer lantern's.
it("plays a farther ring for a burst farther from its siege's post, a nearer lantern beside it", async () => {
    const { renderer, stood, page, siege } = await mountRunner();
    try {
        await stood.runAuthoritativeSystem((step) =>
            spawnTestLantern(readWritableWorld(step.world), {
                position: [4, 0, 0],
                emptyAtSeconds: 1e12,
                planter: "",
                members: [],
            }),
        );
        await stood.play(0.1);
        await burst(stood, siege, [], { x: 3.2, y: 0, z: 0 });
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        const played = spawned.filter(({ effect }) => isRing(effect));
        expect(played).toHaveLength(1);
        const ring = runnerRings.find(
            ({ effect }) => effect === played[0].effect,
        );
        expect(ring?.reach).toBeGreaterThan(3.2 + ringPastPost);
        expect(ring).not.toBe(runnerRings[0]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  A page that last drew the runner well before the room took it, as a
//  hitch does, holds its crouch while it lingers, whether the room burst
//  it or cleared it with no burst, as at dawn.
it.each([
    ["bursts", true],
    ["clears", false],
])(
    "holds a taken runner's crouch while it lingers, its last draw long before the room %s it",
    async (_, isBurst) => {
        const { renderer, scene, stood, creature, page, siege } =
            await mountRunner();
        try {
            await plant(stood, creature, 1);
            await stood.play(0.4);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(10, 1 / 60));
            //  Crouched: its rise and its swell carry the whole pose.
            expect(
                readRunnerWeight(scene, RunnerClip.SwellRise) +
                    readRunnerWeight(scene, RunnerClip.Swell),
            ).toBeCloseTo(1, 5);
            const crouched = readRunnerPose(scene);
            //  No frame drawn from here to past the fuse's end.
            await stood.play(0.7);
            if (isBurst) await burst(stood, siege, [creature]);
            else
                await stood.runAuthoritativeSystem((step) =>
                    destroy(step, creature),
                );
            await stood.play(0.1);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readRings()).toHaveLength(isBurst ? 1 : 0);
            //  Drawn on in the pose it last drew, for its linger, then gone.
            expect(readDrawnCount(scene, runnerKind)).toBe(1);
            let frames = 0;
            while (readDrawnCount(scene, runnerKind) > 0 && frames < 30) {
                expect(readRunnerPose(scene)).toEqual(crouched);
                await act(() => renderer.advanceFrames(1, 1 / 60));
                frames++;
            }
            expect(readDrawnCount(scene, runnerKind)).toBe(0);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

//  Every page hears every siege's bursts, and plays one only within the
//  creatures' own reach of its camera, as it draws no creature past it.
it("plays a burst within the creatures' reach of the page's camera, and none past it", async () => {
    const eye = new Vector3();
    function ReadEye() {
        eye.copy(useThree((state) => state.camera).position);
        return null;
    }
    const { renderer, stood, page, siege } = await mountRunner(<ReadEye />);
    try {
        for (const [ahead, rings] of [
            [burstSeenReach - 1, 1],
            [burstSeenReach + 1, 1],
        ] as const) {
            await burst(stood, siege, [], {
                x: eye.x + ahead,
                y: eye.y,
                z: eye.z,
            });
            await stood.play(0.1);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(2, 1 / 60));
            expect(readRings()).toHaveLength(rings);
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

/** The runner's calls the pages played, its own file among the runner's
 *  voices. */
const readCalls = () =>
    sounded.filter(
        ({ url }) => url === readShadeVoiceUrl(runnerKind, ShadeVoice.Notice),
    );

//  A runner calls as it shows on its run, so it is heard before it is
//  seen: never one a page caught up on as it joined or came into view,
//  nor one first seen already planted at the lantern.
it("calls as a runner shows on its run, and never for one caught up on or planted", async () => {
    const { renderer, stood, siege, adas } = await mountRunner();
    const bea = await stood.joinPage({ name: "Bea" });
    const beas = await create(
        <WorldProvider world={bea.world}>
            <Replicas />
            <ShadeHerd kind={runnerKind} />
        </WorldProvider>,
    );
    try {
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(readCalls()).toHaveLength(1);
        await act(() => beas.advanceFrames(4, 1 / 60));
        expect(readCalls()).toHaveLength(1);
        await stood.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [1, 0, 0],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, adas, 1, {
                        isRunner: true,
                    }),
                    SiegeShadeTrait({
                        siege,
                        isRunner: true,
                        burstAtSeconds: readGameSeconds(step) + 1.5,
                    }),
                    HealthTrait({ current: 60, maximum: 60 }),
                    TargetableTrait,
                ],
            }),
        );
        await stood.play(0.2);
        await act(() => renderer.advanceFrames(4, 1 / 60));
        expect(readCalls()).toHaveLength(1);
    } finally {
        await beas.unmount();
        await renderer.unmount();
    }
}, 60_000);

//  A page that hides drops the room's cosmetic events, the burst's among
//  them, by the engine's design, and plays none.
it("plays the burst of a runner whose herd drew no frame of its fuse", async () => {
    const { renderer, stood, creature, page, siege } = await mountRunner();
    try {
        //  The herd's frames stop from the plant to past the burst, as a
        //  hitch in drawing stops them, while the page hears the room.
        await plant(stood, creature, 1.5);
        await stood.play(1.6);
        await burst(stood, siege, [creature]);
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(readRings()).toHaveLength(1);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("plays one burst for two planted runners the room takes in one step, as a burst that ends the night does", async () => {
    const { renderer, scene, stood, creature, page, siege, adas } =
        await mountRunner();
    try {
        const other = await stood.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [0, 0, 0],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, adas, 1, {
                        isRunner: true,
                    }),
                    SiegeShadeTrait({ siege, isRunner: true }),
                    HealthTrait({ current: 60, maximum: 60 }),
                    TargetableTrait,
                ],
            }),
        );
        await plant(stood, creature, 0.4);
        await plant(stood, other, 0.6);
        await stood.play(0.5);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        expect(readDrawnCount(scene, runnerKind)).toBe(2);
        await burst(stood, siege, [creature, other]);
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(20, 1 / 60));
        expect(readRings()).toHaveLength(1);
        expect(readDrawnCount(scene, runnerKind)).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("plays no burst for a runner the room takes with no burst, late in its fuse as at dawn, whatever its flame does", async () => {
    const { renderer, stood, creature, page, siege } = await mountRunner();
    try {
        await plant(stood, creature, 1.5);
        await stood.play(1.3);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        await stood.runAuthoritativeSystem((step) => {
            const flame = siege.get(SiegeTrait)?.flame ?? 0;
            destroy(step, creature);
            setTrait(step, siege, SiegeTrait, { flame: flame * 0.8 });
        });
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(20, 1 / 60));
        expect(readRings()).toEqual([]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The bursts' view stands apart from the runner's herd, which waits on
//  the runner's model, so a page whose herd is still loading plays it.
it("plays the burst on every page of the room, one whose runner herd is still loading among them", async () => {
    const { renderer, stood, creature, page, siege } = await mountRunner();
    const bea = await stood.joinPage({ name: "Bea" });
    const beas = await create(
        <WorldProvider world={bea.world}>
            <Replicas />
            <RunnerBursts />
        </WorldProvider>,
    );
    try {
        await plant(stood, creature, 0.4);
        await stood.play(0.5);
        drainEvents(page.world);
        drainEvents(bea.world);
        await act(() => renderer.advanceFrames(6, 1 / 60));
        await act(() => beas.advanceFrames(6, 1 / 60));
        await burst(stood, siege, [creature]);
        await stood.play(0.1);
        //  Each page in turn, so each page's own ring is counted.
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(readRings()).toHaveLength(1);
        drainEvents(bea.world);
        await act(() => beas.advanceFrames(2, 1 / 60));
        expect(readRings()).toHaveLength(2);
    } finally {
        await beas.unmount();
        await renderer.unmount();
    }
}, 60_000);

//  The room's removal says which runner goes: a burst near a runner that
//  stays leaves it drawn as it was, never drawn again from the start of
//  its swell.
it("lets a runner the burst did not take stand, however near its place", async () => {
    const { renderer, scene, stood, creature, page, siege, adas } =
        await mountRunner();
    const tones = () =>
        sounded.filter(
            ({ url, options }) => url === ashenStrain && options.stopWithEntity,
        );
    try {
        const other = await stood.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [0, 0, 0],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, adas, 1, {
                        isRunner: true,
                    }),
                    SiegeShadeTrait({ siege, isRunner: true }),
                    HealthTrait({ current: 60, maximum: 60 }),
                    TargetableTrait,
                ],
            }),
        );
        await plant(stood, creature, 0.4);
        await plant(stood, other, 1.5);
        await stood.play(0.5);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        const toned = tones().length;
        expect(toned).toBeGreaterThan(0);
        //  The first bursts; the second, as near the place, stays.
        await burst(stood, siege, [creature]);
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(20, 1 / 60));
        expect(readRings()).toHaveLength(1);
        expect(readDrawnCount(scene, runnerKind)).toBe(1);
        //  Its tone goes on up: one drawn again from the start of its
        //  swell would play the tone's first step, at pitch 1, again.
        const after = tones()
            .slice(toned)
            .map(({ options }) => options.pitch as number);
        expect(after).not.toContain(1);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The page plays a ring only from the room's event. That the room sends
//  none for a runner it killed, against a siege that tends its runners,
//  is `test/night/homeNight.test.ts`'s.
it("plays no ring for a runner the room killed late in its fuse", async () => {
    const { renderer, scene, stood, creature, page } = await mountRunner();
    try {
        await plant(stood, creature, 0.4);
        await stood.play(0.4);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        await stood.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 10_000 }),
        );
        await stood.play(0.4);
        drainEvents(page.world);
        //  It dies as a common does, its death clip drawn.
        let dying = 0;
        for (let frame = 0; frame < 20; frame++) {
            await act(() => renderer.advanceFrames(1, 1 / 60));
            if (readDrawnCount(scene, runnerKind) > 0)
                dying = Math.max(
                    dying,
                    readRunnerWeight(scene, RunnerClip.Death),
                );
        }
        expect(dying).toBeGreaterThan(0.5);
        expect(readRings()).toEqual([]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The tone's steps play as the room's clock reaches them, read as the
//  engine counts a trait's end on a page, so a room that stops holds the
//  tone where it stands.
it("starts the runner's rising tone as it plants at the lantern, none before, and each step as the room reaches it", async () => {
    const { renderer, stood, creature, page } = await mountRunner();
    const tone = () =>
        sounded.filter(
            ({ url, options }) => url === ashenStrain && options.stopWithEntity,
        );
    try {
        await stood.play(0.5);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        expect(tone()).toEqual([]);
        await stood.runAuthoritativeSystem((step) =>
            setTrait(step, creature, SiegeShadeTrait, {
                burstAtSeconds: readGameSeconds(step) + 1.5,
            }),
        );
        await stood.play(0.05);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(tone()).toHaveLength(1);
        //  The room holds: a second of frames plays nothing more.
        await act(() => renderer.advanceFrames(60, 1 / 60));
        expect(tone()).toHaveLength(1);
        for (let at = 0; at < 13; at++) {
            await stood.play(0.1);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(2, 1 / 60));
        }
        const pitches = tone().map(({ options }) => options.pitch as number);
        expect(pitches).toHaveLength(5);
        for (let each = 1; each < pitches.length; each++)
            expect(pitches[each]).toBeGreaterThan(pitches[each - 1]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("starts the tone part way up for a page that first sees the runner late in its fuse", async () => {
    const { renderer, stood, creature, page } = await mountRunner();
    const tone = () =>
        sounded.filter(
            ({ url, options }) => url === ashenStrain && options.stopWithEntity,
        );
    try {
        await plant(stood, creature, 1.5);
        await stood.play(0.9);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        //  The step in force at once, none earlier.
        expect(tone()).toHaveLength(1);
        expect(tone()[0].options.pitch as number).toBeGreaterThan(1.4);
        for (let at = 0; at < 4; at++) {
            await stood.play(0.1);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(2, 1 / 60));
        }
        //  Past 1.2 s of the fuse its last, highest step has played once,
        //  each step above the one before.
        const pitches = tone().map(({ options }) => options.pitch as number);
        expect(pitches.length).toBeLessThan(4);
        for (let each = 1; each < pitches.length; each++)
            expect(pitches[each]).toBeGreaterThan(pitches[each - 1]);
        expect(pitches.at(-1)).toBeGreaterThanOrEqual(2);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("plays no tone for a runner first seen after its fuse ran", async () => {
    const { renderer, stood, creature, page } = await mountRunner();
    try {
        await plant(stood, creature, 0.2);
        await stood.play(0.6);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(4, 1 / 60));
        expect(
            sounded.filter(
                ({ url, options }) =>
                    url === ashenStrain && options.stopWithEntity,
            ),
        ).toEqual([]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("puts the runner's trail out on the frame it plants", async () => {
    const { renderer, stood, creature, page } = await mountRunner();
    try {
        await stood.play(0.3);
        //  Drawn running at about 4 m/s, since a runner that stands keeps
        //  its fire in. A test renderer places no view, so the frames move
        //  the drawn feet themselves.
        for (let frame = 1; frame <= 18; frame++) {
            for (const anchor of shadeAnchors.values())
                anchor.position.x = frame * 0.07;
            await act(() => renderer.advanceFrames(1, 1 / 60));
        }
        const trail = followed.at(-1);
        expect(trail?.isStopped).toBe(false);
        await plant(stood, creature, 1.5);
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(trail?.isStopped).toBe(true);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

/** The first runner's drawn pose this frame: both records the herd
 *  samples its pose from, whole, the clip it plays and the clip it fades
 *  from, each with its row, frames, frame and share. */
function readRunnerPose(scene: Group) {
    const mesh = scene.getObjectByName(`${runnerKind} core`) as Mesh;
    const geometry = mesh.geometry as InstancedBufferGeometry;
    return [shadeRecords.clip, shadeRecords.fading].flatMap((name) => {
        const record = geometry.getAttribute(name);
        return [record.getX(0), record.getY(0), record.getZ(0), record.getW(0)];
    });
}

/** The weight of `clip` in the first runner the herd draws this frame:
 *  the clip it plays, less the share it fades from, and the clip it fades
 *  from, by that share. */
function readRunnerWeight(scene: Group, clip: string) {
    const mesh = scene.getObjectByName(`${runnerKind} core`) as Mesh;
    const geometry = mesh.geometry as InstancedBufferGeometry;
    const playing = geometry.getAttribute(shadeRecords.clip);
    const fading = geometry.getAttribute(shadeRecords.fading);
    const row = readClipRow(runnerKind, clip);
    const share = playing.getW(0);
    return (
        (playing.getX(0) === row ? 1 - share : 0) +
        (fading.getX(0) === row ? share : 0)
    );
}

//  Read each frame on the room's fixed step: the rise into the crouch
//  covers the body whole while its loops change under it, so a planted
//  runner reaches its crouch and holds it, and never stands back up
//  between its rise and its swell.
it("rises a planted runner into its crouch and holds it, never standing back up", async () => {
    const { renderer, stood, creature, page, scene } = await mountRunner();
    try {
        await stood.play(0.3);
        await act(() => renderer.advanceFrames(6, 1 / 60));
        await plant(stood, creature, 1.5);
        let isRisen = false;
        let isDown = false;
        for (let frame = 0; frame < 36; frame++) {
            await stood.play(1 / 60);
            drainEvents(page.world);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            const standing = readRunnerWeight(scene, RunnerClip.Idle);
            if (readRunnerWeight(scene, RunnerClip.SwellRise) > 0.99)
                isRisen = true;
            if (standing < 0.5) isDown = true;
            else if (isDown) expect.fail(`stood again at frame ${frame}`);
        }
        expect(isRisen).toBe(true);
        expect(readRunnerWeight(scene, RunnerClip.Swell)).toBeCloseTo(1, 5);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("drops a removed runner whose anchor returns while an event still holds its replica", async () => {
    const { renderer, scene, stood, creature, page } = await mountRunner();
    try {
        await plant(stood, creature, 0.4);
        await stood.play(0.4);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        const replica = page.findPageEntity(creature);
        const anchor = replica && shadeAnchors.get(replica);
        if (!replica || !anchor)
            throw new Error("The runner has no anchored replica.");
        expect(readDrawnCount(scene, runnerKind)).toBe(1);
        shadeAnchors.delete(replica);
        await act(() => renderer.advanceFrames(1, 1 / 60));

        //  After removal lands, the stream map no longer holds the replica.
        //  It still stands for readers of the same send's last hit.
        const world = readWritableWorld(page.world);
        const stream = world.get(NetworkEntitiesTrait);
        const id = dumpKey(stood.world, creature);
        if (!stream?.delete(id))
            throw new Error("The runner is missing from the stream.");
        hearStreamedEvent(
            world,
            DamagedEvent,
            {
                amount: 3,
                healthTaken: 3,
                source: null,
                instigatorPlayer: null,
                instigatorTeam: null,
                weapon: null,
                zone: null,
                data: null,
                point: null,
                normal: null,
                surface: null,
                at: new Vector3(),
            },
            { entity: replica },
        );
        expect(replica.isAlive()).toBe(true);
        expect(isRelevant(page.world, replica)).toBe(false);
        shadeAnchors.set(replica, anchor);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(readDrawnCount(scene, runnerKind)).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The room takes a runner whole as it bursts: its body goes on the frame
//  its flash plays, never drawn standing up out of its crouch under it.
it("stops drawing a burst runner on the frame its flash plays", async () => {
    const { renderer, scene, stood, creature, page, siege } =
        await mountRunner();
    try {
        await plant(stood, creature, 0.4);
        await stood.play(0.4);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(10, 1 / 60));
        expect(readDrawnCount(scene, runnerKind)).toBe(1);
        await burst(stood, siege, [creature]);
        await stood.play(0.1);
        drainEvents(page.world);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(readRings()).toHaveLength(1);
        expect(readDrawnCount(scene, runnerKind)).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The Pine's boss turns in place by whole quarters, the room turning its
//  body: the page plays the turn clip on the side it turns, at the room's
//  moment in it, each quarter the clip whole, then its idle again.
it.each([
    [1, WardenClip.TurnLeft],
    [-2, WardenClip.TurnRight],
] as const)(
    "plays a warden's turn of %s quarters as its turn clip, on the room's clock",
    async (quarters, clip) => {
        const { renderer, stood, creature, play } = await mountWarden();
        try {
            await stood.runAuthoritativeSystem((step) =>
                setTrait(step, creature, PineBossTurnTrait, {
                    atSeconds: readGameSeconds(step),
                    quarters,
                }),
            );
            const turnRow = readClipRow(ShadeKind.Warden, clip);
            const quarterTicks = Math.round(
                pineBossBetween.quarterSeconds / 0.05,
            );
            const turning = (
                await play(quarterTicks * Math.abs(quarters) - 1)
            ).slice(1);
            expect(turning.every(({ row }) => row === turnRow)).toBe(true);
            //  Each quarter plays the clip from its start: the frame runs
            //  on, and goes back once between two quarters.
            const frames = turning.map(({ frame }) => frame);
            expect(frames[1]).toBeGreaterThan(frames[0]);
            const restarts = frames.filter(
                (frame, index) => index > 0 && frame < frames[index - 1],
            );
            expect(restarts).toHaveLength(Math.abs(quarters) - 1);
            const after = await play(4);
            expect(after.at(-1)?.row).not.toBe(turnRow);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);
