// @vitest-environment node
import {
    flinchShades,
    HeavyHitchTrait,
    ShadeHitTrait,
    ThrowHitEvent,
} from "../../src/creatures/flinch";
import { WardenClip } from "../../src/creatures/kinds";
import { flareGoldFull, hitLift } from "../../src/creatures/shadeHits";
import { pineBossStrike, pineKneel } from "../../src/pine/bossRules";
import { readHerdWarm } from "../../src/creatures/herdWarm";
import { ashenGlow } from "../../src/creatures/ashenGlow";
import { act, create } from "@react-three/test-renderer";
import { useFrame, type RootState } from "@react-three/fiber";
import {
    readyRendererForTest,
    readDrawnSeconds,
    RefTrait,
    useLoading,
    useDrawnAnimation,
    Replicas,
    WorldProvider,
} from "@spawnite/engine";
import { drainEvents, readWritableWorld } from "@spawnite/engine/testing";
import {
    addTrait,
    ChaseMode,
    ChaseTrait,
    dealDamage,
    destroy,
    dumpKey,
    emitEvent,
    findEntityByDumpKey,
    createDrawnHitZones,
    createTransform,
    HealthTrait,
    HitZonesTrait,
    NetworkEntitiesTrait,
    NetworkIdTrait,
    OneShotClipTrait,
    readDrawnHitZones,
    readControlled,
    readTrait,
    teleport,
    setTrait,
    spawn,
    TargetableTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
    readGameSeconds,
    readRoomSeconds,
    readTickRate,
} from "@spawnite/engine/core";
import { CreatureZone, readKindPose } from "../../src/weapons/cores";
import { isKindBlowShown } from "../../src/weapons/rules";
import { GunSound } from "../../src/weapons/sounds";
import {
    ashenSpeeds,
    blowSeconds,
    commonPlaces,
    runner,
} from "../../src/night/table";
import {
    commonHitEmbers,
    shadeDeathEmbers,
    shadeHitFlash,
} from "../../src/effects/effectFiles";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { readFile } from "node:fs/promises";
import {
    Group,
    type InstancedBufferGeometry,
    InterleavedBufferAttribute,
    Line3,
    Mesh,
    Vector3,
} from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import {
    drawnShades,
    releaseShadeDraw,
    shadeAnchors,
    useAnchor,
} from "../../src/creatures/anchors";
import {
    isWardBlowLanding,
    measureEyesReturn,
    measureFeint,
    measureNotice,
    measureTell,
    measureWindUp,
    noticeSeconds,
    readFirstScreen,
    readFirstSeconds,
    readHerdMotion,
    readWarmStep,
    ShadeHerd,
} from "../../src/creatures/ShadeHerd";
import { carriedLantern, NightCarryTrait } from "../../src/night/light";
import {
    coverKinds,
    laterWarmBellSeconds,
    ShadeHerds,
} from "../../src/night/Night";
import {
    AshenClip,
    creatureFiles,
    HeavyClip,
    herdWarmSeconds,
    runnerKind,
    ThrowerClip,
    WatcherClip,
    type BakedKind,
} from "../../src/creatures/kinds";
import { bakeShade } from "../../src/creatures/shadeBake";
import {
    HeavyKnock,
    heavyKnocks,
    HitSide,
} from "../../src/creatures/shadeHits";
import {
    mostOfOneVoice,
    readShadeVoiceUrl,
    ShadeVoice,
} from "../../src/creatures/shadeVoices";
import { shadeRecords } from "../../src/creatures/shadeMaterials";
import {} from "../../src/lantern/lantern";
import { readShadeTellSeconds, SiegeShadeTrait } from "../../src/night/siege";
import { game } from "../../src/game";
//  The night's views, which give a shade its view, as the scenes that
//  mount the night import them.
import "../../src/night/NightViews";
import {
    CommonFeintTrait,
    createShadeTraits,
    paceShades,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
    ShadeTrait,
} from "../../src/night/shades";
import { spawnDeepShade } from "../../src/deep/population";
import {
    commonBite,
    heavyClaw,
    throwerBrand,
    tellSeconds,
} from "../../src/night/claw";
import {
    cancelCast,
    CastingTrait,
    startCast,
} from "@spawnite/engine/abilities";
import { CasterCues } from "../../src/creatures/casterCues";
import { readDrawnPoint } from "./drawnShots";

//  A creature the room streams to a page has one view there, the night's
//  marker the engine places, and its kind's herd draws it once, beside
//  the engine's draw of the rest of the stream.

/** The kinds drawn from a baked file, each by its own herd. */
const bakedKinds: ShadeKind[] = [
    ShadeKind.Shade,
    ShadeKind.Watcher,
    ShadeKind.Caster,
    ShadeKind.Breaker,
];
const models = new Map<string, GLTF>();
const standIns = new Map<string, { scene: Group }>();

//  A herd's warm-up of a tenth of a second, so a test steps through every
//  kind's on the clock.
vi.mock("../../src/creatures/kinds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/creatures/kinds")>()),
    herdWarmSeconds: 0.1,
}));

//  Whether a kind holds its kill for its sound, which a test turns off for
//  a common to stand in for the warden, whose file a node test cannot
//  bake.
const killHold = vi.hoisted(() => ({ isOff: false }));
vi.mock("../../src/creatures/shadeHits", async (importOriginal) => {
    const hits =
        await importOriginal<typeof import("../../src/creatures/shadeHits")>();
    return {
        ...hits,
        holdsKillForCue: (kind: Parameters<typeof hits.holdsKillForCue>[0]) =>
            !killHold.isOff && hits.holdsKillForCue(kind),
    };
});

//  Each creature's own file, which holds no image a node test cannot
//  decode; every other file a bare group.
vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        (_loader, url) => {
            const name = String(url).split("/").pop() ?? "";
            const model = models.get(name) ??
                standIns.get(name) ?? {
                    scene: new Group(),
                };
            //  One stand-in a file, as a loader caches it: a new one each
            //  load hands a model view a new object every render, which
            //  React Three Fiber rebuilds without end, as an ember coal's
            //  did once a shade died.
            standIns.set(name, model);
            return model;
        },
    ),
);

//  The particles the herd plays, caught: a test renderer mounts no scene's
//  `Particles`. One spawner for every caller, as the engine's is, since a
//  view that depends on it would loop on a new one each render.
const { spawned, followed, spawner } = vi.hoisted(() => {
    const caught: { effect: object; burst: Record<string, unknown> }[] = [];
    //  Each effect played on an object, the object it rides, its rate
    //  multiplier as last set, and whether it stopped.
    const riding: {
        effect: object;
        parent: { position: { x: number; y: number; z: number } };
        rate: number;
        isStopped: boolean;
    }[] = [];
    return {
        spawned: caught,
        followed: riding,
        spawner: {
            //  A copy of the burst's point, as the spawner reads it at once.
            spawn: (effect: object, burst: Record<string, unknown>) =>
                caught.push({
                    effect,
                    burst: { ...burst, at: { ...(burst.at as object) } },
                }),
            follow: (
                effect: object,
                parent: (typeof riding)[number]["parent"],
                options: { rateMultiplier?: number } = {},
            ) => {
                const ride = {
                    effect,
                    parent,
                    rate: options.rateMultiplier ?? 1,
                    isStopped: false,
                };
                riding.push(ride);
                return {
                    stop: () => {
                        ride.isStopped = true;
                    },
                    setColor: () => undefined,
                    setRateMultiplier: (rate: number) => {
                        ride.rate = rate;
                    },
                    setScale: () => undefined,
                };
            },
        },
    };
});
//  The guns' sounds the herd plays, caught.
const bellReads = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../src/night/night.plugin", async (importOriginal) => {
    const { readCycleClock } = await import("../../src/night/clock");
    return {
        ...(await importOriginal<
            typeof import("../../src/night/night.plugin")
        >()),
        //  The test's world keeps no day clock: the bell's window always
        //  open, which the later kinds' warm-ups wait on.
        //  A tenth of a second of the window gone at each read, one a frame.
        readBellClock: () => {
            bellReads.count += 1;
            return {
                ...readCycleClock(0),
                isBellOpen: true,
                bellSecondsLeft: 10_000 - bellReads.count / 10,
            };
        },
    };
});

const played = vi.hoisted(() => [] as string[]);
//  The kill's cue's clock, which a test moves by hand, and the seconds the
//  cue waits on it after its call, which its own test times after its
//  shot's hit; at once unless a test sets it.
const cue = vi.hoisted(() => ({ seconds: 100, wait: 0 }));
vi.mock("../../src/weapons/sounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/weapons/sounds")>()),
    playGunSound: (sound: string) => played.push(sound),
    readCueSeconds: () => cue.seconds,
    readKillCueSeconds: () => cue.seconds + cue.wait,
    //  The kill's cue on the audio's clock, the warden's.
    playKillCue: () => played.push("kill"),
}));
//  The one-shots the creatures' voices play, caught: a game's test has no
//  audio stand-in to hear them.
const voiced = vi.hoisted(
    () =>
        [] as {
            url: string;
            options: Record<string, unknown>;
            isStopped: boolean;
        }[],
);
/** The wall's seconds a frame hands `useUnscaledFrame`, where a case holds
 *  the world, whose frames then hand `useFrame` none; the frame's own
 *  seconds otherwise, as the test renderer's clock gives both. */
const wallClock = vi.hoisted(() => ({
    seconds: undefined as number | undefined,
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useUnscaledFrame: (
        callback: (state: RootState, deltaSeconds: number) => void,
        priority?: number,
    ) =>
        useFrame(
            (state, deltaSeconds) =>
                callback(state, wallClock.seconds ?? deltaSeconds),
            priority,
        ),
    useParticles: () => spawner,
    playSound: (url: string, options: Record<string, unknown> = {}) => {
        const play = { url, options, isStopped: false };
        voiced.push(play);
        return {
            stop: () => {
                play.isStopped = true;
            },
            isPlaying: () => !play.isStopped,
        };
    },
    preloadSound: () => undefined,
}));

/** The name of `kind`'s file, as the loader is asked for it. */
const readFileName = (kind: BakedKind) =>
    creatureFiles[kind].file.split("/").pop() ?? "";

beforeAll(async () => {
    //  The runner's herd, which every list of the herds mounts, too.
    const kinds: BakedKind[] = [...bakedKinds, runnerKind, ShadeKind.Warden];
    for (const kind of kinds) {
        const name = readFileName(kind);
        const file = await readFile(
            new URL(
                `../../public/${creatureFiles[kind].file}`,
                import.meta.url,
            ),
        );
        models.set(
            name,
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
    spawned.length = 0;
    followed.length = 0;
    played.length = 0;
    cue.wait = 0;
    killHold.isOff = false;
    voiced.length = 0;
    await room?.close();
    room = undefined;
});

/** Shades the herd's draws named `name` draw this frame, summed over
 *  every herd in `scene`. */
function readDrawn(scene: Group, name: string) {
    const meshes = scene.getObjectsByProperty("name", name);
    if (meshes.length === 0) throw new Error(`The herd has no ${name}.`);
    return meshes.reduce(
        (sum, mesh) =>
            sum +
            ((mesh as Mesh).geometry as InstancedBufferGeometry).instanceCount,
        0,
    );
}

it.each(bakedKinds)(
    "draws a streamed %s once on a room's page, in its kind's herd alone, with no second view",
    async (kind) => {
        const warn = vi
            .spyOn(console, "warn")
            .mockImplementation(() => undefined);
        room = await startTestRoom({ game });
        const ada = await room.joinPage({ name: "Ada" });
        const [adas] = readControlled(room.world, ada.player);
        if (!adas) throw new Error("Ada's page has no woodsman.");
        const shade = await room.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [4, 0, 0],
                traits: [
                    ShadeTrait({ kind, lantern: adas }),
                    ChaseTrait({
                        speed: 0,
                        reach: 3,
                        target: adas,
                        mode: ChaseMode.Route,
                    }),
                    HealthTrait({ current: 30, maximum: 30 }),
                    TargetableTrait,
                ],
            }),
        );
        await room.play(0.5);
        await readyRendererForTest();
        const renderer = await create(
            <WorldProvider world={ada.world}>
                <Replicas />
                {bakedKinds.map((each) => (
                    <ShadeHerd key={each} kind={each} />
                ))}
            </WorldProvider>,
        );
        try {
            await act(() => renderer.advanceFrames(3, 1 / 60));
            expect(
                warn.mock.calls.filter(([message]) =>
                    String(message).startsWith("Two views draw"),
                ),
            ).toEqual([]);
            const copy = ada.findPageEntity(shade);
            if (!copy) throw new Error("Ada's page holds no copy of it.");
            //  The engine places its one view, the night's marker, which
            //  the herd reads.
            const placed = readTrait(copy, RefTrait)?.object;
            const anchor = shadeAnchors.get(copy);
            let isAnchorPlaced = false;
            anchor?.traverseAncestors((parent) => {
                if (parent === placed) isAnchorPlaced = true;
            });
            expect(isAnchorPlaced).toBe(true);
            //  The view draws nothing of its own: no capsule beside the
            //  herd.
            const drawnInView: Mesh[] = [];
            placed?.traverse((child) => {
                if (child instanceof Mesh) drawnInView.push(child);
            });
            expect(drawnInView).toEqual([]);
            //  Its kind's herd draws it once in each of its passes, and
            //  every other kind's herd draws none.
            const scene = renderer.scene.instance as unknown as Group;
            for (const each of bakedKinds) {
                const drawn = each === kind ? 1 : 0;
                expect(
                    readDrawn(scene, `${each} core`) +
                        readDrawn(scene, `${each} core far`),
                    each,
                ).toBe(drawn);
                //  A kind whose file carries no smoke, the Ashen, draws none.
                if (creatureFiles[each].hasSmoke !== false)
                    expect(readDrawn(scene, `${each} smoke`), each).toBe(drawn);
                //  A kind that draws no eyes' card, the Ashen, writes it none.
                expect(readDrawn(scene, `${each} lights`), each).toBe(
                    creatureFiles[each].hasEyes === false ? 0 : drawn,
                );
            }
        } finally {
            await renderer.unmount();
            warn.mockRestore();
        }
    },
    60_000,
);

it("marks the records it writes for upload in each frame it draws a creature, its rows alone", async () => {
    const [kind] = bakedKinds;
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: [4, 0, 0],
            traits: [
                ShadeTrait({ kind, lantern: adas }),
                ChaseTrait({
                    speed: 0,
                    reach: 3,
                    target: adas,
                    mode: ChaseMode.Route,
                }),
                HealthTrait({ current: 30, maximum: 30 }),
                TargetableTrait,
            ],
        }),
    );
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <ShadeHerd kind={kind} />
        </WorldProvider>,
    );
    try {
        await act(() => renderer.advanceFrames(3, 1 / 60));
        const scene = renderer.scene.instance as unknown as Group;
        const drawing = [`${kind} core`, `${kind} core far`]
            .map((name) => scene.getObjectByName(name) as Mesh)
            .find(
                (mesh) =>
                    (mesh.geometry as InstancedBufferGeometry).instanceCount ===
                    1,
            );
        if (!drawing) throw new Error("The herd draws no core.");
        const records = Object.values(drawing.geometry.attributes).find(
            (attribute): attribute is InterleavedBufferAttribute =>
                attribute instanceof InterleavedBufferAttribute,
        )!.data;
        const version = records.version;
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(records.version).toBeGreaterThan(version);
        expect(records.updateRanges).toEqual([
            { start: 0, count: records.stride },
        ]);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("builds every kind's herd before its first creature, and draws the first one in it with no mount", async () => {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    await readyRendererForTest();
    useLoading.setState({ ready: false });
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <ShadeHerds />
        </WorldProvider>,
    );
    try {
        const scene = renderer.scene.instance as unknown as Group;
        const laterKinds = bakedKinds.filter(
            (kind) => !coverKinds.includes(kind),
        );
        //  Under the loading screen the first minutes' kinds warm, and no
        //  other.
        await turnUntil(renderer, () =>
            coverKinds.every((kind) => scene.getObjectByName(`${kind} core`)),
        );
        for (const kind of laterKinds)
            expect(scene.getObjectByName(`${kind} core`), kind).toBeUndefined();
        //  The loading screen lifts, and the bell's window stands open
        //  long enough, from which the others warm.
        await act(async () => useLoading.setState({ ready: true }));
        onTestFinished(() => useLoading.setState({ ready: false }));
        await act(() =>
            renderer.advanceFrames(laterWarmBellSeconds * 10 + 10, 0.1),
        );
        //  The herds' code loads as a chunk of its own, and one kind warms
        //  every `herdWarmSeconds`.
        //  The runner's herd too, apart from the common's whose kind it
        //  shares.
        const herds: BakedKind[] = [...bakedKinds, runnerKind];
        await turnUntil(renderer, () =>
            herds.every((kind) => scene.getObjectByName(`${kind} core`)),
        );
        //  Each herd stands baked with no creature yet: its draws are in
        //  the scene and draw none.
        const cores = new Map(
            herds.map((kind) => [kind, scene.getObjectByName(`${kind} core`)]),
        );
        for (const [kind, core] of cores) {
            expect(core, kind).toBeInstanceOf(Mesh);
            expect(readDrawn(scene, `${kind} core`), kind).toBe(0);
        }
        //  The last kind's empty draws show for its warm-up, so its shaders
        //  build, then hide, as every kind's before it did.
        const last = cores.get(ShadeKind.Breaker) as Mesh;
        await act(() => renderer.advanceFrames(3, 1 / 60));
        expect(last.visible).toBe(true);
        await turnUntil(renderer, () => !last.visible, herdWarmSeconds * 20);
        for (const [kind, core] of cores)
            expect(core?.visible, kind).toBe(false);
        //  The first shade wakes: the herd standing draws it.
        await room.runAuthoritativeSystem((step) =>
            spawn(step, {
                position: [4, 0, 0],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, adas),
                    HealthTrait({ current: 30, maximum: 30 }),
                    TargetableTrait,
                ],
            }),
        );
        await room.play(0.5);
        await act(() => renderer.advanceFrames(3, 1 / 60));
        for (const [kind, core] of cores)
            expect(scene.getObjectByName(`${kind} core`), kind).toBe(core);
        expect(
            readDrawn(scene, `${ShadeKind.Shade} core`) +
                readDrawn(scene, `${ShadeKind.Shade} core far`),
        ).toBe(1);
        expect(
            readDrawn(scene, `${runnerKind} core`) +
                readDrawn(scene, `${runnerKind} core far`),
        ).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("draws a creature that wakes before its kind has warmed, and warms no other kind while it fights", async () => {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    await readyRendererForTest();
    useLoading.setState({ ready: true });
    onTestFinished(() => useLoading.setState({ ready: false }));
    //  A breaker, the last kind to warm, wakes beside her as the screen
    //  lifts.
    const breaker = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: [4, 0, 0],
            traits: [
                ...createShadeTraits(ShadeKind.Breaker, adas),
                HealthTrait({ current: 30, maximum: 30 }),
                TargetableTrait,
            ],
        }),
    );
    await room.play(0.5);
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <ShadeHerds />
        </WorldProvider>,
    );
    const scene = renderer.scene.instance as unknown as Group;
    try {
        await turnUntil(renderer, () =>
            scene.getObjectByName(`${ShadeKind.Breaker} core`),
        );
        //  The bell's window stands open long enough, then long enough for
        //  every kind to have warmed outside a fight.
        await act(() =>
            renderer.advanceFrames(laterWarmBellSeconds * 10 + 10, 0.1),
        );
        await turnUntil(renderer, () => false, herdWarmSeconds * 6);
        expect(
            readDrawn(scene, `${ShadeKind.Breaker} core`) +
                readDrawn(scene, `${ShadeKind.Breaker} core far`),
        ).toBe(1);
        expect(
            scene.getObjectByName(`${ShadeKind.Caster} core`),
        ).toBeUndefined();
        //  The fight ends, and the warm-ups go on.
        await room.runAuthoritativeSystem((step) => destroy(step, breaker));
        await room.play(0.5);
        await turnUntil(renderer, () =>
            bakedKinds.every((kind) => scene.getObjectByName(`${kind} core`)),
        );
        for (const kind of bakedKinds)
            expect(scene.getObjectByName(`${kind} core`), kind).toBeInstanceOf(
                Mesh,
            );
    } finally {
        await renderer.unmount();
    }
}, 60_000);

/** Steps `renderer`'s frames on the clock until `isDone` holds, or for
 *  `seconds` at most. */
async function turnUntil(
    renderer: Awaited<ReturnType<typeof create>>,
    isDone: () => unknown,
    seconds = 10,
) {
    const until = performance.now() + seconds * 1000;
    while (!isDone() && performance.now() < until)
        await act(async () => {
            await renderer.advanceFrames(1, 1 / 60);
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
}

/** The record `name` of the first creature `kind`'s herd draws, read
 *  from its near core's records. */
function readRecord(scene: Group, kind: ShadeKind, name: string) {
    const mesh = scene.getObjectByName(`${kind} core`) as Mesh;
    const record = (mesh.geometry as InstancedBufferGeometry).getAttribute(
        name,
    );
    return [record.getX(0), record.getY(0), record.getZ(0), record.getW(0)];
}

/** The first row of `clip` in `kind`'s baked texture, which a record's
 *  clip names. */
function readClipRow(kind: ShadeKind, clip: string) {
    const model = models.get(readFileName(kind));
    if (!model) throw new Error(`No ${readFileName(kind)} loaded.`);
    const bake = bakeShade(model.scene, model.animations, creatureFiles[kind]);
    return bake.clips[clip].firstRow;
}

/** Where the test renderer's camera stands: 5 m down +z, at a shoulder
 *  camera's height over the ground, looking down -z. */
const testCamera = [0, 1.5, 5] as const;

function MountedShadeAnchor({ entity }: { entity: Entity }) {
    return <group ref={useAnchor(shadeAnchors, entity)} />;
}

function herdPage(
    world: World,
    kind: ShadeKind,
    hasReplicas = true,
    mountedReplica?: Entity,
) {
    return (
        <WorldProvider world={world}>
            {hasReplicas ? (
                <Replicas />
            ) : (
                mountedReplica && <MountedShadeAnchor entity={mountedReplica} />
            )}
            <ShadeHerd kind={kind} />
        </WorldProvider>
    );
}

/** A room with Ada's page, one creature of `kind` `metres` from her
 *  along +x, or at `at`, and its herd drawing it on her page. */
async function standOne(
    kind: ShadeKind,
    metres = 4,
    at: [number, number, number] = [metres, 0, 0],
    camera: readonly [number, number, number] = testCamera,
) {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const creature = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: at,
            scale: readShadeScale(kind),
            traits: [
                ...createShadeTraits(kind, adas),
                ShadeNoticeTrait,
                //  A watcher has no health, so a hit takes none.
                ...(kind === ShadeKind.Watcher
                    ? []
                    : [HealthTrait({ current: 60, maximum: 60 })]),
                TargetableTrait,
            ],
        }),
    );
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(herdPage(ada.world, kind), {
        camera: { position: camera },
    });
    await act(() => renderer.advanceFrames(3, 1 / 60));
    //  A test renderer's frames drain no events, as the frame loop does
    //  once a frame: the page's are drained by hand from here on.
    drainEvents(ada.world);
    const scene = renderer.scene.instance as unknown as Group;
    return {
        renderer,
        creature,
        scene,
        page: ada.world,
        replica: ada.findPageEntity(creature),
        shooter: adas,
    };
}

/** Steps the room a tick and draws a tick's frames at 60 a second, as a
 *  page draws a body the stream brings, until `check` holds or `seconds`
 *  ran: a common the herd draws from its records draws a change at the
 *  moment the room judges it, a stream's delay after the room made it. */
async function drawUntil(
    renderer: Awaited<ReturnType<typeof create>>,
    check: () => boolean,
    seconds = 0.5,
) {
    const tickRate = readTickRate(room!.world);
    for (let tick = 0; tick < seconds * tickRate && !check(); tick++) {
        await room!.runAuthoritativeSystem(() => undefined);
        await act(() => renderer.advanceFrames(60 / tickRate, 1 / 60));
    }
}

/** Starts `creature`'s blow at `target` in the room, as its night does:
 *  a common's bite, or another kind's claw. */
async function startClaw(creature: Entity, target: Entity) {
    if (!room) throw new Error("No room stands.");
    const kind = creature.get(ShadeTrait)?.kind;
    const blow =
        kind === ShadeKind.Shade
            ? commonBite
            : kind === ShadeKind.Caster
              ? throwerBrand
              : heavyClaw;
    const refusal = await room.runAuthoritativeSystem((step) =>
        startCast(step, creature, blow, { target }),
    );
    expect(refusal).toBeUndefined();
}

it.each([
    ["within grace", 1],
    ["after grace", 18],
] as const)(
    "draws a live watcher whose replica view returns %s",
    async (_, framesAway) => {
        const kind = ShadeKind.Watcher;
        const { renderer, creature, replica, scene, page } =
            await standOne(kind);
        try {
            if (!room || !replica)
                throw new Error("The watcher has no replica.");
            expect(shadeAnchors.has(replica)).toBe(true);
            await renderer.update(herdPage(page, kind, false));
            expect(shadeAnchors.has(replica)).toBe(false);
            expect(replica.isAlive()).toBe(true);
            await act(() => renderer.advanceFrames(framesAway, 1 / 60));
            await renderer.update(herdPage(page, kind));
            expect(shadeAnchors.has(replica)).toBe(true);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readRecord(scene, kind, shadeRecords.state)[2]).toBe(0);

            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 10 }),
            );
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readRecord(scene, kind, shadeRecords.clip)[0]).toBe(
                readClipRow(kind, WatcherClip.Flinch),
            );
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

interface ReplacementOptions {
    kind: ShadeKind;
    id: string;
}

/** Wrap the allocator's eight-bit generation so the next creature takes
 *  the released handle, even if the herd still draws its old body. */
function replaceShade(page: World, { kind, id }: ReplacementOptions) {
    const writable = readWritableWorld(page);
    const stream = writable.get(NetworkEntitiesTrait);
    if (!stream) throw new Error("The page has no stream map.");
    for (let allocation = 0; allocation < 255; allocation++)
        writable.spawn().destroy();
    const replacement = writable.spawn(
        NetworkIdTrait({ id }),
        TransformTrait(createTransform()),
        ...createShadeTraits(kind, null),
    );
    stream.set(id, replacement);
}

it.each([
    ["same", "after its view unmounts", true],
    ["different", "after its view unmounts", true],
    ["same", "while its view stays mounted", false],
] as const)(
    "starts a fresh watcher under the %s stream key %s",
    async (key, _, unmountView) => {
        const kind = ShadeKind.Watcher;
        const { renderer, creature, replica, scene, page } =
            await standOne(kind);
        try {
            if (!room || !replica)
                throw new Error("The watcher has no replica.");
            const activeRoom = room;
            const id = dumpKey(activeRoom.world, creature);
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 10 }),
            );
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readRecord(scene, kind, shadeRecords.clip)[0]).toBe(
                readClipRow(kind, WatcherClip.Flinch),
            );

            //  Hold the same React ref callback and group through the
            //  replacement, even if the real replica query commits early.
            if (!unmountView)
                await renderer.update(herdPage(page, kind, false, replica));
            const anchor = shadeAnchors.get(replica);
            expect(anchor).toBeDefined();
            if (unmountView) {
                await renderer.update(herdPage(page, kind, false));
                await act(() => renderer.advanceFrames(1, 1 / 60));
            }
            const replacementId = key === "same" ? id : "new-watcher";
            await act(async () => {
                await activeRoom.runAuthoritativeSystem((step) =>
                    destroy(step, creature),
                );
                await activeRoom.playUntil(() => !replica.isAlive());
                replaceShade(page, { kind, id: replacementId });
            });
            expect(findEntityByDumpKey(page, replacementId)).toBe(replica);
            if (unmountView) await renderer.update(herdPage(page, kind));
            else expect(shadeAnchors.get(replica)).toBe(anchor);
            expect(shadeAnchors.has(replica)).toBe(true);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readRecord(scene, kind, shadeRecords.clip)[0]).toBe(
                readClipRow(kind, WatcherClip.Idle),
            );
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it("flinches a watcher at a shot that takes no health, and folds it back into the dark as the room removes it", async () => {
    const { renderer, creature, scene, page } = await standOne(
        ShadeKind.Watcher,
    );
    try {
        const shadeClip = shadeRecords.clip;
        expect(readRecord(scene, ShadeKind.Watcher, shadeClip)[0]).toBe(
            readClipRow(ShadeKind.Watcher, WatcherClip.Idle),
        );
        if (!room) throw new Error("No room stands.");
        await room.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 10 }),
        );
        await room.play(0.1);
        drainEvents(page);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(readRecord(scene, ShadeKind.Watcher, shadeClip)[0]).toBe(
            readClipRow(ShadeKind.Watcher, WatcherClip.Flinch),
        );
        //  The night folds it back once it has flinched
        //  (`test/night/edge.test.ts`); this room runs no night, so it
        //  removes it as the night does. It unravels where it stood, the
        //  fold's clip under it.
        await room.runAuthoritativeSystem((step) => destroy(step, creature));
        await room.play(0.2);
        await act(() => renderer.advanceFrames(12, 1 / 60));
        const [, , death] = readRecord(
            scene,
            ShadeKind.Watcher,
            shadeRecords.state,
        );
        expect(death).toBeGreaterThan(0);
        expect(readRecord(scene, ShadeKind.Watcher, shadeClip)[0]).toBe(
            readClipRow(ShadeKind.Watcher, WatcherClip.Fold),
        );
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("keeps a flame-biter green through a missing view and its death after removal", async () => {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [shooter] = readControlled(room.world, ada.player);
    if (!shooter) throw new Error("Ada's page has no woodsman.");
    const kind = ShadeKind.Shade;
    const creature = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: [4, 0, 0],
            traits: [
                ...createShadeTraits(kind, shooter),
                SiegeShadeTrait({ isFlameBiter: true }),
                HealthTrait({ current: 30, maximum: 30 }),
                TargetableTrait,
            ],
        }),
    );
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(herdPage(ada.world, kind), {
        camera: { position: testCamera },
    });
    try {
        await act(() => renderer.advanceFrames(3, 1 / 60));
        const scene = renderer.scene.instance as unknown as Group;
        drainEvents(ada.world);
        const replica = ada.findPageEntity(creature);
        if (!replica) throw new Error("The biter has no replica.");
        const readBody = () => {
            expect(readDrawn(scene, `${kind} core`)).toBe(1);
            const [mark, , death] = readRecord(scene, kind, shadeRecords.state);
            expect(mark).toBe(1);
            return death;
        };
        expect(readBody()).toBe(0);
        await renderer.update(herdPage(ada.world, kind, false));
        expect(shadeAnchors.has(replica)).toBe(false);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(readBody()).toBe(0);
        await renderer.update(herdPage(ada.world, kind));
        await act(() => renderer.advanceFrames(1, 1 / 60));

        const refusal = await room.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 30, source: shooter }),
        );
        expect(refusal).toBeNull();
        await room.play(2 / readTickRate(room.world));
        drainEvents(ada.world);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(replica.isAlive()).toBe(true);
        const dying = readBody();
        expect(dying).toBeGreaterThan(0);

        const activeRoom = room;
        await act(async () => {
            await activeRoom.play(0.2);
            drainEvents(ada.world);
        });
        expect(replica.isAlive()).toBe(false);
        await act(() => renderer.advanceFrames(5, 1 / 60));
        expect(readBody()).toBeGreaterThan(dying);

        const id = "replacement-common";
        await act(async () => replaceShade(ada.world, { kind, id }));
        expect(findEntityByDumpKey(ada.world, id)).toBe(replica);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(readDrawn(scene, "shade core")).toBe(1);
        const [mark, , death] = readRecord(scene, kind, shadeRecords.state);
        expect(mark).toBe(0);
        expect(death).toBe(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

/** How hot the first creature `kind`'s herd draws burns: the red of its
 *  head and eyes, 0 to 1. */
const readHeat = (scene: Group, kind: ShadeKind) =>
    readRecord(scene, kind, shadeRecords.state)[1];

it("burns a shade's head and eyes red from its wind-up's first frame, rising to its blow, and none once the blow lands", async () => {
    //  In its blow's reach of her: 0.3 m between the two bodies.
    const { renderer, creature, scene, shooter, page } = await standOne(
        ShadeKind.Shade,
        1,
    );
    try {
        if (!room) throw new Error("No room stands.");
        expect(readHeat(scene, ShadeKind.Shade)).toBe(0);
        await startClaw(creature, shooter);
        //  Read each room tick through the common's tell and 0.3 s past
        //  its blow.
        const tickRate = readTickRate(room.world);
        const heats: number[] = [];
        const overs: number[] = [];
        let isLungeShown = false;
        const readSeconds = blowSeconds.common.windUp + 0.3;
        for (let tick = 0; tick < readSeconds * tickRate; tick++) {
            await room.play(1 / tickRate);
            drainEvents(page);
            await act(() => renderer.advanceFrames(60 / tickRate, 1 / 60));
            heats.push(readHeat(scene, ShadeKind.Shade));
            overs.push(readDrawn(scene, "shade tell over"));
            isLungeShown ||=
                readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0] ===
                readClipRow(ShadeKind.Shade, AshenClip.Lunge);
        }
        const burning = heats.filter((heat) => heat > 0);
        //  A third of its red from its first frame, then hotter each read
        //  to its blow; on her own page the tell counts to the room's
        //  deadline on her clock, so it ends no later than the blow does.
        //  A sixth of a second of reads or more.
        expect(burning.length).toBeGreaterThanOrEqual(Math.ceil(tickRate / 6));
        expect(burning[0]).toBeGreaterThanOrEqual(0.35);
        expect(burning[0]).toBeLessThan(0.8);
        for (let index = 1; index < burning.length; index++)
            expect(burning[index]).toBeGreaterThanOrEqual(burning[index - 1]);
        expect(isLungeShown).toBe(true);
        //  The blow landed: the red is out.
        expect(heats.at(-1)).toBe(0);
        //  Aimed at her, the tell's eyes draw over her own body too, while
        //  it burns and no longer, though the Ashen draws no eyes' card
        //  of its own.
        expect(
            heats.map((heat, index) => (heat > 0 ? 1 : 0) === overs[index]),
        ).not.toContain(false);
        expect(shooter.get(HealthTrait)?.current).toBeLessThan(100);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("lifts the Ashen's chest glow off its body as one card at its sternum within the glow's reach, and draws its eyes on the same draw past it", async () => {
    //  Its front along -z, the camera 3 m before it.
    const near = await standOne(ShadeKind.Shade, 0, [0, 0, 0], [0, 1.5, -3]);
    try {
        //  Settled into its idle on the page, which draws it a
        //  stream's delay after the room, later at a lower rate.
        const idleRow = readClipRow(ShadeKind.Shade, AshenClip.Idle);
        await drawUntil(near.renderer, () => {
            const [row, , , blend] = readRecord(
                near.scene,
                ShadeKind.Shade,
                shadeRecords.clip,
            );
            return row === idleRow && blend === 0;
        });
        expect(readDrawn(near.scene, "shade glow")).toBe(1);
        const mesh = near.scene.getObjectByName("shade glow") as Mesh;
        const halo = (mesh.geometry as InstancedBufferGeometry).getAttribute(
            shadeRecords.halo,
        );
        //  At the sternum, under the eyes and over the belt.
        expect(halo.getY(0)).toBeGreaterThan(1.2);
        expect(halo.getY(0)).toBeLessThan(1.5);
        expect(halo.getW(0)).toBeGreaterThan(0);
    } finally {
        await near.renderer.unmount();
    }
    const far = await standOne(
        ShadeKind.Shade,
        0,
        [0, 0, 0],
        [0, 1.5, -(ashenGlow.card.reach + 1)],
    );
    try {
        //  Past the card's reach its eyes still ride the glow's draw,
        //  shown as the eyes are, with the card out.
        expect(readDrawn(far.scene, "shade glow")).toBe(1);
        const geometry = (far.scene.getObjectByName("shade glow") as Mesh)
            .geometry as InstancedBufferGeometry;
        expect(geometry.getAttribute(shadeRecords.halo).getW(0)).toBe(0);
        expect(
            geometry.getAttribute(shadeRecords.eyes).getW(0),
        ).toBeGreaterThan(0);
        expect(readDrawn(far.scene, "shade core")).toBe(1);
    } finally {
        await far.renderer.unmount();
    }
    //  From behind it shows neither.
    const behind = await standOne(
        ShadeKind.Shade,
        0,
        [0, 0, 0],
        [0, 1.5, ashenGlow.card.reach + 1],
    );
    try {
        expect(readDrawn(behind.scene, "shade glow")).toBe(0);
    } finally {
        await behind.renderer.unmount();
    }
}, 60_000);

it("puts the tell out and stops the lunge on the page as the room cancels a wind-up", async () => {
    const { renderer, creature, scene, shooter } = await standOne(
        ShadeKind.Shade,
        1,
    );
    try {
        if (!room) throw new Error("No room stands.");
        //  A page whose player the tell is not aimed at draws it in the
        //  scene alone.
        const bo = await room.joinPage({ name: "Bo" });
        const bystander = await create(
            <WorldProvider world={bo.world}>
                <Replicas />
                <ShadeHerd kind={ShadeKind.Shade} />
            </WorldProvider>,
            { camera: { position: testCamera } },
        );
        await startClaw(creature, shooter);
        await room.play(0.1);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        await act(() => bystander.advanceFrames(2, 1 / 60));
        expect(readHeat(scene, ShadeKind.Shade)).toBeGreaterThan(0);
        //  The Ashen draws the over-draw too, though it has no eyes' card.
        expect(readDrawn(scene, "shade tell over")).toBe(1);
        const boScene = bystander.scene.instance as unknown as Group;
        expect(readHeat(boScene, ShadeKind.Shade)).toBeGreaterThan(0);
        expect(readDrawn(boScene, "shade tell over")).toBe(0);
        await bystander.unmount();
        await room.runAuthoritativeSystem((step) => cancelCast(step, creature));
        await room.play(0.1);
        await act(() => renderer.advanceFrames(14, 1 / 60));
        expect(readHeat(scene, ShadeKind.Shade)).toBe(0);
        expect(readDrawn(scene, "shade tell over")).toBe(0);
        expect(
            readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0],
        ).not.toBe(readClipRow(ShadeKind.Shade, AshenClip.Lunge));
        //  Its tell never landed.
        await room.play(0.5);
        expect(shooter.get(HealthTrait)?.current).toBe(100);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("flashes a shade's eyes and head red once for each hunt it notices, on every page that holds it, and never on a page that first sees it after", async () => {
    const { renderer, creature, scene } = await standOne(ShadeKind.Shade);
    if (!room) throw new Error("No room stands.");
    const bo = await room.joinPage({ name: "Bo" });
    const second = await create(
        <WorldProvider world={bo.world}>
            <Replicas />
            <ShadeHerd kind={ShadeKind.Shade} />
        </WorldProvider>,
    );
    const secondScene = second.scene.instance as unknown as Group;
    const frames = async (count: number) => {
        await act(() => renderer.advanceFrames(count, 1 / 60));
        await act(() => second.advanceFrames(count, 1 / 60));
    };
    //  The flash sits beside the notice's clip, drawn a stream's delay
    //  after the room's notice: steps the room until both pages draw it.
    const noticeRow = readClipRow(ShadeKind.Shade, AshenClip.Notice);
    const readClip = (at: Group) =>
        readRecord(at, ShadeKind.Shade, shadeRecords.clip)[0];
    const showsNotice = (at: Group) =>
        readClip(at) === noticeRow && readHeat(at, ShadeKind.Shade) > 0.5;
    const drawNotice = async () => {
        for (
            let tick = 0;
            tick < 15 && (!showsNotice(scene) || !showsNotice(secondScene));
            tick++
        ) {
            await room!.runAuthoritativeSystem(() => undefined);
            await frames(2);
        }
    };
    const notice = () =>
        room?.runAuthoritativeSystem((step) =>
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
    try {
        await frames(3);
        expect(readHeat(scene, ShadeKind.Shade)).toBe(0);
        await notice();
        await room.play(0.1);
        await frames(6);
        await drawNotice();
        expect(readClip(scene)).toBe(noticeRow);
        expect(readHeat(scene, ShadeKind.Shade)).toBeGreaterThan(0.5);
        expect(readHeat(secondScene, ShadeKind.Shade)).toBeGreaterThan(0.5);
        //  It runs its 0.6 s and goes, and plays no more for that hunt.
        await room.play(noticeSeconds);
        await frames(40);
        expect(readHeat(scene, ShadeKind.Shade)).toBe(0);
        await room.play(0.5);
        await frames(30);
        expect(readHeat(scene, ShadeKind.Shade)).toBe(0);
        //  A page that joins after the notice ran plays none of it.
        const cy = await room.joinPage({ name: "Cy" });
        const late = await create(
            <WorldProvider world={cy.world}>
                <Replicas />
                <ShadeHerd kind={ShadeKind.Shade} />
            </WorldProvider>,
        );
        try {
            await act(() => late.advanceFrames(3, 1 / 60));
            expect(
                readHeat(
                    late.scene.instance as unknown as Group,
                    ShadeKind.Shade,
                ),
            ).toBe(0);
        } finally {
            await late.unmount();
        }
        //  The next hunt notices again.
        await notice();
        await room.play(0.1);
        await frames(6);
        await drawNotice();
        expect(readClip(scene)).toBe(noticeRow);
        expect(readHeat(scene, ShadeKind.Shade)).toBeGreaterThan(0.5);
    } finally {
        await second.unmount();
        await renderer.unmount();
    }
}, 60_000);

/** Each hunting kind's notice clip: its head thrown up and snapped at
 *  its quarry. */
const noticeClips = [
    [ShadeKind.Shade, AshenClip.Notice],
    [ShadeKind.Caster, ThrowerClip.Notice],
    [ShadeKind.Breaker, HeavyClip.Notice],
] as const;

const fixedNoticeKinds = [
    ShadeKind.Breaker,
    ShadeKind.Guardian,
    ShadeKind.Warden,
] as const;

it.each([
    ...fixedNoticeKinds.map((kind) => [kind, "natural"] as const),
    [ShadeKind.Warden, "hit"],
    [ShadeKind.Warden, "blow"],
] as const)(
    "draws a %s notice flash across the pose end with a %s finish",
    async (kind, ending) => {
        const { renderer, creature } = await standOne(kind);
        const activeRoom = room!;
        try {
            const at = await activeRoom.runAuthoritativeSystem((step) => {
                const atSeconds = readGameSeconds(step);
                setTrait(step, creature, ShadeNoticeTrait, { atSeconds });
                return atSeconds;
            });
            await activeRoom.play(0.25);
            const joining = await activeRoom.joinPage({ name: "Bo" });
            const drawn = joining.findPageEntity(creature)!;
            const age = () => readDrawnSeconds(joining.world, drawn) - at;
            await activeRoom.playUntil(() => age() >= 0.37);
            const late = await create(
                <WorldProvider world={joining.world}>
                    <Replicas />
                    <ShadeHerd kind={kind} />
                </WorldProvider>,
            );
            try {
                await act(() => late.advanceFrames(1, 1 / 60));
                expect(age()).toBeGreaterThanOrEqual(0.37);
                expect(age()).toBeLessThan(0.4);
                const url = readShadeVoiceUrl(kind, ShadeVoice.Notice);
                const callCount = () =>
                    voiced.filter((voice) => voice.url === url).length;
                expect(callCount()).toBe(1);
                const scene = late.scene.instance as unknown as Group;
                expect(readHeat(scene, kind)).toBe(0);
                await activeRoom.playUntil(() => age() >= 0.45);
                await act(() => late.advanceFrames(1, 1 / 60));
                expect(readHeat(scene, kind)).toBeGreaterThan(0.5);
                expect(callCount()).toBe(1);
                if (ending === "hit") {
                    const hitAt = await activeRoom.runAuthoritativeSystem(
                        (step) => {
                            const atSeconds = readGameSeconds(step);
                            addTrait(step, creature, ShadeHitTrait, {
                                atSeconds,
                                side: HitSide.Right,
                            });
                            return atSeconds;
                        },
                    );
                    await activeRoom.playUntil(
                        () => readDrawnSeconds(joining.world, drawn) >= hitAt,
                    );
                    await act(() => late.advanceFrames(1, 1 / 60));
                    expect(age()).toBeLessThan(0.8);
                    expect(readHeat(scene, kind)).toBe(0);
                } else if (ending === "blow") {
                    await activeRoom.runAuthoritativeSystem((step) =>
                        addTrait(step, creature, SiegeShadeTrait, {
                            wardBlowAtSeconds:
                                readGameSeconds(step) +
                                pineBossStrike.windUpSeconds,
                        }),
                    );
                    const readTellHeat = () =>
                        measureTell(
                            readShadeTellSeconds(
                                drawn,
                                -1,
                                readRoomSeconds(joining.world),
                            ),
                            { windUpSeconds: tellSeconds },
                        );
                    await activeRoom.playUntil(() => readTellHeat() > 0, {
                        maxSeconds: 0.2,
                    });
                    await act(() => late.advanceFrames(1, 1 / 60));
                    const tellHeat = readTellHeat();
                    expect(tellHeat).toBeGreaterThan(0);
                    expect(tellHeat).toBeLessThan(0.55);
                    expect(readHeat(scene, kind)).toBeCloseTo(tellHeat, 5);
                    await activeRoom.runAuthoritativeSystem((step) =>
                        setTrait(step, creature, SiegeShadeTrait, {
                            wardBlowAtSeconds: -1,
                        }),
                    );
                    await activeRoom.playUntil(
                        () =>
                            drawn.get(SiegeShadeTrait)?.wardBlowAtSeconds ===
                            -1,
                        { maxSeconds: 0.2 },
                    );
                    await act(() => late.advanceFrames(1, 1 / 60));
                    expect(age()).toBeLessThan(0.9);
                    expect(readHeat(scene, kind)).toBe(0);
                }
                await activeRoom.playUntil(() => age() >= 1);
                await act(() => late.advanceFrames(1, 1 / 60));
                expect(readHeat(scene, kind)).toBe(0);
                expect(callCount()).toBe(1);
            } finally {
                await late.unmount();
            }
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each(fixedNoticeKinds)(
    "skips an expired %s notice when a page first sees the creature",
    async (kind) => {
        const { renderer, creature } = await standOne(kind);
        const activeRoom = room!;
        try {
            const at = await activeRoom.runAuthoritativeSystem((step) => {
                const atSeconds = readGameSeconds(step);
                setTrait(step, creature, ShadeNoticeTrait, { atSeconds });
                return atSeconds;
            });
            await activeRoom.play(0.47);
            const joining = await activeRoom.joinPage({ name: "Bo" });
            const late = await create(
                <WorldProvider world={joining.world}>
                    <Replicas />
                    <ShadeHerd kind={kind} />
                </WorldProvider>,
            );
            try {
                const drawn = joining.findPageEntity(creature)!;
                const age = readDrawnSeconds(joining.world, drawn) - at;
                expect(age).toBeGreaterThanOrEqual(0.43);
                expect(age).toBeLessThan(0.6);
                await act(() => late.advanceFrames(2, 1 / 60));
                const scene = late.scene.instance as unknown as Group;
                expect.soft(readHeat(scene, kind)).toBe(0);
                const url = readShadeVoiceUrl(kind, ShadeVoice.Notice);
                expect(
                    voiced.filter((voice) => voice.url === url),
                ).toHaveLength(0);
            } finally {
                await late.unmount();
            }
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each(fixedNoticeKinds)(
    "skips an expired %s notice when the page resumes drawing after a hitch",
    async (kind) => {
        const { renderer, creature, scene, page } = await standOne(kind);
        const activeRoom = room!;
        try {
            const [drawn] = page.query(ShadeTrait);
            const at = await activeRoom.runAuthoritativeSystem((step) => {
                const atSeconds = readGameSeconds(step);
                setTrait(step, creature, ShadeNoticeTrait, { atSeconds });
                return atSeconds;
            });
            await activeRoom.playUntil(
                () => readDrawnSeconds(page, drawn) - at >= 0.43,
            );
            await act(() => renderer.advanceFrames(2, 1 / 60));
            expect.soft(readHeat(scene, kind)).toBe(0);
            const url = readShadeVoiceUrl(kind, ShadeVoice.Notice);
            expect(voiced.filter((voice) => voice.url === url)).toHaveLength(0);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each([ShadeKind.Breaker, ShadeKind.Guardian] as const)(
    "skips a %s notice cut by a hit before the page joins",
    async (kind) => {
        const { renderer, creature, shooter } = await standOne(kind);
        const activeRoom = room!;
        try {
            const at = await activeRoom.runAuthoritativeSystem((step) => {
                const atSeconds = readGameSeconds(step);
                setTrait(step, creature, ShadeNoticeTrait, { atSeconds });
                return atSeconds;
            });
            await activeRoom.play(0.1);
            const refusal = await activeRoom.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 10, source: shooter }),
            );
            expect(refusal).toBeNull();
            //  The room processes the damage event on the next step.
            await activeRoom.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
            await activeRoom.play(0.1);
            const joining = await activeRoom.joinPage({ name: "Bo" });
            const late = await create(
                <WorldProvider world={joining.world}>
                    <Replicas />
                    <ShadeHerd kind={kind} />
                </WorldProvider>,
            );
            try {
                const drawn = joining.findPageEntity(creature)!;
                expect(
                    readDrawnSeconds(joining.world, drawn) - at,
                ).toBeLessThan(0.4);
                await act(() => late.advanceFrames(2, 1 / 60));
                const scene = late.scene.instance as unknown as Group;
                expect
                    .soft(drawn.get(ShadeHitTrait)?.atSeconds)
                    .toBeGreaterThan(at);
                expect.soft(readHeat(scene, kind)).toBe(0);
                const url = readShadeVoiceUrl(kind, ShadeVoice.Notice);
                expect(
                    voiced.filter((voice) => voice.url === url),
                ).toHaveLength(0);
            } finally {
                await late.unmount();
            }
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

//  A heavy stumbles where the room notes it, once a window, so a page
//  plays the first hit's stumble and none for a hit inside the window,
//  whose knock, burst and flare answer it while it walks on.
it.each([ShadeKind.Breaker, ShadeKind.Guardian] as const)(
    "plays a %s's stumble on the room's note, and none for a hit inside its window",
    async (kind) => {
        const { renderer, creature, scene, page, shooter } =
            await standOne(kind);
        const activeRoom = room!;
        const hitRows = [HeavyClip.HitLeft, HeavyClip.HitRight].map((clip) =>
            readClipRow(kind, clip),
        );
        /** Whether the page draws a stumble over the room's next `ticks`
         *  steps. */
        const stumbles = async (ticks: number) => {
            let isSeen = false;
            for (let tick = 0; tick < ticks; tick++) {
                await activeRoom.play(1 / 20);
                drainEvents(page);
                await act(() => renderer.advanceFrames(3, 1 / 60));
                const [row] = readRecord(scene, kind, shadeRecords.clip);
                isSeen ||= hitRows.includes(row);
            }
            return isSeen;
        };
        /** A light hit, which the night's rule notes or not. */
        const hit = async () => {
            await activeRoom.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 5, source: shooter }),
            );
            await activeRoom.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
        };
        try {
            await hit();
            expect(await stumbles(6)).toBe(true);
            await stumbles(14);
            await hit();
            expect(await stumbles(12)).toBe(false);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

//  A hit inside a heavy's window knocks its drawn body off the room's
//  feet and back. The page reads its pace from the room's feet, so the
//  knock never quickens its stride, and the knock comes home slowly
//  enough that the body it draws never outruns its own pace.
it.each([ShadeKind.Breaker, ShadeKind.Guardian] as const)(
    "never draws a %s faster than its pace after a hit inside its window",
    async (kind) => {
        const stood = await standOne(kind, 14);
        const { renderer, creature, scene, page, shooter, replica } = stood;
        await chaseShooter(stood);
        const activeRoom = room!;
        const start = { ...creature.get(TransformTrait)!.position };
        const hit = async () => {
            await activeRoom.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 5, source: shooter }),
            );
            await activeRoom.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
        };
        const readPlace = () => {
            const [x, , z] = readRecord(scene, kind, shadeRecords.place);
            return { x, z };
        };
        /** The fastest pace the page reads and the fastest its drawn body
         *  moves, over the room's next `ticks` 1/20 s steps. */
        const draw = async (ticks: number) => {
            let paced = 0;
            let moved = 0;
            for (let tick = 0; tick < ticks; tick++) {
                const from = readPlace();
                await activeRoom.runAuthoritativeSystem(runPaceRules);
                await activeRoom.play(1 / 20);
                drainEvents(page);
                await act(() => renderer.advanceFrames(3, 1 / 60));
                const to = readPlace();
                moved = Math.max(
                    moved,
                    Math.hypot(to.x - from.x, to.z - from.z) * 20,
                );
                paced = Math.max(paced, drawnShades.get(replica!)?.speed ?? 0);
            }
            return { paced, moved };
        };
        const pace = ashenSpeeds.heavy;
        try {
            await draw(10);
            //  The first hit stumbles it, then its window runs on.
            await hit();
            await draw(18);
            await hit();
            const after = await draw(14);
            expect.soft(after.paced).toBeLessThanOrEqual(pace * 1.05);
            expect.soft(after.moved).toBeLessThanOrEqual(pace * 1.1);
            //  The room walked it in, so the bound held on a moving body.
            const at = creature.get(TransformTrait)!.position;
            expect(Math.hypot(at.x - start.x, at.z - start.z)).toBeGreaterThan(
                1,
            );
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

//  The room ends a heavy's stumble once its flinch has shown, and every
//  page ends the clip with it, so the body walks on in its stride rather
//  than hold the recoil's pose while the room walks it.
it.each([ShadeKind.Breaker, ShadeKind.Guardian] as const)(
    "ends a %s's stumble clip on every page as the room ends its note",
    async (kind) => {
        const { renderer, creature, scene, page, shooter } = await standOne(
            kind,
            14,
        );
        const activeRoom = room!;
        const hitRows = [HeavyClip.HitLeft, HeavyClip.HitRight].map((clip) =>
            readClipRow(kind, clip),
        );
        /** Each row the page draws over the room's next `ticks` steps, the
         *  night's flinch rule run on each. */
        const draw = async (ticks: number) => {
            const rows: number[] = [];
            for (let tick = 0; tick < ticks; tick++) {
                await activeRoom.runAuthoritativeSystem((step) =>
                    flinchShades(step, isKindBlowShown),
                );
                await activeRoom.play(1 / 20);
                drainEvents(page);
                await act(() => renderer.advanceFrames(3, 1 / 60));
                rows.push(readRecord(scene, kind, shadeRecords.clip)[0]);
            }
            return rows;
        };
        try {
            await draw(4);
            await activeRoom.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 5, source: shooter }),
            );
            const during = await draw(5);
            expect(during.some((row) => hitRows.includes(row))).toBe(true);
            const after = await draw(8);
            expect(hitRows).not.toContain(after.at(-1));
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

/** The fastest a `kind`'s drawn body closes on its shooter over the
 *  room's next `ticks` 1/20 s steps, the night's flinch rule run on each. */
/** The night's pace rules in the order its step runs them: each shade's
 *  speed, then the slow a hit holds it at, so a slow never compounds. */
function runPaceRules(step: Parameters<typeof flinchShades>[0]) {
    paceShades(step);
    flinchShades(step, isKindBlowShown);
}

/** Gives `stood`'s creature a chase of its shooter, so the room walks it
 *  and paces it as the night does, and every page reads its speed. */
async function chaseShooter({
    creature,
    shooter,
}: Awaited<ReturnType<typeof standOne>>) {
    await room!.runAuthoritativeSystem((step) =>
        addTrait(step, creature, ChaseTrait, {
            speed: 0,
            reach: 1,
            target: shooter,
            mode: ChaseMode.Route,
        }),
    );
}

async function measureClosing(
    kind: ShadeKind,
    {
        renderer,
        creature,
        scene,
        page,
        shooter,
    }: Awaited<ReturnType<typeof standOne>>,
    ticks: number,
) {
    const activeRoom = room!;
    const readGap = () => {
        const [x, , z] = readRecord(scene, kind, shadeRecords.place);
        const at = shooter.get(TransformTrait)!.position;
        return Math.hypot(x - at.x, z - at.z);
    };
    let closing = 0;
    for (let tick = 0; tick < ticks; tick++) {
        const from = readGap();
        await activeRoom.runAuthoritativeSystem(runPaceRules);
        await activeRoom.play(1 / 20);
        drainEvents(page);
        await act(() => renderer.advanceFrames(3, 1 / 60));
        closing = Math.max(closing, (from - readGap()) * 20);
    }
    return closing;
}

//  A hit that lands while the last knock still draws the body off its
//  feet carries that offset home under its own knock, so the body never
//  snaps toward the shooter.
it("carries a heavy's stumble knock home under a hit at its peak, never closing faster than its pace", async () => {
    const kind = ShadeKind.Breaker;
    const stood = await standOne(kind, 14);
    await chaseShooter(stood);
    const activeRoom = room!;
    const hit = () =>
        activeRoom.runAuthoritativeSystem((step) =>
            dealDamage(step, stood.creature, {
                amount: 10,
                source: stood.shooter,
            }),
        );
    try {
        await measureClosing(kind, stood, 6);
        await hit();
        await measureClosing(kind, stood, 2);
        //  Near the stumble knock's farthest, a second, glancing hit.
        await hit();
        expect(await measureClosing(kind, stood, 14)).toBeLessThanOrEqual(
            ashenSpeeds.heavy * 1.1,
        );
    } finally {
        await stood.renderer.unmount();
    }
}, 60_000);

//  Hits on one tick, a step apart and later in the window: the room
//  stumbles the heavy on the first, and every page draws the stumble's
//  knock from the room's note, once, beside each hit's own glance, so no
//  hit takes another's verdict.
it("plays a heavy's stumble knock once, from the room's note, under hits on one tick and a step apart", async () => {
    const kind = ShadeKind.Breaker;
    const stood = await standOne(kind, 14);
    const { renderer, creature, page, shooter, replica } = stood;
    await chaseShooter(stood);
    const activeRoom = room!;
    /** The room's next step with `hits` dealt in it, and the knock the page
     *  draws after its frames. */
    const step = async (hits: number) => {
        await activeRoom.runAuthoritativeSystem((authority) => {
            for (let hit = 0; hit < hits; hit++)
                dealDamage(authority, creature, { amount: 5, source: shooter });
            runPaceRules(authority);
        });
        await activeRoom.play(1 / 20);
        drainEvents(page);
        let farthest = 0;
        for (let frame = 0; frame < 3; frame++) {
            await act(() => renderer.advanceFrames(1, 1 / 60));
            const drawn = drawnShades.get(replica!)!;
            expect(drawn.stagger?.knock ?? HeavyKnock.Glance).toBe(
                HeavyKnock.Glance,
            );
            farthest = Math.max(
                farthest,
                Math.hypot(drawn.shoveX, drawn.shoveZ),
            );
        }
        return farthest;
    };
    //  Half again past the most a glance of these hits draws: 0.08 of a
    //  light body's 0.42 m stagger, which only the stumble's knock passes.
    const glanceMost = 0.05;
    const knocks: number[] = [];
    try {
        knocks.push(await step(2));
        knocks.push(await step(1));
        for (let tick = 0; tick < 8; tick++) knocks.push(await step(0));
        knocks.push(await step(1));
        for (let tick = 0; tick < 12; tick++) knocks.push(await step(0));
        const { knockMetres } = creature.get(HeavyHitchTrait)!;
        expect(knockMetres).toBeGreaterThan(glanceMost);
        //  One run of the stumble's knock, at the start, never two.
        const runs = knocks.filter(
            (knock, at) =>
                knock > glanceMost && !(at > 0 && knocks[at - 1] > glanceMost),
        );
        expect(runs).toHaveLength(1);
        //  Within a step or two of the hits, as the page hears them.
        expect(knocks.findIndex((knock) => knock > glanceMost)).toBeLessThan(3);
        expect(Math.max(...knocks)).toBeLessThanOrEqual(
            knockMetres + glanceMost,
        );
        expect(knocks.at(-1)).toBeLessThan(1e-6);
        expect(heavyKnocks[HeavyKnock.Glance].share).toBeLessThan(
            heavyKnocks[HeavyKnock.Stumble].share,
        );
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  A guardian the room stands still, as through its slam's wind-up, still
//  settles a hit's knock on every page, and the knock never moves the
//  room's feet.
it.each([ShadeKind.Breaker, ShadeKind.Guardian] as const)(
    "settles a %s's knock while the room stands it still",
    async (kind) => {
        const stood = await standOne(kind, 14);
        const { renderer, creature, page, shooter, replica } = stood;
        await chaseShooter(stood);
        const activeRoom = room!;
        const feet = { ...creature.get(TransformTrait)!.position };
        /** The room's next step, the creature held still, with a hit
         *  where `isHit`, and the knock the page draws after it. */
        const step = async (isHit: boolean) => {
            await activeRoom.runAuthoritativeSystem((authority) => {
                if (isHit)
                    dealDamage(authority, creature, {
                        amount: 5,
                        source: shooter,
                    });
                runPaceRules(authority);
                setTrait(authority, creature, ChaseTrait, { speed: 0 });
            });
            await activeRoom.play(1 / 20);
            drainEvents(page);
            await act(() => renderer.advanceFrames(3, 1 / 60));
            const drawn = drawnShades.get(replica!)!;
            return Math.hypot(drawn.shoveX, drawn.shoveZ);
        };
        try {
            await step(false);
            const knocks = [await step(true)];
            for (let tick = 0; tick < 24; tick++)
                knocks.push(await step(false));
            expect(Math.max(...knocks)).toBeGreaterThan(0);
            expect(knocks.at(-1)).toBeLessThan(1e-6);
            const at = creature.get(TransformTrait)!.position;
            expect(Math.hypot(at.x - feet.x, at.z - feet.z)).toBeLessThan(0.01);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

//  A page draws a heavy's stumble on the room's clock, so one whose frames
//  lag the room's still ends it as the room walks the creature on.
it.each([ShadeKind.Breaker, ShadeKind.Guardian] as const)(
    "follows a %s's stumble on the room's clock on a page that lags it",
    async (kind) => {
        const { renderer, creature, scene, page, shooter } =
            await standOne(kind);
        const activeRoom = room!;
        const hitRows = [HeavyClip.HitLeft, HeavyClip.HitRight].map((clip) =>
            readClipRow(kind, clip),
        );
        /** The row and the share of its clip the page draws over the
         *  room's next `ticks` steps, one 1/60 s frame a 1/20 s step. */
        const draw = async (ticks: number) => {
            const rows: number[] = [];
            const shares: number[] = [];
            for (let tick = 0; tick < ticks; tick++) {
                await activeRoom.play(1 / 20);
                drainEvents(page);
                await act(() => renderer.advanceFrames(1, 1 / 60));
                const [row, frames, frame] = readRecord(
                    scene,
                    kind,
                    shadeRecords.clip,
                );
                rows.push(row);
                shares.push(frame / (Math.abs(frames) - 1));
            }
            return { rows, shares };
        };
        try {
            await activeRoom.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 5, source: shooter }),
            );
            await activeRoom.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
            const during = await draw(8);
            expect(hitRows).toContain(during.rows.at(-1));
            //  0.4 s into the room's 0.8 s stumble, where the page's own
            //  clock has run a third of that.
            expect(during.shares.at(-1)).toBeGreaterThan(0.35);
            expect(during.shares.at(-1)).toBeLessThan(0.65);
            const after = await draw(12);
            expect(hitRows).not.toContain(after.rows.at(-1));
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

//  A blow the room starts and cancels inside a noted stumble hands the
//  pose back to the stumble for the rest of its hold, on every page.
it("plays a breaker's stumble on after a blow the room cancels inside it", async () => {
    const kind = ShadeKind.Breaker;
    const { renderer, creature, scene, page, shooter } = await standOne(
        kind,
        1.5,
    );
    const activeRoom = room!;
    const hitRows = [HeavyClip.HitLeft, HeavyClip.HitRight].map((clip) =>
        readClipRow(kind, clip),
    );
    const frame = async () => {
        await activeRoom.play(1 / 20);
        drainEvents(page);
        await act(() => renderer.advanceFrames(3, 1 / 60));
        return readRecord(scene, kind, shadeRecords.clip)[0];
    };
    const hit = async (amount: number) => {
        await activeRoom.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount, source: shooter }),
        );
        await activeRoom.runAuthoritativeSystem((step) =>
            flinchShades(step, isKindBlowShown),
        );
    };
    try {
        await hit(5);
        const noted = creature.get(ShadeHitTrait)!.atSeconds;
        let row = -1;
        for (let tick = 0; tick < 4 && !hitRows.includes(row); tick++)
            row = await frame();
        expect(hitRows).toContain(row);
        await startClaw(creature, shooter);
        await frame();
        expect(hitRows).not.toContain(await frame());
        //  A quarter of its health: the check cancels the blow and notes
        //  no stumble of its own.
        await hit(15);
        expect(creature.get(ShadeHitTrait)!.atSeconds).toBe(noted);
        expect(
            await activeRoom.runAuthoritativeSystem((step) =>
                isKindBlowShown(step, creature, kind),
            ),
        ).toBe(false);
        const rows: number[] = [];
        for (let tick = 0; tick < 3; tick++) rows.push(await frame());
        expect(rows.some((row) => hitRows.includes(row))).toBe(true);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

//  The Pine's Warden staggers only as the room stops its strike: the hit
//  clip of the side struck takes over from the wind-up's on the frame the
//  page hears of it, on a page that drew the wind-up and on one that first
//  draws it inside the stagger.
it.each([
    ["left", HitSide.Left, WardenClip.HitLeft, "flinch-left:"],
    ["right", HitSide.Right, WardenClip.HitRight, "flinch-right:"],
] as const)(
    "plays the warden's stagger on its %s as its strike is stopped, and nothing of it on a plain hit",
    async (_, side, clip, timeline) => {
        const kind = ShadeKind.Warden;
        const { renderer, creature, replica, scene, page, shooter } =
            await standOne(kind, 14);
        const activeRoom = room!;
        const blowRow = readClipRow(kind, WardenClip.Blow);
        const hitRow = readClipRow(kind, clip);
        const hitRows = [WardenClip.HitLeft, WardenClip.HitRight].map((each) =>
            readClipRow(kind, each),
        );
        const frame = async () => {
            await activeRoom.play(1 / 20);
            drainEvents(page);
            await act(() => renderer.advanceFrames(1, 1 / 20));
            return readRecord(scene, kind, shadeRecords.clip)[0];
        };
        try {
            if (!replica) throw new Error("The warden has no replica.");
            //  A plain hit plays no hit clip.
            await activeRoom.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 5, source: shooter }),
            );
            await activeRoom.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
            for (let tick = 0; tick < 6; tick++)
                expect(hitRows).not.toContain(await frame());

            await activeRoom.runAuthoritativeSystem((step) =>
                addTrait(step, creature, SiegeShadeTrait, {
                    wardRunAtSeconds: readGameSeconds(step),
                    wardBlowAtSeconds:
                        readGameSeconds(step) + pineBossStrike.windUpSeconds,
                }),
            );
            let row = -1;
            //  Catch one side early in the lift and one near its crest.
            const windUpTicks = side === HitSide.Left ? 10 : 40;
            for (let tick = 0; tick < windUpTicks; tick++) row = await frame();
            expect(row).toBe(blowRow);

            const joining = await activeRoom.joinPage({ name: "Bo" });
            expect(await frame()).toBe(blowRow);

            //  As the room stops the strike: both writes on one step.
            await activeRoom.runAuthoritativeSystem((step) => {
                setTrait(step, creature, SiegeShadeTrait, {
                    wardRunAtSeconds: -1,
                    wardBlowAtSeconds: -1,
                });
                addTrait(step, creature, ShadeHitTrait, {
                    atSeconds: readGameSeconds(step),
                    side,
                });
            });
            const isHeard = () =>
                replica.get(SiegeShadeTrait)?.wardBlowAtSeconds === -1;
            //  The first draw of the hit keeps three quarters of the
            //  last drawn blow. That pose stays still as its weight falls.
            const pose = () => readRecord(scene, kind, shadeRecords.clip);
            let lift = pose();
            for (let tick = 0; tick < 6 && !isHeard(); tick++) {
                lift = pose();
                row = await frame();
            }
            expect(isHeard()).toBe(true);
            //  Allow the one frame between the send and the draw.
            if (row === blowRow) {
                lift = pose();
                row = await frame();
            }
            expect(row).toBe(hitRow);
            const firstHit = pose()[2];
            for (const weight of [0.75, 0.5, 0.25, 0]) {
                const fading = readRecord(scene, kind, shadeRecords.fading);
                expect(fading.slice(0, 3)).toEqual(lift.slice(0, 3));
                expect(pose()[3]).toBeCloseTo(weight);
                if (weight > 0) expect(await frame()).toBe(hitRow);
            }
            expect(pose()[2]).toBeGreaterThan(firstHit);
            expect(
                String(
                    readKindPose(kind, [
                        ...(creature.get(HitZonesTrait) ?? []),
                    ]),
                ),
            ).toContain(timeline);

            //  One that first draws it inside the stagger plays it on from
            //  there.
            const late = await create(herdPage(joining.world, kind));
            try {
                await act(() => late.advanceFrames(3, 1 / 60));
                const [lateRow, frames, at] = readRecord(
                    late.scene.instance as unknown as Group,
                    kind,
                    shadeRecords.clip,
                );
                expect(lateRow).toBe(hitRow);
                expect(at / (Math.abs(frames) - 1)).toBeGreaterThan(0.1);
            } finally {
                await late.unmount();
            }
            for (let tick = 0; tick < 24; tick++) row = await frame();
            expect([...hitRows, blowRow]).not.toContain(row);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each([ShadeKind.Shade, ShadeKind.Caster])(
    "keeps the %s notice flash when an established page skips the onset frame",
    async (kind) => {
        const { renderer, creature, scene, page } = await standOne(kind);
        try {
            const activeRoom = room!;
            expect(readTickRate(activeRoom.world)).toBe(20);
            expect(readHeat(scene, kind)).toBe(0);
            const [drawn] = page.query(ShadeTrait);
            await activeRoom.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
            await activeRoom.play(0.1);
            const play = creature.get(OneShotClipTrait)!;
            expect(play.name).toBe(
                kind === ShadeKind.Shade
                    ? AshenClip.Notice
                    : ThrowerClip.Notice,
            );
            await activeRoom.playUntil(
                () => readDrawnSeconds(page, drawn) >= play.atSeconds + 0.1,
            );
            await act(() => renderer.advanceFrames(1, 1 / 60));
            const age = readDrawnSeconds(page, drawn) - play.atSeconds;
            expect(age).toBeGreaterThanOrEqual(0.099);
            expect(age).toBeLessThan(0.165);
            expect(readHeat(scene, kind)).toBeGreaterThanOrEqual(0.64);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each([ShadeKind.Shade, ShadeKind.Caster])(
    "holds the %s notice flash at half heat or higher for at least four 20 Hz ticks",
    async (kind) => {
        const { renderer, creature, scene } = await standOne(kind);
        try {
            const activeRoom = room!;
            expect(readTickRate(activeRoom.world)).toBe(20);
            await activeRoom.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
            const heat: number[] = [];
            for (let tick = 0; tick < 21; tick++) {
                await activeRoom.runAuthoritativeSystem(() => undefined);
                await act(() => renderer.advanceFrames(3, 1 / 60));
                heat.push(readHeat(scene, kind));
            }
            expect(Math.max(...heat)).toBeGreaterThanOrEqual(0.9);
            expect(
                heat.filter((value) => value >= 0.5).length,
            ).toBeGreaterThanOrEqual(4);
            expect(heat.at(-1)).toBe(0);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each([
    ...noticeClips,
    [ShadeKind.Guardian, HeavyClip.Notice],
    [ShadeKind.Warden, WardenClip.Notice],
] as const)(
    "draws a %s's notice from near its first frame through its end at 20 ticks",
    async (kind, clip) => {
        const { renderer, creature, scene, page, shooter } =
            await standOne(kind);
        try {
            const tickRate = readTickRate(room!.world);
            expect(tickRate).toBe(20);
            const model = models.get(readFileName(kind))!;
            const bake = bakeShade(
                model.scene,
                model.animations,
                creatureFiles[kind],
            );
            const notice = bake.clips[clip];
            const row = notice.firstRow;
            const [drawn] = page.query(ShadeTrait);
            const body = { kind, bake, scene, drawn, page, shooter };
            const zones = createDrawnHitZones();
            const axis = new Line3();
            const closest = new Vector3();
            await room!.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
            const frames: { seconds: number; weight: number; gap: number }[] =
                [];
            for (let tick = 0; tick < tickRate; tick++) {
                await room!.runAuthoritativeSystem(() => undefined);
                for (let frame = 0; frame < 60 / tickRate; frame++) {
                    await act(() => renderer.advanceFrames(1, 1 / 60));
                    const primary = readRecord(scene, kind, shadeRecords.clip);
                    const fading = readRecord(scene, kind, shadeRecords.fading);
                    const [primaryRow, , , blend] = primary;
                    const weight =
                        (primaryRow === row ? 1 - blend : 0) +
                        (fading[0] === row ? blend : 0);
                    if (weight <= 0) continue;
                    const pose = primaryRow === row ? primary : fading;
                    const seconds =
                        (pose[2] * notice.seconds) / (notice.frames - 1);
                    const eyes = readDrawnPoint(body, bake.eyes).point;
                    let gap = Infinity;
                    for (const head of readDrawnHitZones(page, drawn, zones)
                        ?.zones ?? []) {
                        if (head.name !== CreatureZone.Core) continue;
                        const outside =
                            axis
                                .set(head.start, head.end)
                                .closestPointToPoint(eyes, true, closest)
                                .distanceTo(eyes) - head.radius;
                        gap = Math.min(gap, Math.max(0, outside));
                    }
                    frames.push({ seconds, weight, gap });
                }
            }
            const times = frames.map(({ seconds }) => seconds);
            const fullWeight =
                frames.filter(({ weight }) => weight >= 0.999).length / 60;
            const widestGap = Math.max(...frames.map(({ gap }) => gap));
            expect(times[0]).toBeLessThanOrEqual(0.051);
            expect(times).toEqual([...times].sort((a, b) => a - b));
            expect(times.at(-1)).toBeGreaterThanOrEqual(
                notice.seconds - 2 / 30,
            );
            expect(fullWeight).toBeGreaterThanOrEqual(1 / 6);
            expect(widestGap).toBeLessThanOrEqual(0.08);
            if (kind === ShadeKind.Warden) {
                expect(times.at(-1)).toBeLessThan(0.4);
                expect(fullWeight).toBe(frames.length / 60);
            }
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it.each(noticeClips)(
    "plays a %s's notice clip once a hunt from its notice tick, beside the flash, then hands over to what it does",
    async (kind, clip) => {
        const { renderer, creature, scene } = await standOne(kind);
        if (!room) throw new Error("No room stands.");
        const readClip = () => readRecord(scene, kind, shadeRecords.clip)[0];
        const notice = () =>
            room?.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
        try {
            const noticeRow = readClipRow(kind, clip);
            expect(readClip()).not.toBe(noticeRow);
            await notice();
            await room.play(0.1);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            await drawUntil(
                renderer,
                () => readClip() === noticeRow && readHeat(scene, kind) > 0.5,
            );
            expect(readClip()).toBe(noticeRow);
            expect(readHeat(scene, kind)).toBeGreaterThan(0.5);
            //  Its 0.42 s run, it hands over to its stand, and plays no
            //  more for that hunt.
            await room.play(0.5);
            await act(() => renderer.advanceFrames(30, 1 / 60));
            expect(readClip()).not.toBe(noticeRow);
            await act(() => renderer.advanceFrames(60, 1 / 60));
            expect(readClip()).not.toBe(noticeRow);
            //  The next hunt plays it again.
            await notice();
            await room.play(0.1);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            await drawUntil(renderer, () => readClip() === noticeRow);
            expect(readClip()).toBe(noticeRow);
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it("starts a notice's clip over for a hunt that begins inside the last one's clip", async () => {
    const { renderer, creature, scene } = await standOne(ShadeKind.Shade);
    if (!room) throw new Error("No room stands.");
    const notice = () =>
        room?.runAuthoritativeSystem((step) =>
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
    const noticeRow = readClipRow(ShadeKind.Shade, AshenClip.Notice);
    try {
        const readClip = () =>
            readRecord(scene, ShadeKind.Shade, shadeRecords.clip);
        await notice();
        await drawUntil(renderer, () => readClip()[0] === noticeRow);
        await drawUntil(renderer, () => false, 0.2);
        //  Its player stepped into a lantern's light and out again: a
        //  second hunt, heard 0.3 s into the first one's 0.42 s clip.
        await notice();
        //  The page draws the second hunt's clip a stream's delay into it,
        //  about six of the room's ticks: 0.2 s at 30 ticks a second, 0.3 s
        //  at 20, in the clip's 30 frames a second.
        const startFrames = (30 * 6) / readTickRate(room.world);
        await drawUntil(renderer, () => readClip()[2] < startFrames);
        const [row, , frame] = readClip();
        expect(row).toBe(noticeRow);
        //  Where the first hunt's clip would stand 0.5 s in or more.
        expect(frame).toBeLessThan(startFrames);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("flashes a notice with its drawn clip though a second hunt is heard before the page draws the first", async () => {
    const { renderer, creature, scene } = await standOne(ShadeKind.Shade);
    if (!room) throw new Error("No room stands.");
    const notice = () =>
        room?.runAuthoritativeSystem((step) =>
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
    const noticeRow = readClipRow(ShadeKind.Shade, AshenClip.Notice);
    try {
        const readClip = () =>
            readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0];
        await notice();
        //  A second hunt five ticks on, heard while the page still draws
        //  the moment before the first.
        for (let tick = 0; tick < 4; tick++) {
            await room.runAuthoritativeSystem(() => undefined);
            await act(() => renderer.advanceFrames(2, 1 / 60));
        }
        expect(readClip()).not.toBe(noticeRow);
        await notice();
        await drawUntil(
            renderer,
            () =>
                readClip() === noticeRow &&
                readHeat(scene, ShadeKind.Shade) > 0.5,
        );

        expect(readClip()).toBe(noticeRow);
        expect(readHeat(scene, ShadeKind.Shade)).toBeGreaterThan(0.5);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("ends a notice's clip on the room's clock, whatever a hitch did to the page's frames", async () => {
    const { renderer, creature, scene } = await standOne(ShadeKind.Shade);
    if (!room) throw new Error("No room stands.");
    const noticeRow = readClipRow(ShadeKind.Shade, AshenClip.Notice);
    const readClip = () =>
        readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0];
    try {
        await room.runAuthoritativeSystem((step) =>
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await drawUntil(renderer, () => readClip() === noticeRow);
        expect(readClip()).toBe(noticeRow);
        //  The room runs half a second past it over one frame of the page.
        await room.play(0.5);
        await act(() => renderer.advanceFrames(1, 1 / 60));
        expect(readClip()).not.toBe(noticeRow);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("plays no notice clip for a notice the page hears beside a hit", async () => {
    const { renderer, creature, scene, shooter, page } = await standOne(
        ShadeKind.Shade,
    );
    if (!room) throw new Error("No room stands.");
    const noticeRow = readClipRow(ShadeKind.Shade, AshenClip.Notice);
    try {
        await room.runAuthoritativeSystem((step) => {
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            });
            dealDamage(step, creature, { amount: 10, source: shooter });
        });
        await room.play(0.1);
        drainEvents(page);
        //  Through the hit's 0.67 s and past it, the room held.
        for (let frame = 0; frame < 50; frame++) {
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(
                readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0],
            ).not.toBe(noticeRow);
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("starts a fresh flash beside the judged pose when a page first draws a common mid-notice", async () => {
    const kind = ShadeKind.Shade;
    const { renderer, creature, shooter } = await standOne(kind);
    try {
        const activeRoom = room!;
        await activeRoom.runAuthoritativeSystem((step) =>
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await activeRoom.play(0.2);
        const joining = await activeRoom.joinPage({ name: "Bo" });
        const late = await create(
            <WorldProvider world={joining.world}>
                <Replicas />
                <ShadeHerd kind={kind} />
            </WorldProvider>,
        );
        try {
            await act(() => late.advanceFrames(1, 1 / 60));
            const scene = late.scene.instance as unknown as Group;
            const [row, , frame, blend] = readRecord(
                scene,
                kind,
                shadeRecords.clip,
            );
            expect(row).toBe(readClipRow(kind, AshenClip.Notice));
            expect(frame).toBeGreaterThan(2);
            expect.soft(blend).toBe(0);
            const model = models.get(readFileName(kind))!;
            const bake = bakeShade(
                model.scene,
                model.animations,
                creatureFiles[kind],
            );
            const drawn = joining.findPageEntity(creature)!;
            const page = joining.world;
            const eyes = readDrawnPoint(
                { kind, bake, scene, drawn, page, shooter },
                bake.eyes,
            ).point;
            const head = readDrawnHitZones(
                page,
                drawn,
                createDrawnHitZones(),
            )?.zones.find(({ name }) => name === CreatureZone.Core);
            expect(head).toBeDefined();
            const axis = new Line3(head!.start, head!.end);
            const outside =
                eyes.distanceTo(
                    axis.closestPointToPoint(eyes, true, new Vector3()),
                ) - head!.radius;
            expect.soft(outside).toBeLessThanOrEqual(0.08);
            expect(readHeat(scene, kind)).toBe(0);
            await drawUntil(late, () => readHeat(scene, kind) >= 0.5);
            expect(readHeat(scene, kind)).toBeGreaterThanOrEqual(0.5);
            const noticeUrl = readShadeVoiceUrl(kind, ShadeVoice.Notice);
            expect(voiced.filter(({ url }) => url === noticeUrl)).toHaveLength(
                1,
            );
        } finally {
            await late.unmount();
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it.each(["expired", "interrupted"] as const)(
    "plays no %s notice on a page's first draw of the common",
    async (ending) => {
        const { renderer, creature, shooter } = await standOne(ShadeKind.Shade);
        if (!room) throw new Error("No room stands.");
        try {
            await room.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
            if (ending === "interrupted") {
                await room.play(0.1);
                await room.runAuthoritativeSystem((step) => {
                    dealDamage(step, creature, { amount: 10, source: shooter });
                });
                await room.play(0.15);
            } else {
                //  The entering page's drawn clock has passed the clip, while
                //  the old notice stamp is still inside the flash's 0.6 s.
                await room.play(0.56);
            }
            const bo = await room.joinPage({ name: "Bo" });
            const drawn = bo.findPageEntity(creature)!;
            const offset = { x: 0, z: 0 };
            function SampleFlinch() {
                const animation = useDrawnAnimation();
                useFrame(() => {
                    animation.readFlinch(drawn, offset);
                });
                return null;
            }
            const late = await create(
                <WorldProvider world={bo.world}>
                    <Replicas />
                    <SampleFlinch />
                    <ShadeHerd kind={ShadeKind.Shade} />
                </WorldProvider>,
            );
            try {
                await act(() => late.advanceFrames(1, 1 / 60));
                const scene = late.scene.instance as unknown as Group;
                if (ending === "interrupted") {
                    expect(Math.hypot(offset.x, offset.z)).toBeGreaterThan(
                        0.01,
                    );
                    const expected =
                        shadeAnchors.get(drawn)!.matrixWorld.elements;
                    const [x, , z] = readRecord(
                        scene,
                        ShadeKind.Shade,
                        shadeRecords.place,
                    );
                    expect(x).toBeCloseTo(expected[12] + offset.x, 5);
                    expect(z).toBeCloseTo(expected[14] + offset.z, 5);
                }
                expect(
                    readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0],
                ).not.toBe(readClipRow(ShadeKind.Shade, AshenClip.Notice));
                //  The flash sits beside the drawn clip, so this page, which
                //  draws none, shows none of the flash's tail either.
                expect(readHeat(scene, ShadeKind.Shade)).toBe(0);
                const noticeUrl = readShadeVoiceUrl(
                    ShadeKind.Shade,
                    ShadeVoice.Notice,
                );
                expect(
                    voiced.filter(({ url }) => url === noticeUrl),
                ).toHaveLength(0);
            } finally {
                await late.unmount();
            }
        } finally {
            await renderer.unmount();
        }
    },
    60_000,
);

it("draws the recorded feint on a page's first draw of the common", async () => {
    const kind = ShadeKind.Shade;
    const { renderer, creature } = await standOne(kind);
    try {
        const activeRoom = room!;
        const at = await activeRoom.runAuthoritativeSystem((step) => {
            const atSeconds = readGameSeconds(step);
            addTrait(step, creature, CommonFeintTrait, { atSeconds });
            return atSeconds;
        });
        await activeRoom.play(0.15);
        const joining = await activeRoom.joinPage({ name: "Bo" });
        const late = await create(
            <WorldProvider world={joining.world}>
                <Replicas />
                <ShadeHerd kind={kind} />
            </WorldProvider>,
        );
        try {
            await act(() => late.advanceFrames(1, 1 / 60));
            const scene = late.scene.instance as unknown as Group;
            const [row, , frame] = readRecord(scene, kind, shadeRecords.clip);
            const drawn = joining.findPageEntity(creature)!;
            const age = readDrawnSeconds(joining.world, drawn) - at;
            const model = models.get(readFileName(kind))!;
            const bake = bakeShade(
                model.scene,
                model.animations,
                creatureFiles[kind],
            );
            const notice = bake.clips[AshenClip.Notice];
            expect(age).toBeGreaterThan(0.1);
            expect(age).toBeLessThan(0.25);
            expect(row).toBe(notice.firstRow);
            expect((frame * notice.seconds) / (notice.frames - 1)).toBeCloseTo(
                age,
                3,
            );
            expect(readHeat(scene, kind)).toBeCloseTo(measureFeint(age), 5);
        } finally {
            await late.unmount();
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("plays a hit's clip over a notice's, and never takes the notice up again after", async () => {
    const { renderer, creature, scene, shooter, page } = await standOne(
        ShadeKind.Shade,
    );
    if (!room) throw new Error("No room stands.");
    const readClip = () =>
        readRecord(scene, ShadeKind.Shade, shadeRecords.clip)[0];
    const noticeRow = readClipRow(ShadeKind.Shade, AshenClip.Notice);
    try {
        await room.runAuthoritativeSystem((step) =>
            setTrait(step, creature, ShadeNoticeTrait, {
                atSeconds: readGameSeconds(step),
            }),
        );
        await drawUntil(renderer, () => readClip() === noticeRow);
        expect(readClip()).toBe(noticeRow);
        await room.runAuthoritativeSystem((step) =>
            dealDamage(step, creature, { amount: 10, source: shooter }),
        );
        drainEvents(page);
        const hits = [
            readClipRow(ShadeKind.Shade, AshenClip.HitLeft),
            readClipRow(ShadeKind.Shade, AshenClip.HitRight),
        ];
        await drawUntil(renderer, () => hits.includes(readClip()));
        expect(hits).toContain(readClip());
        //  The hit's 0.67 s runs past where the notice would have ended;
        //  no frame takes the notice up again.
        for (let frame = 0; frame < 50; frame++) {
            await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readClip()).not.toBe(noticeRow);
        }
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("keeps a common staggered between the camera and a winding common's eyes over its tell's over-draw, where its herd draws its body off its capsule", async () => {
    const { renderer, creature, scene, shooter, page } = await standOne(
        ShadeKind.Shade,
        1,
    );
    try {
        if (!room) throw new Error("No room stands.");
        //  Halfway from the test renderer's camera to the common's
        //  eyes, 0.65 m to the line's left: its capsule, a collider,
        //  stands clear of the sweep, and a body judged on its bones
        //  holds no fixed zones.
        const [x, , z] = readRecord(scene, ShadeKind.Shade, shadeRecords.eyes);
        const middle = {
            x: (testCamera[0] + x) / 2,
            z: (testCamera[2] + z) / 2,
        };
        const { between, blow } = await room.runAuthoritativeSystem((step) => ({
            between: spawn(step, {
                position: [middle.x - 0.65, 0, middle.z],
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null),
                    HealthTrait({ current: 60, maximum: 60 }),
                    TargetableTrait,
                ],
            }),
            //  Where the blow comes from, so its stagger shoves
            //  the body across the line.
            blow: spawn(step, {
                position: [middle.x - 4, 0, middle.z],
                traits: [],
            }),
        }));
        await room.play(0.3);
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(between.get(HitZonesTrait)).toBeUndefined();
        //  Half its health: the stagger's most, 0.75 m, out and home
        //  over 0.32 s; the tell starts with it.
        await room.runAuthoritativeSystem((step) =>
            dealDamage(step, between, { amount: 30, source: blow }),
        );
        await startClaw(creature, shooter);
        //  Each room tick for 0.5 s.
        const tickRate = readTickRate(room.world);
        const overs: number[] = [];
        for (let tick = 0; tick < 0.5 * tickRate; tick++) {
            await room.runAuthoritativeSystem(() => undefined);
            drainEvents(page);
            await act(() => renderer.advanceFrames(60 / tickRate, 1 / 60));
            if (readHeat(scene, ShadeKind.Shade) > 0)
                overs.push(readDrawn(scene, "shade tell over"));
        }

        //  Over the body before the stagger reaches the line, and
        //  none while it crosses it.
        //  Over 0.13 s of reads.
        expect(overs.length).toBeGreaterThan((4 * tickRate) / 30);
        expect(overs.slice(0, 2), overs.join(",")).toEqual([1, 1]);
        expect(overs, overs.join(",")).toContain(0);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

it("swells a common's feint once over its 0.3 s, short of a notice's full red", () => {
    const { feintSeconds } = commonPlaces;
    expect(measureFeint(-1)).toBe(0);
    expect(measureFeint(0)).toBe(0);
    expect(measureFeint(feintSeconds / 2)).toBeCloseTo(0.8, 5);
    expect(measureFeint(feintSeconds / 4)).toBeLessThan(
        measureFeint(feintSeconds / 2),
    );
    expect(measureFeint(feintSeconds)).toBe(0);
});

it("rises a notice at once and lets it fall over its 0.6 s, and a tell from a third of its red to full at the blow", () => {
    expect(measureNotice(-1)).toBe(0);
    expect(measureNotice(0.06)).toBeCloseTo(1, 5);
    expect(measureNotice(0.3)).toBeLessThan(measureNotice(0.1));
    expect(measureNotice(noticeSeconds)).toBe(0);
    const tell = { windUpSeconds: tellSeconds };
    expect(measureTell(-1, tell)).toBe(0);
    expect(measureTell(0, tell)).toBeCloseTo(0.35, 5);
    expect(measureTell(tellSeconds * 0.99, tell)).toBeGreaterThan(0.99);
    expect(measureTell(tellSeconds, tell)).toBe(0);
});

it("flares a heavy's cracks twice through its wind-up, and a common's spark once, each over its own wind-up", () => {
    //  The flare read a twentieth of the kind's wind-up apart: its rises,
    //  and none at the wind-up's end, where the blow lands.
    const readFlares = (kind: ShadeKind.Shade | ShadeKind.Breaker) => {
        const { blow } = readHerdMotion(kind);
        if (!blow) throw new Error(`A ${kind} strikes no blow.`);
        const read = Array.from({ length: 21 }, (_, index) =>
            measureWindUp((blow.windUpSeconds * index) / 20, blow),
        );
        const peaks = read.filter(
            (flare, index) =>
                index > 0 &&
                index < read.length - 1 &&
                flare > read[index - 1] &&
                flare >= read[index + 1],
        ).length;
        return { peaks, atBlow: measureWindUp(blow.windUpSeconds, blow) };
    };
    expect(readFlares(ShadeKind.Breaker)).toEqual({ peaks: 2, atBlow: 0 });
    expect(readFlares(ShadeKind.Shade)).toEqual({ peaks: 1, atBlow: 0 });
});

it("turns a watcher's head toward a player with a lit lamp, so its eyes move to that side", async () => {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const at = readTrait(adas, TransformTrait)?.position;
    if (!at) throw new Error("Ada's woodsman stands nowhere.");
    //  6 m ahead of her and 6 m to one side, facing along -z: she stands
    //  on its +x side, where its head turns. The night hands every
    //  character a lamp, lit, as the forest edge does.
    const watcher = await room.runAuthoritativeSystem((step) => {
        spawn(step, { traits: [NightCarryTrait(carriedLantern)] });
        return spawn(step, {
            position: [at.x - 6, at.y, at.z + 6],
            traits: [
                ...createShadeTraits(ShadeKind.Watcher, adas),
                TargetableTrait,
            ],
        });
    });
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <ShadeHerd kind={ShadeKind.Watcher} />
        </WorldProvider>,
    );
    try {
        const scene = renderer.scene.instance as unknown as Group;
        await act(() => renderer.advanceFrames(2, 1 / 60));
        const [restX] = readRecord(scene, ShadeKind.Watcher, shadeRecords.eyes);
        //  The head turns at 1.6 radians a second, to its 70 degrees.
        await act(() => renderer.advanceFrames(60, 1 / 60));
        const [turnedX] = readRecord(
            scene,
            ShadeKind.Watcher,
            shadeRecords.eyes,
        );
        expect(turnedX - restX).toBeGreaterThan(0.05);
        expect(watcher.isAlive()).toBe(true);
    } finally {
        await renderer.unmount();
    }
}, 60_000);

describe("a watcher's eyes", () => {
    //  A watcher with its eyes 2 m up, a lamp 6 m ahead of it and 6 m to
    //  one side, 45 degrees off its front, and the camera just behind the
    //  lamp, as a player's is.
    const eyes = new Vector3(0, 2, 0);
    it.each([
        ["to its right", 0, 1],
        ["to its left", 0, -1],
        ["to its right, turned a quarter round", Math.PI / 2, 1],
    ])(
        "return a lamp's light %s once its head turns to it, and none while it looks away",
        (_, heading, side) => {
            //  Its own +x, the side a positive turn swings its head toward,
            //  and its front, -z, both turned by its heading.
            const right = new Vector3(Math.cos(heading), 0, -Math.sin(heading));
            const front = new Vector3(
                -Math.sin(heading),
                0,
                -Math.cos(heading),
            );
            const light = eyes
                .clone()
                .addScaledVector(front, 6)
                .addScaledVector(right, 6 * side)
                .setY(1);
            const eye = light
                .clone()
                .addScaledVector(front, -0.8)
                .addScaledVector(right, 0.8 * side)
                .setY(2.4);
            const toward = { heading, eyes, eye, light };
            expect(
                measureEyesReturn({
                    ...toward,
                    lookRadians: (side * Math.PI) / 4,
                }),
            ).toBeGreaterThan(0.5);
            expect(
                measureEyesReturn({
                    ...toward,
                    lookRadians: (-side * Math.PI) / 3,
                }),
            ).toBe(0);
        },
    );
});

describe("a hit's read", () => {
    /** A shade 4 m from Ada, struck by her for `amount` on `zone`, and
     *  drawn two frames after. A shot has a contact point on the body. */
    async function strike(
        amount: number,
        zone: string | null = null,
        { isShot = false } = {},
    ) {
        const stood = await standOne(ShadeKind.Shade);
        if (!room) throw new Error("No room stands.");
        const feet = stood.creature.get(TransformTrait)?.position;
        await room.runAuthoritativeSystem((step) =>
            dealDamage(step, stood.creature, {
                amount,
                zone,
                //  The hit deals what it names, at no zone scale.
                baseAmount: amount,
                appliedZoneScale: 1,
                source: stood.shooter,
                ...(isShot &&
                    feet && {
                        point: { x: feet.x, y: feet.y + 0.6, z: feet.z },
                    }),
            }),
        );
        const [feetX, , feetZ] = readRecord(
            stood.scene,
            ShadeKind.Shade,
            shadeRecords.place,
        );
        await room.play(0.1);
        drainEvents(stood.page);
        await act(() => stood.renderer.advanceFrames(1, 1 / 60));
        return { ...stood, feetX, feetZ };
    }

    /** Each burst of `effect` the herd played. */
    const readBursts = (effect: object) =>
        spawned.filter((each) => each.effect === effect);

    it("throws a flash and embers off the struck body, on the frame after the hit", async () => {
        const { renderer, feetX, feetZ } = await strike(10);
        try {
            const [embers] = readBursts(commonHitEmbers);
            expect(embers).toBeDefined();
            expect(readBursts(shadeHitFlash)).toHaveLength(1);
            //  On the body: within its reach of the feet the herd draws,
            //  and off the ground.
            const at = embers.burst.at as Vector3;
            expect(Math.hypot(at.x - feetX, at.z - feetZ)).toBeLessThan(1);
            expect(at.y).toBeGreaterThan(0.2);
            expect(embers.burst.color).toBeUndefined();
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("snaps into its hit's clip within a few frames, rather than easing in over a stride", async () => {
        const { renderer, scene } = await strike(10);
        try {
            //  The fade from the clip before is gone by 0.067 s: a recoil
            //  peaks in an eighth of a second, and a fifth of a second's
            //  blend ate it.
            await act(() => renderer.advanceFrames(4, 1 / 60));
            const [, , , fade] = readRecord(
                scene,
                ShadeKind.Shade,
                shadeRecords.clip,
            );
            expect(fade).toBe(0);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("bursts a hit with no contact point on a lunging common's head where the page draws the head", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Shade,
            1,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await startClaw(creature, shooter);
            //  Into its lunge, its head thrown forward of its rest.
            await room.play(0.4);
            spawned.length = 0;
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, {
                    amount: 1,
                    zone: CreatureZone.Core,
                    baseAmount: 1,
                    appliedZoneScale: 1,
                    source: shooter,
                }),
            );
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            const [embers] = readBursts(commonHitEmbers);
            expect(embers).toBeDefined();
            const [drawn] = page.query(ShadeTrait);
            const head = readDrawnHitZones(
                page,
                drawn,
                createDrawnHitZones(),
            )?.zones.find(({ name }) => name === CreatureZone.Core);
            expect(head).toBeDefined();
            //  On the head's surface on the shooter's side, as a hit
            //  with no point stands.
            const { x, y, z } = embers.burst.at as Vector3;
            expect(new Vector3(x, y, z).distanceTo(head!.center)).toBeLessThan(
                head!.radius + 0.05,
            );
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("leaves a shot's burst to the scene's impacts, and still staggers", async () => {
        const { renderer, scene, feetX, feetZ } = await strike(20, null, {
            isShot: true,
        });
        try {
            //  `<Impacts>` plays the shot's flash and embers where it struck,
            //  at once for its shooter, so the herd plays none.
            expect(readBursts(commonHitEmbers)).toHaveLength(0);
            expect(readBursts(shadeHitFlash)).toHaveLength(0);
            const readOff = () => {
                const [x, , z] = readRecord(
                    scene,
                    ShadeKind.Shade,
                    shadeRecords.place,
                );
                return Math.hypot(x - feetX, z - feetZ);
            };
            await drawUntil(renderer, () => readOff() > 0.3);
            expect(readOff()).toBeGreaterThan(0.3);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("throws gold embers off a weak spot, and flares the spark gold", async () => {
        const { renderer, scene } = await strike(10, CreatureZone.Core);
        try {
            const [embers] = readBursts(commonHitEmbers);
            expect(embers.burst.color).toBeDefined();
            const gold = readRecord(scene, ShadeKind.Shade, shadeRecords.wind);
            expect(gold[3]).toBeGreaterThan(0.5);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("pulses its crack at once on a body hit, the flare's record below zero, and gone by the flare's end", async () => {
        const { renderer, scene } = await strike(10);
        try {
            const readFlare = () =>
                readRecord(scene, ShadeKind.Shade, shadeRecords.wind)[3];
            //  One frame after the hit's delivery: near its most.
            expect(readFlare()).toBeLessThan(-0.9 * hitLift.body);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            expect(readFlare()).toBeLessThan(-0.6 * hitLift.body);
            await act(() => renderer.advanceFrames(12, 1 / 60));
            expect(readFlare()).toBe(0);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("pulses its crack stronger and gold on a weak spot, the flare's record above zero", async () => {
        const { renderer, scene } = await strike(10, CreatureZone.Core);
        try {
            const flare = readRecord(
                scene,
                ShadeKind.Shade,
                shadeRecords.wind,
            )[3];
            expect(flare).toBeGreaterThan(0.9 * hitLift.weakSpot);
            expect(flare).toBeGreaterThan(flareGoldFull);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("staggers off where it stands, and comes home", async () => {
        const { renderer, scene, feetX, feetZ } = await strike(20);
        try {
            const readOff = () => {
                const [x, , z] = readRecord(
                    scene,
                    ShadeKind.Shade,
                    shadeRecords.place,
                );
                return Math.hypot(x - feetX, z - feetZ);
            };
            await drawUntil(renderer, () => readOff() > 0.3);
            expect(readOff()).toBeGreaterThan(0.3);
            await drawUntil(renderer, () => readOff() < 0.01);
            expect(readOff()).toBeLessThan(0.01);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("dies where it stands on a killing hit, with no stagger sliding its body off", async () => {
        const { renderer, scene, feetX, feetZ } = await strike(60);
        try {
            const readOff = () => {
                const [x, , z] = readRecord(
                    scene,
                    ShadeKind.Shade,
                    shadeRecords.place,
                );
                return Math.hypot(x - feetX, z - feetZ);
            };
            //  The death's clip carries its own knock; a stagger's 0.35 m
            //  slid the burning body off and left it there.
            for (let frame = 0; frame < 40; frame += 5) {
                await act(() => renderer.advanceFrames(5, 1 / 60));
                expect(readOff(), `frame ${frame + 5}`).toBeLessThan(0.02);
            }
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("reads torn past a third of its health and failing past two thirds", async () => {
        const { renderer, scene, creature, page, shooter } = await strike(20);
        try {
            await act(() => renderer.advanceFrames(30, 1 / 60));
            const readWound = () =>
                readRecord(scene, ShadeKind.Shade, shadeRecords.fading)[3];
            expect(readWound()).toBeCloseTo(0.5, 1);
            if (!room) throw new Error("No room stands.");
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 20, source: shooter }),
            );
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(30, 1 / 60));
            expect(readWound()).toBeCloseTo(1, 1);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("starts its death on the killing hit's own frames, with its burst, from the struck point, and never again as the room removes it", async () => {
        const { renderer, scene, page, creature, shooter } = await standOne(
            ShadeKind.Shade,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 60, source: shooter }),
            );
            //  Two ticks of the room, its first send, and two frames: 100 ms
            //  from the shot at 30 ticks a second, inside the 130 ms limit,
            //  and 133 ms at 20.
            await room.play(2 / readTickRate(room.world));
            drainEvents(page);
            await act(() => renderer.advanceFrames(2, 1 / 60));
            const [, , death] = readRecord(
                scene,
                ShadeKind.Shade,
                shadeRecords.state,
            );
            expect(death).toBeGreaterThan(0);
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            const [embers] = readBursts(commonHitEmbers);
            const origin = readRecord(
                scene,
                ShadeKind.Shade,
                shadeRecords.halo,
            );
            const at = embers.burst.at as Vector3;
            expect(origin[0]).toBeCloseTo(at.x);
            expect(origin[1]).toBeCloseTo(at.y);
            expect(origin[2]).toBeCloseTo(at.z);
            //  The room's reap and removal follow: the death goes on.
            await room.play(0.2);
            drainEvents(page);
            await act(() => renderer.advanceFrames(5, 1 / 60));
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            expect(
                readRecord(scene, ShadeKind.Shade, shadeRecords.state)[2],
            ).toBeGreaterThan(death);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("burns a shot's kill away from the point the shot touched", async () => {
        const { renderer, scene, page, creature, shooter } = await standOne(
            ShadeKind.Shade,
        );
        try {
            if (!room) throw new Error("No room stands.");
            const feet = creature.get(TransformTrait)?.position;
            if (!feet) throw new Error("The shade stands nowhere.");
            //  Off its middle, so the point is no place the zone gives.
            const point = { x: feet.x + 0.2, y: feet.y + 0.5, z: feet.z };
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, {
                    amount: 60,
                    source: shooter,
                    point,
                }),
            );
            await room.play(2 / readTickRate(room.world));
            drainEvents(page);
            await act(() => renderer.advanceFrames(2, 1 / 60));
            const origin = readRecord(
                scene,
                ShadeKind.Shade,
                shadeRecords.halo,
            );
            expect(origin[0]).toBeCloseTo(point.x, 2);
            expect(origin[1]).toBeCloseTo(point.y, 2);
            expect(origin[2]).toBeCloseTo(point.z, 2);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("sounds the kill once, for the player whose hit it was", async () => {
        const { renderer, page, creature, shooter } = await standOne(
            ShadeKind.Shade,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 60, source: shooter }),
            );
            for (let delivery = 0; delivery < 3; delivery++) {
                await room.play(0.1);
                drainEvents(page);
                await act(() => renderer.advanceFrames(2, 1 / 60));
            }
            expect(
                played.filter((sound) => sound === GunSound.Kill),
            ).toHaveLength(1);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    /** A local kill whose sound waits `wait` seconds on the cue's clock,
     *  delivered and drawn one frame. */
    async function killWaiting(wait: number) {
        const stood = await standOne(ShadeKind.Shade);
        if (!room) throw new Error("No room stands.");
        cue.wait = wait;
        await room.runAuthoritativeSystem((step) =>
            dealDamage(step, stood.creature, {
                amount: 60,
                source: stood.shooter,
            }),
        );
        await room.play(0.1);
        drainEvents(stood.page);
        await act(() => stood.renderer.advanceFrames(1, 1 / 60));
        const readDeath = () =>
            readRecord(stood.scene, ShadeKind.Shade, shadeRecords.state)[2];
        const readPose = () =>
            readRecord(stood.scene, ShadeKind.Shade, shadeRecords.clip).join();
        const frame = async (cueSeconds: number) => {
            cue.seconds += cueSeconds;
            await act(() => stood.renderer.advanceFrames(1, 1 / 60));
        };
        return { ...stood, readDeath, readPose, frame };
    }

    it("holds a shot's kill, its ash, its voice, its unravel and the pose it last drew, until the kill's sound, so they land as one beat", async () => {
        const { renderer, readDeath, readPose, frame } =
            await killWaiting(0.05);
        try {
            expect(played).not.toContain(GunSound.Kill);
            expect(readBursts(shadeDeathEmbers)).toHaveLength(0);
            expect(readDeath()).toBe(0);
            const held = readPose();
            await frame(0.04);
            expect(readBursts(shadeDeathEmbers)).toHaveLength(0);
            expect(readDeath()).toBe(0);
            expect(readPose()).toBe(held);
            expect(played).not.toContain(GunSound.Kill);
            //  The sound's moment: its sound and its ash on one frame, then
            //  its collapse and unravel.
            await frame(0.01);
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            expect(played).toContain(GunSound.Kill);
            expect(readPose()).not.toBe(held);
            await frame(1 / 60);
            expect(readDeath()).toBeGreaterThan(0);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("lets a held kill go on the first frame past its sound's moment, however long a hitch held that frame", async () => {
        const { renderer, frame } = await killWaiting(0.14);
        try {
            expect(readBursts(shadeDeathEmbers)).toHaveLength(0);
            expect(played).not.toContain(GunSound.Kill);
            //  One frame the page took 0.3 s to draw: the sound waited for
            //  it with the ash.
            await frame(0.3);
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            expect(played.filter((sound) => sound === GunSound.Kill)).toEqual([
                GunSound.Kill,
            ]);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("plays a held kill's sound and ash at once when its handle passes to another creature before the sound's moment", async () => {
        const { renderer, replica, frame } = await killWaiting(0.05);
        try {
            if (!replica) throw new Error("The shade has no replica.");
            expect(played).not.toContain(GunSound.Kill);
            //  The store recycles the handle while its view stays mounted,
            //  as for a replacement drawn under the same handle.
            releaseShadeDraw(replica);
            await frame(0.01);
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            expect(played.filter((sound) => sound === GunSound.Kill)).toEqual([
                GunSound.Kill,
            ]);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("starts a kind's death at once where it holds no kill for its sound, as the warden's, under a sound on the audio's clock", async () => {
        killHold.isOff = true;
        const { renderer, readDeath, frame } = await killWaiting(0.05);
        try {
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            expect(played).toEqual(["kill"]);
            await frame(1 / 60);
            expect(readDeath()).toBeGreaterThan(0);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("sounds no kill for another player's hit", async () => {
        const { renderer, page, creature } = await standOne(ShadeKind.Shade);
        try {
            if (!room) throw new Error("No room stands.");
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 60 }),
            );
            for (let delivery = 0; delivery < 3; delivery++) {
                await room.play(0.1);
                drainEvents(page);
                await act(() => renderer.advanceFrames(2, 1 / 60));
            }
            expect(readBursts(shadeDeathEmbers)).toHaveLength(1);
            expect(played).not.toContain(GunSound.Kill);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("unravels from the killing hit, whatever a later hit that takes nothing strikes", async () => {
        const { renderer, scene, page, creature, shooter } = await standOne(
            ShadeKind.Shade,
        );
        try {
            if (!room) throw new Error("No room stands.");
            //  The killing shot at its head, then a second player's at its
            //  body in the same step, before the room reaps it, which takes
            //  no health.
            await room.runAuthoritativeSystem((step) => {
                dealDamage(step, creature, {
                    amount: 60,
                    zone: CreatureZone.Core,
                    baseAmount: 60,
                    appliedZoneScale: 1,
                    source: shooter,
                });
                dealDamage(step, creature, { amount: 10, source: shooter });
            });
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(2, 1 / 60));
            //  A dying creature takes no second burst.
            const bursts = readBursts(commonHitEmbers);
            expect(bursts).toHaveLength(1);
            const at = bursts[0].burst.at as Vector3;
            const origin = readRecord(
                scene,
                ShadeKind.Shade,
                shadeRecords.halo,
            );
            expect(origin[0]).toBeCloseTo(at.x);
            expect(origin[1]).toBeCloseTo(at.y);
            expect(origin[2]).toBeCloseTo(at.z);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);
});

describe("the voices", () => {
    /** Stands each creature's view where the room placed it, as a game's
     *  frame does: a test renderer runs none, so a view stands at the
     *  origin. */
    const placeViews = () => {
        for (const entity of shadeAnchors.keys()) {
            const placed = readTrait(entity, RefTrait)?.object;
            const at = readTrait(entity, TransformTrait)?.position;
            if (placed && at) placed.position.set(at.x, at.y, at.z);
        }
    };

    /** The plays of `kind`'s `voice` so far. */
    const heard = (
        kind: Parameters<typeof readShadeVoiceUrl>[0],
        voice: ShadeVoice,
    ) => voiced.filter(({ url }) => url === readShadeVoiceUrl(kind, voice));

    /** Where `play` sounds now: one that follows its creature, from its
     *  offset on the creature's view as the page draws it, as the engine
     *  moves a following one-shot after each frame; any other, at its
     *  point. A game's test has no audio stand-in to read the engine's
     *  own panner. */
    const whereHeard = ({ options }: (typeof voiced)[number]) => {
        const entity = options.entity as Entity | undefined;
        if (!entity) return new Vector3().copy(options.position as Vector3);
        const view = readTrait(entity, RefTrait)?.object;
        if (!view) throw new Error("The creature has no view on the page.");
        view.updateWorldMatrix(true, false);
        const [x, y, z] = options.position as [number, number, number];
        return view.localToWorld(new Vector3(x, y, z));
    };

    /** Stands `creature` at `x` along the world's x axis in the room, and
     *  draws the page until its view stands there. */
    const moveTo = async (
        renderer: Awaited<ReturnType<typeof create>>,
        creature: Entity,
        x: number,
    ) => {
        await room?.runAuthoritativeSystem((step) =>
            teleport(step, creature, { position: { x, y: 0, z: 0 } }),
        );
        await room?.play(0.2);
        await act(() => renderer.advanceFrames(12, 1 / 60));
        placeViews();
    };

    /** Sets `creatures`' notice on one tick, as a hunt's start does. */
    const notice = (...creatures: Entity[]) =>
        room?.runAuthoritativeSystem((step) => {
            for (const creature of creatures)
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                });
        });

    it("plays only the nearest fresh arrival, never the first sight of a replica or its return", async () => {
        const kind = ShadeKind.Shade;
        const { renderer, page } = await standOne(kind);
        const heardArrivals = () =>
            voiced.filter(({ url }) => url.endsWith("/ashen-arrival.mp3"));
        try {
            if (!room) throw new Error("No room stands.");
            expect(heardArrivals()).toEqual([]);
            await room.runAuthoritativeSystem((step) => {
                for (let x = 12; x >= 3; x--)
                    spawnDeepShade(step, {
                        kind,
                        at: { x, y: 0, z: 0 },
                        band: 1,
                        cell: x,
                    });
            });
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(3, 1 / 60));
            const [arrival, ...others] = heardArrivals();
            expect(arrival?.options.position).toEqual([3, 0, 0]);
            expect(others).toEqual([]);
            await room.runAuthoritativeSystem((step) =>
                spawnDeepShade(step, {
                    kind,
                    at: { x: 1, y: 0, z: 0 },
                    band: 1,
                    cell: 1,
                }),
            );
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(3, 1 / 60));
            expect(heardArrivals()).toHaveLength(1);
            await renderer.update(herdPage(page, kind, false));
            await act(() => renderer.advanceFrames(1, 1 / 60));
            await renderer.update(herdPage(page, kind));
            await act(() => renderer.advanceFrames(3, 1 / 60));
            expect(heardArrivals()).toHaveLength(1);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("draws a common's new notice when its live replica view returns", async () => {
        const kind = ShadeKind.Shade;
        const { renderer, creature, replica, scene, page } =
            await standOne(kind);
        try {
            if (!room || !replica)
                throw new Error("The common has no replica.");
            expect(shadeAnchors.has(replica)).toBe(true);
            await renderer.update(herdPage(page, kind, false));
            expect(shadeAnchors.has(replica)).toBe(false);
            expect(replica.isAlive()).toBe(true);
            await act(() => renderer.advanceFrames(1, 1 / 60));

            await notice(creature);
            await room.play(0.12);
            await renderer.update(herdPage(page, kind));
            expect(shadeAnchors.has(replica)).toBe(true);
            await drawUntil(
                renderer,
                () => heard(kind, ShadeVoice.Notice).length > 0,
                0.15,
            );
            expect(replica.get(OneShotClipTrait)?.name).toBe(AshenClip.Notice);
            const [main, , , blend] = readRecord(
                scene,
                kind,
                shadeRecords.clip,
            );
            const [fading] = readRecord(scene, kind, shadeRecords.fading);
            //  The room's notice can still be fading in on the first draw.
            expect(blend > 0 ? [main, fading] : [main]).toContain(
                readClipRow(kind, AshenClip.Notice),
            );
            expect(heard(kind, ShadeVoice.Notice)).toHaveLength(1);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("keeps a cancelled throw from replaying the same hunt's notice", async () => {
        const kind = ShadeKind.Caster;
        const { renderer, creature, replica, shooter, page } =
            await standOne(kind);
        try {
            if (!room || !replica)
                throw new Error("The thrower has no replica.");
            await notice(creature);
            await room.playUntil(
                () =>
                    creature.get(OneShotClipTrait)?.name === ThrowerClip.Notice,
                { maxSeconds: 0.1 },
            );
            const noticeAt = creature.get(ShadeNoticeTrait)?.atSeconds;
            if (noticeAt === undefined)
                throw new Error("The thrower has no notice.");
            await startClaw(creature, shooter);
            await room.playUntil(
                () =>
                    creature.get(OneShotClipTrait)?.name === ThrowerClip.Throw,
                { maxSeconds: 0.1 },
            );
            const throwPlay = creature.get(OneShotClipTrait);
            if (!throwPlay)
                throw new Error("The thrower has no recorded throw.");
            await room.runAuthoritativeSystem((step) =>
                cancelCast(step, creature),
            );
            //  The next tick's writer reads the empty slot left by the stop.
            await room.runAuthoritativeSystem(() => undefined);
            expect(readGameSeconds(room.world) - noticeAt).toBeLessThan(0.4);
            const stopped = creature.get(OneShotClipTrait);
            if (!stopped) throw new Error("The throw has no stop record.");
            expect(stopped).toMatchObject({
                name: "",
                stoppedName: ThrowerClip.Throw,
                plays: throwPlay.plays,
            });
            //  The page draws the kept notice history and then the stop.
            await drawUntil(
                renderer,
                () => readDrawnSeconds(page, replica) >= stopped.stopAtSeconds,
            );
            expect(readDrawnSeconds(page, replica)).toBeGreaterThanOrEqual(
                stopped.stopAtSeconds,
            );
            expect(creature.get(OneShotClipTrait)).toEqual(stopped);
            expect(heard(kind, ShadeVoice.Notice)).toHaveLength(1);
            expect(shooter.get(HealthTrait)?.current).toBe(100);

            await notice(creature);
            await room.play(0.1);
            await drawUntil(
                renderer,
                () => heard(kind, ShadeVoice.Notice).length === 2,
            );
            expect(creature.get(OneShotClipTrait)).toMatchObject({
                name: ThrowerClip.Notice,
                plays: throwPlay.plays + 1,
            });
            expect(heard(kind, ShadeVoice.Notice)).toHaveLength(2);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("calls once for each hunt a common notices, from its mouth", async () => {
        const { renderer, creature, page } = await standOne(ShadeKind.Shade);
        try {
            if (!room) throw new Error("No room stands.");
            placeViews();
            await notice(creature);
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            //  It calls as the drawn moment reaches the hunt, with its
            //  notice's clip.
            await drawUntil(
                renderer,
                () => heard(ShadeKind.Shade, ShadeVoice.Notice).length > 0,
            );
            const [call, ...more] = heard(ShadeKind.Shade, ShadeVoice.Notice);
            expect(more).toEqual([]);
            if (!call) throw new Error("It never called.");
            const at = whereHeard(call);
            expect(at.x).toBeCloseTo(4, 0);
            expect(at.y).toBeGreaterThan(0.3);
            //  It calls no more for that hunt.
            await room.play(1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(60, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.Notice)).toHaveLength(1);
            //  The next hunt calls again.
            await notice(creature);
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            await drawUntil(
                renderer,
                () => heard(ShadeKind.Shade, ShadeVoice.Notice).length > 1,
            );
            expect(heard(ShadeKind.Shade, ShadeVoice.Notice)).toHaveLength(2);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("says a wind-up as its claw starts and its blow as it lands, once each", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Shade,
            1,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await startClaw(creature, shooter);
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.WindUp)).toHaveLength(1);
            expect(heard(ShadeKind.Shade, ShadeVoice.Blow)).toEqual([]);
            //  Past the tell, the blow lands once.
            await room.play(blowSeconds.common.windUp);
            drainEvents(page);
            await act(() => renderer.advanceFrames(20, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.WindUp)).toHaveLength(1);
            expect(heard(ShadeKind.Shade, ShadeVoice.Blow)).toHaveLength(1);
            await room.play(0.3);
            drainEvents(page);
            await act(() => renderer.advanceFrames(20, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.Blow)).toHaveLength(1);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("says no blow for a wind-up the room cancels", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Shade,
            1,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await startClaw(creature, shooter);
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            await room.runAuthoritativeSystem((step) =>
                cancelCast(step, creature),
            );
            await room.play(tellSeconds);
            drainEvents(page);
            await act(() => renderer.advanceFrames(30, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.WindUp)).toHaveLength(1);
            expect(heard(ShadeKind.Shade, ShadeVoice.Blow)).toEqual([]);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("says no blow the room never lands, however far the page's own clock runs", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Shade,
            1,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await startClaw(creature, shooter);
            await room.play(0.2);
            drainEvents(page);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.WindUp)).toHaveLength(1);
            //  The page's clock runs ahead of the room's, as the player's
            //  own page counts the tell: it reads the wind-up past its
            //  release while the room still winds up.
            await room.play(0.2);
            drainEvents(page);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            await room.runAuthoritativeSystem((step) =>
                cancelCast(step, creature),
            );
            await room.play(tellSeconds);
            drainEvents(page);
            await act(() => renderer.advanceFrames(30, 1 / 60));
            expect(heard(ShadeKind.Shade, ShadeVoice.Blow)).toEqual([]);
            expect(shooter.get(HealthTrait)?.current).toBe(100);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    //  A thrower cries with the room's verdict on its hit, which the
    //  night's flinch emits; this room runs no night, so the test does.
    it("cries once for a hit that takes its health and leaves it standing", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Caster,
        );
        try {
            if (!room) throw new Error("No room stands.");
            await room.runAuthoritativeSystem((step) => {
                dealDamage(step, creature, { amount: 10, source: shooter });
                emitEvent(
                    step,
                    ThrowHitEvent,
                    { isShrugged: false, request: 0 },
                    { entity: creature },
                );
            });
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(3, 1 / 60));
            expect(heard(ShadeKind.Caster, ShadeVoice.Hurt)).toHaveLength(1);
            expect(heard(ShadeKind.Caster, ShadeVoice.Death)).toEqual([]);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    //  Hits in a thrower's wind-up, each with the room's verdict on its
    //  throw, as the night's flinch emits it a step after the shot. This
    //  room runs no night, so the test emits them; with `isCastGone` the
    //  cast ends in the same delivery, as a release before the send does.
    const hitInWindUp = async (verdicts: boolean[], isCastGone = false) => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Caster,
        );
        if (!room) throw new Error("No room stands.");
        await startClaw(creature, shooter);
        await room.play(0.15);
        drainEvents(page);
        await act(() => renderer.advanceFrames(6, 1 / 60));
        expect(heard(ShadeKind.Caster, ShadeVoice.WindUp)).toHaveLength(1);
        await room.runAuthoritativeSystem((step) => {
            for (const isShrugged of verdicts) {
                dealDamage(step, creature, { amount: 10, source: shooter });
                emitEvent(
                    step,
                    ThrowHitEvent,
                    {
                        isShrugged,
                        request: isShrugged
                            ? (creature.get(CastingTrait)?.request ?? 0)
                            : 0,
                    },
                    { entity: creature },
                );
            }
            if (isCastGone) cancelCast(step, creature);
        });
        await room.play(0.1);
        drainEvents(page);
        await act(() => renderer.advanceFrames(3, 1 / 60));
        return renderer;
    };

    it.each([
        ["with its cast still drawn", false],
        ["whose cast ended in the same delivery", true],
    ])(
        "gasps its wind-up again for a hit the room says its throw went on through, %s",
        async (_, isCastGone) => {
            const renderer = await hitInWindUp([true], isCastGone);
            try {
                expect(heard(ShadeKind.Caster, ShadeVoice.WindUp)).toHaveLength(
                    2,
                );
                expect(heard(ShadeKind.Caster, ShadeVoice.Hurt)).toEqual([]);
            } finally {
                await renderer.unmount();
            }
        },
        60_000,
    );

    it.each([
        ["alone", [false]],
        ["after a shrug in the same delivery", [true, false]],
    ])(
        "cries for a hit the room says broke its throw, %s, with no second gasp",
        async (_, verdicts) => {
            const renderer = await hitInWindUp(verdicts);
            try {
                expect(heard(ShadeKind.Caster, ShadeVoice.Hurt)).toHaveLength(
                    1,
                );
                expect(heard(ShadeKind.Caster, ShadeVoice.WindUp)).toHaveLength(
                    1,
                );
            } finally {
                await renderer.unmount();
            }
        },
        60_000,
    );

    //  The room's verdict names the cast its throw went on, and the brand
    //  that flares is that cast's alone: a wind-up the hunt drops and
    //  starts again at once, in the same delivery or a frame after the
    //  verdict, draws its new brand unflared.
    it.each([
        ["flares the brand of the cast the hit was on", "kept", true],
        [
            "flares no brand that replaces it in the same delivery",
            "same",
            false,
        ],
        ["flares no brand that replaces it a frame later", "later", false],
    ] as const)(
        "%s",
        async (_, replaced, isFlared) => {
            const { renderer, creature, shooter, page } = await standOne(
                ShadeKind.Caster,
            );
            const shrugs: number[] = [];
            const spy = vi
                .spyOn(CasterCues.prototype, "step")
                //  The page draws one thrower, so every read is its.
                .mockImplementation((_key, read) => {
                    shrugs.push(read.shrugSeconds);
                });
            try {
                if (!room) throw new Error("No room stands.");
                await startClaw(creature, shooter);
                await room.play(0.15);
                drainEvents(page);
                await act(() => renderer.advanceFrames(6, 1 / 60));
                const replace = (step: AuthoritativeStep) => {
                    cancelCast(step, creature);
                    startCast(step, creature, throwerBrand, {
                        target: shooter,
                    });
                };
                await room.runAuthoritativeSystem((step) => {
                    dealDamage(step, creature, { amount: 10, source: shooter });
                    emitEvent(
                        step,
                        ThrowHitEvent,
                        {
                            isShrugged: true,
                            request: creature.get(CastingTrait)?.request ?? 0,
                        },
                        { entity: creature },
                    );
                    if (replaced === "same") replace(step);
                });
                await room.play(0.1);
                drainEvents(page);
                if (replaced === "later") {
                    await act(() => renderer.advanceFrames(1, 1 / 60));
                    await room.runAuthoritativeSystem(replace);
                    await room.play(0.1);
                    drainEvents(page);
                }
                shrugs.length = 0;
                await act(() => renderer.advanceFrames(2, 1 / 60));
                expect(shrugs.length).toBeGreaterThan(0);
                expect(shrugs.some((seconds) => seconds >= 0)).toBe(isFlared);
            } finally {
                spy.mockRestore();
                await renderer.unmount();
            }
        },
        60_000,
    );

    it("cries its death once on every page that holds it, the shooter's or not", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Breaker,
        );
        if (!room) throw new Error("No room stands.");
        const bo = await room.joinPage({ name: "Bo" });
        const second = await create(
            <WorldProvider world={bo.world}>
                <Replicas />
                <ShadeHerd kind={ShadeKind.Breaker} />
            </WorldProvider>,
        );
        try {
            await act(() => second.advanceFrames(3, 1 / 60));
            drainEvents(bo.world);
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 60, source: shooter }),
            );
            for (let delivery = 0; delivery < 3; delivery++) {
                await room.play(0.1);
                drainEvents(page);
                drainEvents(bo.world);
                await act(() => renderer.advanceFrames(2, 1 / 60));
                await act(() => second.advanceFrames(2, 1 / 60));
            }
            //  One cry on each of the two pages, and no hurt beside it.
            expect(heard(ShadeKind.Breaker, ShadeVoice.Death)).toHaveLength(2);
            expect(heard(ShadeKind.Breaker, ShadeVoice.Hurt)).toEqual([]);
            //  From the point where it fell, since the creature is gone by
            //  the time its death is heard.
            for (const { options } of heard(
                ShadeKind.Breaker,
                ShadeVoice.Death,
            )) {
                expect(options.entity).toBeUndefined();
                expect(options.position).toEqual(
                    expect.objectContaining({ x: expect.any(Number) }),
                );
            }
        } finally {
            await second.unmount();
            await renderer.unmount();
        }
    }, 60_000);

    it("calls from only the nearest few of a pack that notices at once", async () => {
        room = await startTestRoom({ game });
        const ada = await room.joinPage({ name: "Ada" });
        const [adas] = readControlled(room.world, ada.player);
        if (!adas) throw new Error("Ada's page has no woodsman.");
        const pack = await room.runAuthoritativeSystem((step) =>
            [3, 5, 7, 9, 11, 13].map((metres) =>
                spawn(step, {
                    position: [metres, 0, 0],
                    traits: [
                        ...createShadeTraits(ShadeKind.Shade, adas),
                        ShadeNoticeTrait,
                        HealthTrait({ current: 60, maximum: 60 }),
                        TargetableTrait,
                    ],
                }),
            ),
        );
        await room.play(0.5);
        drainEvents(ada.world);
        await readyRendererForTest();
        const renderer = await create(
            <WorldProvider world={ada.world}>
                <Replicas />
                <ShadeHerd kind={ShadeKind.Shade} />
            </WorldProvider>,
        );
        try {
            placeViews();
            await act(() => renderer.advanceFrames(3, 1 / 60));
            await notice(...pack);
            await room.play(0.1);
            drainEvents(ada.world);
            await act(() => renderer.advanceFrames(6, 1 / 60));
            await drawUntil(
                renderer,
                () => heard(ShadeKind.Shade, ShadeVoice.Notice).length > 0,
            );
            const calls = heard(ShadeKind.Shade, ShadeVoice.Notice);
            expect(calls).toHaveLength(mostOfOneVoice);
            expect(calls.map((call) => Math.round(whereHeard(call).x))).toEqual(
                [3, 5],
            );
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("calls from where the page draws it as it runs, from its mouth", async () => {
        const { renderer, creature, page } = await standOne(ShadeKind.Shade);
        try {
            if (!room) throw new Error("No room stands.");
            placeViews();
            await notice(creature);
            await room.play(0.1);
            drainEvents(page);
            await drawUntil(
                renderer,
                () => heard(ShadeKind.Shade, ShadeVoice.Notice).length > 0,
            );
            const [call] = heard(ShadeKind.Shade, ShadeVoice.Notice);
            if (!call) throw new Error("It never called.");
            const before = whereHeard(call).clone();
            expect(before.x).toBeCloseTo(4, 0);
            //  It runs on while the call sounds, and the call goes with it,
            //  at its mouth's height.
            await moveTo(renderer, creature, 10);
            const after = whereHeard(call);
            expect(after.x).toBeCloseTo(10, 0);
            expect(after.y).toBeCloseTo(before.y, 3);
            expect(call.isStopped).toBe(false);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    //  A thrower cries only with the room's verdict on its hit, which this
    //  room never emits: so the hit's stagger alone stops its breath.
    it("stops the voice it says as a hit staggers it", async () => {
        const { renderer, creature, shooter, page } = await standOne(
            ShadeKind.Caster,
        );
        try {
            if (!room) throw new Error("No room stands.");
            placeViews();
            for (
                let frame = 0;
                frame < 600 &&
                heard(ShadeKind.Caster, ShadeVoice.Breath).length === 0;
                frame += 6
            )
                await act(() => renderer.advanceFrames(6, 1 / 60));
            const [breath] = heard(ShadeKind.Caster, ShadeVoice.Breath);
            if (!breath) throw new Error("It never breathed.");
            expect(breath.isStopped).toBe(false);
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 10, source: shooter }),
            );
            await room.play(0.1);
            drainEvents(page);
            await act(() => renderer.advanceFrames(3, 1 / 60));
            expect(breath.isStopped).toBe(true);
            expect(heard(ShadeKind.Caster, ShadeVoice.Hurt)).toEqual([]);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("keeps each of a pack's voices its own, so a hit on one never cuts another's", async () => {
        room = await startTestRoom({ game });
        const ada = await room.joinPage({ name: "Ada" });
        const [adas] = readControlled(room.world, ada.player);
        if (!adas) throw new Error("Ada's page has no woodsman.");
        const pack = await room.runAuthoritativeSystem((step) =>
            [3, 5].map((metres) =>
                spawn(step, {
                    position: [metres, 0, 0],
                    traits: [
                        ...createShadeTraits(ShadeKind.Shade, adas),
                        ShadeNoticeTrait,
                        HealthTrait({ current: 60, maximum: 60 }),
                        TargetableTrait,
                    ],
                }),
            ),
        );
        await room.play(0.5);
        drainEvents(ada.world);
        await readyRendererForTest();
        const renderer = await create(
            <WorldProvider world={ada.world}>
                <Replicas />
                <ShadeHerd kind={ShadeKind.Shade} />
            </WorldProvider>,
        );
        try {
            placeViews();
            await act(() => renderer.advanceFrames(3, 1 / 60));
            await notice(...pack);
            await room.play(0.1);
            drainEvents(ada.world);
            await drawUntil(
                renderer,
                () => heard(ShadeKind.Shade, ShadeVoice.Notice).length > 1,
            );
            const calls = heard(ShadeKind.Shade, ShadeVoice.Notice);
            expect(calls).toHaveLength(2);
            //  Each from its own creature, never both from the nearest.
            const [near, far] = [...calls].sort(
                (a, b) => whereHeard(a).x - whereHeard(b).x,
            );
            if (!near || !far) throw new Error("The pack did not call.");
            expect(near.options.entity).not.toBe(far.options.entity);
            expect(whereHeard(near).x).toBeCloseTo(3, 0);
            expect(whereHeard(far).x).toBeCloseTo(5, 0);
            //  A hit on the far one cuts its call, and the near one's
            //  sounds on.
            const [, farther] = pack;
            if (!farther) throw new Error("The pack has no second creature.");
            await room.runAuthoritativeSystem((step) =>
                dealDamage(step, farther, { amount: 10, source: adas }),
            );
            await room.play(0.1);
            drainEvents(ada.world);
            await act(() => renderer.advanceFrames(3, 1 / 60));
            expect(far.isStopped).toBe(true);
            expect(near.isStopped).toBe(false);
            const [hurt] = heard(ShadeKind.Shade, ShadeVoice.Hurt);
            expect(hurt?.options.entity).toBe(far.options.entity);
        } finally {
            await renderer.unmount();
        }
    }, 60_000);

    it("breathes now and then while it stands near, and a watcher says nothing", async () => {
        const { renderer } = await standOne(ShadeKind.Shade);
        try {
            await act(() => renderer.advanceFrames(360, 1 / 60));
            expect(
                heard(ShadeKind.Shade, ShadeVoice.Breath).length,
            ).toBeGreaterThan(0);
        } finally {
            await renderer.unmount();
        }
        await room?.close();
        voiced.length = 0;
        const watcher = await standOne(ShadeKind.Watcher);
        try {
            await act(() => watcher.renderer.advanceFrames(360, 1 / 60));
            expect(voiced).toEqual([]);
        } finally {
            await watcher.renderer.unmount();
        }
    }, 60_000);
});

describe("a heavy's blow on the ward", () => {
    it("sounds as its clip crosses the release with no cast, while it strikes the ward", () => {
        const frame = {
            before: 0.45,
            now: 0.52,
            windUpSeconds: 0.5,
            isCasting: false,
            wardBlowAtSeconds: 12,
        };
        expect(isWardBlowLanding(frame)).toBe(true);
        //  A cast's landing is the landed spell's to sound, and a frame that
        //  crosses no release sounds nothing.
        expect(isWardBlowLanding({ ...frame, isCasting: true })).toBe(false);
        expect(isWardBlowLanding({ ...frame, wardBlowAtSeconds: -1 })).toBe(
            false,
        );
        expect(isWardBlowLanding({ ...frame, before: 0.52, now: 0.6 })).toBe(
            false,
        );
    });
});

it("ends a herd's warm-up on the wall clock while the world holds, as a tool's page and the devtools' pause hold it", async () => {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    await readyRendererForTest();
    const onWarmed = vi.fn();
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <ShadeHerd kind={ShadeKind.Shade} onWarmed={onWarmed} />
        </WorldProvider>,
    );
    try {
        //  A held world's frames hand its views no seconds, and the wall's
        //  sixtieth to the wall clock's: the warm-up's 0.1 s is six frames.
        wallClock.seconds = 1 / 60;
        await act(() => renderer.advanceFrames(12, 0));
        expect(onWarmed).toHaveBeenCalled();
    } finally {
        wallClock.seconds = undefined;
        await renderer.unmount();
    }
});

it.for([
    {
        load: "the first loading screen",
        covered: true,
        ready: false,
        isChanging: false,
        isFirst: true,
    },
    {
        load: "a later kind's warm-up after the lift",
        covered: false,
        ready: true,
        isChanging: false,
        isFirst: false,
    },
    {
        load: "a join's cover over a game already playing",
        covered: true,
        ready: true,
        isChanging: false,
        isFirst: false,
    },
    {
        load: "a covered scene change",
        covered: true,
        ready: false,
        isChanging: true,
        isFirst: false,
    },
])(
    "tells the first kinds' hold at the herd's first drawn frame only under the first loading screen, and its warm-up by the frames' count ($load)",
    async ({ covered, ready, isChanging, isFirst }) => {
        room = await startTestRoom({ game });
        const ada = await room.joinPage({ name: "Ada" });
        await readyRendererForTest();
        const onFirstDrawn = vi.fn();
        const onWarmed = vi.fn();
        useLoading.setState({ covered, ready, isChanging });
        onTestFinished(() =>
            useLoading.setState({
                covered: false,
                ready: false,
                isChanging: false,
            }),
        );
        const renderer = await create(
            <WorldProvider world={ada.world}>
                <ShadeHerd
                    kind={ShadeKind.Shade}
                    onFirstDrawn={onFirstDrawn}
                    onWarmed={onWarmed}
                />
            </WorldProvider>,
        );
        try {
            const scene = renderer.scene.instance as unknown as Group;
            //  One frame of the herd's, its first drawn.
            const until = performance.now() + 10_000;
            while (
                (readHerdWarm(ShadeKind.Shade)?.frames ?? 0) < 1 &&
                performance.now() < until
            )
                await act(() => renderer.advanceFrames(1, 1 / 60));
            expect(readHerdWarm(ShadeKind.Shade)?.frames).toBe(1);
            expect(onFirstDrawn).toHaveBeenCalledTimes(isFirst ? 1 : 0);
            expect(onWarmed).not.toHaveBeenCalled();
            //  Its empty draws stand for the compile from that frame.
            const core = scene.getObjectByName(`${ShadeKind.Shade} core`);
            expect(core?.visible).toBe(isFirst);
            //  The frames' own count tells the warm-up, once.
            await act(() => renderer.advanceFrames(30, 0.1));
            expect(onWarmed).toHaveBeenCalledTimes(1);
            expect(onFirstDrawn).toHaveBeenCalledTimes(isFirst ? 1 : 0);
        } finally {
            await renderer.unmount();
        }
    },
);

it("shows an empty herd's draws while the first loading screen stands, so the shaders stage compiles them, and hides them once it lifts", async () => {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    await readyRendererForTest();
    useLoading.setState({ covered: true, ready: false });
    onTestFinished(() => useLoading.setState({ covered: false, ready: false }));
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <ShadeHerd kind={ShadeKind.Shade} />
        </WorldProvider>,
    );
    try {
        const scene = renderer.scene.instance as unknown as Group;
        await turnUntil(renderer, () =>
            scene.getObjectByName(`${ShadeKind.Shade} core`),
        );
        const core = scene.getObjectByName(`${ShadeKind.Shade} core`) as Mesh;
        //  The screen draws no world, so its warm-up builds nothing: past
        //  the warm-up's seconds the draws stay for the compile.
        await act(() => renderer.advanceFrames(herdWarmSeconds * 10 + 5, 0.1));
        expect(core.visible).toBe(true);
        //  Ready under the screen, then a renderer rebuilt under it, which
        //  starts its load over: the draws stand for the new compile.
        await act(async () => useLoading.setState({ ready: true }));
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(core.visible).toBe(false);
        await act(async () => useLoading.setState({ ready: false }));
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(core.visible).toBe(true);
        await act(async () =>
            useLoading.setState({ covered: false, ready: true }),
        );
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(core.visible).toBe(false);
        //  A later cover over a reset `ready`, as a room's loss during a
        //  quality switch raises, opens no first screen again.
        await act(async () =>
            useLoading.setState({ covered: true, ready: false }),
        );
        await act(() => renderer.advanceFrames(2, 1 / 60));
        expect(core.visible).toBe(false);
    } finally {
        await renderer.unmount();
    }
});

it.for([
    {
        load: "the first screen",
        covered: true,
        ready: false,
        isChanging: false,
        wasPast: false,
        isPast: false,
        isStanding: true,
    },
    {
        load: "the first screen, ready",
        covered: true,
        ready: true,
        isChanging: false,
        wasPast: false,
        isPast: false,
        isStanding: false,
    },
    {
        load: "a renderer rebuilt under the first screen",
        covered: true,
        ready: false,
        isChanging: false,
        wasPast: false,
        isPast: false,
        isStanding: true,
    },
    {
        load: "the lift",
        covered: false,
        ready: true,
        isChanging: false,
        wasPast: false,
        isPast: true,
        isStanding: false,
    },
    {
        load: "a herd mounted in play",
        covered: false,
        ready: true,
        isChanging: false,
        wasPast: false,
        isPast: true,
        isStanding: false,
    },
    {
        load: "a covered scene change",
        covered: true,
        ready: false,
        isChanging: true,
        wasPast: false,
        isPast: true,
        isStanding: false,
    },
    {
        load: "a join's cover in play",
        covered: true,
        ready: true,
        isChanging: false,
        wasPast: true,
        isPast: true,
        isStanding: false,
    },
    {
        load: "a later cover over a reset ready",
        covered: true,
        ready: false,
        isChanging: false,
        wasPast: true,
        isPast: true,
        isStanding: false,
    },
])(
    "reads the first loading screen from a herd's frames ($load)",
    ({ covered, ready, isChanging, wasPast, isPast, isStanding }) => {
        expect(
            readFirstScreen({ covered, ready, isChanging }, wasPast),
        ).toEqual({ isPast, isStanding });
    },
);

it("counts a herd's warm-up on the wall clock under the loading screen, and capped in play", () => {
    //  A loading screen's frame, half a second long, counts whole.
    expect(readWarmStep(0.5, true)).toBe(0.5);
    expect(readWarmStep(0.5, false)).toBe(0.1);
});

it("paces a creature it draws before its records on its own kind's stride, the runner's on the runner's", () => {
    //  The herd's own pick, for one whose records have not arrived.
    const moving = (speed: number) =>
        ({ speed, clip: "", clipSeconds: 0 }) as Parameters<
            ReturnType<typeof readHerdMotion>["pickMoving"]
        >[0];
    for (const [herdKind, speed] of [
        [ShadeKind.Shade, 3.2],
        [runnerKind, runner.speed],
    ] as const) {
        const [clip, rate] = readHerdMotion(herdKind).pickMoving(moving(speed));
        expect(clip, herdKind).toBe("stalk");
        expect(rate, herdKind).toBeCloseTo(
            speed / creatureFiles[herdKind].gaitSpeeds!.stalk,
            5,
        );
    }
});

//  A flinch played over the kneel's start gives way to the kneel where the
//  room's clock stands, as the room's zones do, never back at its start.
it("enters the warden's kneel on the room's clock, after a flinch over its start, held at its clip's own length", () => {
    const flinch = 0.8;
    expect(
        readFirstSeconds(WardenClip.Kneel, 0, pineKneel.seconds - flinch, 0.6),
    ).toBe(0.6);
    expect(
        readFirstSeconds(WardenClip.Kneel, 0, pineKneel.seconds - 0.25, 0.6),
    ).toBeCloseTo(0.25);
    //  A longer fall plays on through the same flinch, with no change.
    expect(
        readFirstSeconds(WardenClip.Kneel, 0, pineKneel.seconds - flinch, 1),
    ).toBeCloseTo(0.8);
    expect(readFirstSeconds("walk", 0, pineKneel.seconds - flinch, 0.6)).toBe(
        0,
    );
});
