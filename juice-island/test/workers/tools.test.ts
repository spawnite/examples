// @vitest-environment node
import { expect, it } from "vitest";
import { addPlayer } from "@spawnite/engine/testing";
import {
    readTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addCargo, CarrierTrait, countCargo } from "@spawnite/engine/carrying";
import { findPressPart } from "../../src/juice/stations";
import { lime } from "../../src/juice/cargo";
import { bottleSeconds } from "../../src/juice/recipes";
import { findHopper } from "../../src/juice/hoppers";
import {
    HelpersTrait,
    HelperTraining,
    HeldToolTrait,
    HopperSide,
    IslandTool,
    OrderKind,
    toolSeconds,
    trainedCapacity,
} from "../../src/workers/helpers";
import { handleSpot, plateau } from "../../src/land/layout";
import { readHomeSpot } from "../../src/workers/workplaces";
import { toolRack } from "../../src/workers/tools";
import {
    openIsland,
    play,
    sendOrder,
    spawnWorker,
    standAt,
    step,
    wait,
    type World,
} from "../island";

//  The tool rack, a free loan for every player: a tap lends the island's
//  hands the big basket, 18 a trip, or the prep knife, which preps a press
//  whose handle a worker holds, each for three minutes, one at a time.

async function openRack() {
    const { world } = await openIsland();
    const player = addPlayer(world, { name: "Ada" });
    const workers = [
        spawnWorker(world, 0, readHomeSpot(0)),
        spawnWorker(world, 1, [0, plateau, 30]),
    ];
    step(world);
    return { world, player, workers };
}

function lend(world: World, player: PlayerEntity, tool: IslandTool) {
    writeCommand(requireAuthority(world), player, {
        command: toolRack.commands.lendTool,
        payload: { tool },
    });
    step(world);
}

const readCapacity = (worker: Entity) =>
    readTrait(worker, CarrierTrait)?.capacity;

it("lends every worker the big basket, 18 a trip, and 12 again once its three minutes run out", async () => {
    const { world, player, workers } = await openRack();
    lend(world, player, IslandTool.BigBasket);

    for (const worker of workers) {
        expect(readTrait(worker, HeldToolTrait)?.tool).toBe(
            IslandTool.BigBasket,
        );
        expect(readCapacity(worker)).toBe(trainedCapacity);
    }
    wait(world, toolSeconds - 1);
    expect(readCapacity(workers[0])).toBe(trainedCapacity);
    wait(world, 2);
    expect(readCapacity(workers[0])).toBe(12);
    expect(workers[0].has(HeldToolTrait)).toBe(false);
});

it("keeps a big basket's load past its end, taking no more until it holds fewer", async () => {
    const { world, player, workers } = await openRack();
    lend(world, player, IslandTool.BigBasket);
    addCargo(
        requireAuthority(world),
        workers[0],
        Array(15).fill({ cargo: lime }),
    );
    wait(world, toolSeconds + 1);

    expect(countCargo(workers[0])).toBe(15);
    expect(
        addCargo(requireAuthority(world), workers[0], { cargo: lime }).count,
    ).toBe(0);
});

it("swaps the workers' tool for the other, and restarts a tool lent again", async () => {
    const { world, player, workers } = await openRack();
    lend(world, player, IslandTool.BigBasket);
    lend(world, player, IslandTool.PrepKnife);

    expect(readTrait(workers[0], HeldToolTrait)?.tool).toBe(
        IslandTool.PrepKnife,
    );
    expect(readCapacity(workers[0])).toBe(12);

    wait(world, toolSeconds - 10);
    lend(world, player, IslandTool.PrepKnife);
    wait(world, 20);
    expect(readTrait(workers[0], HeldToolTrait)?.tool).toBe(
        IslandTool.PrepKnife,
    );
});

/** Fruit in the west press. */
function fillWestPress(world: World) {
    addCargo(
        requireAuthority(world),
        findHopper(world, { press: 0, side: HopperSide.West })!,
        Array(4).fill({ cargo: lime }),
    );
}

const countBottles = (world: World) =>
    countCargo(findPressPart(world, { part: "spout", press: 0 })!);

/** A worker sent to hold the west press's handle, standing at it. */
function holdWestHandle(world: World, player: PlayerEntity, worker: Entity) {
    fillWestPress(world);
    step(world);
    expect(sendOrder(world, player, OrderKind.Hold, 0)).toEqual({
        accepted: true,
    });
    standAt(worker, handleSpot(0));
    step(world);
}

it("preps a press while a worker with the prep knife holds its handle", async () => {
    const { world, player, workers } = await openRack();
    lend(world, player, IslandTool.PrepKnife);
    holdWestHandle(world, player, workers[0]);

    play(world, (bottleSeconds / 2.5) * 0.97);
    expect(countBottles(world)).toBe(0);
    play(world, (bottleSeconds / 2.5) * 0.06);
    expect(countBottles(world)).toBe(1);
});

it("runs a press with a prep knife at its handle and a trained presser a quarter faster, not more", async () => {
    const { world, player, workers } = await openRack();
    setTrait(
        requireAuthority(world),
        world.query(HelpersTrait)[0],
        HelpersTrait,
        { pressers: 1, presserTraining: HelperTraining.BatchPrep },
    );
    lend(world, player, IslandTool.PrepKnife);
    holdWestHandle(world, player, workers[0]);

    play(world, (bottleSeconds / 2.5) * 0.97);
    expect(countBottles(world)).toBe(0);
    play(world, (bottleSeconds / 2.5) * 0.06);
    expect(countBottles(world)).toBe(1);
});
