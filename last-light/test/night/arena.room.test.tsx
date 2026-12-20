// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    box,
    holdInput,
    readControlled,
    readPlayerId,
    readTeleportCount,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type Entity as EntityRef,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { readWritableWorld } from "@spawnite/engine/testing";
import { Entity, Landscape } from "@spawnite/engine";
import type { AuthoritativeStep } from "@spawnite/engine/core";
import { game } from "../../src/game";
import {
    createNightClockProps,
    cycleSeconds,
    nightSeconds,
} from "../../src/night/clock";
import { readLanternLights } from "../../src/night/lanterns";
import { nightPrefab } from "../../src/night/night.plugin";
import { readLightRadius } from "../../src/lantern/lantern";
import { readGroundHeight } from "../../src/night/ground";
import { callSiege, SiegeStage, SiegeTrait } from "../../src/night/siege";
import { arenaPastRim } from "../../src/night/table";
import { spawnTestLantern } from "../group/fixtures";
import { arrival } from "../../src/night/arrival";
import { arenaRiseClear } from "../../src/night/table";

//  The cases below are hand-placed round a level-1 wall 32 m out: a 12 m
//  light and the 20 m past it, on a lane scene sized for it. They test the
//  arena's landing, which no light's size changes, so the level-1 light
//  stays 12 m here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  A defender who walks into the home night's wall, on a room and the
//  page that predicts the defender's own character: the move stops at the
//  wall on both, so the defender neither passes it nor is pulled back.

/** The engine's meadow a second into the night, with the night's own
 *  entity, as the game's scene stands it. */
function NightLane() {
    return (
        <Landscape
            map="meadow"
            {...createNightClockProps(cycleSeconds - nightSeconds + 1)}
        >
            <Entity prefab={nightPrefab} />
        </Landscape>
    );
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Metres from the post at `post` that `character` stands. */
function readAway(character: EntityRef, post: { x: number; z: number }) {
    const at = character.get(TransformTrait)?.position;
    if (!at) throw new Error("No character stands.");
    return Math.hypot(at.x - post.x, at.z - post.z);
}

it("stops a defender walking into the wall at the wall, on the room and the page alike, with no pull back", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const post = await opened.runAuthoritativeSystem((step) => {
        const at = keeper.get(TransformTrait)?.position;
        if (!at) throw new Error("Ada has no feet.");
        const feet = { x: at.x, y: at.y, z: at.z };
        spawnTestLantern(readWritableWorld(opened.world), {
            position: [feet.x, feet.y, feet.z],
            planter: readPlayerId(ada.player),
        });
        const lantern = readLanternLights(step.world).find(
            ({ x, z }) =>
                Math.abs(x - feet.x) < 0.1 && Math.abs(z - feet.z) < 0.1,
        );
        if (!lantern) throw new Error("No lantern at Ada's feet.");
        callSiege(step, lantern, {
            night: 1,
            level: 2,
            stake: {},
            staker: ada.player,
            isOpen: true,
            firstDusk: true,
        });
        const wall = lantern.radius + arenaPastRim;
        //  Two metres inside the wall, on the post's +x side.
        teleport(step, keeper, {
            position: new Vector3(feet.x + wall - 2, feet.y, feet.z),
        });
        return { x: feet.x, z: feet.z, wall };
    });
    //  Past the wall's rise, so the line held is the wall's own.
    await opened.play(arrival.wall.to + 0.5);
    const pageKeeper = ada.findPageEntity(keeper);
    if (!pageKeeper) throw new Error("Ada's page holds no character.");
    const before = { ...ada.corrections };
    const teleportsBefore = readTeleportCount(keeper);
    //  Ada runs straight out along +x, then along the wall and out again.
    holdInput(ada, characters.inputs.heading, -Math.PI / 2);
    holdInput(ada, characters.inputs.move, { x: 0, y: 1 });
    let roomMost = 0;
    let pageMost = 0;
    for (let frame = 0; frame < 40; frame++) {
        await opened.play(0.05);
        roomMost = Math.max(roomMost, readAway(keeper, post));
        pageMost = Math.max(pageMost, readAway(pageKeeper, post));
    }
    holdInput(ada, characters.inputs.move, { x: 0.7, y: 0.7 });
    for (let frame = 0; frame < 40; frame++) {
        await opened.play(0.05);
        roomMost = Math.max(roomMost, readAway(keeper, post));
        pageMost = Math.max(pageMost, readAway(pageKeeper, post));
    }
    //  Pressed at the wall: never past it on either, and up against it.
    expect(roomMost).toBeLessThanOrEqual(post.wall);
    expect(pageMost).toBeLessThanOrEqual(post.wall);
    expect(readAway(keeper, post)).toBeGreaterThan(post.wall - 0.2);
    //  Held by its own move, never placed back: a placement each step is a
    //  cut every page draws with no glide.
    expect(readTeleportCount(keeper)).toBe(teleportsBefore);
    //  The page predicted the stop as the room made it: no cut, and none
    //  of the eases a pull back each step would draw.
    expect(ada.corrections.cuts - before.cuts).toBe(0);
    expect(ada.corrections.eases - before.eases).toBeLessThanOrEqual(2);
}, 120_000);

/** Plants a lantern of Ada's `dx` metres along +x from `feet`, rings its
 *  night with Ada its one defender, and opens its first wave, from which
 *  it keeps out those it does not admit. The arena's middle and wall. */
function openHome(
    step: AuthoritativeStep,
    room: TestRoom,
    ada: { player: PlayerEntity },
    feet: { x: number; z: number },
    dx: number,
) {
    const home = ringHome(step, room, ada, feet, dx);
    const record = home.siege.get(SiegeTrait);
    if (!record) throw new Error("No night rung.");
    setTrait(step, home.siege, SiegeTrait, {
        ...record,
        stage: SiegeStage.Wave,
        wave: 1,
    });
    return { x: home.x, z: home.z, wall: home.wall };
}

/** Plants a lantern of Ada's `dx` metres along +x from `feet` and rings
 *  its night with Ada its one defender, its wall to rise from the bell.
 *  The night, and the arena's middle and wall. */
function ringHome(
    step: AuthoritativeStep,
    room: TestRoom,
    ada: { player: PlayerEntity },
    feet: { x: number; z: number },
    dx: number,
) {
    const x = feet.x + dx;
    const z = feet.z;
    const y = readGroundHeight(step.world, x, z);
    spawnTestLantern(readWritableWorld(room.world), {
        position: [x, y, z],
        planter: readPlayerId(ada.player),
    });
    const lantern = readLanternLights(step.world).find(
        (light) => Math.abs(light.x - x) < 0.1 && Math.abs(light.z - z) < 0.1,
    );
    if (!lantern) throw new Error("No lantern planted.");
    const siege = callSiege(step, lantern, {
        night: 1,
        level: 2,
        stake: {},
        staker: ada.player,
        firstDusk: true,
    });
    if (!siege) throw new Error("No night rung.");
    return { siege, x, z, wall: lantern.radius + arenaPastRim };
}

/** Ada's feet at the join. */
function readFeet(character: EntityRef) {
    const at = character.get(TransformTrait)?.position;
    if (!at) throw new Error("No feet.");
    return { x: at.x, y: at.y, z: at.z };
}

/** Stands `character` at `x`, `z` on the ground, and plays until its
 *  page has it there, so its page's own prediction never drags it back. */
async function standAt(
    opened: TestRoom,
    character: EntityRef,
    x: number,
    z: number,
) {
    await opened.runAuthoritativeSystem((step) => {
        teleport(step, character, {
            position: new Vector3(x, readGroundHeight(step.world, x, z), z),
        });
    });
    await opened.play(0.5);
    const at = readFeet(character);
    expect(Math.hypot(at.x - x, at.z - z)).toBeLessThan(0.1);
}

it("stands a stranger between two overlapping kept nights out of both at once, at the nearest point outside every wall", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bo = await opened.joinPage({ name: "Bo" });
    const [keeper] = readControlled(opened.world, ada.player);
    const [stranger] = readControlled(opened.world, bo.player);
    if (!keeper || !stranger) throw new Error("No characters.");
    const feet = readFeet(keeper);
    //  Bo halfway between the two posts to come, 50 m apart, on the
    //  meadow, which ends about 50 m from its middle.
    await standAt(opened, stranger, feet.x + 5, feet.z);
    const placed = readTeleportCount(stranger);
    //  25 m from each post, inside both walls as they close on him.
    for (const dx of [-20, 30])
        expect(readAway(stranger, { x: feet.x + dx, z: feet.z })).toBeCloseTo(
            25,
            1,
        );
    const homes = await opened.runAuthoritativeSystem((step) => [
        openHome(step, opened, ada, feet, -20),
        openHome(step, opened, ada, feet, 30),
    ]);
    expect(homes[0].wall).toBeGreaterThan(25);
    await opened.play(1.5);
    for (const home of homes)
        expect(readAway(stranger, home)).toBeGreaterThanOrEqual(home.wall);
    //  Placed once, and never again between the two.
    expect(readTeleportCount(stranger)).toBe(placed + 1);
    //  Where the two walls cross, the nearest way out of both.
    const crossing = Math.sqrt(homes[0].wall ** 2 - 25 ** 2);
    const at = readFeet(stranger);
    expect(at.x - feet.x).toBeCloseTo(5, 0);
    expect(Math.abs(at.z - feet.z)).toBeCloseTo(crossing, 0);
}, 120_000);

it("lands a defender a blow carried past the wall on clear floor inside it, clear of a rock on the wall, at the ground's height", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const feet = readFeet(keeper);
    //  The post 40 m off, so its wall lies near Ada; a rock 3 m across
    //  stands on the wall, on her line to the post, and she stands 2 m
    //  past the wall beyond it.
    const post = { x: feet.x - 40, z: feet.z };
    const wall = fixtureWall;
    const rock = await opened.runAuthoritativeSystem((step) => {
        const rock = { x: post.x + wall - 0.5, z: post.z };
        spawn(step, {
            position: [
                rock.x,
                readGroundHeight(step.world, rock.x, rock.z) + 1,
                rock.z,
            ],
            collider: { shape: box({ size: [3, 2, 3] }) },
        });
        return rock;
    });
    await standAt(opened, keeper, post.x + wall + 2, post.z);
    const placed = readTeleportCount(keeper);
    const home = await opened.runAuthoritativeSystem((step) =>
        openHome(step, opened, ada, feet, post.x - feet.x),
    );
    expect(home.wall).toBeCloseTo(wall, 3);
    await opened.play(1);
    expect(readTeleportCount(keeper)).toBe(placed + 1);
    const at = readFeet(keeper);
    expect(readAway(keeper, home)).toBeLessThanOrEqual(home.wall);
    //  Clear of the rock, past its near face or off its side, within a
    //  few metres of the wall.
    expect(
        at.x < rock.x - 1.5 - 0.35 || Math.abs(at.z - rock.z) > 1.5 + 0.35,
    ).toBe(true);
    expect(readAway(keeper, home)).toBeGreaterThan(home.wall - 5);
    expect(at.y).toBeCloseTo(
        await opened.runAuthoritativeSystem((step) =>
            readGroundHeight(step.world, at.x, at.z),
        ),
        1,
    );
}, 120_000);

it("turns a defender's landing along the wall where a rock fills the whole way straight in", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const feet = readFeet(keeper);
    //  A rock 10 m long and 3 m across from a metre past the wall to 9 m
    //  inside it, on Ada's line to the post.
    const post = { x: feet.x - 40, z: feet.z };
    const wall = fixtureWall;
    const rock = await opened.runAuthoritativeSystem((step) => {
        const rock = { x: post.x + wall - 4, z: post.z };
        spawn(step, {
            position: [
                rock.x,
                readGroundHeight(step.world, rock.x, rock.z) + 1,
                rock.z,
            ],
            collider: { shape: box({ size: [10, 2, 3] }) },
        });
        return rock;
    });
    await standAt(opened, keeper, post.x + wall + 2, post.z);
    const placed = readTeleportCount(keeper);
    const home = await opened.runAuthoritativeSystem((step) =>
        openHome(step, opened, ada, feet, post.x - feet.x),
    );
    await opened.play(1);
    expect(readTeleportCount(keeper)).toBe(placed + 1);
    const at = readFeet(keeper);
    expect(readAway(keeper, home)).toBeLessThanOrEqual(home.wall);
    //  Off the rock's side, clear of it, and still near the wall.
    expect(Math.abs(at.z - rock.z)).toBeGreaterThan(1.5 + 0.35);
    expect(readAway(keeper, home)).toBeGreaterThan(home.wall - 8);
}, 120_000);

it("leaves a defender where it stands while no landing inside the wall or by the post clears", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const feet = readFeet(keeper);
    const post = { x: feet.x - 40, z: feet.z };
    const wall = fixtureWall;
    //  Solids over the whole arena to half a metre past the wall: 4 m
    //  squares, each on its own ground, so they follow the meadow's rise
    //  and fall.
    await opened.runAuthoritativeSystem((step) => {
        const cell = 4;
        const reach = wall + 0.5;
        //  Each square's far edge from the reach in, so none reaches
        //  where Ada stands, 2 m past the wall.
        for (let right = reach; right > -reach; right -= cell)
            for (let top = reach; top > -reach; top -= cell) {
                const x = right - cell / 2;
                const z = top - cell / 2;
                //  Every square the arena's disc meets.
                if (Math.hypot(x, z) > reach + cell) continue;
                const cx = post.x + x;
                const cz = post.z + z;
                spawn(step, {
                    position: [cx, readGroundHeight(step.world, cx, cz), cz],
                    collider: { shape: box({ size: [cell, 6, cell] }) },
                });
            }
    });
    await standAt(opened, keeper, post.x + wall + 2, post.z);
    const placed = readTeleportCount(keeper);
    await opened.runAuthoritativeSystem((step) =>
        openHome(step, opened, ada, feet, post.x - feet.x),
    );
    await opened.play(1);
    expect(readTeleportCount(keeper)).toBe(placed);
    expect(readAway(keeper, post)).toBeGreaterThan(wall);
}, 120_000);

it("turns a stranger's landing along the wall where a rock fills the way straight out", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bo = await opened.joinPage({ name: "Bo" });
    const [keeper] = readControlled(opened.world, ada.player);
    const [stranger] = readControlled(opened.world, bo.player);
    if (!keeper || !stranger) throw new Error("No characters.");
    const feet = readFeet(keeper);
    const post = { x: feet.x - 20, z: feet.z };
    const wall = fixtureWall;
    //  A rock 12 m wide across the way out, from just inside the wall to
    //  10 m past.
    const rock = { x: post.x + wall + 4.8, z: post.z };
    await opened.runAuthoritativeSystem((step) => {
        spawn(step, {
            position: [
                rock.x,
                readGroundHeight(step.world, rock.x, rock.z) + 1,
                rock.z,
            ],
            collider: { shape: box({ size: [10, 2, 12] }) },
        });
    });
    await standAt(opened, stranger, post.x + wall - 3, post.z);
    const placed = readTeleportCount(stranger);
    await opened.runAuthoritativeSystem((step) =>
        openHome(step, opened, ada, feet, post.x - feet.x),
    );
    await opened.play(1);
    expect(readTeleportCount(stranger)).toBe(placed + 1);
    expect(readAway(stranger, post)).toBeGreaterThanOrEqual(wall);
    //  Off the rock's side, clear of it.
    expect(Math.abs(readFeet(stranger).z - rock.z)).toBeGreaterThan(6 + 0.35);
}, 120_000);

it("finds a stranger's way out past solids along the wall, however far round their end lies", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bo = await opened.joinPage({ name: "Bo" });
    const [keeper] = readControlled(opened.world, ada.player);
    const [stranger] = readControlled(opened.world, bo.player);
    if (!keeper || !stranger) throw new Error("No characters.");
    const feet = readFeet(keeper);
    const post = { x: feet.x - 10, z: feet.z };
    const wall = fixtureWall;
    //  Solids over the whole side of the wall the stranger faces, from
    //  three quarters of the way out to 8 m past the wall and 28 m each way
    //  along it, the stranger short of their edge: 4 m squares, each on its
    //  own ground, so they follow the meadow's rise and fall.
    await opened.runAuthoritativeSystem((step) => {
        const cell = 4;
        for (let x = post.x + 0.75 * wall; x < post.x + wall + 8; x += cell)
            for (let z = post.z - 28; z < post.z + 28; z += cell) {
                const cx = x + cell / 2;
                const cz = z + cell / 2;
                spawn(step, {
                    position: [cx, readGroundHeight(step.world, cx, cz), cz],
                    collider: { shape: box({ size: [cell, 6, cell] }) },
                });
            }
    });
    //  Where the stranger stands after the night opens, for a failure.
    const report = () => {
        const at = readFeet(stranger);
        return `${(at.x - post.x).toFixed(1)}, ${(at.z - post.z).toFixed(1)}`;
    };
    await standAt(opened, stranger, post.x + 0.65 * wall, post.z);
    const placed = readTeleportCount(stranger);
    await opened.runAuthoritativeSystem((step) =>
        openHome(step, opened, ada, feet, post.x - feet.x),
    );
    await opened.play(1);
    expect(readTeleportCount(stranger), report()).toBe(placed + 1);
    expect(readAway(stranger, post), report()).toBeGreaterThanOrEqual(wall);
    //  Round past the solids' end, clear of them.
    const at = readFeet(stranger);
    expect(
        at.x - post.x < 0.75 * wall - 0.35 ||
            Math.abs(at.z - post.z) > 28 + 0.35,
        report(),
    ).toBe(true);
}, 120_000);

it("leaves a stranger where it stands while no point round the wall clears", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bo = await opened.joinPage({ name: "Bo" });
    const [keeper] = readControlled(opened.world, ada.player);
    const [stranger] = readControlled(opened.world, bo.player);
    if (!keeper || !stranger) throw new Error("No characters.");
    const feet = readFeet(keeper);
    const post = { x: feet.x - 10, z: feet.z };
    const wall = fixtureWall;
    //  Solids the whole way round, from three quarters of the way out to
    //  10 m past the wall, the stranger short of their inner edge: 4 m
    //  squares, each on its own ground.
    await opened.runAuthoritativeSystem((step) => {
        const cell = 4;
        const reach = wall + 10;
        for (let x = -reach; x < reach; x += cell)
            for (let z = -reach; z < reach; z += cell) {
                const away = Math.hypot(x + cell / 2, z + cell / 2);
                if (away < 0.75 * wall || away > reach) continue;
                const cx = post.x + x + cell / 2;
                const cz = post.z + z + cell / 2;
                spawn(step, {
                    position: [cx, readGroundHeight(step.world, cx, cz), cz],
                    collider: { shape: box({ size: [cell, 6, cell] }) },
                });
            }
    });
    await standAt(opened, stranger, post.x + 0.65 * wall, post.z);
    const placed = readTeleportCount(stranger);
    await opened.runAuthoritativeSystem((step) =>
        openHome(step, opened, ada, feet, post.x - feet.x),
    );
    await opened.play(1);
    expect(readTeleportCount(stranger)).toBe(placed);
    expect(readAway(stranger, post)).toBeLessThan(wall);
}, 120_000);

it("lands a defender a rising wall would rise through beside a rock that fills the whole way straight in", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const feet = readFeet(keeper);
    const post = { x: feet.x - 40, z: feet.z };
    const wall = fixtureWall;
    //  A rock 3 m across from 1.4 m inside the wall to 10 m inside it, on
    //  Ada's line to the post: every landing straight in from the rise's
    //  clearance, 2 m inside, is in it.
    const rock = await opened.runAuthoritativeSystem((step) => {
        const rock = { x: post.x + wall - 5.7, z: post.z };
        spawn(step, {
            position: [
                rock.x,
                readGroundHeight(step.world, rock.x, rock.z) + 1,
                rock.z,
            ],
            collider: { shape: box({ size: [8.6, 2, 3] }) },
        });
        return rock;
    });
    //  Half a metre inside the wall, as the bell rings.
    await standAt(opened, keeper, post.x + wall - 0.5, post.z);
    const placed = readTeleportCount(keeper);
    await opened.runAuthoritativeSystem((step) =>
        ringHome(step, opened, ada, feet, post.x - feet.x),
    );
    await opened.play(arrival.wall.from + 0.5);
    expect(readTeleportCount(keeper)).toBe(placed + 1);
    //  Off the rock's side, the rise's clearance inside the wall.
    expect(Math.abs(readFeet(keeper).z - rock.z)).toBeGreaterThan(1.5 + 0.35);
    expect(readAway(keeper, post)).toBeLessThanOrEqual(
        wall - arenaRiseClear + 0.05,
    );
}, 120_000);

it("stops a defender of two nights walking toward the second while it rises at its clearance, and lets them on once it stands, on the room and the page alike", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const feet = readFeet(keeper);
    const wall = fixtureWall;
    //  Two posts 60 m apart along +x, their walls overlapping 4 m, Ada
    //  inside the first, 36 m from the second.
    const first = { x: feet.x - 20, z: feet.z };
    const second = { x: first.x + 60, z: feet.z };
    await standAt(opened, keeper, first.x + 24, first.z);
    await opened.runAuthoritativeSystem((step) =>
        ringHome(step, opened, ada, feet, first.x - feet.x),
    );
    //  The first's wall stands before the second's bell.
    await opened.play(arrival.wall.to + 0.5);
    await opened.runAuthoritativeSystem((step) =>
        ringHome(step, opened, ada, feet, second.x - feet.x),
    );
    await opened.play(arrival.wall.from + 0.2);
    const pageKeeper = ada.findPageEntity(keeper);
    if (!pageKeeper) throw new Error("Ada's page holds no character.");
    const before = { ...ada.corrections };
    const teleportsBefore = readTeleportCount(keeper);
    //  Ada runs straight along +x, toward the second post.
    holdInput(ada, characters.inputs.heading, -Math.PI / 2);
    holdInput(ada, characters.inputs.move, { x: 0, y: 1 });
    let roomNearest = Number.POSITIVE_INFINITY;
    let pageNearest = Number.POSITIVE_INFINITY;
    const rest = arrival.wall.to - arrival.wall.from - 0.4;
    for (let played = 0; played < rest; played += 0.05) {
        await opened.play(0.05);
        roomNearest = Math.min(roomNearest, readAway(keeper, second));
        pageNearest = Math.min(pageNearest, readAway(pageKeeper, second));
    }
    //  Held at the rise's clearance outside the second's wall.
    expect(roomNearest).toBeGreaterThanOrEqual(wall + arenaRiseClear - 0.05);
    expect(pageNearest).toBeGreaterThanOrEqual(wall + arenaRiseClear - 0.05);
    expect(readAway(keeper, second)).toBeLessThan(wall + arenaRiseClear + 0.3);
    //  Once it stands, on into the second.
    await opened.play(3);
    expect(readAway(keeper, second)).toBeLessThan(wall - 2);
    //  Held by its move all the way: no placement, and no cut on the page.
    expect(readTeleportCount(keeper)).toBe(teleportsBefore);
    expect(ada.corrections.cuts - before.cuts).toBe(0);
}, 120_000);

it("holds a defender of two nights whose walls lie apart by less than the hold's reach in the nearer one alone", async () => {
    room = await startTestRoom({ game, scene: NightLane });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no character.");
    const feet = readFeet(keeper);
    //  Two posts on either side of Ada, their walls 2 m apart, Ada
    //  1.5 m past the first's and 0.5 m past the second's: the second,
    //  rung after the first, is the nearer.
    const wall = fixtureWall;
    const first = { x: feet.x - wall - 1.5, z: feet.z };
    const second = { x: feet.x + wall + 0.5, z: feet.z };
    const placed = readTeleportCount(keeper);
    const homes = await opened.runAuthoritativeSystem((step) => [
        openHome(step, opened, ada, feet, first.x - feet.x),
        openHome(step, opened, ada, feet, second.x - feet.x),
    ]);
    await opened.play(1);
    expect(readTeleportCount(keeper)).toBe(placed + 1);
    //  Stood just inside the second's wall, straight in from where she
    //  stood, and the first never pulled her back.
    expect(readAway(keeper, homes[1])).toBeLessThanOrEqual(homes[1].wall);
    expect(readAway(keeper, homes[1])).toBeGreaterThan(homes[1].wall - 0.5);
    expect(readAway(keeper, homes[0])).toBeGreaterThan(homes[0].wall);
}, 120_000);

/** The wall of a home a fixture lantern, at the first level, stands:
 *  its light's reach and `arenaPastRim` past it. */
const fixtureWall = readLightRadius(1) + arenaPastRim;
