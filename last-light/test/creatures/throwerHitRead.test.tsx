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
    CharacterCapsuleTrait,
    createDrawnHitZones,
    ChaseTrait,
    dealDamage,
    HealthTrait,
    OneShotClipTrait,
    readControlled,
    readDrawnHitZones,
    readDrawnPose,
    readGameSeconds,
    readTickRate,
    setTrait,
    spawn,
    TargetableTrait,
    TransformTrait,
    type AuthoritativeStep,
    type DrawnPose,
    type Entity,
} from "@spawnite/engine/core";
import { startCast } from "@spawnite/engine/abilities";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { readFile } from "node:fs/promises";
import { Group, Quaternion, Vector3 } from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ShadeHerd } from "../../src/creatures/ShadeHerd";
//  The night's creature view, which anchors a creature that has no prefab
//  view of its own.
import "../../src/night/NightViews";
import { ashenThrowerFile, ThrowerClip } from "../../src/creatures/kinds";
import { throwerScale } from "../../src/creatures/kindScales";
import { bakeShade, type ShadeBake } from "../../src/creatures/shadeBake";
import type { SkinnedPoint } from "../../src/creatures/shadeBake";
import { shadeRecords } from "../../src/creatures/shadeMaterials";
import { throwerBrand } from "../../src/night/claw";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { HitSide } from "../../src/creatures/shadeHits";
import { CreatureZone } from "../../src/weapons/cores";
import { ashenSpeeds } from "../../src/night/table";
import { game } from "../../src/game";
import modelEntries from "../../src/models.json";
import { throwerModelName } from "../../src/weapons/ashenNames";
import {
    describeClips,
    findBonePoint,
    readDrawnPoint,
    readRecord,
    shootFrontally,
    walking,
    type DrawnCreature,
} from "./drawnShots";

//  The thrower is hit where its herd draws it: a frontal shot at its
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

//  The thrower's own file, which holds no image a node test cannot
//  decode; every other file a bare group, one a file, as a loader caches
//  it.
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

const kind = ShadeKind.Caster;
const fileName = ashenThrowerFile.file.split("/").pop() ?? "";
let bake: ShadeBake;
/** The chest's middle, the Spine01 bone's origin, carried on the skin. */
let chest: SkinnedPoint;
/** The start of the fitted head shape on its `Head` bone, carried on the
 *  skin, where the engine's judged head starts. */
let headStart: SkinnedPoint;

beforeAll(async () => {
    const file = await readFile(
        new URL(`../../public/${ashenThrowerFile.file}`, import.meta.url),
    );
    const model = await new GLTFLoader().parseAsync(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        "",
    );
    models.set(fileName, model);
    bake = bakeShade(model.scene, model.animations, ashenThrowerFile);
    const core = `${ashenThrowerFile.prefix}Core`;
    chest = findBonePoint(model.scene, core, "Spine01");
    const head = modelEntries[throwerModelName].fittedZones.zones.find(
        ({ bone }) => bone === "Head",
    );
    if (!head) throw new Error("The thrower's model fits no head shape.");
    const [x, y, z] = head.offset;
    headStart = findBonePoint(model.scene, core, "Head", { x, y, z });
});

let room: TestRoom | undefined;
afterEach(async () => {
    probes.length = 0;
    await room?.close();
    room = undefined;
});

/** Where a thrower stands, and the radians about the upright it faces
 *  from -z. */
interface Stance {
    at: [number, number, number];
    turn: number;
}

/** 6 m before Ada, facing away from her. */
const standing: Stance = { at: [0, 0, -6], turn: 0 };
/** 3 m before Ada and 8 m to her left, facing across in front of her. */
const crossing: Stance = { at: [-8, 0, -3], turn: -Math.PI / 2 };
/** 6 m before Ada, facing her, in its brand's range. */
const facing: Stance = { at: [0, 0, -6], turn: Math.PI };

/** A room with Ada's page and one thrower as `stance` stands it, spawned
 *  at its kind's scale as every spawn site spawns it, its herd drawing it
 *  on her page. */
async function standThrower({ at, turn }: Stance = standing) {
    room = await startTestRoom({ game });
    const ada = await room.joinPage({ name: "Ada" });
    const [adas] = readControlled(room.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    const creature = await room.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: at,
            rotation: [0, turn, 0],
            scale: readShadeScale(kind),
            traits: [
                ...createShadeTraits(kind, adas),
                ShadeNoticeTrait,
                //  Enough that no hit here kills it.
                HealthTrait({ current: 6000, maximum: 6000 }),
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
    await act(() => renderer.advanceFrames(3, 1 / 60));
    drainEvents(ada.world);
    const scene = renderer.scene.instance as unknown as Group;
    const drawn = ada.findPageEntity(creature);
    if (!drawn) throw new Error("Ada's page holds no thrower.");
    const shot: DrawnCreature = {
        kind,
        bake,
        scene,
        drawn,
        page: ada.world,
        shooter: adas,
    };
    return { renderer, creature, shot, world: ada.world };
}

type Stood = Awaited<ReturnType<typeof standThrower>>;

/** What one drawn frame meets: a frontal shot at the drawn eyes and one
 *  at the drawn chest; and the clips the herd draws. */
function readFrame({ shot, creature }: Stood) {
    const eyes = readDrawnPoint(shot, bake.eyes);
    const middle = readDrawnPoint(shot, chest);
    const at = creature.get(TransformTrait)!.position;
    const judged = readDrawnHitZones(shot.page, shot.drawn, judgedScratch);
    const judgedHead = judged?.zones.find(
        ({ name }) => name === CreatureZone.Core,
    );
    return {
        headGap:
            judgedHead && readDrawnPose(shot.page, shot.drawn, drawnRoot)
                ? readDrawnPoint(shot, headStart, drawnRoot).point.distanceTo(
                      judgedHead.start,
                  )
                : Infinity,
        source: judged?.source ?? "none",
        head: shootFrontally(shot, eyes),
        chest: shootFrontally(shot, middle),
        clip: describeClips(shot),
        eyesY: eyes.point.y,
        chestY: middle.point.y,
        at: `${at.x.toFixed(2)},${at.z.toFixed(2)}`,
        chase: creature.get(ChaseTrait)?.speed ?? -1,
        gap: 0,
    };
}

const judgedScratch = createDrawnHitZones();
/** Where the page draws the thrower's root this frame. */
const drawnRoot: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** One line a frame, for a failure's message. */
const describeFrames = (frames: ReturnType<typeof readFrame>[]) =>
    frames
        .map(
            (frame, index) =>
                `${index} ${frame.clip} head:${frame.head} chest:${frame.chest} eyes ${frame.eyesY.toFixed(2)} chest ${frame.chestY.toFixed(2)} head gap ${(frame.headGap * 100).toFixed(1)}cm, worst zone ${(frame.gap * 100).toFixed(1)}cm, ${frame.source}, at ${frame.at} chase ${frame.chase}`,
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
        drainEvents(stood.world);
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

/** Each state the thrower is drawn in: how the room puts it there, and
 *  the seconds its frames are read over. */
/** Deals `amount` to the thrower from 3 m off its `side`, standing as
 *  `standing` stands it, so its reaction plays that side's clip. */
async function strike({ creature }: Stood, side: HitSide, amount: number) {
    await room!.runAuthoritativeSystem((step) =>
        dealDamage(step, creature, {
            amount,
            source: spawn(step, {
                position: [side === HitSide.Left ? -3 : 3, 0, -6],
                traits: [],
            }),
        }),
    );
}

const states: readonly {
    name: string;
    seconds: number;
    /** The clips the herd draws it in through five frames at least, past
     *  the stream's delay and the fades. */
    clips: readonly ThrowerClip[];
    /** Where it stands, `standing` where left out. */
    stance?: Stance;
    start?: (stood: Stood) => Promise<void>;
    each?: (stood: Stood) => (step: AuthoritativeStep) => void;
}[] = [
    { name: "rest", seconds: 1.5, clips: [ThrowerClip.Idle] },
    {
        name: "notice",
        clips: [ThrowerClip.Notice],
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
        clips: [ThrowerClip.Stalk],
        seconds: 2,
        each: ({ creature }) => walking(creature, ashenSpeeds.thrower),
    },
    {
        name: "throw",
        clips: [ThrowerClip.Throw],
        seconds: 1.6,
        stance: facing,
        start: async ({ creature, shot }) => {
            const refusal = await room!.runAuthoritativeSystem((step) =>
                startCast(step, creature, throwerBrand, {
                    target: shot.shooter,
                }),
            );
            expect(refusal).toBeUndefined();
        },
    },
    ...([HitSide.Left, HitSide.Right] as const).flatMap((side) => [
        {
            //  A hit's reaction, its head snapped up.
            name: `upright, struck on its ${side}`,
            clips: [
                side === HitSide.Left
                    ? ThrowerClip.HitLeft
                    : ThrowerClip.HitRight,
            ],
            seconds: 0.7,
            start: (stood: Stood) => strike(stood, side, 30),
        },
        {
            //  A heavy hit's stagger off its feet.
            name: `flinch, struck on its ${side}`,
            clips: [
                side === HitSide.Left
                    ? ThrowerClip.HitLeft
                    : ThrowerClip.HitRight,
            ],
            seconds: 0.6,
            start: (stood: Stood) => strike(stood, side, 1500),
        },
    ]),
];

describe("the thrower's hit read", () => {
    it("keeps the judged head when the renderer first sees a notice in progress", async () => {
        const stood = await standThrower();
        try {
            const { creature, renderer, shot, world } = stood;
            const activeRoom = room!;
            await activeRoom.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
            await activeRoom.play(0.1);
            const play = creature.get(OneShotClipTrait)!;
            expect(play.name).toBe(ThrowerClip.Notice);
            await activeRoom.playUntil(
                () =>
                    readDrawnSeconds(shot.page, shot.drawn) >=
                    play.atSeconds + 0.15,
            );
            drainEvents(world);
            await act(() => renderer.advanceFrames(1, 1 / 60));
            const [row, , frame] = readRecord(
                shot.scene,
                shot.kind,
                shadeRecords.clip,
            );
            const notice = bake.clips[ThrowerClip.Notice];
            expect(row).toBe(notice.firstRow);
            expect(
                (frame * notice.seconds) / (notice.frames - 1),
            ).toBeGreaterThan(0.14);
            const shown = readFrame(stood);
            expect(shown.head).toBe(CreatureZone.Core);
            expect(shown.headGap).toBeLessThanOrEqual(0.08);
        } finally {
            await stood.renderer.unmount();
        }
    }, 120_000);

    it("stands at its draw scale, drawn once at it, its capsule the design's", async () => {
        const stood = await standThrower();
        try {
            const { drawn } = stood.shot;
            expect(drawn.get(TransformTrait)!.scale.x).toBeCloseTo(
                throwerScale,
                6,
            );
            //  Its capsule in world metres: the engine's movement reads no
            //  scale.
            expect(drawn.get(CharacterCapsuleTrait)!.height).toBeCloseTo(
                1.75 * throwerScale,
                6,
            );
            //  Drawn once at it: the herd's shader scales the bake by its
            //  file's draw scale and reads no entity's scale, and the zones
            //  that follow its bones take the entity's alone.
            expect(bake.drawScale).toBeCloseTo(throwerScale, 6);
        } finally {
            await stood.renderer.unmount();
        }
    }, 60_000);

    it("scores a frontal shot at its drawn chest on its body, never its head, through its stalk's whole cycle", async () => {
        const stood = await standThrower(crossing);
        try {
            const each = walking(stood.creature, ashenSpeeds.thrower);
            await sample(stood, 0.5, each);
            const { frames } = await sample(stood, 2, each);
            const heads = frames.filter(
                ({ chest }) => chest === CreatureZone.Core,
            );
            expect(
                frames.filter(({ clip }) =>
                    clip.startsWith(`${ThrowerClip.Stalk}@`),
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

    it("scores a frontal shot at its drawn head on its head while it limps, failing", async () => {
        const stood = await standThrower(crossing);
        try {
            //  A sixth of its health: its wound's tier is failing, and its
            //  stride limps.
            await room!.runAuthoritativeSystem((step) =>
                setTrait(step, stood.creature, HealthTrait, {
                    current: 1000,
                    maximum: 6000,
                }),
            );
            const each = walking(stood.creature, ashenSpeeds.thrower);
            await sample(stood, 0.6, each);
            const { frames } = await sample(stood, 2, each);
            const missed = frames.filter(
                ({ head }) => head !== CreatureZone.Core,
            );
            expect(
                missed.length,
                `${missed.length} of ${frames.length}\n${describeFrames(frames)}`,
            ).toBe(0);
            expect(
                Math.max(...frames.map(({ headGap }) => headGap)),
                describeFrames(frames),
            ).toBeLessThanOrEqual(0.08);
        } finally {
            await stood.renderer.unmount();
        }
    }, 120_000);

    it.each(states)(
        "scores a frontal shot at its drawn head on its head, and draws it within 8 cm of the judged head, at $name",
        async ({ name, seconds, start, each, stance, clips }) => {
            const stood = await standThrower(stance);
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
                if (process.env.DUMP_FRAMES) console.log(detail);
                //  Each listed clip on its own, so one never stands in for
                //  another. A notice is the main clip for at least a
                //  sixth of a second, with the head scored on every sample.
                const leastDrawn =
                    name === "notice"
                        ? Math.ceil(readTickRate(room!.world) / 6)
                        : 5;
                for (const clip of clips)
                    expect(
                        drawn.filter((frame) =>
                            frame.clip.startsWith(`${clip}@`),
                        ).length,
                        `${clip}\n${detail}`,
                    ).toBeGreaterThanOrEqual(leastDrawn);
                expect(
                    missed.map(({ head }) => head),
                    `${missed.length} of ${frames.length}\n${detail}`,
                ).toEqual([]);
                expect(probed).toBeGreaterThan(0);
                //  The judged head against the drawn one, every frame.
                expect(
                    Math.max(...frames.map(({ headGap }) => headGap)),
                    `${detail}\nworst zone gap ${(gap * 100).toFixed(1)} cm`,
                ).toBeLessThanOrEqual(0.08);
            } finally {
                await stood.renderer.unmount();
            }
        },
        120_000,
    );

    it("mounts no model view for a thrower wearing its model", async () => {
        const stood = await standThrower();
        try {
            const skinned: string[] = [];
            stood.shot.scene.traverse((object) => {
                if ((object as { isSkinnedMesh?: boolean }).isSkinnedMesh)
                    skinned.push(object.name);
            });
            expect(skinned).toEqual([]);
            //  The herd draws it.
            expect(
                readRecord(stood.shot.scene, kind, shadeRecords.state),
            ).toBeDefined();
        } finally {
            await stood.renderer.unmount();
        }
    }, 60_000);
});
