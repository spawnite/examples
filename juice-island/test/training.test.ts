// @vitest-environment node
import { Vector3 } from "three";
import { expect, it } from "vitest";
import {
    addTrait,
    CommandStatus,
    findCommandResult,
    findController,
    MovementTrait,
    readTrait,
    requireAuthority,
    setTrait,
    spawnNpc,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addCargo,
    addCarrier,
    CargoStoreTrait,
    CarrierTrait,
    countCargo,
} from "@spawnite/engine/carrying";
import { dropPlayer } from "@spawnite/engine/testing";
import { chain, TrainingRefusal } from "../src/juice/chain";
import {
    findPressPart,
    HandleTrait,
    TreasuryTrait,
} from "../src/juice/stations";
import { lime, limeJuice } from "../src/juice/cargo";
import { bottleSeconds } from "../src/juice/recipes";
import { findHopper } from "../src/juice/hoppers";
import { findTreasury } from "../src/juice/treasury";
import {
    HelperJob,
    HelpersTrait,
    HelperTrait,
    HelperTraining,
    HopperSide,
    hireSpeed,
    trainedCapacity,
    trainedSpeed,
    trainingPrices,
    type Helpers,
} from "../src/workers/helpers";
import { describeAction } from "../src/hud/islandLog";
import { IslandAction, readIslandLog } from "../src/records/islandRecord";
import { handleSpot, plateau, spoutSpot, type Spot } from "../src/land/layout";
import {
    checkpoint,
    join,
    openIsland,
    play,
    standAt,
    step,
    stepRendered,
    type World,
} from "./island";

//  Each helper job's one training, bought from the treasury for every hire
//  of the job: a carrier's capacity or speed, and the presser's batch
//  prep, which runs its press a quarter faster. A player keeps the handle
//  and the spout before any hire.

function buyTraining(
    world: World,
    character: Entity,
    job: HelperJob,
    training: HelperTraining,
) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: chain.commands.buyHelperTraining,
        payload: { job, training },
    });
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

function setCoins(world: World, coins: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
}

const readCoins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

const findHelpers = (world: World) => world.query(HelpersTrait)[0];

/** Writes the hires straight into the island's record, as the shop's
 *  hires would. */
function setHired(world: World, hired: Partial<Helpers>) {
    setTrait(requireAuthority(world), findHelpers(world), HelpersTrait, hired);
}

/** A hired islander of `job` standing at `at`, as its `Npc` spawns one. */
function hireBody(world: World, job: HelperJob, at: Spot, index = 0) {
    const authority = requireAuthority(world);
    const body = spawnNpc(authority, {
        name: job,
        position: new Vector3(...at),
    });
    if (job !== HelperJob.Presser)
        addCarrier(authority, body, { capacity: 12 });
    addTrait(authority, body, HelperTrait, { job, index });
    standAt(body, at);
    return body;
}

const findWestHopper = (world: World) =>
    findHopper(world, { press: 0, side: HopperSide.West })!;
const findSpout = (world: World) =>
    findPressPart(world, { part: "spout", press: 0 })!;
const findHandle = (world: World) =>
    findPressPart(world, { part: "handle", press: 0 })!;

/** Beside the west press, out of its handle's and its spout's reach. */
const besidePress: Spot = [-5, plateau, -6];

it("buys a job's training from the treasury, writes it to the log and keeps it through a restart", async () => {
    const island = await openIsland();
    const { world } = island;
    const { character } = join(world);
    setHired(world, { bottlers: 1 });
    setCoins(world, 1000);

    expect(
        buyTraining(world, character, HelperJob.Bottler, HelperTraining.Speed),
    ).toEqual({ accepted: true });
    expect(readCoins(world)).toBe(1000 - trainingPrices[HelperJob.Bottler]);
    const [entry] = readIslandLog(world);
    expect(entry).toMatchObject({ action: IslandAction.Trained });
    expect(describeAction(entry)).toBe("trained the bottlers in quick feet");

    const next = await openIsland(checkpoint(island));
    step(next.world);
    expect(readTrait(findHelpers(next.world), HelpersTrait)).toMatchObject({
        bottlerTraining: HelperTraining.Speed,
        pickerTraining: HelperTraining.None,
    });
});

it("refuses a training for a job nobody holds, one not of its job, a second for one job and one the treasury cannot pay", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setCoins(world, 10_000);
    const train = (job: HelperJob, training: HelperTraining) =>
        buyTraining(world, character, job, training);

    expect(train(HelperJob.Picker, HelperTraining.Capacity)).toEqual({
        accepted: false,
        reason: TrainingRefusal.NotHired,
    });
    setHired(world, { pickedPlots: 1, pressers: 1 });
    expect(train(HelperJob.Presser, HelperTraining.Speed)).toEqual({
        accepted: false,
        reason: TrainingRefusal.WrongJob,
    });
    expect(train(HelperJob.Picker, HelperTraining.None)).toEqual({
        accepted: false,
        reason: TrainingRefusal.WrongJob,
    });
    expect(train(HelperJob.Picker, HelperTraining.Capacity)).toEqual({
        accepted: true,
    });
    expect(train(HelperJob.Picker, HelperTraining.Speed)).toEqual({
        accepted: false,
        reason: TrainingRefusal.Trained,
    });
    setCoins(world, 10);
    expect(train(HelperJob.Presser, HelperTraining.BatchPrep)).toEqual({
        accepted: false,
        reason: TrainingRefusal.TooPoor,
    });
    expect(readCoins(world)).toBe(10);
});

it("gives every bottler the pack frame's load, keeping the bottles one already holds", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setHired(world, { bottlers: 1 });
    setCoins(world, 1000);
    const bottler = hireBody(world, HelperJob.Bottler, besidePress);
    addCargo(
        requireAuthority(world),
        bottler,
        Array(7).fill({ cargo: limeJuice }),
    );

    buyTraining(world, character, HelperJob.Bottler, HelperTraining.Capacity);
    step(world);
    expect(readTrait(bottler, CarrierTrait)?.capacity).toBe(trainedCapacity);
    expect(countCargo(bottler)).toBe(7);
});

it("walks every picker at quick feet's speed once trained, and a hire at its own before", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setHired(world, { pickedPlots: 1 });
    setCoins(world, 1000);
    const picker = hireBody(world, HelperJob.Picker, besidePress);
    step(world);
    expect(readTrait(picker, MovementTrait)?.speed).toBe(hireSpeed);

    buyTraining(world, character, HelperJob.Picker, HelperTraining.Speed);
    step(world);
    expect(readTrait(picker, MovementTrait)?.speed).toBe(trainedSpeed);
});

/** Fruit in the west press, and its presser hired and trained. */
async function openPreppedPress() {
    const island = await openIsland();
    const { world } = island;
    const { character } = join(world);
    setHired(world, { pressers: 1 });
    setCoins(world, 1000);
    buyTraining(world, character, HelperJob.Presser, HelperTraining.BatchPrep);
    addCargo(
        requireAuthority(world),
        findWestHopper(world),
        Array(4).fill({ cargo: lime }),
    );
    return { world, character };
}

it("presses a quarter faster at a trained presser's press, wherever the presser stands", async () => {
    const { world } = await openPreppedPress();
    hireBody(world, HelperJob.Presser, besidePress);
    step(world);

    play(world, (bottleSeconds / 1.25) * 0.97);
    expect(countCargo(findSpout(world))).toBe(0);
    play(world, (bottleSeconds / 1.25) * 0.06);
    expect(countCargo(findSpout(world))).toBe(1);
});

it("presses two and a half times as fast while a player holds a prepped press's handle", async () => {
    const { world, character } = await openPreppedPress();
    standAt(character, handleSpot(0));
    step(world);

    play(world, (bottleSeconds / 2.5) * 0.97);
    expect(countCargo(findSpout(world))).toBe(0);
    play(world, (bottleSeconds / 2.5) * 0.06);
    expect(countCargo(findSpout(world))).toBe(1);
});

it("gives a press's handle to a player who steps up to its presser", async () => {
    const { world } = await openIsland();
    const { character } = join(world, { at: [0, plateau, 30] });
    const presser = hireBody(world, HelperJob.Presser, handleSpot(0));
    step(world, 2);
    expect(readTrait(findHandle(world), HandleTrait)?.holder).toBe(presser);

    standAt(character, handleSpot(0));
    step(world, 2);
    expect(readTrait(findHandle(world), HandleTrait)?.holder).toBe(character);

    standAt(character, [0, plateau, 30]);
    step(world, 2);
    expect(readTrait(findHandle(world), HandleTrait)?.holder).toBe(presser);
});

it("leaves a spout's bottles to a player standing at it, before its bottler", async () => {
    const { world } = await openIsland();
    const { character } = join(world, { at: spoutSpot(0) });
    standAt(character, spoutSpot(0));
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    addCargo(
        requireAuthority(world),
        findSpout(world),
        Array(3).fill({ cargo: limeJuice }),
    );
    play(world, 1);

    expect(countCargo(bottler)).toBe(0);
    expect(countCargo(character)).toBe(3);
});

it("holds 18 bottles at every spout once the bottlers carry the pack frame", async () => {
    const { world } = await openIsland();
    const { character } = join(world);
    setHired(world, { bottlers: 1 });
    setCoins(world, 1000);
    expect(readTrait(findSpout(world), CargoStoreTrait)?.capacity).toBe(12);

    buyTraining(world, character, HelperJob.Bottler, HelperTraining.Capacity);
    await stepRendered(world);
    expect(readTrait(findSpout(world), CargoStoreTrait)?.capacity).toBe(
        trainedCapacity,
    );
});

it("refuses to open an island whose save gives a job a training that is not its own", async () => {
    const island = await openIsland();
    const { world } = island;
    join(world);
    //  The trait's type holds any training; only the shop's command checks
    //  a training against its job, so a save can carry one it never sent.
    setHired(world, {
        pressers: 1,
        presserTraining: HelperTraining.Capacity,
    });
    step(world);

    await expect(openIsland(checkpoint(island))).rejects.toThrow(
        /presser job in capacity/,
    );
});

it("leaves a spout to a player whose body reaches it, feet a step outside its reach", async () => {
    const { world } = await openIsland();
    const [x, y, z] = spoutSpot(0);
    const beside: Spot = [x + 1.1, y, z];
    const { character } = join(world, { at: beside });
    standAt(character, beside);
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    addCargo(
        requireAuthority(world),
        findSpout(world),
        Array(3).fill({ cargo: limeJuice }),
    );
    play(world, 1);

    expect(countCargo(bottler)).toBe(0);
});

it("lets a bottler take a spout's bottles once the player standing there disconnects", async () => {
    const { world } = await openIsland();
    join(world, { at: [0, plateau, 30], name: "Ben" });
    const ada = join(world, { at: spoutSpot(0) });
    standAt(ada.character, spoutSpot(0));
    const bottler = hireBody(world, HelperJob.Bottler, spoutSpot(0));
    dropPlayer(world, ada.player);
    addCargo(
        requireAuthority(world),
        findSpout(world),
        Array(3).fill({ cargo: limeJuice }),
    );
    play(world, 1);

    expect(countCargo(bottler)).toBe(3);
});
