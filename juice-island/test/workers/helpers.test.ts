// @vitest-environment node
import { Vector3 } from "three";
import { topLevel } from "../../src/land/levels";
import { afterEach, expect, it, vi } from "vitest";
import {
    loadMap,
    mountHeadlessScene,
    type MountedScene,
} from "@spawnite/engine";
import {
    addTrait,
    CommandStatus,
    createGameWorld,
    createSaveSession,
    describeRoutines,
    findCommandResult,
    findController,
    hasTrait,
    MachinePausedTrait,
    NpcMachineTrait,
    PathTrait,
    readTickRate,
    readTrait,
    requireAuthority,
    SaveHost,
    readUnixSeconds,
    setTrait,
    ShapeType,
    spawnNpc,
    stepWorld,
    teleport,
    TransformTrait,
    writeCommand,
    NpcTrait,
    type Entity,
    type Routines,
} from "@spawnite/engine/core";
import {
    addCargo,
    addCarrier,
    countCargo,
    readCargo,
    removeCargo,
} from "@spawnite/engine/carrying";
import {
    addPlayer,
    drainEvents,
    dropPlayer,
    settleHeadlessScene,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { chain, HireRefusal, findNextHire } from "../../src/juice/chain";
import {
    counterCrateCap,
    countCounterCrates,
    CounterTrait,
    calculateFetchedBottles,
    EastHopperTrait,
    PressTrait,
    SocketTrait,
    SpoutTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { basketCapacity, orange, lime, limeJuice } from "../../src/juice/cargo";
import {
    bottleSeconds,
    fallSeconds,
    IslandUpgrade,
    Recipe,
} from "../../src/juice/recipes";
import { JuiceryTrait, startingCoins } from "../../src/juice/upgrades";
import {
    findPickerHopper,
    isHopperRefusing,
    nearHopperPlots,
} from "../../src/juice/hoppers";
import {
    findPickX,
    hasMoreToLoad,
    isHelperIdle,
    pressReach,
} from "../../src/juice/stationUsers";
import { findTreasury } from "../../src/juice/treasury";
import { boatRows, BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { BottleBookTrait, findBottleBook } from "../../src/juice/bottleBook";
import { game } from "../../src/tapGame";
import {
    arrivalSpot,
    calculateHirePrice,
    countHired,
    HelperJob,
    HelpersTrait,
    HopperSide,
    HelperTrait,
    isPlotPicked,
    pickerPlots,
    readPlotName,
} from "../../src/workers/helpers";
import { describeAction } from "../../src/hud/islandLog";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import {
    counterSpot,
    deckhandSpot,
    handleSpot,
    isInZone,
    mangoTerrace,
    plateau,
    PlotCrop,
    plots,
    sockets,
    spoutSpot,
    westHopperSpot,
    eastHopperSpot,
    presses,
    vatSpot,
    counterPileCentre,
    counterStand,
    type Spot,
} from "../../src/land/layout";
import { readDockFootProps } from "../../src/scenes/DockProps";
import { IslandChain } from "../../src/scenes/IslandChain";
import { spoutBottleSpots } from "../../src/views/PressGoods";
import {
    crateLays,
    floorReach,
    DeckhandRoutine,
    deckhandRoutines,
    dockHandName,
    DockHandRoutine,
    dockHandRoutines,
    FarmerRoutine,
    farmerRoutines,
    listHaulPoints,
    listMovePoints,
    PickerRoutine,
    pickerRoutines,
    readHaulEvent,
    unloadedEvent,
    PresserRoutine,
    presserRoutines,
} from "../../src/scenes/Islanders";
import { holdActFlagOff, plantOpening, settleAtLevel } from "../island";
import { measureToSegment } from "../segments";

//  The island's map loads when its Landscape mounts; these cases read it
//  without one.
await loadMap("island");

//  The islanders the treasury hires, with no room: a hire takes its price
//  and adds one to its job's count, which the island keeps. A picker
//  shakes a ripe tree into its basket and walks it into a hopper, a
//  presser holds its press's handle, a bottler sells the spout's bottles
//  at the counter, and none of them moves a good while nobody is on.

type World = ReturnType<typeof createGameWorld>;

const opened: { world: World; scene: MountedScene }[] = [];
afterEach(async () => {
    stands.clear();
    for (const island of opened.splice(0)) {
        await island.scene.unmount();
        island.world.destroy();
    }
});

async function openIsland(saved: unknown = null) {
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(IslandChain, world);
    holdActFlagOff();
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Page,
    });
    const loaded = session.load(saved);
    if (!loaded.ok) throw new Error(loaded.message);
    opened.push({ world, scene });
    if (saved === null) {
        plantOpening(world);
        settleAtLevel(world, topLevel);
    }
    return { world, session };
}

/** A body on the island at `at`. */
function spawnBody(world: World, at: Spot) {
    return spawnBareCharacter(world, {
        position: { x: at[0], y: at[1], z: at[2] },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
}

/** A player's character on the island, out of the way. */
function join(world: World) {
    const character = spawnBody(world, [0, plateau, 30]);
    const player = addPlayer(world, { name: "Ada", controlled: character });
    return { character, player };
}

/** A hired islander of `job` standing at `at`, as its `Npc` spawns one. */
interface HireBodyOptions {
    /** The hire's place: a picker's plot or a press. */
    index?: number;
    /** The routines the hire's `Npc` runs; none stands the hire still. */
    routines?: Routines;
}

function hireBody(
    world: World,
    job: HelperJob,
    at: Spot,
    { index = 0, routines }: HireBodyOptions = {},
) {
    const authority = requireAuthority(world);
    const body = spawnNpc(authority, {
        name: job,
        position: new Vector3(...at),
        routines,
    });
    addCarrier(authority, body, { capacity: 12 });
    addTrait(authority, body, HelperTrait, { job, index });
    standAt(body, at);
    return body;
}

const stands = new Map<Entity, Spot>();

/** Steps once, then lets the scene render what the step changed, as a
 *  room renders between its steps, so a station's filter follows its
 *  press's recipe. */
async function settle(world: World) {
    const { scene } = opened.find((open) => open.world === world)!;
    await settleHeadlessScene(scene, () => step(world));
}

/** Sends the shop's `buyIslandUpgrade` and steps. */
function buy(world: World, character: Entity, upgrade: IslandUpgrade) {
    writeCommand(requireAuthority(world), findController(world, character)!, {
        command: chain.commands.buyIslandUpgrade,
        payload: { upgrade },
    });
    step(world);
}

function standAt(body: Entity, spot: Spot) {
    stands.set(body, spot);
}

function step(world: World, ticks = 1) {
    const authority = requireAuthority(world);
    for (let tick = 0; tick < ticks; tick++) {
        for (const [body, [x, y, z]] of stands)
            if (body.isAlive())
                teleport(authority, body, {
                    position: new Vector3(x, y, z),
                    keepVelocity: false,
                });
        stepWorld(world);
        drainEvents(world);
    }
}

function play(world: World, seconds: number) {
    step(world, Math.round(seconds * readTickRate(world)));
}

function hire(
    world: World,
    character: Entity,
    job: HelperJob,
    price = calculateHirePrice(job, readHired(world, job)),
) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: chain.commands.hireHelper,
        payload: { job, place: findNextHire(world, job) ?? 0, price },
    });
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

function readHired(world: World, job: HelperJob) {
    return countHired(
        readTrait(world.query(HelpersTrait)[0], HelpersTrait),
        job,
    );
}

function setCoins(world: World, coins: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
}

const readCoins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

function findBy<Found>(
    world: World,
    trait: Parameters<World["query"]>[0],
    match: (entity: Entity) => Found,
): Entity {
    const found = world.query(trait).find((entity) => match(entity));
    if (!found) throw new Error("No such entity on the island.");
    return found;
}

const findWestHopper = (world: World) =>
    findBy(
        world,
        PressTrait,
        (entity) => readTrait(entity, PressTrait)?.press === 0,
    );
const findSpout = (world: World) =>
    findBy(
        world,
        SpoutTrait,
        (entity) => readTrait(entity, SpoutTrait)?.press === 0,
    );
const findCounter = (world: World) => findBy(world, CounterTrait, () => true);
const findTree = (world: World, socket: number) =>
    findBy(
        world,
        SocketTrait,
        (entity) => readTrait(entity, SocketTrait)?.socket === socket,
    );

/** Beside a tree, between its plot's two rows, as a picker's route
 *  passes. */
function besideTree(socket: number): Spot {
    const [x, z] = sockets[socket].spot;
    return [x, plateau, z + 2];
}

it("hires a picker from the treasury, each next one at half as much again, and keeps the count through a restart", async () => {
    const { world, session } = await openIsland();
    const { character } = join(world);
    setCoins(world, 2000);

    expect(hire(world, character, HelperJob.Picker)).toEqual({
        accepted: true,
    });
    expect(readHired(world, HelperJob.Picker)).toBe(1);
    expect(readCoins(world)).toBe(2000 - 400);
    expect(hire(world, character, HelperJob.Picker)).toEqual({
        accepted: true,
    });
    expect(readCoins(world)).toBe(2000 - 400 - 600);

    const read = session.read();
    if (!read?.ok) throw new Error("The island's record did not read.");
    const saved: unknown = JSON.parse(JSON.stringify(read.record));
    const next = await openIsland(saved);
    step(next.world);
    expect(readHired(next.world, HelperJob.Picker)).toBe(2);
});

it("refuses a hire the treasury cannot pay for, one at a price a crewmate's hire moved, and one past the job's work", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    expect(hire(world, character, HelperJob.Bottler)).toEqual({
        accepted: false,
        reason: HireRefusal.TooPoor,
    });

    setCoins(world, 10_000);
    expect(hire(world, character, HelperJob.Presser, 600)).toEqual({
        accepted: true,
    });
    expect(hire(world, character, HelperJob.Presser, 600)).toEqual({
        accepted: false,
        reason: HireRefusal.PriceChanged,
    });
    //  Two presses stand, so two pressers have work.
    expect(hire(world, character, HelperJob.Presser)).toEqual({
        accepted: true,
    });
    expect(hire(world, character, HelperJob.Presser)).toEqual({
        accepted: false,
        reason: HireRefusal.Full,
    });
    expect(readHired(world, HelperJob.Presser)).toBe(2);
    expect(readCoins(world)).toBe(10_000 - 600 - 900);
});

it("lets a picker shake a ripe tree into its basket and walk it into a hopper", async () => {
    const { world } = await openIsland();
    join(world);
    step(world);
    const authority = requireAuthority(world);
    const trees = [findTree(world, 0), findTree(world, 4)];
    //  A fresh island leaves both sockets bare, so each is planted ripe.
    for (const tree of trees) {
        setTrait(authority, tree, SocketTrait, {
            planted: true,
            growStartedAtSeconds: readUnixSeconds(world),
        });
        addCargo(authority, tree, [{ cargo: lime }, { cargo: lime }]);
    }
    const ripe = 4;
    //  Between the plot's two rows, in reach of a tree of each.
    const picker = hireBody(world, HelperJob.Picker, besideTree(0));

    play(world, fallSeconds + 0.5);
    expect(countCargo(picker)).toBe(ripe);
    expect(trees.map((tree) => countCargo(tree))).toEqual([0, 0]);

    standAt(picker, westHopperSpot(0));
    play(world, 3);
    expect(countCargo(picker)).toBe(0);
    expect(countCargo(findWestHopper(world))).toBe(ripe);
});

it("keeps a picker at a full hopper until its basket is empty", async () => {
    const { world } = await openIsland();
    join(world);
    const authority = requireAuthority(world);
    expect(findPickerHopper(world, { plot: 0, fruit: PlotCrop.Lime })).toEqual({
        press: 0,
        side: HopperSide.West,
    });
    const hopper = findWestHopper(world);
    //  A spout full of bottles stops the press, so the hopper stays full.
    addCargo(authority, findSpout(world), Array(12).fill({ cargo: limeJuice }));
    addCargo(authority, hopper, Array(12).fill({ cargo: lime }));
    const picker = hireBody(world, HelperJob.Picker, westHopperSpot(0), {
        routines: pickerRoutines[0],
    });
    addCargo(authority, picker, Array(12).fill({ cargo: lime }));
    const readRoutine = () => readTrait(picker, NpcTrait)?.routine;
    play(world, 5);
    expect(readRoutine()).toBe(PickerRoutine.Unload);
    expect(countCargo(picker)).toBe(12);

    removeCargo(authority, hopper, { count: 6 });
    play(world, 3);
    expect(readRoutine()).toBe(PickerRoutine.Unload);
    expect(countCargo(picker)).toBe(6);

    removeCargo(authority, hopper, { count: 6 });
    play(world, 3);
    expect(countCargo(picker)).toBe(0);
    expect(readRoutine()).not.toBe(PickerRoutine.Unload);
});

it("presses twice as fast while a presser holds the handle", async () => {
    const { world } = await openIsland();
    join(world);
    addCargo(
        requireAuthority(world),
        findWestHopper(world),
        Array(4).fill({ cargo: lime }),
    );
    hireBody(world, HelperJob.Presser, handleSpot(0));
    step(world, 2);

    play(world, bottleSeconds / 2 + 0.1);
    expect(countCargo(findSpout(world))).toBe(1);
});

it("lets a bottler take the spout's bottles and sell them at the counter at their price", async () => {
    const { world } = await openIsland();
    join(world);
    addCargo(
        requireAuthority(world),
        findSpout(world),
        Array(3).fill({ cargo: limeJuice }),
    );
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    play(world, 1);
    expect(countCargo(bottler)).toBe(3);

    standAt(bottler, counterSpot);
    play(world, 1);
    expect(countCargo(bottler)).toBe(0);
    expect(readTrait(findCounter(world), CounterTrait)?.sold).toBe(3);
    expect(readCoins(world)).toBe(startingCoins + 3 * 6);
});

it("credits a bottler's first sale in the bottle book to the crew, with no player", async () => {
    const { world } = await openIsland();
    join(world);
    const bottler = hireBody(world, HelperJob.Bottler, counterSpot);
    addCargo(requireAuthority(world), bottler, [{ cargo: limeJuice }]);
    standAt(bottler, counterSpot);
    play(world, 1);

    expect(readTrait(findBottleBook(world)!, BottleBookTrait)?.filled).toEqual([
        expect.objectContaining({
            slot: limeJuice.name,
            playerId: "",
            name: "",
        }),
    ]);
});

it("moves no good while no player is on the island", async () => {
    const { world } = await openIsland();
    const { player } = join(world);
    dropPlayer(world, player);
    step(world);
    const authority = requireAuthority(world);
    addCargo(authority, findSpout(world), Array(3).fill({ cargo: limeJuice }));
    addCargo(authority, findWestHopper(world), Array(4).fill({ cargo: lime }));
    const picker = hireBody(world, HelperJob.Picker, besideTree(0));
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    hireBody(world, HelperJob.Presser, handleSpot(0));
    const ripe = countCargo(findTree(world, 0));

    play(world, bottleSeconds / 2 + 0.1);
    expect(countCargo(picker)).toBe(0);
    expect(countCargo(findTree(world, 0))).toBe(ripe);
    expect(countCargo(bottler)).toBe(0);
    //  No worker on the handle, so half a bottle's time presses none.
    expect(countCargo(findSpout(world))).toBe(3);
});

it("hires a fifth picker for whichever bare plot holds a tree, and none before", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setCoins(world, 100_000);
    for (let picker = 0; picker < 4; picker++)
        expect(hire(world, character, HelperJob.Picker)).toEqual({
            accepted: true,
        });
    expect(hire(world, character, HelperJob.Picker)).toEqual({
        accepted: false,
        reason: HireRefusal.Full,
    });

    //  The south-east plot, the second bare plot in hiring order.
    const southEast = sockets.findIndex(({ spot: [x, z] }) => x > 0 && z > 5);
    setTrait(requireAuthority(world), findTree(world, southEast), SocketTrait, {
        planted: true,
    });
    expect(hire(world, character, HelperJob.Picker)).toEqual({
        accepted: true,
    });
    const helpers = readTrait(world.query(HelpersTrait)[0], HelpersTrait)!;
    expect(isPlotPicked(helpers, pickerPlots.indexOf(plots[5]))).toBe(true);
    expect(isPlotPicked(helpers, pickerPlots.indexOf(plots[4]))).toBe(false);
});

it("hires a picker for the mango terrace once it holds a tree, who takes its mangoes to the west press", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setCoins(world, 100_000);
    for (let picker = 0; picker < 4; picker++)
        hire(world, character, HelperJob.Picker);
    const terrace = sockets.findIndex(({ spot: [x, z] }) =>
        isInZone(mangoTerrace, x, z),
    );
    setTrait(requireAuthority(world), findTree(world, terrace), SocketTrait, {
        planted: true,
    });
    expect(hire(world, character, HelperJob.Picker)).toEqual({
        accepted: true,
    });
    const plot = pickerPlots.indexOf(mangoTerrace);
    const helpers = readTrait(world.query(HelpersTrait)[0], HelpersTrait)!;
    expect(isPlotPicked(helpers, plot)).toBe(true);
    expect(readPlotName(mangoTerrace)).toBe("mango terrace");
    expect(findPickerHopper(world, { plot, fruit: PlotCrop.Mango })).toEqual({
        press: 0,
        side: HopperSide.West,
    });
});

it("keeps a picker's basket for fruit at a spout full of bottles", async () => {
    const { world } = await openIsland();
    join(world);
    addCargo(
        requireAuthority(world),
        findSpout(world),
        Array(3).fill({ cargo: limeJuice }),
    );
    const picker = hireBody(world, HelperJob.Picker, spoutSpot(0));
    play(world, 1);
    expect(countCargo(picker)).toBe(0);
    expect(countCargo(findSpout(world))).toBe(3);
});

it("holds a hire's walk where it stands while nobody is on, and walks on when a player returns", async () => {
    const { world } = await openIsland();
    const { player } = join(world);
    const authority = requireAuthority(world);
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    stands.delete(bottler);
    const corners = [new Vector3(9, 0.8, 22)];
    setTrait(authority, bottler, PathTrait, { corners });
    dropPlayer(world, player);
    step(world, 2);
    expect(hasTrait(bottler, MachinePausedTrait)).toBe(true);
    expect(readTrait(bottler, PathTrait)?.corners).toEqual(corners);
    const stood = readTrait(bottler, TransformTrait)!.position.clone();
    play(world, 2);
    expect(readTrait(bottler, TransformTrait)!.position).toEqual(stood);

    join(world);
    step(world, 2);
    expect(hasTrait(bottler, MachinePausedTrait)).toBe(false);
    expect(readTrait(bottler, PathTrait)?.corners).toEqual(corners);
});

it("aims a picker at the ripest tree of its plot, and at the path's middle once none is ripe", async () => {
    const { world } = await openIsland();
    join(world);
    step(world);
    const authority = requireAuthority(world);
    const plot = pickerPlots[0];
    const trees = sockets.flatMap(({ spot: [x, z] }, socket) =>
        isInZone(plot, x, z) ? [socket] : [],
    );
    const kept = trees[1];
    for (const socket of trees) {
        const tree = findTree(world, socket);
        const count = countCargo(tree);
        if (count > 0) removeCargo(authority, tree, { count });
    }
    addCargo(authority, findTree(world, kept), Array(3).fill({ cargo: lime }));
    expect(findPickX(world, 0)).toBe(sockets[kept].spot[0]);
    const tree = findTree(world, kept);
    removeCargo(authority, tree, { count: countCargo(tree) });
    expect(findPickX(world, 0)).toBe(plot.centre[0]);
});

it("leaves golden fruit on its plot's trees for the crew, picking the plain fruit beside it", async () => {
    const { world } = await openIsland();
    join(world);
    step(world);
    const authority = requireAuthority(world);
    //  The plot's trees emptied, none regrowing for a minute.
    const plot = sockets.flatMap(({ spot: [x, z] }, socket) =>
        isInZone(pickerPlots[0], x, z) ? [findTree(world, socket)] : [],
    );
    for (const tree of plot) {
        setTrait(authority, tree, SocketTrait, {
            growStartedAtSeconds: readUnixSeconds(world),
        });
        const count = countCargo(tree);
        if (count > 0) removeCargo(authority, tree, { count });
    }
    //  Two planted trees across the plot's path, golden since the first
    //  second, as after a night, one with a plain lime between.
    const [first, second] = plot.filter(
        (tree) => readTrait(tree, SocketTrait)?.planted,
    );
    const across = plot.find((tree) => {
        const [x, z] = sockets[readTrait(tree, SocketTrait)!.socket].spot;
        const [firstX, firstZ] =
            sockets[readTrait(first, SocketTrait)!.socket].spot;
        return (
            x === firstX &&
            z !== firstZ &&
            readTrait(tree, SocketTrait)?.planted
        );
    })!;
    const trees = [first, across ?? second];
    const golden = { cargo: lime, data: { goldenAtSeconds: 1 } };
    addCargo(authority, trees[0], [golden, { cargo: lime }, golden]);
    addCargo(authority, trees[1], [golden, golden]);
    const [x, firstZ] = sockets[readTrait(trees[0], SocketTrait)!.socket].spot;
    const acrossZ = sockets[readTrait(trees[1], SocketTrait)!.socket].spot[1];
    const picker = hireBody(world, HelperJob.Picker, [
        x,
        plateau,
        (firstZ + acrossZ) / 2,
    ]);

    play(world, fallSeconds + 2);
    expect(readCargo(picker)).toEqual([{ cargo: lime.name }]);
    expect(trees.map((tree) => countCargo(tree))).toEqual([2, 2]);
    //  With only gold left, nothing more waits for it, and it aims at no tree.
    expect(hasMoreToLoad(world, picker)).toBe(false);
    expect(findPickX(world, 0)).toBe(pickerPlots[0].centre[0]);
});

it("writes a hire to the island's log, as the menu says it", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setCoins(world, 2000);
    hire(world, character, HelperJob.Bottler);

    const [entry] = readIslandLog(world).slice(-1);
    expect(entry).toMatchObject({
        action: IslandAction.Hired,
        thing: HelperJob.Bottler,
    });
    expect(describeAction(entry)).toBe("hired a bottler");
});

it("sends a bare plot's picker to the nearer of the presses that stand", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    const find = (plot: number) =>
        findPickerHopper(world, { plot, fruit: PlotCrop.Lime })?.press;
    expect(find(5)).toBe(1);
    expect(find(4)).toBe(0);

    setCoins(world, 1000);
    buy(world, character, IslandUpgrade.ThirdPress);
    await settle(world);
    expect(find(5)).toBe(2);
    expect(find(4)).toBe(0);
    expect(
        findPickerHopper(world, { plot: 3, fruit: PlotCrop.Orange })?.press,
    ).toBe(1);
});

//  Blends: a press set to one takes each fruit at its own hopper, so a
//  picker walks its basket to a hopper that takes its fruit.

/** Learns Citrus Twist and sets each of `presses` to it. */
async function setTwist(world: World, character: Entity, presses: number[]) {
    setCoins(world, 1000);
    setTrait(
        requireAuthority(world),
        world.query(JuiceryTrait)[0],
        JuiceryTrait,
        { recipeBoard: true, citrusTwist: true },
    );
    for (const press of presses) {
        writeCommand(
            requireAuthority(world),
            findController(world, character)!,
            {
                command: chain.commands.setPressRecipe,
                payload: { press, recipe: Recipe.CitrusTwist },
            },
        );
        step(world);
    }
    await settle(world);
}

it("sends a west orange picker to the east hopper of a press on Citrus Twist", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    await setTwist(world, character, [0]);
    expect(
        findPickerHopper(world, { plot: 1, fruit: PlotCrop.Orange }),
    ).toEqual({ press: 0, side: HopperSide.East });
    expect(findPickerHopper(world, { plot: 0, fruit: PlotCrop.Lime })).toEqual({
        press: 0,
        side: HopperSide.West,
    });
});

it("keeps the mango terrace's picker to its press's west hopper, where an orchard's walks on to the east one", async () => {
    const { world } = await openIsland();
    join(world);
    const authority = requireAuthority(world);
    addCargo(authority, findSpout(world), Array(12).fill({ cargo: limeJuice }));
    addCargo(authority, findWestHopper(world), Array(12).fill({ cargo: lime }));
    expect(findPickerHopper(world, { plot: 0, fruit: PlotCrop.Lime })).toEqual({
        press: 0,
        side: HopperSide.East,
    });
    const terrace = pickerPlots.indexOf(mangoTerrace);
    expect(
        findPickerHopper(world, { plot: terrace, fruit: PlotCrop.Mango }),
    ).toBe(null);
});

it("keeps a picker to its nearest press, whatever another press needs", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    await setTwist(world, character, [0, 1]);
    const east = world
        .query(EastHopperTrait)
        .find((entity) => readTrait(entity, EastHopperTrait)?.press === 0)!;
    addCargo(requireAuthority(world), east, [{ cargo: orange }]);
    expect(
        findPickerHopper(world, { plot: 1, fruit: PlotCrop.Orange }),
    ).toEqual({ press: 0, side: HopperSide.East });
});

it("finds no hopper for a fruit no press takes", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    await setTwist(world, character, [0, 1]);
    const authority = requireAuthority(world);
    for (const entity of world.query(EastHopperTrait))
        if (readTrait(entity, EastHopperTrait)!.press < 2)
            addCargo(authority, entity, Array(12).fill({ cargo: orange }));
    expect(findPickerHopper(world, { plot: 1, fruit: PlotCrop.Orange })).toBe(
        null,
    );
});

it("walks a picker on from a hopper its press stops taking its fruit at, to one that does", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    const west = { press: 0, side: HopperSide.West };
    expect(isHopperRefusing(world, west, PlotCrop.Orange)).toBe(false);

    await setTwist(world, character, [0]);
    expect(isHopperRefusing(world, west, PlotCrop.Orange)).toBe(true);
    expect(isHopperRefusing(world, west, PlotCrop.Lime)).toBe(false);
    expect(
        findPickerHopper(world, { plot: 1, fruit: PlotCrop.Orange }),
    ).toEqual({ press: 0, side: HopperSide.East });
});

it("walks a picker on from a full hopper whose press waits for the other fruit of its blend", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    await setTwist(world, character, [0]);
    addCargo(
        requireAuthority(world),
        findWestHopper(world),
        Array(12).fill({ cargo: lime }),
    );
    step(world);
    expect(
        isHopperRefusing(
            world,
            { press: 0, side: HopperSide.West },
            PlotCrop.Lime,
        ),
    ).toBe(true);
});

it("marks a presser idle at a press with no fruit, and a bottler at a spout with no bottle", async () => {
    const { world } = await openIsland();
    join(world);
    const presser = hireBody(world, HelperJob.Presser, handleSpot(0));
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    step(world, 2);
    expect(isHelperIdle(world, presser)).toBe(true);
    expect(isHelperIdle(world, bottler)).toBe(true);

    addCargo(
        requireAuthority(world),
        findWestHopper(world),
        Array(4).fill({ cargo: lime }),
    );
    step(world, 2);
    expect(isHelperIdle(world, presser)).toBe(false);
    //  A bottle is on its way to the bottler's spout.
    expect(isHelperIdle(world, bottler)).toBe(false);
});

it("marks a picker idle in a plot that holds only gold, and not in one that is regrowing", async () => {
    const { world } = await openIsland();
    join(world);
    step(world);
    const authority = requireAuthority(world);
    const plot = sockets.flatMap(({ spot: [x, z] }, socket) =>
        isInZone(pickerPlots[0], x, z) ? [findTree(world, socket)] : [],
    );
    for (const tree of plot) {
        setTrait(authority, tree, SocketTrait, {
            growStartedAtSeconds: readUnixSeconds(world),
        });
        const count = countCargo(tree);
        if (count > 0) removeCargo(authority, tree, { count });
    }
    const [x, z] = pickerPlots[0].centre;
    const picker = hireBody(world, HelperJob.Picker, [x, plateau, z]);
    step(world, 2);
    expect(isHelperIdle(world, picker)).toBe(false);

    const tree = plot.find((tree) => readTrait(tree, SocketTrait)?.planted)!;
    addCargo(authority, tree, [{ cargo: lime, data: { goldenAtSeconds: 1 } }]);
    step(world, 2);
    expect(isHelperIdle(world, picker)).toBe(true);

    //  Back in its plot from a walk, it shows no mark until it waits.
    standAt(picker, [x + 4, plateau, z]);
    step(world);
    expect(isHelperIdle(world, picker)).toBe(false);
});

it("leaves a hire's arrival and the counter clear of the crates and the barrel at the dock's foot", () => {
    const radius = 0.3;
    for (const {
        position: [x, z],
        shape,
    } of readDockFootProps()) {
        //  The farthest a prop's footprint reaches from its centre.
        const reach =
            shape.type === ShapeType.Box
                ? Math.hypot(shape.size[0], shape.size[2]) / 2
                : shape.radius;
        for (const [spotX, , spotZ] of [arrivalSpot, counterStand])
            expect(Math.hypot(spotX - x, spotZ - z)).toBeGreaterThan(
                reach + radius,
            );
    }
});

/** An islander who dresses the island, by its name, as its `Npc` spawns
 *  it. */
function spawnIslander(
    world: World,
    name: string,
    routines: Routines,
    [x, y, z]: Spot = [0, plateau, 0],
) {
    return spawnNpc(requireAuthority(world), {
        name,
        position: new Vector3(x, y, z),
        routines,
    });
}

it("works the west press's lever only while it presses and nobody holds it, and stands by otherwise", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    const farmer = spawnIslander(world, "Farmer", farmerRoutines);
    standAt(farmer, handleSpot(0));
    const readRoutine = () => readTrait(farmer, NpcTrait)?.routine;
    play(world, 2);
    expect(readRoutine()).toBe(FarmerRoutine.Idle);

    addCargo(
        requireAuthority(world),
        findWestHopper(world),
        Array(4).fill({ cargo: lime }),
    );
    play(world, 1);
    expect(readRoutine()).toBe(FarmerRoutine.Work);

    //  A player takes the handle.
    standAt(character, handleSpot(0));
    play(world, 1);
    expect(readRoutine()).toBe(FarmerRoutine.Idle);
});

it("holds the dock hand's full crate at the moored boat until the deckhand stands ready to take it", async () => {
    const { world } = await openIsland();
    //  A boat in with an order still to load, which keeps it moored.
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: boatRows.map(() => 12),
        loaded: boatRows.map(() => 0),
    });
    const dockHand = spawnIslander(world, dockHandName, dockHandRoutines);
    const readHers = () => readTrait(dockHand, NpcTrait)?.routine;
    play(world, 3);
    expect(readHers()).toBe(DockHandRoutine.Await);

    const deckhand = spawnIslander(world, "Deckhand", deckhandRoutines);
    step(world, 2);
    expect(readHers()).not.toBe(DockHandRoutine.Await);
    expect(readTrait(deckhand, NpcTrait)?.routine).not.toBe(
        DeckhandRoutine.Wait,
    );
});

it("takes the dock hand's crate back from the boat as it casts off, and hands nothing across", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        asks: boatRows.map(() => 12),
        loaded: boatRows.map(() => 0),
    });
    const dockHand = spawnIslander(world, dockHandName, dockHandRoutines);
    play(world, 3);
    expect(readTrait(dockHand, NpcTrait)?.routine).toBe(DockHandRoutine.Await);

    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Away,
    });
    const deckhand = spawnIslander(world, "Deckhand", deckhandRoutines);
    play(world, 1);
    expect(readTrait(dockHand, NpcTrait)?.routine).not.toBe(
        DockHandRoutine.Unload,
    );
    expect(readTrait(deckhand, NpcTrait)?.routine).toBe(DeckhandRoutine.Wait);
});

/** Steps `world` for `seconds`, keeping each tick the deckhand's routine,
 *  and the boat's state and stacked crates. */
function logDeck(
    world: World,
    deckhand: Entity,
    boat: Entity,
    seconds: number,
) {
    const ticks: { routine?: string; state?: BoatState; stacked?: number }[] =
        [];
    for (let tick = 0; tick < seconds * readTickRate(world); tick++) {
        step(world);
        const record = readTrait(boat, BoatTrait);
        ticks.push({
            routine: readTrait(deckhand, NpcTrait)?.routine,
            state: record?.state,
            stacked: record?.stacked,
        });
    }
    return ticks;
}

it("casts a full load off only once the deckhand has carried its crate aboard", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    const deckhand = spawnIslander(
        world,
        "Deckhand",
        deckhandRoutines,
        deckhandSpot,
    );
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [24, 0],
        loaded: [24, 0],
        stacked: 1,
    });
    const ticks = logDeck(world, deckhand, boat, 10);
    const sailed = ticks.findIndex(({ state }) => state === BoatState.Away);
    //  The boat leaves with the second crate laid, never before.
    expect(sailed).toBeGreaterThan(0);
    expect(ticks[sailed]).toMatchObject({ stacked: 2 });
    expect(readTrait(boat, BoatTrait)?.sailed).toBe(1);
});

it("carries a part-filled crate aboard only once the last bottle loads, so a load given in parts still gets its beat", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    const deckhand = spawnIslander(
        world,
        "Deckhand",
        deckhandRoutines,
        deckhandSpot,
    );
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [8, 0],
        loaded: [1, 0],
        stacked: 0,
    });
    play(world, 2);
    expect(readTrait(deckhand, NpcTrait)?.routine).toBe(DeckhandRoutine.Wait);

    setTrait(requireAuthority(world), boat, BoatTrait, { loaded: [8, 0] });
    const ticks = logDeck(world, deckhand, boat, 10);
    const sailed = ticks.findIndex(({ state }) => state === BoatState.Away);
    expect(sailed).toBeGreaterThan(0);
    expect(ticks[sailed]).toMatchObject({ stacked: 1 });
});

//  A test world has no navmesh and its NPCs no clips, so the walk is
//  read from the routines rather than played.
it("walks each crate to its own deck spot, lays it within reach and walks back", () => {
    const lines = describeRoutines(deckhandRoutines);
    crateLays.forEach(({ spot, stand }, index) => {
        expect(Math.hypot(spot[0] - stand[0], spot[2] - stand[2])).toBeCloseTo(
            floorReach,
        );
        expect(lines).toContain(
            `carry-${index}: walk crate${index}, face (${spot[0]}, ${spot[2]}), then lay`,
        );
    });
    expect(lines).toContain(
        "lay: play set-down for 2 s, do crate-stacked, then back",
    );
    expect(lines).toContain("back: walk deckhand, then wait");
});

it("counts no more crates on the deck than the load fills", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    spawnIslander(world, "Deckhand", deckhandRoutines);
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [24, 0],
        loaded: [12, 0],
        stacked: 0,
    });
    step(world, 2);
    //  The crate he went for is counted already.
    setTrait(requireAuthority(world), boat, BoatTrait, { stacked: 1 });
    play(world, 4);
    expect(readTrait(boat, BoatTrait)?.stacked).toBe(1);
});

it("keeps a second twelve standing on the deck while the deckhand lays the first", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    spawnIslander(world, "Deckhand", deckhandRoutines, deckhandSpot);
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [30, 0],
        loaded: [24, 0],
        loose: [24, 0],
        stacked: 0,
    });
    for (let tick = 0; tick < 600; tick++) {
        if (readTrait(boat, BoatTrait)?.stacked === 1) break;
        step(world);
    }
    //  The first crate takes one twelve; the second still stands loose.
    expect(readTrait(boat, BoatTrait)).toMatchObject({ stacked: 1 });
    expect(readTrait(boat, BoatTrait)?.loose).toEqual(
        boatRows.map((_, row) => (row === 0 ? 12 : 0)),
    );
});

//  A model-less NPC skips its clips, so the swap under way is the
//  deckhand's turn to the deck after he takes the crate.
it("holds a boat whose wait ran out until a crate's handover is done", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        sailed: 1,
        waitLeftSeconds: 300,
        asks: boatRows.map(() => 12),
        loaded: boatRows.map(() => 0),
    });
    spawnIslander(world, dockHandName, dockHandRoutines);
    const deckhand = spawnIslander(world, "Deckhand", deckhandRoutines);
    const readHis = () => readTrait(deckhand, NpcTrait)?.routine;
    for (
        let tick = 0;
        tick < 600 && readHis() !== DeckhandRoutine.Stack;
        tick++
    )
        step(world);
    expect(readHis()).toBe(DeckhandRoutine.Stack);

    setTrait(requireAuthority(world), boat, BoatTrait, { waitLeftSeconds: 0 });
    step(world, 2);
    expect(readTrait(boat, BoatTrait)?.state).toBe(BoatState.Moored);

    play(world, 6);
    expect(readTrait(boat, BoatTrait)?.state).toBe(BoatState.Away);
});

it("keeps the first deckhand aboard for the order even with crates waiting ashore", async () => {
    const { world } = await openIsland();
    const writer = requireAuthority(world);
    const boat = findBoat(world)!;
    const counter = findCounter(world);
    setTrait(writer, counter, CounterTrait, { sold: 24 });
    setTrait(writer, boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [4, 0],
        loaded: [0, 0],
    });
    const deckhand = spawnIslander(
        world,
        "Deckhand",
        deckhandRoutines,
        deckhandSpot,
    );
    play(world, 1);
    expect(readTrait(counter, CounterTrait)?.fetched).toBe(0);
    expect(readTrait(deckhand, NpcTrait)?.routine).toBe(DeckhandRoutine.Wait);
    const coins = readCoins(world);
    setTrait(writer, boat, BoatTrait, { loaded: [4, 0], loose: [4, 0] });
    play(world, 10);
    expect(readTrait(boat, BoatTrait)).toMatchObject({ sailed: 1, stacked: 1 });
    expect(readCoins(world)).toBe(coins + 12);
});

it("sends the deckhand ashore for each twelve sold at the counter, and pays nothing more for the crate", async () => {
    const { world } = await openIsland();
    const counter = findCounter(world);
    setTrait(requireAuthority(world), counter, CounterTrait, { sold: 29 });
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed: 1,
        waitLeftSeconds: 300,
        asks: boatRows.map(() => 12),
        loaded: boatRows.map(() => 0),
    });
    const coins = readCoins(world);
    spawnIslander(world, "Deckhand", deckhandRoutines, deckhandSpot);
    expect(countCounterCrates(readTrait(counter, CounterTrait)!)).toBe(2);

    play(world, 3);
    //  Five bottles fill no crate, and the crates paid at the sale.
    expect(readTrait(counter, CounterTrait)?.fetched).toBe(24);
    expect(readCoins(world)).toBe(coins);
});

it("walks the deckhand over the gangplank to the counter's pile and back to the hatch", () => {
    const lines = describeRoutines(deckhandRoutines);
    expect(lines).toContain(
        `ashore: walk gangplank to foot to pile, face (${counterPileCentre[0]}, ${counterPileCentre[1]}), then collect`,
    );
    expect(lines).toContain(
        "collect: play pick-up for 2 s, do counter-crate-taken, then aboard",
    );
    expect(lines).toContain(
        "aboard: walk foot to gangplank to hatch, then stow",
    );
    expect(lines).toContain("stow: play set-down for 2 s, then back");
});

it("keeps the dock hand's crate on the dock while a crate of sold bottles waits at the counter", async () => {
    const { world } = await openIsland();
    setTrait(requireAuthority(world), findCounter(world), CounterTrait, {
        sold: 12,
    });
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: boatRows.map(() => 12),
        loaded: boatRows.map(() => 0),
    });
    const dockHand = spawnIslander(world, dockHandName, dockHandRoutines);
    play(world, 3);
    expect(readTrait(dockHand, NpcTrait)?.routine).toBe(DockHandRoutine.Await);
    spawnIslander(world, "Deckhand", deckhandRoutines, deckhandSpot);
    step(world, 1);
    expect(readTrait(dockHand, NpcTrait)?.routine).toBe(DockHandRoutine.Await);
});

it("piles no more than three crates at the counter, for an island that sold before the deckhand fetched", () => {
    expect(countCounterCrates({ sold: 500, fetched: 0 })).toBe(counterCrateCap);
    expect(countCounterCrates({ sold: 35, fetched: 12 })).toBe(1);
    //  The whole crates past the cap go with the first, and the eight
    //  bottles short of a crate stay for the next.
    const fetched = calculateFetchedBottles({ sold: 500, fetched: 0 });
    expect(countCounterCrates({ sold: 500, fetched })).toBe(
        counterCrateCap - 1,
    );
    expect((500 - fetched) % basketCapacity).toBe(500 % basketCapacity);
    expect(calculateFetchedBottles({ sold: 35, fetched: 12 })).toBe(24);
});

it("leaves a boat that is due off with the counter's crates still ashore", async () => {
    const { world } = await openIsland();
    const boat = findBoat(world)!;
    setTrait(requireAuthority(world), findCounter(world), CounterTrait, {
        sold: 24,
    });
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        sailed: 1,
        waitLeftSeconds: 0,
        asks: boatRows.map(() => 12),
        loaded: boatRows.map(() => 0),
    });
    const deckhand = spawnIslander(
        world,
        "Deckhand",
        deckhandRoutines,
        deckhandSpot,
    );
    step(world, 2);
    expect(readTrait(boat, BoatTrait)?.state).toBe(BoatState.Away);
    expect(readTrait(deckhand, NpcTrait)?.routine).toBe(DeckhandRoutine.Wait);
});

it("stands a presser idle while its press has no fruit, and back to the handle once it has", async () => {
    const { world } = await openIsland();
    join(world);
    const presser = hireBody(world, HelperJob.Presser, handleSpot(0), {
        routines: presserRoutines[0],
    });
    const readRoutine = () => readTrait(presser, NpcTrait)?.routine;
    play(world, 5);
    expect(readRoutine()).toBe(PresserRoutine.Rest);

    addCargo(
        requireAuthority(world),
        findWestHopper(world),
        Array(4).fill({ cargo: lime }),
    );
    play(world, 1);
    expect(readRoutine()).toBe(PresserRoutine.Work);
});

/** The events the islanders plugin sends `npc`'s routines from here on,
 *  read off its machine: a held body's walk ends within its step, so the
 *  routine it walks never shows between two steps. */
function recordSent(npc: Entity) {
    const machine = readTrait(npc, NpcMachineTrait)?.compiled?.machine;
    if (!machine) throw new Error("The NPC has no machine.");
    const send = vi.spyOn(machine, "send");
    return {
        read: () => send.mock.calls.map(([, , event]) => event),
        clear: () => send.mockClear(),
    };
}

/** A loaded orange picker of the west orange plot with nothing left to
 *  pick, standing by press 0's west hopper but out of its reach, so it
 *  waits there and unloads nothing until the test lets it. */
function placeOrangePicker(world: World) {
    const authority = requireAuthority(world);
    for (const tree of world.query(SocketTrait))
        if (countCargo(tree) > 0)
            removeCargo(authority, tree, { count: countCargo(tree) });
    const [x, y, z] = westHopperSpot(0);
    const picker = hireBody(world, HelperJob.Picker, [x - 1.45, y, z], {
        index: 1,
        routines: pickerRoutines[1],
    });
    addCargo(authority, picker, Array(12).fill({ cargo: orange }));
    play(world, 4);
    expect(readTrait(picker, NpcTrait)?.routine).toBe(PickerRoutine.Unload);
    return picker;
}

it("sends a picker waiting at a hopper its press stops taking its fruit at round to the hopper that does", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    const picker = placeOrangePicker(world);
    const sent = recordSent(picker);

    await setTwist(world, character, [0]);
    expect(sent.read()).toContain(
        readHaulEvent({ press: 0, side: HopperSide.East }),
    );
    expect(countCargo(picker)).toBe(12);
});

it("keeps a picker's basket while no hopper takes its fruit, and sends it once one does", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    const authority = requireAuthority(world);
    const picker = placeOrangePicker(world);
    const east = world
        .query(EastHopperTrait)
        .filter((entity) => readTrait(entity, EastHopperTrait)!.press < 2);
    for (const hopper of east)
        addCargo(authority, hopper, Array(12).fill({ cargo: orange }));
    //  Full spouts stop both presses, so their hoppers stay full.
    for (const spout of world.query(SpoutTrait))
        if (readTrait(spout, SpoutTrait)!.press < 2)
            addCargo(authority, spout, Array(12).fill({ cargo: limeJuice }));
    const sent = recordSent(picker);

    await setTwist(world, character, [1, 0]);
    play(world, 1);
    expect(sent.read()).toContain(unloadedEvent);
    expect(countCargo(picker)).toBe(12);

    //  Settled: no hopper takes oranges, so no haul goes out.
    sent.clear();
    play(world, 1);
    const haul = readHaulEvent({ press: 0, side: HopperSide.East });
    expect(sent.read()).not.toContain(haul);

    removeCargo(authority, east[0], { count: 12 });
    play(world, 1);
    expect(sent.read()).toContain(haul);
    expect(countCargo(picker)).toBe(12);
});

//  The vat, the crates and a full spout's bottles draw with no collider,
//  so a picker's walk itself must keep clear of them.

/** Metres a walk keeps from a full spout's bottle and from a vat's
 *  centre: a body's half width beside a bottle, and the barrel's. */
const bottleClearance = 0.35;
const vatClearance = 1.05;

/** Every bottle spot of a full spout at each press, a pack frame's
 *  eighteen. */
const fullSpouts: Spot[] = presses.flatMap(({ centre: [x, z] }) =>
    spoutBottleSpots.map(([spotX, , spotZ]): Spot => [
        x + spotX,
        plateau,
        z + spotZ,
    ]),
);
const vats: Spot[] = presses.map((_, press) => vatSpot(press));

/** The nearest a walk through `points`, from its second, comes to a
 *  bottle and to a vat. */
function measureClearance(points: Spot[]) {
    let bottle = Number.POSITIVE_INFINITY;
    let vat = Number.POSITIVE_INFINITY;
    for (let leg = 1; leg < points.length; leg++) {
        for (const spot of fullSpouts)
            bottle = Math.min(
                bottle,
                measureToSegment({
                    point: spot,
                    from: points[leg - 1],
                    to: points[leg],
                }),
            );
        for (const spot of vats)
            vat = Math.min(
                vat,
                measureToSegment({
                    point: spot,
                    from: points[leg - 1],
                    to: points[leg],
                }),
            );
    }
    return { bottle, vat };
}

const hopperSides = [HopperSide.West, HopperSide.East];

/** The press nearest plot `index` of the first `open`, which its
 *  picker serves. */
function findNearestPress(index: number, open: number) {
    const [x, z] = pickerPlots[index].centre;
    let nearest = 0;
    for (let press = 1; press < open; press++)
        if (
            Math.hypot(
                presses[press].centre[0] - x,
                presses[press].centre[1] - z,
            ) <
            Math.hypot(
                presses[nearest].centre[0] - x,
                presses[nearest].centre[1] - z,
            )
        )
            nearest = press;
    return nearest;
}

it("walks each picker to each hopper of its nearest press it unloads at clear of the vats and of full spouts' bottles", () => {
    for (const [index] of pickerPlots.entries())
        for (const open of [2, 3])
            for (const side of hopperSides) {
                //  A near-hopper plot's picker unloads west alone.
                if (nearHopperPlots.has(index) && side === HopperSide.East)
                    continue;
                const at = {
                    index,
                    press: findNearestPress(index, open),
                    side,
                };
                const { bottle, vat } = measureClearance(
                    Object.values(listHaulPoints(index, at)),
                );
                expect({
                    ...at,
                    bottle: bottle >= bottleClearance,
                    vat: vat >= vatClearance,
                }).toEqual({ ...at, bottle: true, vat: true });
            }
});

it("stands each picker a press's hopper takes on a spot of its own, in the hopper's reach", () => {
    for (const open of [2, 3])
        for (const side of hopperSides) {
            const stands = pickerPlots.map((_, index) => {
                const at = { press: findNearestPress(index, open), side };
                return { at, spot: listHaulPoints(index, at).hopper };
            });
            for (const [index, { at, spot }] of stands.entries()) {
                const [hopperX, , hopperZ] =
                    side === HopperSide.East
                        ? eastHopperSpot(at.press)
                        : westHopperSpot(at.press);
                expect({
                    index,
                    inReach:
                        Math.hypot(spot[0] - hopperX, spot[2] - hopperZ) <=
                        pressReach,
                }).toEqual({ index, inReach: true });
                for (const other of stands.slice(index + 1))
                    if (other.at.press === at.press)
                        expect(
                            Math.hypot(
                                spot[0] - other.spot[0],
                                spot[2] - other.spot[2],
                            ),
                        ).toBeGreaterThanOrEqual(0.9);
            }
        }
});

it("walks a picker on from one hopper of a press to its other clear of the vat and of a full spout's bottles", () => {
    for (const [press] of presses.entries())
        for (const side of hopperSides) {
            const start =
                side === HopperSide.East
                    ? westHopperSpot(press)
                    : eastHopperSpot(press);
            const { bottle, vat } = measureClearance([
                start,
                ...Object.values(listMovePoints(0, { press, side })),
            ]);
            expect({
                press,
                side,
                bottle: bottle >= bottleClearance,
                vat: vat >= vatClearance,
            }).toEqual({ press, side, bottle: true, vat: true });
        }
});
