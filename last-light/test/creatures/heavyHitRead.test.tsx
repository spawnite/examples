// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    Replicas,
    WorldProvider,
} from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import {
    addTrait,
    DamagedEvent,
    dealDamage,
    HealthTrait,
    HitZonesTrait,
    readControlled,
    readEvents,
    readGameSeconds,
    readGameSecondsAfter,
    readLocalCharacter,
    sendCommand,
    setTrait,
    spawn,
    TargetableTrait,
    TransformTrait,
} from "@spawnite/engine/core";
import { startCast } from "@spawnite/engine/abilities";
import { inventory } from "@spawnite/engine/inventory";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { Group, Vector3 } from "three";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { ShadeHerd } from "../../src/creatures/ShadeHerd";
//  The night's creature view, which anchors a creature that has no prefab
//  view of its own.
import "../../src/night/NightViews";
import { ashenHeavyFile } from "../../src/creatures/kinds";
import type { SkinnedPoint } from "../../src/creatures/shadeBake";
import { flinchShades, ShadeFlinchTrait } from "../../src/creatures/flinch";
import { isKindBlowShown } from "../../src/weapons/rules";
import { heavyClaw } from "../../src/night/claw";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../src/night/shades";
import { CreatureZone, readKindPose } from "../../src/weapons/cores";
import { ashenSpeeds, flare } from "../../src/night/table";
import { WeaponId } from "../../src/weapons/arms";
import { game } from "../../src/game";
import { describeClips, readDrawnPoint, walking } from "./drawnShots";
import { loadHead, type LoadedHead } from "./headCoverage";

//  The heavy is struck where Ada's page draws it. A revolver shot her page
//  aims at the middle of the heavy's drawn head, sent to a real room as her
//  trigger sends it, takes the head's twice damage in every state the herd
//  draws it in; and where the herd draws it standing, a shot just over its
//  drawn crown takes no head damage. The room judges the heavy on a table
//  of head capsules, one a pose (`src/weapons/cores.ts`), so each case
//  proves the room holds the pose the herd draws.

vi.mock("../../src/creatures/kinds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/creatures/kinds")>()),
    herdWarmSeconds: 0.1,
}));

const models = new Map<string, { scene: Group }>();
vi.mock("@react-three/fiber", async (importOriginal) =>
    (await import("@spawnite/testing/fiber")).fakeLoader(
        importOriginal,
        (_loader, url) => {
            const name = String(url).split("/").pop() ?? "";
            const model = models.get(name) ?? { scene: new Group() };
            models.set(name, model);
            return model;
        },
    ),
);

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
    };
});
vi.mock("../../src/weapons/sounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/weapons/sounds")>()),
    playGunSound: () => undefined,
}));

const kind = ShadeKind.Breaker;
let head: LoadedHead;
/** The middle of the drawn head: its vertices' middle in the bind, carried
 *  on the `Head` bone. */
let headMiddle: SkinnedPoint;

beforeAll(async () => {
    head = await loadHead(ashenHeavyFile);
    models.set(ashenHeavyFile.file.split("/").pop() ?? "", head.model);
    const middle = new Vector3();
    for (const { bind } of head.vertices) middle.add(bind);
    headMiddle = {
        bones: [head.headBone, 0, 0, 0],
        weights: [1, 0, 0, 0],
        bind: middle.divideScalar(head.vertices.length),
    };
}, 120_000);

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A heavy's health as the night's second band spawns it. */
const heavyHealth = 360;
/** The revolver's damage, twice on the head. */
const revolverDamage = 10;
/** Metres over the drawn crown a shot passes in the crown's case. */
const overCrown = 0.12;

/** A room with Ada's page, her revolver drawn, and a heavy `metres` before
 *  her facing her, its herd drawing it on her page. */
async function standHeavy(metres: number) {
    room = await startTestRoom({ game });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [adas] = readControlled(opened.world, ada.player);
    if (!adas) throw new Error("Ada's page has no woodsman.");
    await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
        maxSeconds: 5,
    });
    const own = readLocalCharacter(ada.world)!;
    const answer = sendCommand(
        ada.world,
        inventory.commands.select,
        { hotbarSlot: 0 },
        { entity: own },
    );
    expect((await opened.playUntil(answer)).status).toBe("accepted");
    const feet = adas.get(TransformTrait)!.position;
    const creature = await opened.runAuthoritativeSystem((step) =>
        spawn(step, {
            position: [feet.x, feet.y, feet.z - metres],
            rotation: [0, Math.PI, 0],
            scale: readShadeScale(kind),
            traits: [
                ...createShadeTraits(kind, adas),
                ShadeNoticeTrait,
                HealthTrait({ current: heavyHealth, maximum: heavyHealth }),
                TargetableTrait,
            ],
        }),
    );
    await opened.play(1);
    await readyRendererForTest();
    const renderer = await create(
        <WorldProvider world={ada.world}>
            <Replicas />
            <ShadeHerd kind={kind} />
        </WorldProvider>,
    );
    await act(() => renderer.advanceFrames(3, 1 / 60));
    drainEvents(ada.world);
    const drawn = ada.findPageEntity(creature);
    if (!drawn) throw new Error("Ada's page holds no heavy.");
    const shot = {
        kind,
        bake: head.bake,
        scene: renderer.scene.instance as unknown as Group,
        drawn,
        page: ada.world,
        shooter: own,
    };
    return { opened, ada, adas, own, creature, drawn, renderer, shot };
}

type Stood = Awaited<ReturnType<typeof standHeavy>>;

/** Plays `seconds` of the room at its 20 steps, each drained to the page
 *  as its frame loop drains them, and the page's frames between. */
async function play({ opened, ada, renderer }: Stood, seconds: number) {
    for (let tick = 0; tick < Math.max(1, Math.round(seconds * 20)); tick++) {
        await opened.play(1 / 20);
        drainEvents(ada.world);
        await act(() => renderer.advanceFrames(3, 1 / 60));
    }
}

/** The world height of the drawn head's top: its highest vertex. */
function readDrawnCrown(stood: Stood) {
    let top = -Infinity;
    for (const { bind, bones, weights } of head.vertices) {
        const point: SkinnedPoint = {
            bind,
            bones: bones as SkinnedPoint["bones"],
            weights: weights as SkinnedPoint["weights"],
        };
        top = Math.max(top, readDrawnPoint(stood.shot, point).point.y);
    }
    return top;
}

/** Sends Ada's revolver shot at the middle of the heavy's drawn head, or
 *  `overCrown` over its drawn crown, then plays 0.6 s: the zone the room's
 *  hit named and the health it took, and what the page drew and the room
 *  held as she fired. */
async function fire(stood: Stood, aim: "head" | "crown") {
    const { ada, own, creature, drawn, opened, shot } = stood;
    const aimed = readDrawnPoint(shot, headMiddle).point;
    const middleY = aimed.y;
    if (aim === "crown") aimed.y = readDrawnCrown(stood) + overCrown;
    const feet = own.get(TransformTrait)!.position;
    const origin = new Vector3(feet.x, feet.y + 1.5, feet.z);
    const direction = aimed.clone().sub(origin).normalize();
    const drawnFeetY = drawn.get(TransformTrait)!.position.y;
    const core = creature
        .get(HitZonesTrait)
        ?.find(({ name }) => name === CreatureZone.Core);
    const held = {
        clip: describeClips(shot),
        headY: (middleY - drawnFeetY).toFixed(2),
        aimY: (aimed.y - drawnFeetY).toFixed(2),
        roomPose: String(readKindPose(kind, creature.get(HitZonesTrait) ?? [])),
        health: creature.get(HealthTrait)?.current,
        coreY: core
            ? `${((core.at.y + (core.to ?? core.at).y) / 2 - creature.get(TransformTrait)!.position.y).toFixed(2)}+${core.radius.toFixed(2)}`
            : "none",
    };
    ada.sendShot({
        weapon: WeaponId.Revolver,
        origin: [origin.x, origin.y, origin.z],
        direction: [direction.x, direction.y, direction.z],
    });
    const hits = new Set<{ zone: string | null; healthTaken: number }>();
    for (let tick = 0; tick < 12; tick++)
        await opened.runAuthoritativeSystem((step) => {
            for (const { entity, record } of readEvents(step, DamagedEvent))
                if (entity === creature && record.source === stood.adas)
                    hits.add(record);
        });
    const [hit] = [...hits];
    return {
        ...held,
        zone: hit?.zone ?? "none",
        healthTaken: hit?.healthTaken ?? 0,
    };
}

const states: readonly {
    name: string;
    metres: number;
    /** Puts the heavy in the state; the shot follows `seconds` later. */
    start?: (stood: Stood) => Promise<void>;
    seconds: number;
    /** Whether the herd draws it standing, its head hunched, when shot. */
    isStanding?: boolean;
}[] = [
    { name: "standing at rest", metres: 9, seconds: 0.5, isStanding: true },
    {
        //  The notice the night or the Deep gives a heavy as it turns to
        //  hunt, which the room holds 0.4 s.
        name: "just after its notice",
        metres: 9,
        seconds: 0.25,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
        },
    },
    {
        //  A ward night's flare flinches a heavy with no hit for 3 s, as
        //  `flareWard` in `src/night/siege.ts` writes it; the herd plays
        //  no clip for it.
        name: "flinching with no hit, a lantern's flare",
        metres: 9,
        seconds: 0.5,
        isStanding: true,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem((step) => {
                const until = readGameSecondsAfter(step, flare.flinchSeconds);
                if (!creature.has(ShadeFlinchTrait))
                    addTrait(step, creature, ShadeFlinchTrait);
                setTrait(step, creature, ShadeFlinchTrait, {
                    untilAtSeconds: until,
                    restAtSeconds: until,
                });
            });
        },
    },
    {
        //  A revolver's body hit from its left, too light to flinch it on
        //  the room, answered by the night's flinch rule, which this room's
        //  scene, with no nights, does not run: every page plays the hit's
        //  clip all the same.
        name: "just after a body hit",
        metres: 9,
        seconds: 0.35,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem((step) => {
                const at = creature.get(TransformTrait)!.position;
                dealDamage(step, creature, {
                    amount: revolverDamage,
                    source: spawn(step, {
                        position: [at.x - 4, at.y, at.z],
                        traits: [],
                    }),
                });
            });
            //  The night's rule reads the hit's event a step on.
            await opened.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
        },
    },
    {
        //  Into the 0.2 s the herd fades its notice in over, which the
        //  room keys at once.
        name: "0.1 s into its notice",
        metres: 9,
        seconds: 0.1,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
        },
    },
    {
        //  As the room lets its 0.4 s notice go, while the herd fades it
        //  out.
        name: "as its notice ends",
        metres: 9,
        seconds: 0.45,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem((step) =>
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                }),
            );
        },
    },
    {
        //  A hit too light to break its notice: every page plays the hit's
        //  clip over the notice, and the room judges the clip's head.
        name: "struck lightly during its notice",
        metres: 9,
        seconds: 0.25,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem((step) => {
                setTrait(step, creature, ShadeNoticeTrait, {
                    atSeconds: readGameSeconds(step),
                });
                const at = creature.get(TransformTrait)!.position;
                dealDamage(step, creature, {
                    amount: revolverDamage,
                    source: spawn(step, {
                        position: [at.x - 4, at.y, at.z],
                        traits: [],
                    }),
                });
            });
            await opened.runAuthoritativeSystem((step) =>
                flinchShades(step, isKindBlowShown),
            );
        },
    },
    {
        name: "walking toward the shooter",
        metres: 12,
        seconds: 1,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem(walking(creature, 1.2));
        },
    },
    {
        name: "advancing at the night's speed",
        metres: 12,
        seconds: 1,
        start: async ({ opened, creature }) => {
            await opened.runAuthoritativeSystem(
                walking(creature, ashenSpeeds.heavy),
            );
        },
    },
    {
        name: "in its blow's wind-up",
        metres: 1.8,
        seconds: 0.25,
        start: async ({ opened, creature, adas }) => {
            const refusal = await opened.runAuthoritativeSystem((step) =>
                startCast(step, creature, heavyClaw, { target: adas }),
            );
            expect(refusal).toBeUndefined();
        },
    },
];

it.each(states)(
    "takes a revolver's head damage from a shot at its drawn head, $name",
    async ({ metres, start, seconds }) => {
        const stood = await standHeavy(metres);
        try {
            await start?.(stood);
            await play(stood, seconds);
            const shot = await fire(stood, "head");
            expect(shot, JSON.stringify(shot)).toMatchObject({
                zone: CreatureZone.Core,
                healthTaken: 2 * revolverDamage,
            });
        } finally {
            await stood.renderer.unmount();
        }
    },
    180_000,
);

it.each(states.filter(({ isStanding }) => isStanding))(
    "takes no head damage from a shot just over its drawn crown, $name",
    async ({ metres, start, seconds }) => {
        const stood = await standHeavy(metres);
        try {
            await start?.(stood);
            await play(stood, seconds);
            const shot = await fire(stood, "crown");
            expect(shot.zone, JSON.stringify(shot)).not.toBe(CreatureZone.Core);
        } finally {
            await stood.renderer.unmount();
        }
    },
    180_000,
);
