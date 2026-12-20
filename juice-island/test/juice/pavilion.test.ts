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
    type Entity,
} from "@spawnite/engine/core";
import { addCargo, moveCargo, readCargo } from "@spawnite/engine/carrying";
import { TreasuryTrait } from "../../src/juice/stations";
import { citrusTwist, limeJuice, orangeJuice } from "../../src/juice/cargo";
import { findTreasury } from "../../src/juice/treasury";
import { BoatTrait, findBoat } from "../../src/dock/boat";
import { readBottleBook } from "../../src/juice/bottleBook";
import {
    readContributions,
    readIslandLog,
} from "../../src/records/islandRecord";
import { pavilionCrateSpot } from "../../src/land/layout";
import {
    barMarkup,
    checkAtPavilion,
    findPavilion,
    PavilionRefusal,
    pavilionProject,
    pavilionStages,
    PavilionTrait,
    readPavilion,
    readPavilionFilter,
    requireStageRows,
} from "../../src/juice/pavilion";
import {
    checkpoint,
    join,
    openIsland,
    standAt,
    stands,
    step,
    stepRendered,
    type World,
} from "../island";

//  The beach pavilion with no room: bottles walked into its crate fill a
//  stage's lines, a coin stage is paid whole from the treasury, each
//  stage builds the moment it is whole, and the finished bar buys
//  bottles at the counter's price and its markup. Every delivery outlives
//  a restart.

/** The island once its second boat has sailed, which opens the pavilion. */
async function openPavilion(saved: unknown = null) {
    const island = await openIsland(saved, 1_000_000);
    setTrait(
        requireAuthority(island.world),
        findBoat(island.world)!,
        BoatTrait,
        {
            sailed: 2,
            arrivesAtSeconds: 2_000_000,
        },
    );
    step(island.world);
    return island;
}

function give(world: World, character: Entity, juices: (typeof limeJuice)[]) {
    addCargo(
        requireAuthority(world),
        character,
        juices.map((cargo) => ({ cargo })),
    );
}

const limes = (count: number) => Array<typeof limeJuice>(count).fill(limeJuice);
const oranges = (count: number) =>
    Array<typeof orangeJuice>(count).fill(orangeJuice);

/** Walks `character` into the crate and holds it there a second. */
function deliver(world: World, character: Entity) {
    standAt(character, pavilionCrateSpot);
    step(world, 120);
}

function setCoins(world: World, coins: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
}

const readCoins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

/** Sets the stages built, and lets the scene render the crate's filter. */
async function setBuilt(world: World, built: number) {
    setTrait(requireAuthority(world), findPavilion(world)!, PavilionTrait, {
        built,
        delivered: [],
    });
    await stepRendered(world);
}

function pay(world: World, character: Entity, built: number) {
    const sender = findController(world, character)!;
    const sent = writeCommand(requireAuthority(world), sender, {
        command: pavilionProject.commands.payPavilionStage,
        payload: { built },
    });
    step(world);
    const result = findCommandResult(world, sender, sent);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

it("takes nothing and pays nothing before the second boat sails", async () => {
    const { world } = await openIsland(null, 1_000_000);
    const { character } = join(world);
    give(world, character, limes(3));
    deliver(world, character);

    expect(readCargo(character)).toHaveLength(3);
    expect(readPavilion(world)).toMatchObject({ built: 0, delivered: [] });
    expect(readPavilionFilter(readPavilion(world), false)).toBeUndefined();
});

it("clears the wreck with 24 plain bottles over three trips, keeping a blend and the 25th in the arms", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    give(world, character, [...limes(7), ...oranges(4), citrusTwist]);
    deliver(world, character);

    expect(readCargo(character)).toEqual([{ cargo: citrusTwist.name }]);
    expect(readPavilion(world)).toMatchObject({ built: 0, delivered: [11] });

    give(world, character, [...oranges(10), ...limes(1)]);
    deliver(world, character);
    give(world, character, limes(3));
    deliver(world, character);

    expect(readPavilion(world)).toMatchObject({ built: 1, delivered: [] });
    expect(readCargo(character)).toHaveLength(2);
    expect(readCargo(character)[0]).toEqual({ cargo: citrusTwist.name });
    expect(readContributions(world)).toEqual([
        { playerId: expect.any(String), name: "Ada", bottles: 0, given: 24 },
    ]);
    expect(readIslandLog(world).at(-1)).toMatchObject({
        action: "built",
        thing: "pavilion:0",
    });
});

it("pays a coin stage whole from the treasury, once, and refuses one the crew built first or cannot afford", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    await setBuilt(world, 1);
    const { coins } = pavilionStages[1].ask as { coins: number };

    setCoins(world, coins - 1);
    expect(pay(world, character, 1)).toEqual({
        accepted: false,
        reason: PavilionRefusal.TooPoor,
    });
    expect(pay(world, character, 0)).toEqual({
        accepted: false,
        reason: PavilionRefusal.StageChanged,
    });

    setCoins(world, coins + 5);
    expect(pay(world, character, 1)).toEqual({ accepted: true });
    expect(readCoins(world)).toBe(5);
    expect(readPavilion(world)?.built).toBe(2);
    expect(pay(world, character, 1)).toEqual({
        accepted: false,
        reason: PavilionRefusal.StageChanged,
    });
    expect(pay(world, character, 2)).toEqual({
        accepted: false,
        reason: PavilionRefusal.AsksBottles,
    });
    expect(readContributions(world)).toEqual([]);
});

it("fills the roof's lime line and then takes only oranges, lighting the crate for oranges alone", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    await setBuilt(world, 2);
    give(world, character, limes(12));
    deliver(world, character);
    give(world, character, limes(8));
    deliver(world, character);

    expect(readPavilion(world)?.delivered).toEqual([16]);
    expect(readCargo(character)).toHaveLength(4);
    expect(readPavilionFilter(readPavilion(world), true)).toEqual({
        cargo: [orangeJuice],
    });
});

it("keeps every delivered bottle and each giver's count across a restart mid-stage", async () => {
    const island = await openPavilion();
    const { character } = join(island.world);
    give(island.world, character, limes(7));
    deliver(island.world, character);
    const saved = checkpoint(island);
    stands.clear();

    const { world } = await openPavilion(saved);
    expect(readPavilion(world)).toMatchObject({ built: 0, delivered: [7] });
    expect(readContributions(world)[0]?.given).toBe(7);
});

it("buys any bottle at its price and the markup once the bar is open", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    await setBuilt(world, pavilionStages.length);
    setCoins(world, 0);
    give(world, character, [...limes(2), orangeJuice, citrusTwist]);
    deliver(world, character);

    expect(readCargo(character)).toEqual([]);
    expect(readCoins(world)).toBe(6 + 6 + 9 + 10 + 4 * barMarkup);
    expect(readPavilion(world)?.sold).toBe(4);
});

it("fills the bottle book from a sale at the open bar, and from no stage's delivery", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    give(world, character, limes(1));
    deliver(world, character);
    expect(readBottleBook(world)?.filled).toEqual([]);

    await setBuilt(world, pavilionStages.length);
    give(world, character, [orangeJuice]);
    deliver(world, character);
    expect(readBottleBook(world)?.filled.map((fill) => fill.slot)).toEqual([
        orangeJuice.name,
    ]);
});

it("refuses a golden bottle at a stage, keeping it in the arms with a line saying why", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    addCargo(requireAuthority(world), character, [
        { cargo: limeJuice, data: { golden: true } },
        { cargo: limeJuice },
    ]);
    deliver(world, character);

    expect(readCargo(character)).toEqual([
        { cargo: limeJuice.name, data: { golden: true } },
    ]);
    expect(readPavilion(world)).toMatchObject({ delivered: [1] });
    expect(
        checkAtPavilion({
            world,
            from: character,
            to: findPavilion(world)!,
            carrier: character,
            station: findPavilion(world)!,
            item: { cargo: limeJuice.name, data: { golden: true } },
            accepted: [],
        }),
    ).toMatchObject({
        detail: "A golden bottle sells for ten times its price at the counter.",
    });
});

it("throws for a stage whose two lines take one juice", () => {
    expect(() =>
        requireStageRows([
            {
                name: "Twice",
                picture: "pavilion-roof",
                ask: {
                    bottles: [
                        { juices: [limeJuice], count: 2 },
                        { juices: [limeJuice, orangeJuice], count: 2 },
                    ],
                },
            },
        ]),
    ).toThrow(/two lines of "Twice" take lime-juice/);
});

it("builds a bottle stage whose saved deliveries already meet a smaller ask", async () => {
    const { world } = await openPavilion();
    setTrait(requireAuthority(world), findPavilion(world)!, PavilionTrait, {
        delivered: [30],
    });
    step(world);
    expect(readPavilion(world)).toMatchObject({ built: 1, delivered: [] });
});

it("takes the one bottle a shared line still lacks from a lime and an orange moved together", async () => {
    const { world } = await openPavilion();
    const { character } = join(world);
    setTrait(requireAuthority(world), findPavilion(world)!, PavilionTrait, {
        delivered: [23],
    });
    await stepRendered(world);
    give(world, character, [limeJuice, orangeJuice]);
    moveCargo(requireAuthority(world), {
        from: character,
        to: findPavilion(world)!,
    });
    step(world);

    expect(readPavilion(world)).toMatchObject({ built: 1, delivered: [] });
    expect(readCargo(character)).toHaveLength(1);
});
