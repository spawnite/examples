// @vitest-environment node
import { expect, it } from "vitest";
import { requireAuthority, sendCommand, setTrait } from "@spawnite/engine/core";
import {
    createDevtoolsActionContext,
    setCreatorClaim,
} from "@spawnite/engine/testing";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { isSocketOpen } from "../../src/juice/chain";
import {
    readJuicery,
    countPlantedTrees,
    findJuicery,
    readHelpers,
} from "../../src/juice/stations";
import { readIslandLevel, JuiceryTrait } from "../../src/juice/upgrades";
import { readTreasury } from "../../src/juice/treasury";
import { HelpersTrait, mostWorkers } from "../../src/workers/helpers";
import { playtestActions } from "../../src/devtools/playtestActions";
import { sockets } from "../../src/land/layout";
import { join, openBareIsland, step, type World } from "../island";

//  The devtools' playtest steps, as `spawnite play action` runs them by
//  name, on an island played alone whose page holds the creator's grant.

/** Runs the action `name` with the context a page played alone gives,
 *  stepping the island until its command settles. */
async function run(world: World, name: string) {
    const action = playtestActions.find((one) => one.name === name);
    if (!action) throw new Error(`no ${name} action`);
    const context = createDevtoolsActionContext(world, {
        send: (handle, payload, ...options) =>
            sendCommand(world, handle, payload, ...options),
    });
    let outcome: { said: string | void } | { error: Error } | undefined;
    Promise.resolve(action.run(context)).then(
        (said) => (outcome = { said }),
        (error: Error) => (outcome = { error }),
    );
    for (let steps = 0; steps < 20 && !outcome; steps++) {
        step(world);
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (!outcome) throw new Error(`${name} never settled.`);
    return outcome;
}

async function openAsCreator() {
    const island = await openBareIsland();
    const { player } = join(island.world);
    setCreatorClaim(island.world, player, true);
    step(island.world);
    return island.world;
}

it("stages the core frame: the east side and its press bought, every open socket planted", async () => {
    const world = await openAsCreator();

    expect(await run(world, "Core frame")).toEqual({
        said: expect.stringContaining("trees"),
    });

    const juicery = findJuicery(world)?.get(JuiceryTrait);
    expect(juicery).toMatchObject({
        orangeOrchard: true,
        northEastLimes: true,
        eastOranges: true,
        southEastPlot: true,
        secondPress: true,
        mangoOrchard: false,
        thirdPress: false,
    });
    const open = sockets.filter((_, index) => isSocketOpen(juicery, index));
    expect(countPlantedTrees(world)).toBe(open.length);
    expect(readTreasury(world)?.coins).toBe(411);
});

it("gives the core frame two workers on a fresh island, and keeps the more an island already bought", async () => {
    const fresh = await openAsCreator();
    await run(fresh, "Core frame");
    expect(readHelpers(fresh)?.workers).toBe(2);

    const staffed = await openAsCreator();
    setTrait(
        requireAuthority(staffed),
        staffed.query(HelpersTrait)[0],
        HelpersTrait,
        { workers: mostWorkers },
    );
    await run(staffed, "Core frame");
    expect(readHelpers(staffed)?.workers).toBe(mostWorkers);
});

it("moors a boat with a large order and the longest wait a boat holds", async () => {
    const world = await openAsCreator();

    expect(await run(world, "Moor the boat")).toEqual({
        said: expect.stringContaining("moored"),
    });

    const boat = findBoat(world)?.get(BoatTrait);
    expect(boat).toMatchObject({
        state: BoatState.Moored,
        asks: [400, 300, 0, 0, 0, 0, 0],
        loaded: [0, 0, 0, 0, 0, 0, 0],
        waitLeftSeconds: 65535,
        stacked: 4,
    });
    //  Its dock stands: the action opens level 3 on a fresh island.
    expect(readIslandLevel(readJuicery(world))).toBe(3);
});

it("casts the moored boat off, so it sails out as a loaded one does", async () => {
    const world = await openAsCreator();
    await run(world, "Moor the boat");

    expect(await run(world, "Cast the boat off")).toEqual({
        said: expect.stringContaining("sails"),
    });

    expect(findBoat(world)?.get(BoatTrait)).toMatchObject({
        state: BoatState.Away,
        sailed: 1,
    });
});

it("refuses to cast off while no boat is moored", async () => {
    const world = await openAsCreator();

    expect(await run(world, "Cast the boat off")).toEqual({
        error: new Error("The island refused it: not-moored."),
    });
});

it("refuses a player who is not the game's creator", async () => {
    const island = await openBareIsland();
    join(island.world);
    step(island.world);

    expect(await run(island.world, "Core frame")).toEqual({
        error: new Error("Only the game's creator can do that"),
    });
});
