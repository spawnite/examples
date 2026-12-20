// @vitest-environment node
import { expect, it } from "vitest";
import {
    CommandStatus,
    findCommandResult,
    findController,
    readTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    WorldStanding,
    type Entity,
} from "@spawnite/engine/core";
import { setHeldWorld, setWorldStanding } from "@spawnite/engine/testing";
import {
    chain,
    HireRefusal,
    PlantRefusal,
    IslandUpgradeRefusal,
    RecipeRefusal,
    TrainingRefusal,
} from "../src/juice/chain";
import { TreasuryTrait } from "../src/juice/stations";
import { IslandUpgrade, Recipe } from "../src/juice/recipes";
import { calculateTreePrice } from "../src/juice/upgrades";
import { findTreasury } from "../src/juice/treasury";
import {
    calculateHirePrice,
    HelperJob,
    HelperTraining,
} from "../src/workers/helpers";
import { sockets } from "../src/land/layout";
import { PavilionRefusal, pavilionProject } from "../src/juice/pavilion";
import { join, openIsland, openingSockets, step, type World } from "./island";

//  What a visitor may spend: nothing of a player's island, where the
//  owner and the crew spend, and the treasury of a public island, which
//  the game's creator owns and no player does.

type Command = Parameters<typeof writeCommand>[2];

/** Sends `command` from the character's page, steps, and answers how the
 *  room settled it. */
function send(world: World, character: Entity, command: Command) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, command);
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

/** A funded island held as a player's or a public one, with a visitor's
 *  character on it. */
async function visit(isPublic: boolean) {
    const { world } = await openIsland();
    setHeldWorld(world, { isCreatorOwned: isPublic });
    const { player, character } = join(world);
    setWorldStanding(world, player, WorldStanding.Visitor);
    step(world);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 10_000,
    });
    const coins = () => readTrait(findTreasury(world)!, TreasuryTrait)?.coins;
    return { world, character, coins };
}

const socket = sockets.findIndex((_, index) => !openingSockets.includes(index));

/** Each of the island's spending commands, with what it sends. */
const spending: Command[] = [
    {
        command: chain.commands.plantTree,
        payload: {
            socket,
            price: calculateTreePrice(openingSockets.length),
        },
    },
    {
        command: chain.commands.buyIslandUpgrade,
        payload: { upgrade: IslandUpgrade.FasterHandle },
    },
    {
        command: chain.commands.hireHelper,
        payload: {
            job: HelperJob.Picker,
            place: 0,
            price: calculateHirePrice(HelperJob.Picker, 0),
        },
    },
    //  After the hire, since a job's training waits for its first hire.
    {
        command: chain.commands.buyHelperTraining,
        payload: { job: HelperJob.Picker, training: HelperTraining.Capacity },
    },
    {
        command: chain.commands.setPressRecipe,
        payload: { press: 0, recipe: Recipe.Plain },
    },
    {
        command: pavilionProject.commands.payPavilionStage,
        payload: { built: 0 },
    },
];

it("refuses a visitor every purchase, hire, training and recipe on a player's island, and spends nothing", async () => {
    const { world, character, coins } = await visit(false);

    expect(
        spending.map((command) => send(world, character, command).reason),
    ).toEqual([
        PlantRefusal.Visitor,
        IslandUpgradeRefusal.Visitor,
        HireRefusal.Visitor,
        TrainingRefusal.Visitor,
        RecipeRefusal.Visitor,
        PavilionRefusal.Visitor,
    ]);
    expect(coins()).toBe(10_000);
});

it("lets a visitor plant, buy, hire, train and set a recipe from a public island's treasury", async () => {
    const { world, character, coins } = await visit(true);

    expect(spending.map((command) => send(world, character, command))).toEqual([
        { accepted: true },
        { accepted: true },
        { accepted: true },
        { accepted: true },
        { accepted: true },
        //  Past the visitor's guard to the pavilion's own: it opens
        //  once the second boat sails.
        { accepted: false, reason: PavilionRefusal.Unopened },
    ]);
    expect(coins()).toBeLessThan(10_000);
});
