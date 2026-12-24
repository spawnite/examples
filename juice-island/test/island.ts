import { Vector3 } from "three";
import { onTestFinished } from "vitest";
import type { ComponentType } from "react";
import {
    mountHeadlessScene,
    type MountedScene,
    type MountHeadlessSceneOptions,
} from "@spawnite/engine";
import {
    addTrait,
    CommandStatus,
    createGameWorld,
    findCommandResult,
    spawnNpc,
    type PlayerEntity,
    defineGame,
    createSaveSession,
    box,
    loadRapier,
    readTickRate,
    readUnixSeconds,
    removeTrait,
    requireAuthority,
    SaveHost,
    setTrait,
    spawn as spawnEntity,
    stepWorld,
    teleport,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { addCarrier } from "@spawnite/engine/carrying";
import { addWorker } from "@spawnite/engine/orders";
import {
    addPlayer,
    drainEvents,
    setUnixSeconds,
    setWorldRole,
    spawnBareCharacter,
    settleHeadlessScene,
    type WorldRole,
    pressInteract,
} from "@spawnite/engine/testing";
import {
    findJuicery,
    findHelpers,
    findSocket,
    pastOpening,
    SocketTrait,
} from "../src/juice/stations";
import { basketCapacity, carryPlacements } from "../src/juice/cargo";
import { fallSeconds } from "../src/juice/recipes";
import { JuiceryTrait } from "../src/juice/upgrades";
import { game } from "../src/tapGame";
import { topLevel } from "../src/land/levels";
import { workers } from "../src/workers/workers";
import { readHomeSpot, readTreeStand } from "../src/workers/workplaces";
import {
    HelpersTrait,
    IslandWorkerTrait,
    OrderKind,
    readChoreBit,
    teachableChores,
    UnsettledTrait,
    type TeachableChore,
} from "../src/workers/helpers";
import { islandWeather } from "../src/weather/weather";
import { chores } from "../src/workers/chores";
import { playerIslanders } from "../src/workers/playerIslanders";
import {
    plateau,
    PlotCrop,
    sockets,
    spawn,
    type Spot,
} from "../src/land/layout";
import { IslandChain } from "../src/scenes/IslandChain";

//  The island's chain with no room, on a save session as a page keeps
//  one: open it fresh or from a checkpoint, put a player on it, hold each
//  character where a test stands it, and step the world on.

export type World = ReturnType<typeof createGameWorld>;

export interface Island {
    world: World;
    session: ReturnType<typeof createSaveSession>;
    scene: MountedScene;
    unmount: () => Promise<void>;
}

export const opened: Island[] = [];
async function closeIslands() {
    for (const island of opened.splice(0)) {
        await island.unmount();
        island.world.destroy();
    }
    Reflect.set(globalThis, actFlag, actFlagBefore);
    isActFlagHeld = false;
}

//  The island's scene renders between its steps outside any act, as a
//  room's loop renders it, so React's act flag, which the shared setup
//  turns on, is off while an island is open: with it on, React warns on
//  every step's render. `settleHeadlessScene` turns it on for its own
//  call, so a test that settles or acts does so through it.
const actFlag = "IS_REACT_ACT_ENVIRONMENT";
let isActFlagHeld = false;
let actFlagBefore: unknown;

/** Turns React's act flag off until the test ends, for a test that
 *  mounts the island's scene itself. */
export function holdActFlagOff() {
    if (!isActFlagHeld) {
        actFlagBefore = Reflect.get(globalThis, actFlag);
        //  By the test that opened them, so it leaves no world behind.
        onTestFinished(closeIslands);
    }
    isActFlagHeld = true;
    Reflect.set(globalThis, actFlag, false);
}

/** The game with no weather, whose seed is never drawn, so every day is
 *  calm and a test's prices and growth do not hang on its wall clock; and
 *  with no chores and no players' own islanders, so a test's workers and
 *  taps do only what it asks. `liveGame` keeps both. */
//  The defined game's rate and composition are made from its options,
//  so they stay out of the options given again.
const { tickRate: _tickRate, composition: _composition, ...options } = game;
export const calmGame: typeof game = defineGame({
    ...options,
    plugins: game.plugins.filter(
        (plugin) =>
            plugin !== islandWeather &&
            plugin !== chores &&
            plugin !== playerIslanders,
    ),
});

/** The game with its weather, and with no chores and no players' own
 *  islanders, so a test's workers and taps do only what it asks. */
export const weatherGame: typeof game = defineGame({
    ...options,
    plugins: game.plugins.filter(
        (plugin) => plugin !== chores && plugin !== playerIslanders,
    ),
});

/** The calm game with the players' own islanders and no chores, so a
 *  tap's choice of islander is the only choice made. */
export const islanderGame: typeof game = defineGame({
    ...options,
    plugins: calmGame.plugins.concat(playerIslanders),
});

/** The calm game with the workers' chores and the players' own islanders,
 *  as the island plays. */
export const liveGame: typeof game = defineGame({
    ...options,
    plugins: game.plugins.filter((plugin) => plugin !== islandWeather),
});

/** What a checkpoint keeps, as JSON would store it. */
export type Saved = unknown;

/** The sockets the island opened with trees before it opened with a
 *  seed: each first-cove orchard's four nearest the main path. */
export const openingSockets = sockets.flatMap(
    ({ spot, isOrchard, fruit }, index) =>
        isOrchard && fruit !== PlotCrop.Mango && Math.abs(spot[0]) < 16
            ? [index]
            : [],
);

/** Plants the opening's trees, ripe, and opens the island at its top
 *  level, the orange orchard, the east orchards they stand in and the
 *  east press, past its opening, so a test of the chain starts from an
 *  island that grows and presses both fruits on both sides at their own
 *  times and prices. */
export function plantOpening(world: World) {
    const authority = requireAuthority(world);
    for (const socket of openingSockets)
        setTrait(authority, findSocket(world, socket)!, SocketTrait, {
            planted: true,
        });
    settleAtLevel(world, topLevel);
    setTrait(authority, findJuicery(world)!, JuiceryTrait, {
        orangeOrchard: true,
        northEastLimes: true,
        eastOranges: true,
        secondPress: true,
        ...pastOpening,
    });
}

/** The island, fresh or from `saved`, at `unixSeconds` on the wall, of
 *  `version` of the game, as `role` where a test names one, mounted with
 *  `options`, such as `{ dev: false }` for a soak run deployed. A fresh one
 *  opens with its orchards planted as `plantOpening` plants them, and
 *  every chore taught, so the workers take each as they did before the
 *  teaching. */
export async function openIsland(
    saved: Saved = null,
    unixSeconds?: number,
    version: typeof game = calmGame,
    role?: WorldRole,
    options?: OpenIslandOptions,
) {
    const island = await openBareIsland(
        saved,
        unixSeconds,
        version,
        role,
        options,
    );
    if (saved === null) {
        plantOpening(island.world);
        teachChores(island.world, teachableChores);
    }
    return island;
}

/** Leaves the island taught `chores` alone, each taken over, so the
 *  workers take those on their own and no other. */
export function teachChores(world: World, chores: readonly TeachableChore[]) {
    const taught = chores.reduce(
        (bits, chore) => bits | readChoreBit(chore),
        0,
    );
    const helpers = findHelpers(world)!;
    //  Settled here, so the first step keeps what the test taught.
    if (helpers.has(UnsettledTrait))
        removeTrait(requireAuthority(world), helpers, UnsettledTrait);
    setTrait(requireAuthority(world), helpers, HelpersTrait, {
        taughtChores: taught,
        takenOverChores: taught,
    });
}

/** Sets a fresh island's level ahead of its first step, which would set
 *  it to 1, so a test of a later level's mechanic starts there; the first
 *  step still settles its chores and its workers. */
export function settleAtLevel(world: World, level: number) {
    const authority = requireAuthority(world);
    const juicery = findJuicery(world)!;
    if (juicery.has(UnsettledTrait))
        removeTrait(authority, juicery, UnsettledTrait);
    setTrait(authority, juicery, JuiceryTrait, { level });
}

/** A fresh island, as `openBareIsland` opens one, settled at `level`. */
export async function openBareIslandAt(
    level: number,
    ...rest: Parameters<typeof openBareIsland>
) {
    const island = await openBareIsland(...rest);
    settleAtLevel(island.world, level);
    return island;
}

/** How the island mounts: the engine's options, and the scene, the
 *  chain's stations alone where none is named. */
export interface OpenIslandOptions extends MountHeadlessSceneOptions {
    scene?: ComponentType;
}

/** The island, fresh as a player meets it, every socket empty, or from
 *  `saved`. */
export async function openBareIsland(
    saved: Saved = null,
    unixSeconds?: number,
    version: typeof game = calmGame,
    role?: WorldRole,
    options: OpenIslandOptions = {},
) {
    stands.clear();
    const world = createGameWorld(version);
    if (role !== undefined) setWorldRole(world, role);
    if (unixSeconds !== undefined) setUnixSeconds(world, unixSeconds);
    const { scene: root = IslandChain, ...mountOptions } = options;
    const scene = await mountHeadlessScene(root, world, mountOptions);
    holdActFlagOff();
    const { unmount } = scene;
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Page,
    });
    const loaded = session.load(saved);
    if (!loaded.ok) {
        //  A refused load still mounted its scene: undo it before throwing.
        await unmount();
        world.destroy();
        throw new Error(loaded.message);
    }
    const island = { world, session, scene, unmount };
    opened.push(island);
    return island;
}

export function checkpoint({ session }: Island): Saved {
    const read = session.read();
    if (!read?.ok) throw new Error("The island's record did not read.");
    return JSON.parse(JSON.stringify(read.record));
}

export interface JoinOptions {
    at?: Spot;
    name?: string;
}

/** A player's character on the island, its basket holding twelve, which
 *  `islanderGame` raises to the player's own basket. */
export function join(
    world: World,
    { at = [spawn[0], plateau, spawn[1]], name = "Ada" }: JoinOptions = {},
) {
    const character = spawnBareCharacter(world, {
        position: { x: at[0], y: at[1], z: at[2] },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(world, { name, controlled: character });
    addCarrier(requireAuthority(world), character, {
        capacity: 12,
        placements: carryPlacements,
    });
    return { player, character };
}

/** A floor under the spawn, so the island steps its physics scene, which
 *  finds a character under the sea as the base's ground does. */
export async function placeFloor(world: World) {
    await loadRapier();
    spawnEntity(requireAuthority(world), {
        position: new Vector3(spawn[0], plateau - 0.5, spawn[1]),
        collider: { shape: box({ size: [4, 1, 4] }) },
    });
}

/** Each character held at its spot, so no ground is needed. */
export const stands = new Map<Entity, Spot>();

export function standAt(character: Entity, spot: Spot) {
    stands.set(character, spot);
}

/** Steps `world` on for `seconds` of play, at its tick rate. */
export function play(world: World, seconds: number) {
    step(world, Math.round(seconds * readTickRate(world)));
}

/** Steps `world` on `ticks` ticks, calling `hear` after each step with
 *  the step's events still held. */
export function step(world: World, ticks = 1, hear?: () => void) {
    const authority = requireAuthority(world);
    for (let tick = 0; tick < ticks; tick++) {
        for (const [character, [x, y, z]] of stands)
            if (character.isAlive())
                teleport(authority, character, {
                    position: new Vector3(x, y, z),
                    keepVelocity: false,
                });
        stepWorld(world);
        hear?.();
        drainEvents(world);
    }
}

/** Steps `world` once, then lets the scene render what the step changed,
 *  as a room's event loop renders between its steps. */
export async function stepRendered(world: World) {
    await renderIsland(world, () => step(world));
}

/** Runs `work`, then lets the scene opened on `world` render what it
 *  changed; with no `work`, what is pending. */
export async function renderIsland(
    world: World,
    work?: () => void | Promise<void>,
) {
    const island = opened.find((open) => open.world === world);
    if (!island) throw new Error("No island is open on this world.");
    await settleHeadlessScene(island.scene, work);
}

/** Seconds the wall clock moves on, in one jump: a press's batch or a
 *  tree's growth runs from it, as it does over an absence. */
export function wait(world: World, seconds: number) {
    setUnixSeconds(world, readUnixSeconds(world) + seconds);
    step(world);
}

/** A press at `target`, once the scene has rendered its prompt, which a
 *  tree mounts only while it holds fruit. */
export async function press(
    world: World,
    character: Entity,
    target: Entity,
    hear?: () => void,
) {
    await renderIsland(world);
    pressInteract(world, character, target);
    step(world, 1, hear);
}

/** A worker at `at`, as the Islanders scene spawns one, its basket holding
 *  twelve. */
export function spawnWorker(world: World, index: number, at: Spot) {
    const authority = requireAuthority(world);
    const worker = spawnNpc(authority, {
        name: `Worker ${index + 1}`,
        position: new Vector3(...at),
    });
    addTrait(authority, worker, IslandWorkerTrait, { index });
    addCarrier(authority, worker, {
        capacity: basketCapacity,
        placements: carryPlacements,
    });
    addWorker(authority, worker);
    return worker;
}

/** Sends `player`'s tap order and steps once, with the room's answer. */
export function sendOrder(
    world: World,
    player: PlayerEntity,
    kind: OrderKind,
    index = 0,
    hear?: () => void,
) {
    const sent = writeCommand(requireAuthority(world), player, {
        command: workers.commands.sendOrder,
        payload: { kind, index },
    });
    step(world, 1, hear);
    const result = findCommandResult(world, player, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

export interface PickWithWorkerOptions {
    player: PlayerEntity;
    worker: Entity;
    socket: number;
}

/** `player`'s tap on socket `socket`'s tree, `worker` standing at it, and
 *  the shake's fall into the worker's basket. */
export function pickWithWorker(
    world: World,
    { player, worker, socket }: PickWithWorkerOptions,
) {
    standAt(worker, readTreeStand(socket));
    sendOrder(world, player, OrderKind.Pick, socket);
    play(world, fallSeconds + 0.2);
}

/** A player on the island, out of the way, and a worker of the island's
 *  at its home. */
export function joinWithWorker(world: World) {
    const { player } = join(world, { at: [0, plateau, 30] });
    const worker = spawnWorker(world, 0, readHomeSpot(0));
    return { player, worker };
}
