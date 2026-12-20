// @vitest-environment node
import { isTutorialCompleted } from "@spawnite/engine/tutorials";
import { plantTutorial } from "../../src/controls/tutorials";
import { expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    readTrait,
    removeTrait,
    requireAuthority,
    setTrait,
    spawnNpc,
    WorldStanding,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addCargo,
    addCarrier,
    readCargo,
    readRecovery,
} from "@spawnite/engine/carrying";
import { removePlayer, setWorldStanding } from "@spawnite/engine/testing";
import {
    BoatOffer,
    boatRows,
    BoatState,
    BoatTrait,
    calculateOffer,
    findBoat,
    readSupply,
} from "../../src/dock/boat";
import { findNearestEmptySocket } from "../../src/juice/chain";
import {
    countPlantedTrees,
    readJuicery,
    SocketTrait,
    TreasuryTrait,
    PlantedTreeTrait,
} from "../../src/juice/stations";
import { mangroveCooler } from "../../src/juice/cargo";
import { Recipe } from "../../src/juice/recipes";
import {
    calculateTreePrice,
    isRecipeLearned,
    JuiceryTrait,
} from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { islandDaySeconds } from "../../src/weather/dayClock";
import { OrderRefusal } from "../../src/workers/workers";
import { readTreeStand } from "../../src/workers/workplaces";
import {
    boardIndex,
    findTrailIndex,
    readTrailSpot,
} from "../../src/workers/trailStops";
import { OrderTrait } from "@spawnite/engine/orders";
import { HelperJob, HelperTrait, OrderKind } from "../../src/workers/helpers";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import {
    counterSpot,
    hidingPlaceSpots,
    pageSlotSpot,
    PlotCrop,
    trailBoardCentre,
    wildTreeSpots,
    type Spot,
} from "../../src/land/layout";
import {
    findHidingPlace,
    findTrailBoard,
    findWildTree,
    HidingPlace,
    limeCutting,
    orangeCutting,
    readTrail,
    recipePage,
    trailTides,
    WildTree,
} from "../../src/trail/trail";
import {
    checkpoint,
    join,
    openIsland,
    placeFloor,
    play,
    sendOrder,
    spawnWorker,
    standAt,
    stands,
    step,
    stepRendered,
    wait,
    type World,
} from "../island";

//  The mangrove trail with no room: a full boat from the third on lays a
//  tide of finds, a search reveals what a hiding place holds, a find is a
//  good in the carry from its laying to its return, a cutting plants a
//  tree, three pages teach Mangrove Cooler, and the journal keeps who
//  found and who brought each one home.

const start = 1_000_000;

//  A test steps the island for half a minute of play or more, which runs
//  past vitest's 5 s under the gate's load.
vi.setConfig({ testTimeout: 30_000 });

/** Moors the boat after `sailed` boats with its order loaded, or short,
 *  and steps until it casts off. */
function castOffBoat(world: World, sailed: number, isFull = true) {
    const asks = [4, 4, 0, 0];
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        sailed,
        asks,
        loaded: isFull ? [...asks] : [1, 0, 0, 0],
        waitLeftSeconds: isFull ? 360 : 0,
    });
    play(world, 30);
}

/** The island with the trail's first tide laid by the third boat. */
async function openTrail(saved: unknown = null) {
    const island = await openIsland(saved, start);
    //  The orange orchard open, so a wild orange's cutting has its sockets.
    setTrait(
        requireAuthority(island.world),
        island.world.query(JuiceryTrait)[0],
        JuiceryTrait,
        { orangeOrchard: true },
    );
    step(island.world);
    castOffBoat(island.world, 2);
    return island;
}

const at = ([x, z]: readonly [number, number], height = 0.75): Spot => [
    x,
    height,
    z,
];

const discoveries = (tide: number) =>
    trailTides[tide].discoveries.map(({ id }) => id);

const goodsOf = (holder: Entity) => readCargo(holder).map(({ cargo }) => cargo);

function idsOf(holder: Entity) {
    return readCargo(holder).map(({ data }) => data?.discovery);
}

/** `player`'s tap at `place`: a worker, beside it on the boardwalk,
 *  searches it and takes what its store holds. */
function search(world: World, player: PlayerEntity, place: HidingPlace) {
    return fetchFind(world, player, findTrailIndex(place));
}

/** `player`'s tap at the trail's place `index`: a worker stood there takes
 *  what it holds, and stands there with it. */
async function fetchFind(world: World, player: PlayerEntity, index: number) {
    const worker = spawnWorker(world, 0, readTrailSpot(index));
    standAt(worker, readTrailSpot(index));
    step(world);
    sendOrder(world, player, OrderKind.Search, index);
    //  A searched place's station shows on the render after the search.
    await stepRendered(world);
    play(world, 2);
    return worker;
}

/** Brings the find `worker` holds where its order takes it, from `from`,
 *  and stands it there long enough to put it down. */
function bringHome(world: World, worker: Entity, spot: Spot) {
    standAt(worker, spot);
    play(world, 2);
}

/** Where a worker plants a cutting of `fruit` it took at `from`: the
 *  nearest empty socket of that fruit. */
function readPlantSocket(
    world: World,
    from: readonly [number, number],
    fruit: "lime" | "orange",
) {
    return findNearestEmptySocket(world, {
        from: { x: from[0], z: from[1] },
        fruit: fruit === "lime" ? PlotCrop.Lime : PlotCrop.Orange,
    })!;
}

/** Stands `character` at `spot` a couple of seconds, so a station there
 *  moves what it moves. */
function stand(world: World, character: Entity, spot: Spot) {
    standAt(character, spot);
    step(world, 120);
}

function findSocketEntity(world: World, index: number) {
    return world
        .query(SocketTrait)
        .find((entity) => readTrait(entity, SocketTrait)?.socket === index)!;
}

it("lays no tide before a full boat from the third on", async () => {
    const { world } = await openIsland(null, start);
    step(world);
    castOffBoat(world, 1);

    expect(readTrail(world)?.tides).toEqual([]);
    expect(readCargo(findWildTree(world, WildTree.Lime)!)).toEqual([]);
});

it("lays nothing for a boat that leaves short", async () => {
    const { world } = await openIsland(null, start);
    step(world);
    castOffBoat(world, 2, false);

    expect(readTrail(world)?.tides).toEqual([]);
});

it("lays the first tide as the third boat leaves full: a cutting on each wild tree and page 1 in the crate, with a log line", async () => {
    const { world } = await openTrail();

    expect(readTrail(world)?.tides).toEqual([
        { tide: trailTides[0].id, atSeconds: expect.any(Number) },
    ]);
    expect(goodsOf(findWildTree(world, WildTree.Lime)!)).toEqual([
        limeCutting.name,
    ]);
    expect(goodsOf(findWildTree(world, WildTree.Orange)!)).toEqual([
        orangeCutting.name,
    ]);
    expect(idsOf(findHidingPlace(world, HidingPlace.Crate)!)).toEqual([
        "page-1",
    ]);
    expect(readIslandLog(world).at(-1)).toMatchObject({
        action: IslandAction.TideLaid,
    });
});

it("reveals what a hiding place holds to a search, once for every player", async () => {
    const { world } = await openTrail();
    const { player } = join(world, { name: "Ana" });
    const empty = await search(world, player, HidingPlace.CrabPot);
    removeTrait(requireAuthority(world), empty, OrderTrait);
    await search(world, player, HidingPlace.Crate);

    expect(readTrail(world)?.searched).toEqual([
        HidingPlace.CrabPot,
        HidingPlace.Crate,
    ]);
    expect(goodsOf(empty)).toEqual([]);
});

it("sends one worker to a trail place, and answers a second tap with the one on its way", async () => {
    const { world } = await openTrail();
    const { player } = join(world, { name: "Ana" });
    const index = findTrailIndex(HidingPlace.Crate);
    spawnWorker(world, 0, readTrailSpot(index));
    const other = spawnWorker(world, 1, readTrailSpot(boardIndex));
    step(world);

    expect(sendOrder(world, player, OrderKind.Search, index)).toEqual({
        accepted: true,
    });
    expect(sendOrder(world, player, OrderKind.Search, index)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(readTrait(other, OrderTrait)).toBeUndefined();
});

it("gives a revealed find to the worker that searched it, crediting the player who sent it, and files its page at the nearest press", async () => {
    const { world } = await openTrail();
    const { player } = join(world, { name: "Ana" });
    const worker = await search(world, player, HidingPlace.Crate);

    expect(idsOf(worker)).toEqual(["page-1"]);
    bringHome(world, worker, pageSlotSpot(0));
    expect(goodsOf(worker)).toEqual([]);
    expect(readTrail(world)?.journal.map(({ entry }) => entry)).toEqual([
        "page-1",
    ]);
    expect(readTrail(world)?.found).toEqual([
        {
            discovery: "page-1",
            playerId: expect.any(String),
            name: "Ana",
            atSeconds: expect.any(Number),
        },
    ]);
});

it("keeps an unsearched hiding place's find from a player who walks by", async () => {
    const { world } = await openTrail();
    const { character } = join(world);
    stand(world, character, at(hidingPlaceSpots.crate, 0.3));

    expect(goodsOf(character)).toEqual([]);
});

it("gives a cutting from its wild tree to a player who walks into it", async () => {
    const { world } = await openTrail();
    const { character } = join(world, { name: "Ana" });
    stand(world, character, at(wildTreeSpots.lime, 0.3));

    expect(goodsOf(character)).toEqual([limeCutting.name]);
});

it("never gives a find to a hired islander", async () => {
    const { world } = await openTrail();
    const authority = requireAuthority(world);
    const hire = spawnNpc(authority, {
        name: HelperJob.Picker,
        position: new Vector3(...at(wildTreeSpots.lime, 0.3)),
    });
    addCarrier(authority, hire, { capacity: 12 });
    addTrait(authority, hire, HelperTrait, { job: HelperJob.Picker, index: 0 });
    stand(world, hire, at(wildTreeSpots.lime, 0.3));

    expect(goodsOf(hire)).toEqual([]);
});

it("plants a cutting in the nearest empty socket of its fruit, as a bought tree, with its journal entry", async () => {
    const { world } = await openTrail();
    const { player } = join(world, { name: "Ana" });
    const bought = countPlantedTrees(world);
    const index = readPlantSocket(world, wildTreeSpots.lime, "lime");
    const worker = await fetchFind(
        world,
        player,
        findTrailIndex(WildTree.Lime),
    );
    expect(goodsOf(worker)).toEqual([limeCutting.name]);
    bringHome(world, worker, readTreeStand(index));

    expect(
        readTrait(findSocketEntity(world, index), SocketTrait),
    ).toMatchObject({ planted: true, fruit: PlotCrop.Lime });
    expect(goodsOf(worker)).toEqual([]);
    expect(countPlantedTrees(world)).toBe(bought + 1);
    expect(isTutorialCompleted(player, plantTutorial)).toBe(true);
    //  The walk step points beside the tree the cutting planted.
    expect(readTrait(player, PlantedTreeTrait)?.socket).toBe(index);
    expect(readTrail(world)?.journal).toEqual([
        {
            entry: "wild-lime-cutting",
            finderId: expect.any(String),
            finderName: "Ana",
            playerId: expect.any(String),
            name: "Ana",
            atSeconds: expect.any(Number),
            isSpecimen: false,
        },
    ]);
});

it("costs the treasury nothing to plant a cutting, and the next tree costs as after a purchase", async () => {
    const { world } = await openTrail();
    const { player } = join(world);
    const coins = readTrait(findTreasury(world)!, TreasuryTrait)!.coins;
    const index = readPlantSocket(world, wildTreeSpots.orange, "orange");
    const worker = await fetchFind(
        world,
        player,
        findTrailIndex(WildTree.Orange),
    );
    const next = calculateTreePrice(countPlantedTrees(world) + 1);
    bringHome(world, worker, readTreeStand(index));

    expect(readTrait(findTreasury(world)!, TreasuryTrait)!.coins).toBe(coins);
    expect(calculateTreePrice(countPlantedTrees(world))).toBe(next);
});

it("leaves a visitor's cutting on the trailhead's board on a player's island, and a member's tap there plants it", async () => {
    const { world } = await openTrail();
    const visitor = join(world, { name: "Vi" }).player;
    setWorldStanding(world, visitor, WorldStanding.Visitor);
    const worker = await fetchFind(
        world,
        visitor,
        findTrailIndex(WildTree.Lime),
    );
    const board = findTrailBoard(world)!;
    bringHome(world, worker, readTrailSpot(boardIndex));

    expect(goodsOf(board)).toEqual([limeCutting.name]);
    expect(goodsOf(worker)).toEqual([]);

    const member = join(world, { name: "Ana" }).player;
    const index = readPlantSocket(world, trailBoardCentre, "lime");
    sendOrder(world, member, OrderKind.Search, boardIndex);
    play(world, 2);
    expect(goodsOf(worker)).toEqual([limeCutting.name]);
    bringHome(world, worker, readTreeStand(index));
    expect(
        readTrait(findSocketEntity(world, index), SocketTrait)?.planted,
    ).toBe(true);
});

it("files a cutting with no socket left at the board as a pressed specimen", async () => {
    const { world } = await openTrail();
    const authority = requireAuthority(world);
    for (const entity of world.query(SocketTrait))
        setTrait(authority, entity, SocketTrait, { planted: true });
    const { player } = join(world, { name: "Ana" });
    const worker = await fetchFind(
        world,
        player,
        findTrailIndex(WildTree.Orange),
    );
    bringHome(world, worker, readTrailSpot(boardIndex));

    expect(goodsOf(worker)).toEqual([]);
    expect(goodsOf(findTrailBoard(world)!)).toEqual([]);
    expect(readTrail(world)?.journal).toEqual([
        expect.objectContaining({
            entry: "wild-orange-cutting",
            name: "Ana",
            isSpecimen: true,
        }),
    ]);
});

/** Puts each page in `character`'s arms, as found on the trail. */
function givePages(world: World, character: Entity, pages: string[]) {
    addCargo(
        requireAuthority(world),
        character,
        pages.map((discovery) => ({ cargo: recipePage, data: { discovery } })),
    );
}

it("files a page walked into a press, and teaches Mangrove Cooler with the third", async () => {
    const { world } = await openTrail();
    const { character } = join(world, { name: "Ana" });
    givePages(world, character, ["page-1", "page-2"]);
    stand(world, character, pageSlotSpot(0));

    expect(goodsOf(character)).toEqual([]);
    expect(isRecipeLearned(readJuicery(world), Recipe.MangroveCooler)).toBe(
        false,
    );

    givePages(world, character, ["page-3"]);
    stand(world, character, pageSlotSpot(1));

    expect(isRecipeLearned(readJuicery(world), Recipe.MangroveCooler)).toBe(
        true,
    );
    expect(
        readTrail(world)
            ?.journal.map(({ entry }) => entry)
            .sort(),
    ).toEqual(["page-1", "page-2", "page-3"]);
});

it("returns a find that falls into the sea with its carrier to the trailhead's board, never the island crate", async () => {
    const { world } = await openTrail();
    await placeFloor(world);
    const { character } = join(world);
    stand(world, character, at(wildTreeSpots.lime, 0.3));
    standAt(character, [60, -4, 60]);
    step(world, 2);
    stands.delete(character);
    step(world, 2);

    expect(goodsOf(findTrailBoard(world)!)).toEqual([limeCutting.name]);
    expect(
        readRecovery(world).some(({ cargo }) => cargo === limeCutting.name),
    ).toBe(false);
});

it("lays the second tide only once the first is walked and an island day has passed", async () => {
    const { world } = await openTrail();
    const { player, character } = join(world);
    stand(world, character, at(wildTreeSpots.lime, 0.3));
    stand(world, character, at(wildTreeSpots.orange, 0.3));
    castOffBoat(world, 3);
    expect(readTrail(world)?.tides).toHaveLength(1);

    await search(world, player, HidingPlace.Crate);
    castOffBoat(world, 4);
    expect(readTrail(world)?.tides).toHaveLength(1);

    wait(world, islandDaySeconds);
    castOffBoat(world, 5);
    expect(readTrail(world)?.tides.map(({ tide }) => tide)).toEqual(
        trailTides.map(({ id }) => id),
    );
    expect(readTrail(world)?.searched).toEqual([]);
    expect(idsOf(findHidingPlace(world, HidingPlace.HeronNest)!)).toEqual(
        discoveries(1).slice(0, 1),
    );
});

it("keeps every find in its place through a restart", async () => {
    const island = await openTrail();
    const { character } = join(island.world);
    stand(island.world, character, at(wildTreeSpots.lime, 0.3));
    const saved = checkpoint(island);
    const { world } = await openIsland(saved, start + 60);
    step(world, 2);

    expect(readTrail(world)?.tides).toHaveLength(1);
    expect(goodsOf(findWildTree(world, WildTree.Orange)!)).toEqual([
        orangeCutting.name,
    ]);
    expect(idsOf(findHidingPlace(world, HidingPlace.Crate)!)).toEqual([
        "page-1",
    ]);
    //  The carried cutting comes back with no carrier: to the board.
    expect(goodsOf(findTrailBoard(world)!)).toEqual([limeCutting.name]);
});

it("fills Mangrove Cooler's journal entry with its first sale", async () => {
    const { world } = await openTrail();
    const { character } = join(world, { name: "Ana" });
    addCargo(requireAuthority(world), character, [{ cargo: mangroveCooler }]);
    stand(world, character, counterSpot);

    expect(readTrail(world)?.journal).toEqual([
        expect.objectContaining({ entry: Recipe.MangroveCooler, name: "Ana" }),
    ]);
});

it("asks a contract for Mangrove Cooler on a row of its own once the pages teach it", async () => {
    const { world } = await openTrail();
    setTrait(
        requireAuthority(world),
        world.query(JuiceryTrait)[0],
        JuiceryTrait,
        {
            mangroveCooler: true,
        },
    );
    const coolerRow = boatRows.findIndex(
        ({ blend }) => blend === Recipe.MangroveCooler,
    );

    const asks = calculateOffer(BoatOffer.Contract, 3, readSupply(world));

    expect(coolerRow).toBeGreaterThan(0);
    expect(asks).toHaveLength(boatRows.length);
    expect(asks[coolerRow]).toBeGreaterThan(0);
});

it("ends an empty-handed search whose sender left, since a find goes only to a player's hands", async () => {
    const { world } = await openTrail();
    const ana = join(world, { name: "Ana" }).player;
    join(world, { name: "Ben" });
    const index = findTrailIndex(WildTree.Lime);
    const worker = spawnWorker(world, 0, readTrailSpot(boardIndex));
    step(world);
    sendOrder(world, ana, OrderKind.Search, index);
    removePlayer(world, ana);
    standAt(worker, readTrailSpot(index));
    play(world, 2);

    expect(goodsOf(worker)).toEqual([]);
    expect(readTrait(worker, OrderTrait)).toBeUndefined();
    expect(goodsOf(findWildTree(world, WildTree.Lime)!)).toEqual([
        limeCutting.name,
    ]);
});
