// @vitest-environment node
import { readFileSync } from "node:fs";
import { topLevel } from "../src/land/levels";
import { addPlayer } from "@spawnite/engine/testing";
import { join as joinPath } from "node:path";
import { expect, it } from "vitest";
import {
    CommandStatus,
    defineSave,
    findCommandResult,
    findController,
    readTrait,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    chain,
    isSocketOpen,
    PlantRefusal,
    IslandUpgradeRefusal,
    findNearestEmptySocket,
} from "../src/juice/chain";
import {
    countPlantedTrees,
    findSocket,
    readJuicery,
    SocketTrait,
    TreasuryTrait,
} from "../src/juice/stations";
import { IslandUpgrade } from "../src/juice/recipes";
import {
    calculateTreePrice,
    JuiceryTrait,
    islandUpgrades,
} from "../src/juice/upgrades";
import { countOpenPresses } from "../src/juice/hoppers";
import { findTreasury } from "../src/juice/treasury";
import { saleSites } from "../src/land/forSale";
import { game } from "../src/tapGame";
import { describeAction, readActionPicture } from "../src/hud/islandLog";
import { readIslandLog } from "../src/records/islandRecord";
import { PlotCrop, presses, sockets } from "../src/land/layout";
import { findGroundTarget, TapKind } from "../src/controls/tap";
import {
    checkpoint,
    join,
    openBareIsland,
    openBareIslandAt,
    step,
    stepRendered,
    type Saved,
    type World,
} from "./island";

//  The east side, bought before it stands: a fresh island opens with its
//  three east plots and the east press for sale, each bought once from
//  the treasury, and an island saved before they were for sale keeps each
//  east plot that holds a tree, and its east press.

/** Sends `command` from the character's page, steps, and answers how the
 *  room settled it. */
function send(
    world: World,
    character: Entity,
    sent: Pick<Parameters<typeof writeCommand>[2], "command" | "payload">,
) {
    const sender = findController(world, character)!;
    const id = writeCommand(requireAuthority(world), sender, sent);
    step(world);
    const result = findCommandResult(world, sender, id);
    return result?.status === CommandStatus.Refused
        ? { accepted: false, reason: result.reason }
        : { accepted: result?.status === CommandStatus.Accepted };
}

function buy(world: World, character: Entity, upgrade: IslandUpgrade) {
    return send(world, character, {
        command: chain.commands.buyIslandUpgrade,
        payload: { upgrade },
    });
}

function plant(world: World, character: Entity, socket: number) {
    return send(world, character, {
        command: chain.commands.plantTree,
        payload: {
            socket,
            price: calculateTreePrice(countPlantedTrees(world)),
        },
    });
}

/** The socket standing at `x`, `z`. */
function findSpot(x: number, z: number) {
    return sockets.findIndex(({ spot }) => spot[0] === x && spot[1] === z);
}

const coins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

function fill(world: World, amount: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: amount,
    });
}

/** A socket in the north-east limes, the east oranges and the south-east
 *  plot, and one in the west limes. */
const northEastLime = findSpot(10, -13);
const eastOrange = findSpot(10, -2);
const southEast = findSpot(10, 9);
const westLime = findSpot(-10, -2);

it("opens a fresh island with each east plot for sale and its sockets closed", async () => {
    const { world } = await openBareIslandAt(topLevel);
    step(world);
    expect(readJuicery(world)).toMatchObject({
        northEastLimes: false,
        eastOranges: false,
        southEastPlot: false,
    });
    const juicery = readJuicery(world);
    expect(isSocketOpen(juicery, northEastLime)).toBe(false);
    expect(isSocketOpen(juicery, southEast)).toBe(false);
    expect(isSocketOpen(juicery, westLime)).toBe(true);
    //  The shop's nearest empty lime socket to the east plots is a west one.
    const nearest = findNearestEmptySocket(world, {
        from: { x: 16, z: -11 },
        fruit: PlotCrop.Lime,
    });
    expect(sockets[nearest!].spot[0]).toBeLessThan(0);
});

it("refuses a tree in an east plot before the island buys it, and plants one after", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const { character } = join(world);
    step(world);
    fill(world, 5000);
    expect(plant(world, character, northEastLime)).toEqual({
        accepted: false,
        reason: PlantRefusal.Locked,
    });
    expect(coins(world)).toBe(5000);

    const { price } = islandUpgrades[IslandUpgrade.NorthEastLimes];
    expect(buy(world, character, IslandUpgrade.NorthEastLimes)).toEqual({
        accepted: true,
    });
    expect(coins(world)).toBe(5000 - price);
    expect(readJuicery(world)?.northEastLimes).toBe(true);
    expect(buy(world, character, IslandUpgrade.NorthEastLimes)).toEqual({
        accepted: false,
        reason: IslandUpgradeRefusal.Owned,
    });
    expect(coins(world)).toBe(5000 - price);

    expect(plant(world, character, northEastLime)).toEqual({ accepted: true });
    expect(
        readTrait(findSocket(world, northEastLime)!, SocketTrait)?.planted,
    ).toBe(true);
    //  The other east plots stay for sale.
    expect(plant(world, character, southEast)).toEqual({
        accepted: false,
        reason: PlantRefusal.Locked,
    });
});

it("sells the east oranges only once the orange orchard is open", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const { character } = join(world);
    step(world);
    fill(world, 5000);
    expect(buy(world, character, IslandUpgrade.EastOranges)).toEqual({
        accepted: false,
        reason: IslandUpgradeRefusal.Locked,
    });
    expect(buy(world, character, IslandUpgrade.OrangeOrchard)).toEqual({
        accepted: true,
    });
    //  The orange orchard opens the west oranges alone.
    expect(isSocketOpen(readJuicery(world), eastOrange)).toBe(false);
    expect(buy(world, character, IslandUpgrade.EastOranges)).toEqual({
        accepted: true,
    });
    expect(plant(world, character, eastOrange)).toEqual({ accepted: true });
});

it("opens an island saved before the east side was for sale with each east plot that holds a tree bought", async () => {
    //  Saved before this change: three west trees and two in the
    //  north-east limes, with the east oranges and the south-east plot
    //  empty.
    const saved: Saved = JSON.parse(
        readFileSync(
            joinPath(
                import.meta.dirname,
                "fixtures/island-before-east-sale.json",
            ),
            "utf8",
        ),
    );
    const { world } = await openBareIsland(saved, 1_800_000_000);
    step(world);
    expect(readJuicery(world)).toMatchObject({
        orangeOrchard: true,
        northEastLimes: true,
        eastOranges: false,
        southEastPlot: false,
        secondPress: true,
    });
    for (const socket of [northEastLime, findSpot(14, -9), westLime])
        expect(
            readTrait(findSocket(world, socket)!, SocketTrait)?.planted,
        ).toBe(true);
    expect(countPlantedTrees(world)).toBe(5);
});

it("logs an east plot's purchase by its card's name and picture", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const { character } = join(world);
    step(world);
    fill(world, 5000);
    buy(world, character, IslandUpgrade.NorthEastLimes);
    const [entry] = readIslandLog(world).slice(-1);
    expect(describeAction(entry)).toBe("bought the north-east limes");
    expect(readActionPicture(entry)).toBe("plot-for-sale");
});

it("offers no planting at an east plot's socket until the island buys it: a tap there offers the land", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const player = addPlayer(world, { name: "Ada" });
    await stepRendered(world);
    const tapAt = (socket: number) => {
        const [x, z] = sockets[socket].spot;
        return findGroundTarget(world, { x, z })?.kind;
    };
    expect(tapAt(westLime)).toBe(TapKind.Socket);
    expect(tapAt(northEastLime)).toBe(TapKind.Sale);

    fill(world, 5000);
    writeCommand(requireAuthority(world), player, {
        command: chain.commands.buyIslandUpgrade,
        payload: { upgrade: IslandUpgrade.NorthEastLimes },
    });
    await stepRendered(world);
    expect(tapAt(northEastLime)).toBe(TapKind.Socket);
});

it("opens a fresh island with the west press alone and the east press's site for sale, which the third press needs first", async () => {
    const { world } = await openBareIslandAt(topLevel);
    const { character } = join(world);
    await stepRendered(world);
    const [eastX, eastZ] = presses[1].centre;
    const tapEast = () => findGroundTarget(world, { x: eastX, z: eastZ });
    expect(countOpenPresses(readJuicery(world))).toBe(1);
    const sale = tapEast();
    expect(sale?.kind).toBe(TapKind.Sale);
    expect(saleSites[sale!.index].purchase).toBe(IslandUpgrade.SecondPress);
    expect(islandUpgrades[IslandUpgrade.SecondPress].price).toBe(120);

    fill(world, 1000);
    expect(buy(world, character, IslandUpgrade.ThirdPress)).toEqual({
        accepted: false,
        reason: IslandUpgradeRefusal.Locked,
    });
    expect(buy(world, character, IslandUpgrade.SecondPress)).toEqual({
        accepted: true,
    });
    expect(coins(world)).toBe(1000 - 120);
    await stepRendered(world);
    //  Its hut stands where the sign stood, and a tap there is the press's.
    expect(tapEast()).toEqual({ kind: TapKind.Press, index: 1 });
    expect(countOpenPresses(readJuicery(world))).toBe(2);
    expect(buy(world, character, IslandUpgrade.ThirdPress)).toEqual({
        accepted: true,
    });
    expect(countOpenPresses(readJuicery(world))).toBe(3);
});

it("opens an island saved before the east press was for sale with it bought", async () => {
    //  The game as version 3 of the Juicery's save kept its records, which
    //  every island opened with the east press standing.
    const versionThree = {
        ...game,
        worldSaves: {
            ...game.worldSaves,
            juicery: defineSave({
                scopes: ["world"],
                each: JuiceryTrait,
                version: 3,
                migrations: {
                    2: (saved: unknown) => saved,
                    3: (saved: unknown) => saved,
                },
            }),
        },
    };
    const first = await openBareIslandAt(
        topLevel,
        null,
        undefined,
        versionThree,
    );
    step(first.world);
    expect(readJuicery(first.world)?.secondPress).toBe(false);
    const saved = checkpoint(first);

    const next = await openBareIsland(saved);
    step(next.world);
    expect(readJuicery(next.world)).toMatchObject({
        secondPress: true,
        thirdPress: false,
    });
    expect(countOpenPresses(readJuicery(next.world))).toBe(2);
});
