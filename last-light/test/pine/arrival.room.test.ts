// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import {
    addOrSetTrait,
    castShape,
    createQuery,
    holdInput,
    measureCameraReach,
    measureLength,
    NavMeshInvokerTrait,
    QueryCharacters,
    readControlled,
    readGameSeconds,
    setTrait,
    sphere,
    teleport,
    TransformTrait,
    type Entity,
    type HitContext,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { gameHitRule } from "../../src/rules/hitRule";
import {
    designMapValley,
    spawnRingRadius,
    valleySpawn,
} from "../../src/lantern/valley";
import { ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { WardRefusal } from "../../src/night/wardRule";
import { findPinePost, readPostSpot } from "../../src/pine/bell";
import { readGroundHeight } from "../../src/night/ground";
import { callPine, findPineSiege } from "../../src/pine/event";
import {
    isInPineDark,
    pineDarkRadius,
    pineSpawnBand,
} from "../../src/pine/rules";
import { Valley } from "../../src/scenes/Valley";
import { forestEdgeCamera, playLens } from "../../src/scenes/forestEdgeCamera";

//  A player who joins while the Pine's event runs arrives where every
//  player arrives, outside its dark, where its creatures neither turn on
//  the player nor land a blow, and walks into the fight by choice.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** The feet of the character `name`'s page controls on `opened`. */
async function join(opened: TestRoom, name: string) {
    const page = await opened.joinPage({ name });
    const [character] = readControlled(opened.world, page.player);
    if (!character) throw new Error(`${name}'s page has no character.`);
    return { page, character };
}

/** `character`'s feet on the room. */
function readFeet(character: Entity) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("No feet.");
    return feet.clone();
}

/** Metres from `character`'s feet to the Pine. */
function readFromPine(character: Entity) {
    const feet = readFeet(character);
    return measureLength(
        feet.x - designMapValley.pine.x,
        feet.z - designMapValley.pine.z,
    );
}

/** A blow of `creature`'s on `character`, as the hit rule reads it. */
function blowOn(
    opened: TestRoom,
    creature: Entity,
    joined: Awaited<ReturnType<typeof join>>,
) {
    return {
        world: opened.world,
        target: joined.character,
        targetPlayer: joined.page.player,
        instigator: {
            entity: creature,
            player: null,
            team: null,
            match: null,
            matchNumber: 0,
        },
        isSelf: false,
        damage: null,
    } as HitContext;
}

it("keeps every place round the valley's spawn, out to the game's spawn radius, outside the Pine's dark", () => {
    const plugin = game.plugins.find(({ name }) => name === "characters");
    const options = plugin?.options as { spawnRadius?: number } | undefined;
    expect(options?.spawnRadius).toBe(spawnRingRadius);
    const [x, , z] = valleySpawn.position;
    const fromPine = measureLength(
        x - designMapValley.pine.x,
        z - designMapValley.pine.z,
    );
    //  The engine stands a crowd at the nearest free place within the
    //  radius, so the ring's nearest edge is the radius nearer the Pine.
    expect(fromPine - spawnRingRadius).toBeGreaterThan(pineDarkRadius);
});

/** Metres the sphere of `radius` sweeps level on `world` from `from`
 *  along `way` before it meets something solid. A hit is the ground's
 *  slope, and is passed, only where its normal stands up and it touches
 *  within 0.15 m of the ground's surface: a log lying low meets the
 *  sphere with an upward normal too, but above the ground. */
function sweepLevel(
    world: TestRoom["world"],
    from: { x: number; y: number; z: number },
    way: { x: number; z: number },
    radius: number,
    far: number,
) {
    const hit = castShape(world, {
        shape: sphere({ radius }),
        from,
        direction: { x: way.x, y: 0, z: way.z },
        maxDistance: far,
        characters: QueryCharacters.Exclude,
    });
    if (!hit) return far;
    const { x, y, z } = hit.point;
    const isSlope =
        Math.abs(hit.normal.y) >= 0.7 &&
        y - readGroundHeight(world, x, z) < 0.15;
    return isSlope ? far : hit.distance;
}

it("keeps the valley's spawn clear for its first frame: the camera's whole arm, 3 m round the feet and 10 m ahead", async () => {
    room = await startTestRoom({ game, scene: Valley });
    const { world } = room;
    await room.play(1);
    const [x, , z] = valleySpawn.position;
    const y = readGroundHeight(world, x, z);
    const forward = {
        x: -Math.sin(valleySpawn.facing),
        z: -Math.cos(valleySpawn.facing),
    };
    const right = { x: -forward.z, z: forward.x };
    //  The camera's aim: the eye at 0.78 of a 1.8 m character, risen by
    //  the lens, over the right shoulder; the arm runs back from it and up
    //  by the pitch, as the engine's settle sweeps it.
    const { shoulderOffset, pivotRise, pitch } = forestEdgeCamera;
    const tilt = (pitch * Math.PI) / 180;
    const { distance } = playLens;
    const reach = measureCameraReach(world, {
        from: {
            x: x + right.x * shoulderOffset,
            y: y + 0.78 * 1.8 + pivotRise,
            z: z + right.z * shoulderOffset,
        },
        direction: {
            x: -forward.x * Math.cos(tilt),
            y: Math.sin(tilt),
            z: -forward.z * Math.cos(tilt),
        },
        maxDistance: distance,
    });
    //  Null where nothing meets the arm.
    expect(reach ?? distance).toBeGreaterThanOrEqual(distance - 0.01);
    //  64 lines, 5.6 degrees apart, see a narrow trunk 0.05 m round at 3 m; the
    //  low sweep sees a log lying on the ground.
    for (let index = 0; index < 64; index++) {
        const turn = (index * Math.PI) / 32;
        const way = { x: Math.cos(turn), z: Math.sin(turn) };
        for (const [rise, radius] of [
            [0.25, 0.2],
            [0.45, 0.25],
            [1.2, 0.25],
        ] as const)
            expect(
                sweepLevel(world, { x, y: y + rise, z }, way, radius, 3),
                `${(index * 360) / 64} degrees, ${rise} m up`,
            ).toBe(3);
    }
    expect(sweepLevel(world, { x, y: y + 1, z }, forward, 0.4, 10)).toBe(10);
    expect(sweepLevel(world, { x, y: y + 0.45, z }, forward, 0.25, 10)).toBe(
        10,
    );
}, 180_000);

it("stands a join during the Pine's gather and its wave where an ordinary join stands, outside its dark, and lets the player walk in", async () => {
    room = await startTestRoom({ game, scene: Valley });
    const opened = room;
    const ada = await join(opened, "Ada");
    await opened.play(1);
    const ordinary = readFeet(ada.character);
    expect(readFromPine(ada.character)).toBeGreaterThan(pineDarkRadius);
    expect(isInPineDark(ordinary.x, ordinary.z)).toBe(false);

    //  Ada at the post, with floor built through the spawn band, so the
    //  wave's creatures come out.
    await opened.runAuthoritativeSystem((step) => {
        const spot = readPostSpot(step.world);
        teleport(step, ada.character, {
            position: {
                x: spot.x,
                y: readGroundHeight(step.world, spot.x, spot.z + 1),
                z: spot.z + 1,
            },
        });
        addOrSetTrait(step, ada.character, NavMeshInvokerTrait, {
            generationRadius: pineSpawnBand.to + 10,
            removalRadius: pineSpawnBand.to + 20,
        });
        const post = findPinePost(step.world);
        if (!post) throw new Error("The room stood no Pine post.");
        callPine(step, post, ada.page.player);
    });
    const siege = findPineSiege(opened.world);
    expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Ready);

    //  Joined in the gather: the ordinary stand, on the first ring round
    //  the spawn point beside Ada.
    const bea = await join(opened, "Bea");
    await opened.play(1);
    const gather = readFeet(bea.character);
    expect(
        measureLength(gather.x - ordinary.x, gather.z - ordinary.z),
    ).toBeLessThan(2);
    expect(isInPineDark(gather.x, gather.z)).toBe(false);

    //  The first wave now, and its creatures out.
    await opened.runAuthoritativeSystem((step) => {
        const record = siege?.get(SiegeTrait);
        if (!siege || !record) throw new Error("No Pine's siege.");
        setTrait(step, siege, SiegeTrait, {
            ...record,
            stageEndAtSeconds: readGameSeconds(step),
        });
    });
    await opened.playUntil(
        () =>
            opened.world
                .query(creatures)
                .some((each) => each.get(SiegeShadeTrait)?.siege === siege),
        { maxSeconds: 200 },
    );
    expect(siege?.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
    const [creature] = opened.world
        .query(creatures)
        .filter((each) => each.get(SiegeShadeTrait)?.siege === siege);

    //  Joined with creatures out: the ordinary stand, where no blow lands.
    const cy = await join(opened, "Cy");
    await opened.play(1);
    const wave = readFeet(cy.character);
    expect(
        measureLength(wave.x - ordinary.x, wave.z - ordinary.z),
    ).toBeLessThan(2);
    expect(isInPineDark(wave.x, wave.z)).toBe(false);
    expect(gameHitRule.findRefusal?.(blowOn(opened, creature, cy))).toBe(
        WardRefusal.OffNight,
    );

    //  Cy walks north to the Pine, into its dark, where a blow lands:
    //  forward on the stick is toward -z at heading zero.
    expect(wave.z).toBeGreaterThan(designMapValley.pine.z);
    holdInput(cy.page, characters.inputs.heading, 0);
    holdInput(cy.page, characters.inputs.move, { x: 0, y: 1 });
    await opened.playUntil(
        () => readFromPine(cy.character) < pineDarkRadius - 1,
        { maxSeconds: 30 },
    );
    holdInput(cy.page, characters.inputs.move, { x: 0, y: 0 });
    expect(readFromPine(cy.character)).toBeLessThan(pineDarkRadius);
    expect(gameHitRule.findRefusal?.(blowOn(opened, creature, cy))).toBeNull();
}, 180_000);
