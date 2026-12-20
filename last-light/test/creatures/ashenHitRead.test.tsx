// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    readDrawnSeconds,
    Replicas,
    WorldProvider,
    type HitZoneProbeResult,
} from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import {
    addTrait,
    ClipSlot,
    DamagedEvent,
    DayClockTrait,
    dealDamage,
    HealthTrait,
    OneShotClipTrait,
    playClip,
    UpperBodyClipTrait,
    readControlled,
    readEvents,
    readGameSeconds,
    readLocalCharacter,
    readTickRate,
    sendCommand,
    setTrait,
    spawn,
    TargetableTrait,
    ChaseTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { startCast } from "@spawnite/engine/abilities";
import { inventory } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { readFile } from "node:fs/promises";
import { Group, type SkinnedMesh, Vector3 } from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ShadeHerd } from "../../src/creatures/ShadeHerd";
//  The night's creature view, which anchors a creature that has no prefab
//  view of its own.
import "../../src/night/NightViews";
import { AshenClip, ashenFile } from "../../src/creatures/kinds";
import {
    bakeShade,
    type ShadeBake,
    type SkinnedPoint,
} from "../../src/creatures/shadeBake";
import { shadeRecords } from "../../src/creatures/shadeMaterials";
import { commonBite } from "../../src/night/claw";
import {
    CommonFeintTrait,
    createShadeTraits,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { CreatureZone } from "../../src/weapons/cores";
import { shadeAnchors } from "../../src/creatures/anchors";
import { SiegeShadeTrait } from "../../src/night/siege";
import { NightTrait } from "../../src/night/night.plugin";
import { cycleSeconds } from "../../src/night/clock";
import { ashenSpeeds } from "../../src/night/table";
import { WeaponId } from "../../src/weapons/arms";
import { game } from "../../src/game";
import {
    describeClips,
    nameClip,
    readDrawnPoint,
    readRecord,
    shootFrontally,
    walking,
} from "./drawnShots";

//  The common Ashen is hit where its herd draws it: a frontal shot at its
//  drawn head meets its head, the weak spot, in every state it is drawn
//  in, and one at its drawn chest never does; and the engine's judged
//  head stands within 8 cm of the drawn one throughout. Each shot is
//  aimed at a point the bake carries on the skin, from the rows the herd
//  hands its shader, so the aim is the drawn body's whatever the herd
//  reads them from.

//  A herd's warm-up of a tenth of a second.
vi.mock("../../src/creatures/kinds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/creatures/kinds")>()),
    herdWarmSeconds: 0.1,
}));

const models = new Map<string, GLTF>();
const standIns = new Map<string, { scene: Group }>();

//  The Ashen's own file, which holds no image a node test cannot decode;
//  every other file a bare group, one a file, as a loader caches it.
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

//  The particles and sounds the herd plays, dropped; and each probe of a
//  drawn body, kept with its body.
const { probes } = vi.hoisted(() => ({
    probes: [] as { entity: Entity; result: HitZoneProbeResult }[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    const spawner = {
        spawn: () => undefined,
        follow: () => ({
            stop: () => undefined,
            setColor: () => undefined,
            setRateMultiplier: () => undefined,
            setRateOverDistanceMultiplier: () => undefined,
            setScale: () => undefined,
        }),
    };
    return {
        ...engine,
        useParticles: () => spawner,
        playSound: () => undefined,
        preloadSound: () => undefined,
        probeHitZones: (...args: Parameters<typeof engine.probeHitZones>) => {
            const result = engine.probeHitZones(...args);
            probes.push({ entity: args[1], result: { ...result } });
            return result;
        },
    };
});
vi.mock("../../src/weapons/sounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/weapons/sounds")>()),
    playGunSound: () => undefined,
}));

const fileName = ashenFile.file.split("/").pop() ?? "";
let bake: ShadeBake;
/** The chest's middle, the Spine01 bone's origin, carried on the skin. */
let chest: SkinnedPoint;

beforeAll(async () => {
    const file = await readFile(
        new URL(`../../public/${ashenFile.file}`, import.meta.url),
    );
    const model = await new GLTFLoader().parseAsync(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        "",
    );
    models.set(fileName, model);
    bake = bakeShade(model.scene, model.animations, ashenFile);
    let core: SkinnedMesh | undefined;
    model.scene.traverse((object) => {
        if (object.name === `${ashenFile.prefix}Core`)
            core = object as SkinnedMesh;
    });
    const bones = core!.skeleton.bones;
    const spine = bones.findIndex(({ name }) => name === "Spine01");
    chest = {
        bones: [spine, 0, 0, 0],
        weights: [1, 0, 0, 0],
        bind: new Vector3().applyMatrix4(
            core!.bindMatrix
                .clone()
                .invert()
                .multiply(core!.skeleton.boneInverses[spine].clone().invert()),
        ),
    };
});

let room: TestRoom | undefined;
afterEach(async () => {
    probes.length = 0;
    await room?.close();
    room = undefined;
});

/** Where a common stands, and the radians about the upright it faces
 *  from -z. */
interface Stance {
    at: [number, number, number];
    turn: number;
}

/** 6 m before Ada, facing away from her. */
const standing: Stance = { at: [0, 0, -6], turn: 0 };
/** 3 m before Ada and 8 m to her left, facing across in front of her, its
 *  leash to her held all the way. */
const crossing: Stance = { at: [-8, 0, -3], turn: -Math.PI / 2 };

/** A room with Ada's page and one common Ashen wearing its model as
 *  `stance` stands it, its herd drawing it on her page. `prepare` runs on
 *  the room's common before the room plays on and the herd mounts. */
async function standCommon(
    { at, turn }: Stance = standing,
    prepare?: (creature: Entity) => Promise<void>,
    tickRate?: 20 | 30,
) {
    room = await startTestRoom({ game, tickRate });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const creature = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: at,
            rotation: [0, turn, 0],
            traits: [
                ...createShadeTraits(ShadeKind.Shade, adas),
                ShadeNoticeTrait,
                //  Enough that no hit here kills it.
                HealthTrait({ current: 6000, maximum: 6000 }),
                TargetableTrait,
            ],
        }),
    );
    await prepare?.(creature);
    await room.play(0.5);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <ShadeHerd kind={ShadeKind.Shade} />
        </WorldProvider>,
    );
    await act(() => renderer.advanceFrames(3, 1 / 60));
    drainEvents(ada.world);
    const scene = renderer.scene.instance as unknown as Group;
    const drawn = ada.findPageEntity(creature);
    if (!drawn) throw new Error("Ada's page holds no common.");
    return {
        ada,
        adas,
        renderer,
        creature,
        kind: ShadeKind.Shade,
        bake,
        drawn,
        scene,
        page: ada.world,
        shooter: adas,
    };
}

type Stood = Awaited<ReturnType<typeof standCommon>>;

async function startWalkingNight(stood: Stood) {
    //  The night's system chooses the reaction. A bare
    //  model test has neither its night nor a day clock.
    await room!.runAuthoritativeSystem((step) => {
        setTrait(step, stood.creature, HealthTrait, {
            current: 30,
            maximum: 30,
        });
        spawn(step, {
            position: [0, 0, 0],
            traits: [
                NightTrait,
                DayClockTrait({
                    hourAtTick: 20,
                    dayLengthSeconds: cycleSeconds,
                    pausedAtSeconds: 0,
                }),
            ],
        });
    });
}

/** What one drawn frame meets: a frontal shot at the drawn eyes and one
 *  at the drawn chest, the spark's front aperture; and the clip the herd
 *  draws. */
function readFrame(stood: Stood) {
    const eyes = readDrawnPoint(stood, bake.eyes);
    const middle = readDrawnPoint(stood, chest);
    return {
        head: shootFrontally(stood, eyes),
        chest: shootFrontally(stood, middle),
        clip: describeClips(stood),
        eyesY: eyes.point.y,
        z: stood.drawn.get(TransformTrait)!.position.z,
        chase: stood.creature.get(ChaseTrait)?.speed ?? -1,
        chestY: middle.point.y,
        gap: 0,
    };
}

/** One line a frame, for a failure's message. */
const describeFrames = (frames: ReturnType<typeof readFrame>[]) =>
    frames
        .map(
            (frame, index) =>
                `${index} ${frame.clip} head:${frame.head} chest:${frame.chest} eyes ${frame.eyesY.toFixed(2)} chest ${frame.chestY.toFixed(2)} gap ${(frame.gap * 100).toFixed(1)}cm z ${frame.z.toFixed(2)} chase ${frame.chase}`,
        )
        .join("\n");

/** Steps the room a tick at a time for `seconds`, with `onTick` run on
 *  each, and the page's frames between, reading each frame, and the
 *  probe's largest gap over them. */
async function sample(
    stood: Stood,
    seconds: number,
    onTick?: (step: AuthoritativeStep) => void,
) {
    if (!room) throw new Error("No room stands.");
    const frames: ReturnType<typeof readFrame>[] = [];
    probes.length = 0;
    //  A tick of the room's rate, and the page's 60 a second between.
    const tickRate = readTickRate(room.world);
    for (let tick = 0; tick < Math.round(seconds * tickRate); tick++) {
        await room.runAuthoritativeSystem((step) => onTick?.(step));
        drainEvents(stood.page);
        const before = probes.length;
        await act(() => stood.renderer.advanceFrames(60 / tickRate, 1 / 60));
        const frame = readFrame(stood);
        frame.gap = Math.max(
            0,
            ...probes.slice(before).map(({ result }) => result.gap),
        );
        frames.push(frame);
    }
    const probed = probes.filter(({ result }) => result.compared > 0);
    return {
        frames,
        probed: probed.length,
        gap: Math.max(0, ...probed.map(({ result }) => result.gap)),
    };
}

/** Each state the common is drawn in: how the room puts it there, and the
 *  seconds its frames are read over. */
const states: readonly {
    name: string;
    seconds: number;
    /** The clips the herd draws it in through five frames at least, past
     *  the stream's delay and the fades. */
    clips: readonly AshenClip[];
    /** Where it stands, `standing` where left out. */
    stance?: Stance;
    start?: (stood: Stood) => Promise<void>;
    each?: (stood: Stood) => (step: AuthoritativeStep) => void;
}[] = [
    { name: "rest", seconds: 1.5, clips: [AshenClip.Idle] },
    {
        name: "notice",
        clips: [AshenClip.Notice],
        seconds: 0.7,
        start: async ({ creature }) => {
            await room!.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
        },
    },
    {
        name: "stalk",
        stance: crossing,
        clips: [AshenClip.Stalk],
        seconds: 2,
        each: (stood) => walking(stood.creature, ashenSpeeds.common),
    },
    {
        name: "strike",
        clips: [AshenClip.Lunge],
        seconds: 1.6,
        //  In its bite's reach of her, facing her.
        stance: { at: [0, 0, -1.1], turn: Math.PI },
        start: async ({ creature, shooter }) => {
            const refusal = await room!.runAuthoritativeSystem((step) =>
                startCast(step, creature, commonBite, { target: shooter }),
            );
            expect(refusal).toBeUndefined();
        },
    },
    {
        //  A hit's reaction, its head snapped up.
        name: "upright",
        clips: [AshenClip.HitLeft, AshenClip.HitRight],
        seconds: 0.7,
        start: async ({ creature, shooter }) => {
            await room!.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 30, source: shooter }),
            );
        },
    },
    {
        //  A heavy hit's stagger off its feet.
        name: "flinch",
        clips: [AshenClip.HitLeft, AshenClip.HitRight],
        seconds: 0.6,
        start: async ({ creature, shooter }) => {
            await room!.runAuthoritativeSystem((step) =>
                dealDamage(step, creature, { amount: 1500, source: shooter }),
            );
        },
    },
];

describe("the common Ashen's hit read", () => {
    it("never draws a walking recoil on a flame-biter", async () => {
        const stood = await standCommon();
        try {
            //  Give the page an upper play even though the room only writes
            //  a standing hit for a biter. This checks the page on its own.
            await room!.runAuthoritativeSystem((step) => {
                addTrait(step, stood.creature, SiegeShadeTrait, {
                    isFlameBiter: true,
                });
                playClip(step, stood.creature, AshenClip.HitRight, {
                    slot: ClipSlot.UpperBody,
                });
            });
            const { frames } = await sample(stood, 0.4);
            expect(stood.drawn.get(SiegeShadeTrait)?.isFlameBiter).toBe(true);
            expect(stood.drawn.get(UpperBodyClipTrait)?.name).toBe(
                AshenClip.HitRight,
            );
            expect(frames.some(({ clip }) => clip.includes("recoil"))).toBe(
                false,
            );
        } finally {
            await stood.renderer.unmount();
        }
    }, 60_000);

    it("scores the head at the half-rear's midpoint", async () => {
        const stood = await standCommon();
        try {
            expect(readTickRate(room!.world)).toBe(20);
            await sample(stood, 0.5);
            const resting = readDrawnPoint(stood, bake.eyes);
            expect(shootFrontally(stood, resting)).toBe(CreatureZone.Core);
            const at = await room!.runAuthoritativeSystem((step) => {
                const atSeconds = readGameSeconds(step);
                addTrait(step, stood.creature, CommonFeintTrait, { atSeconds });
                return atSeconds;
            });
            const notice = bake.clips[AshenClip.Notice];
            const age = () => readDrawnSeconds(stood.page, stood.drawn) - at;
            let before = 0;
            for (let index = 0; index < 3; index++) {
                await room!.playUntil(
                    () =>
                        age() >=
                        (index === 0 ? 0.15 - 1 / 120 : before + 0.001),
                );
                drainEvents(stood.page);
                probes.length = 0;
                await act(() => stood.renderer.advanceFrames(1, 1 / 60));
                const [row, , clipFrame] = readRecord(
                    stood.scene,
                    stood.kind,
                    shadeRecords.clip,
                );
                expect(nameClip(bake, row)).toBe(AshenClip.Notice);
                const clipSeconds =
                    (clipFrame * notice.seconds) / (notice.frames - 1);
                expect(clipSeconds).toBeCloseTo(age(), 3);
                if (index === 0) {
                    expect(Math.abs(age() - 0.15)).toBeLessThan(1 / 60);
                    const raised = readDrawnPoint(stood, bake.eyes);
                    expect(
                        raised.point.distanceTo(resting.point),
                    ).toBeGreaterThan(0.02);
                    expect(shootFrontally(stood, raised)).toBe(
                        CreatureZone.Core,
                    );
                    //  The fitted head zones overlap at the resting eyes.
                    expect(shootFrontally(stood, resting)).toBe(
                        CreatureZone.Core,
                    );
                    const probe = probes.find(
                        ({ entity }) => entity === stood.drawn,
                    )?.result;
                    expect(probe?.compared).toBeGreaterThan(0);
                    expect(probe?.gap).toBeLessThanOrEqual(0.03);
                    const [, heat] = readRecord(
                        stood.scene,
                        stood.kind,
                        shadeRecords.state,
                    );
                    expect(heat).toBeCloseTo(0.8, 1);
                } else {
                    expect(clipSeconds - before).toBeLessThan(1 / 20);
                }
                before = age();
            }
            await room!.playUntil(() => age() >= 0.3 + 1e-4);
            drainEvents(stood.page);
            await act(() => stood.renderer.advanceFrames(1, 1 / 60));
            expect(describeClips(stood)).not.toContain(AshenClip.Notice);
            expect(
                readRecord(stood.scene, stood.kind, shadeRecords.state)[1],
            ).toBe(0);
        } finally {
            await stood.renderer.unmount();
        }
    }, 120_000);

    it.each([20, 30] as const)(
        "cuts the half-rear pose and flash when a tell starts before its coil at %i Hz",
        async (tickRate) => {
            const stood = await standCommon(
                { at: [0, 0, -1.1], turn: Math.PI },
                undefined,
                tickRate,
            );
            try {
                const at = await room!.runAuthoritativeSystem((step) => {
                    const atSeconds = readGameSeconds(step);
                    addTrait(step, stood.creature, CommonFeintTrait, {
                        atSeconds,
                    });
                    return atSeconds;
                });
                const tick = Math.round(
                    readGameSeconds(room!.world) * tickRate,
                );
                //  At 30 Hz, pick a tell tick whose streamed seconds round up.
                const beforeTell =
                    tickRate === 30 ? (4 + ((4 - (tick % 3)) % 3)) / 30 : 0.15;
                await room!.play(beforeTell);
                const original = stood.creature.get(OneShotClipTrait);
                expect(original?.name).toBe(AshenClip.Notice);
                const { atSeconds: started, fadeSeconds } = original!;
                const tellAt = await room!.runAuthoritativeSystem((step) => {
                    expect(
                        startCast(step, stood.creature, commonBite, {
                            target: stood.shooter,
                        }),
                    ).toBeUndefined();
                    return readGameSeconds(step);
                });
                await room!.play(1 / tickRate);
                const cut = stood.creature.get(OneShotClipTrait);
                const tellTickSeconds = Math.round(tellAt * 60) / 60;
                const cutOnWire = Math.round(cut!.atSeconds * 10_000) / 10_000;
                if (tickRate === 30)
                    expect(tellAt).toBeGreaterThan(tellTickSeconds);
                expect(cutOnWire).toBeLessThanOrEqual(tellTickSeconds);
                expect(tellTickSeconds - cutOnWire).toBeLessThan(0.00015);
                expect(cut?.end).toBe(0.3);
                await room!.playUntil(
                    () =>
                        readDrawnSeconds(stood.page, stood.drawn) >=
                        tellAt - 0.03,
                );
                drainEvents(stood.page);
                await act(() => stood.renderer.advanceFrames(1, 1 / 60));
                const lastFeintFrame = readDrawnSeconds(
                    stood.page,
                    stood.drawn,
                );
                expect(lastFeintFrame).toBeLessThan(tellAt);
                const [preTellRow, , , preTellBlend] = readRecord(
                    stood.scene,
                    stood.kind,
                    shadeRecords.clip,
                );
                const [preTellFading] = readRecord(
                    stood.scene,
                    stood.kind,
                    shadeRecords.fading,
                );
                const preTellWeight =
                    (nameClip(bake, preTellRow) === AshenClip.Notice
                        ? 1 - preTellBlend
                        : 0) +
                    (nameClip(bake, preTellFading) === AshenClip.Notice
                        ? preTellBlend
                        : 0);
                const intendedWeight = Math.min(
                    1,
                    (lastFeintFrame - started) / fadeSeconds,
                );
                expect(intendedWeight).toBeGreaterThan(0);
                expect(preTellWeight).toBeCloseTo(intendedWeight, 3);
                await room!.playUntil(
                    () =>
                        readDrawnSeconds(stood.page, stood.drawn) >=
                        tellAt + 1 / 60,
                );
                drainEvents(stood.page);
                probes.length = 0;
                await act(() => stood.renderer.advanceFrames(1, 1 / 60));
                const seconds = readDrawnSeconds(stood.page, stood.drawn);
                expect(seconds - at).toBeLessThan(0.3);
                const [row, , , weight] = readRecord(
                    stood.scene,
                    stood.kind,
                    shadeRecords.clip,
                );
                const [fading] = readRecord(
                    stood.scene,
                    stood.kind,
                    shadeRecords.fading,
                );
                expect(nameClip(bake, row)).not.toBe(AshenClip.Notice);
                expect(weight > 0 ? nameClip(bake, fading) : null).not.toBe(
                    AshenClip.Notice,
                );
                const [, heat] = readRecord(
                    stood.scene,
                    stood.kind,
                    shadeRecords.state,
                );
                expect(heat).toBeGreaterThanOrEqual(0.35);
                expect(heat).toBeLessThan(0.6);
                const judged = probes.find(
                    ({ entity }) => entity === stood.drawn,
                );
                expect(judged?.result.compared).toBeGreaterThan(0);
                expect(judged?.result.gap).toBeLessThanOrEqual(0.03);
            } finally {
                await stood.renderer.unmount();
            }
        },
        120_000,
    );

    it("scores a frontal shot at its drawn chest on its body, never its head, through its stalk's whole cycle", async () => {
        const stood = await standCommon(crossing);
        try {
            await sample(
                stood,
                0.5,
                walking(stood.creature, ashenSpeeds.common),
            );
            const { frames } = await sample(
                stood,
                2,
                walking(stood.creature, ashenSpeeds.common),
            );
            const heads = frames.filter(
                ({ chest }) => chest === CreatureZone.Core,
            );
            expect(
                frames.filter(({ clip }) =>
                    clip.startsWith(`${AshenClip.Stalk}@`),
                ),
                describeFrames(frames),
            ).toHaveLength(frames.length);
            //  Met on its body, a fitted shape of its chest, every frame.
            expect(
                frames.filter(
                    ({ chest }) => chest === "miss" || chest === "body",
                ),
                describeFrames(frames),
            ).toEqual([]);
            expect(
                heads.length,
                `${heads.length} of ${frames.length}\n${describeFrames(frames)}`,
            ).toBe(0);
        } finally {
            await stood.renderer.unmount();
        }
    }, 120_000);

    it.each(states)(
        "scores a frontal shot at its drawn head on its head, and draws it within 8 cm of the judged head, at $name",
        async ({ name, seconds, start, each, stance, clips }) => {
            const stood = await standCommon(stance);
            try {
                await start?.(stood);
                const { frames, probed, gap } = await sample(
                    stood,
                    seconds,
                    each?.(stood),
                );
                const missed = frames.filter(
                    ({ head }) => head !== CreatureZone.Core,
                );
                const detail = describeFrames(frames);
                const drawn = frames.filter(({ clip }) =>
                    clips.some((each) => clip.startsWith(`${each}@`)),
                );
                //  A notice is the main clip for at least a sixth of a
                //  second, with the head scored on every sample.
                const leastDrawn =
                    name === "notice"
                        ? Math.ceil(readTickRate(room!.world) / 6)
                        : 5;
                expect(drawn.length, detail).toBeGreaterThanOrEqual(leastDrawn);
                expect(
                    missed.map(({ head }) => head),
                    `${missed.length} of ${frames.length}\n${detail}`,
                ).toEqual([]);
                expect(probed).toBeGreaterThan(0);
                expect(gap, detail).toBeLessThanOrEqual(0.08);
            } finally {
                await stood.renderer.unmount();
            }
        },
        120_000,
    );

    it.each([20, 30] as const)(
        "keeps the judged head on the walking recoil at %i ticks a second",
        async (rate) => {
            const stood = await standCommon(crossing, undefined, rate);
            //  The test renderer runs no stream transform pass. Turn the anchor
            //  as the stream does, so the knock is read in the body's frame.
            const anchor = shadeAnchors.get(stood.drawn)!;
            anchor.rotation.y = crossing.turn;
            anchor.updateMatrix();
            try {
                await startWalkingNight(stood);
                const walk = walking(stood.creature, ashenSpeeds.common);
                await sample(stood, 0.5, walk);
                await room!.runAuthoritativeSystem((step) =>
                    dealDamage(step, stood.creature, {
                        amount: 10,
                        source: stood.shooter,
                    }),
                );
                const { frames, probed, gap } = await sample(stood, 0.85);
                const detail = describeFrames(frames);
                expect(
                    stood.creature.get(UpperBodyClipTrait)?.name ?? "",
                    detail,
                ).toMatch(/^hit-(left|right)$/);
                expect(
                    frames.some((frame) => frame.clip.includes("recoil")),
                    detail,
                ).toBe(true);
                expect(
                    frames.filter((frame) => frame.head !== CreatureZone.Core),
                    detail,
                ).toEqual([]);
                expect(probed).toBeGreaterThan(0);
                expect(gap, detail).toBeLessThanOrEqual(0.08);
            } finally {
                await stood.renderer.unmount();
            }
        },
        120_000,
    );

    it("scores a frontal shot at its drawn head on its head while it limps, failing", async () => {
        const stood = await standCommon(crossing);
        try {
            //  A sixth of its health: its wound's tier is failing.
            await room!.runAuthoritativeSystem((step) =>
                setTrait(step, stood.creature, HealthTrait, {
                    current: 1000,
                    maximum: 6000,
                }),
            );
            const each = walking(stood.creature, ashenSpeeds.common);
            await sample(stood, 0.6, each);
            const { frames } = await sample(stood, 2, each);
            const missed = frames.filter(
                ({ head }) => head !== CreatureZone.Core,
            );
            expect(
                missed.length,
                `${missed.length} of ${frames.length}\n${describeFrames(frames)}`,
            ).toBe(0);
        } finally {
            await stood.renderer.unmount();
        }
    }, 120_000);

    it.each([false, true])(
        "takes the head's damage from Ada's next revolver shot at its drawn head, a cycle after her shot at its drawn chest knocks it (walking %s)",
        async (walkingIn) => {
            //  9 m before Ada, facing her.
            const stood = await standCommon({ at: [0, 0, -9], turn: Math.PI });
            try {
                const opened = room!;
                const { ada, adas } = stood;
                await opened.playUntil(
                    () => readLocalCharacter(ada.world) !== null,
                    { maxSeconds: 5 },
                );
                const own = readLocalCharacter(ada.world)!;
                const answer = sendCommand(
                    ada.world,
                    inventory.commands.select,
                    { hotbarSlot: 0 },
                    { entity: own },
                );
                expect((await opened.playUntil(answer)).status).toBe(
                    "accepted",
                );
                if (walkingIn) {
                    await startWalkingNight(stood);
                    const anchor = shadeAnchors.get(stood.drawn)!;
                    anchor.rotation.y = Math.PI;
                    anchor.updateMatrix();
                }
                await sample(
                    stood,
                    0.5,
                    walkingIn
                        ? walking(stood.creature, ashenSpeeds.common)
                        : undefined,
                );
                /** Ada's revolver shot at `point` as her trigger sends it, and
                 *  the room's hit on the common from it. */
                const fire = async (point: SkinnedPoint) => {
                    const aimed = readDrawnPoint(stood, point).point;
                    const feet = own.get(TransformTrait)!.position;
                    const origin = new Vector3(feet.x, feet.y + 1.5, feet.z);
                    const direction = aimed.clone().sub(origin).normalize();
                    ada.sendShot({
                        weapon: WeaponId.Revolver,
                        origin: [origin.x, origin.y, origin.z],
                        direction: [direction.x, direction.y, direction.z],
                    });
                    const hits: { zone: string | null; healthTaken: number }[] =
                        [];
                    for (let tick = 0; tick < 12; tick++)
                        await opened.runAuthoritativeSystem((step) => {
                            for (const { entity, record } of readEvents(
                                step,
                                DamagedEvent,
                            ))
                                if (
                                    entity === stood.creature &&
                                    record.source === adas
                                )
                                    hits.push(record);
                        });
                    drainEvents(stood.page);
                    return hits;
                };
                const body = await fire(chest);
                expect(body).toMatchObject([{ healthTaken: 10 }]);
                expect(body[0].zone).not.toBe(CreatureZone.Core);
                if (walkingIn) {
                    expect(
                        stood.creature.get(UpperBodyClipTrait)?.name,
                    ).toMatch(/^hit-(left|right)$/);
                    expect(
                        stood.creature.get(ChaseTrait)?.speed,
                    ).toBeGreaterThan(0);
                }
                //  Its knock and hit clip draw on Ada's page, then the
                //  revolver's next shot comes a cycle after the first.
                const { frames } = await sample(stood, 0.2);
                expect(frames.map(({ clip }) => clip).join(" ")).toMatch(
                    /hit/i,
                );
                await sample(stood, 0.2);
                const head = await fire(bake.eyes);
                expect(head, describeFrames(frames)).toMatchObject([
                    { zone: CreatureZone.Core, healthTaken: 20 },
                ]);
            } finally {
                await stood.renderer.unmount();
            }
        },
        120_000,
    );

    it("mounts no model view for a common wearing its model", async () => {
        const stood = await standCommon();
        try {
            const skinned: string[] = [];
            stood.scene.traverse((object) => {
                if ((object as { isSkinnedMesh?: boolean }).isSkinnedMesh)
                    skinned.push(object.name);
            });
            expect(skinned).toEqual([]);
            //  The herd draws it.
            expect(
                readRecord(stood.scene, ShadeKind.Shade, shadeRecords.state),
            ).toBeDefined();
        } finally {
            await stood.renderer.unmount();
        }
    }, 60_000);
});
