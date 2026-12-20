// @vitest-environment node
import { expect, it } from "vitest";
import {
    readTrait,
    readUnixSeconds,
    requireAuthority,
    removeTrait,
    hashNumbers,
} from "@spawnite/engine/core";
import {
    addCargo,
    countCargo,
    moveCargo,
    readCargo,
    removeCargo,
    type CargoData,
} from "@spawnite/engine/carrying";
import { setUnixSeconds } from "@spawnite/engine/testing";
import {
    calculateBottlePrice,
    findJuicery,
    PressTrait,
    SocketTrait,
    SpoutTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import {
    citrusTwist,
    lime,
    limeJuice,
    orange,
    mangoJuice,
    orangeJuice,
} from "../../src/juice/cargo";
import { bottleSeconds, fruits } from "../../src/juice/recipes";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { OrderTrait } from "@spawnite/engine/orders";
import {
    calculateGrowthSeconds,
    drawWeather,
    findWeather,
    readIslandDay,
    readWindow,
    Weather,
    IslandWeatherTrait,
} from "../../src/weather/weather";
import { BookSet, readBottleBook } from "../../src/juice/bottleBook";
import { IslandAction, readIslandLog } from "../../src/records/islandRecord";
import { counterSpot, PlotCrop, sockets } from "../../src/land/layout";
import {
    checkpoint,
    join,
    joinWithWorker,
    pickWithWorker,
    openIsland,
    standAt,
    step,
    wait,
    type World,
    openingSockets,
    weatherGame,
} from "../island";
import {
    calculateGoldenAtSeconds,
    goldenShare,
    isGolden,
    isGoldenAt,
} from "../../src/juice/golden";

//  Golden fruit, as the design page's "Golden fruit" sets it: a ripe fruit
//  that waits on its tree turns golden on a clock drawn once as its
//  harvest ripens, flat for the first hour and at 60% from a night on.

const hour = 60 * 60;
const scaleHours = 8;

/** The share of `count` fruit, ripened at one second on many trees,
 *  golden after `seconds` ripe. */
function readGoldenShare(seconds: number, count = 20_000) {
    let golden = 0;
    for (let index = 0; index < count; index++) {
        const goldenAtSeconds = calculateGoldenAtSeconds({
            socket: index % 64,
            ripenedAtSeconds: 1_760_000_000 + Math.floor(index / 64) * 60,
            index: index % 4,
            scaleHours,
        });
        if (
            goldenAtSeconds !== null &&
            goldenAtSeconds <=
                1_760_000_000 + Math.floor(index / 64) * 60 + seconds
        )
            golden++;
    }
    return golden / count;
}

it("turns almost none golden in a break of thirty minutes and most in a night of eight hours", () => {
    expect(readGoldenShare(0.5 * hour)).toBeLessThan(0.01);
    expect(readGoldenShare(2 * hour)).toBeCloseTo(0.061, 1);
    expect(readGoldenShare(4 * hour)).toBeCloseTo(0.22, 1);
    expect(readGoldenShare(8 * hour)).toBeGreaterThan(0.55);
});

it("never turns more than the golden share, however long the fruit waits", () => {
    expect(readGoldenShare(1000 * hour)).toBeLessThanOrEqual(
        goldenShare + 0.01,
    );
    expect(readGoldenShare(1000 * hour)).toBeGreaterThan(goldenShare - 0.02);
});

it("draws the same second for the same fruit on every page and every restart", () => {
    const fruit = {
        socket: 3,
        ripenedAtSeconds: 1_760_000_123,
        index: 1,
        scaleHours,
    };
    expect(calculateGoldenAtSeconds(fruit)).toBe(
        calculateGoldenAtSeconds({ ...fruit }),
    );
    //  Each fruit of a harvest draws its own, so a tree turns a fruit at a time.
    const harvest = [0, 1, 2, 3, 4, 5, 6, 7].map((index) =>
        calculateGoldenAtSeconds({ ...fruit, index }),
    );
    expect(new Set(harvest).size).toBeGreaterThan(2);
});

it("draws each fruit's golden second from the engine's hashNumbers of its socket, ripening second and place", () => {
    for (let index = 0; index < 8; index++) {
        const fruit = {
            socket: 3,
            ripenedAtSeconds: 1_760_000_123.5,
            index,
            scaleHours,
        };
        const unit = hashNumbers(3, 1_760_000_123, index);
        expect(calculateGoldenAtSeconds(fruit)).toBe(
            unit >= goldenShare
                ? null
                : fruit.ripenedAtSeconds +
                      scaleHours * Math.sqrt(-Math.log(1 - unit)) * 3600,
        );
    }
});

it("reads a fruit on its tree golden once its second has come, and one off its tree by its mark", () => {
    const onTree = { cargo: "lime", data: { goldenAtSeconds: 100 } };
    expect(isGoldenAt(onTree, 99)).toBe(false);
    expect(isGoldenAt(onTree, 100)).toBe(true);
    expect(isGoldenAt({ cargo: "lime" }, 1e12)).toBe(false);
    expect(isGolden({ golden: true })).toBe(true);
    expect(isGolden({ goldenAtSeconds: 1 })).toBe(false);
    expect(isGolden(undefined)).toBe(false);
});

//  On a whole island: the night, the pick, a restart, the press and the
//  sale.

/** Every fruit on the island's trees. */
function readTreeFruit(world: World) {
    return world
        .query(SocketTrait)
        .flatMap((tree) => readCargo(tree).map((item) => item));
}

function countGolden(world: World) {
    const now = readUnixSeconds(world);
    const fruit = readTreeFruit(world);
    return {
        golden: fruit.filter((item) => isGoldenAt(item, now)).length,
        all: fruit.length,
    };
}

const findSocket = (world: World, socket: number) =>
    world
        .query(SocketTrait)
        .find((entity) => readTrait(entity, SocketTrait)?.socket === socket)!;

const orangeSocket = openingSockets.find(
    (index) => sockets[index].fruit === PlotCrop.Orange,
)!;

it("opens a fresh island with no gold, and gilds most of its ripe fruit over a night", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    step(world);
    expect(countGolden(world)).toMatchObject({ golden: 0, all: 144 });
    wait(world, 0.5 * hour);
    expect(countGolden(world).golden).toBeLessThan(5);
    wait(world, 7.5 * hour);
    const { golden, all } = countGolden(world);
    expect(golden / all).toBeGreaterThan(0.45);
    expect(golden / all).toBeLessThan(0.75);
});

it("draws a harvest's golden seconds from the second it ripened, though the room counts it later", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    const { player, worker } = joinWithWorker(world);
    const tree = findSocket(world, orangeSocket);
    step(world);
    pickWithWorker(world, { player, worker, socket: orangeSocket });
    expect(countCargo(tree)).toBe(0);
    //  A closed room counts the tree's harvests when it opens, eight hours
    //  on: each was ripe all night, not from the moment it is counted.
    wait(world, 8 * hour);
    const ripe = readCargo(tree);
    expect(ripe).toHaveLength(12);
    const now = readUnixSeconds(world);
    expect(ripe.some((item) => isGoldenAt(item, now))).toBe(true);
});

it("lands a night's golden fruit in the basket marked golden and the rest plain, and keeps the tree's draws through a restart", async () => {
    const first = await openIsland(null, 1_760_000_000);
    step(first.world);
    wait(first.world, 8 * hour);
    const before = readTreeFruit(first.world);
    const next = await openIsland(
        checkpoint(first),
        readUnixSeconds(first.world),
    );
    step(next.world);
    expect(readTreeFruit(next.world)).toEqual(before);

    const { world } = next;
    const { player, worker } = joinWithWorker(world);
    const tree = findSocket(world, orangeSocket);
    const now = readUnixSeconds(world);
    const goldenOnTree = readCargo(tree).filter((item) =>
        isGoldenAt(item, now),
    ).length;
    expect(goldenOnTree).toBeGreaterThan(0);
    step(world);
    pickWithWorker(world, { player, worker, socket: orangeSocket });
    const basket = readCargo(worker);
    expect(basket).toHaveLength(12);
    expect(basket.filter((item) => isGolden(item.data))).toHaveLength(
        goldenOnTree,
    );
    for (const item of basket)
        expect(item.data === undefined || isGolden(item.data)).toBe(true);
});

it("logs the island's first golden fruit picked, once, and keeps that it has", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    step(world);
    wait(world, 8 * hour);
    const { player, worker } = joinWithWorker(world);
    step(world);
    pickWithWorker(world, { player, worker, socket: orangeSocket });
    const firsts = () =>
        readIslandLog(world).filter(
            (entry) => entry.action === IslandAction.PickedGolden,
        );
    expect(firsts()).toEqual([
        expect.objectContaining({ name: "Ada", thing: PlotCrop.Orange }),
    ]);
    expect(readTrait(findJuicery(world)!, JuiceryTrait)?.goldenPicked).toBe(
        true,
    );
    removeCargo(requireAuthority(world), worker, { count: 12 });
    removeTrait(requireAuthority(world), worker, OrderTrait);
    const other = sockets.findIndex(
        ({ fruit }, index) =>
            fruit === PlotCrop.Orange &&
            openingSockets.includes(index) &&
            index !== orangeSocket,
    );
    step(world);
    pickWithWorker(world, { player, worker, socket: other });
    expect(firsts()).toHaveLength(1);
});

it("prices a golden bottle at ten times the same bottle, its dress included", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    const price = (cargo: string, data?: CargoData) =>
        calculateBottlePrice(world, { cargo, ...(data && { data }) });
    expect(price(limeJuice.name, { golden: true })).toBe(60);
    expect(price(orangeJuice.name, { golden: true })).toBe(90);
    expect(
        price(limeJuice.name, { golden: true, labelled: true, premium: true }),
    ).toBe(80);
    expect(price(citrusTwist.name, { golden: true })).toBe(100);
    expect(price(limeJuice.name)).toBe(6);
});

it("presses a golden fruit into one golden bottle that sells for ten times at the counter", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    const writer = requireAuthority(world);
    const hopper = world
        .query(PressTrait)
        .find((entity) => readTrait(entity, PressTrait)?.press === 0)!;
    addCargo(writer, hopper, [
        { cargo: lime, data: { golden: true } },
        { cargo: lime },
    ]);
    step(world);
    wait(world, bottleSeconds * 2);
    const spout = world
        .query(SpoutTrait)
        .find((entity) => readTrait(entity, SpoutTrait)?.press === 0)!;
    expect(readCargo(spout)).toEqual([
        { cargo: limeJuice.name, data: { golden: true } },
        { cargo: limeJuice.name },
    ]);
    const { character } = join(world);
    moveCargo(writer, { from: spout, to: character });
    const coins = readTrait(findTreasury(world)!, TreasuryTrait)!.coins;
    standAt(character, counterSpot);
    step(world, 120);
    expect(readTrait(findTreasury(world)!, TreasuryTrait)!.coins).toBe(
        coins + 66,
    );
});

it("fills each fruit's golden slot from its golden bottle and a blend's own slot from a golden blend, and awards the bowl once every golden slot fills", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    step(world);
    const { character } = join(world);
    const writer = requireAuthority(world);
    const sell = (cargo: typeof limeJuice) => {
        addCargo(writer, character, { cargo, data: { golden: true } });
        standAt(character, counterSpot);
        step(world, 120);
    };
    sell(citrusTwist);
    sell(limeJuice);
    const filled = () => readBottleBook(world)!.filled.map((fill) => fill.slot);
    expect(filled()).toEqual([citrusTwist.name, "lime-juice-golden"]);
    expect(readBottleBook(world)!.awarded).toEqual([]);
    sell(orangeJuice);
    expect(filled()).toContain("orange-juice-golden");
    expect(readBottleBook(world)!.awarded).toEqual([]);
    sell(mangoJuice);
    expect(readBottleBook(world)!.awarded.map((award) => award.set)).toEqual([
        BookSet.Golden,
    ]);
});

it("keeps a golden fruit golden in a hopper, and its bottle in the spout, through a restart", async () => {
    const first = await openIsland(null, 1_760_000_000);
    const writer = requireAuthority(first.world);
    const findPart = (
        world: World,
        trait: typeof PressTrait | typeof SpoutTrait,
    ) =>
        world
            .query(trait)
            .find((entity) => readTrait(entity, trait)?.press === 0)!;
    addCargo(writer, findPart(first.world, PressTrait), [
        { cargo: orange, data: { golden: true } },
        { cargo: orange, data: { golden: true } },
    ]);
    step(first.world);
    wait(first.world, bottleSeconds);
    const next = await openIsland(
        checkpoint(first),
        readUnixSeconds(first.world),
    );
    step(next.world);
    expect(readCargo(findPart(next.world, SpoutTrait))).toEqual([
        { cargo: orangeJuice.name, data: { golden: true } },
    ]);
    expect(readCargo(findPart(next.world, PressTrait))).toEqual([
        { cargo: orange.name, data: { golden: true } },
    ]);
});

it("draws each fruit of an opening tree its own golden second, though its harvests ripen on one second", async () => {
    const { world } = await openIsland(null, 1_760_000_000);
    step(world);
    const tree = findSocket(world, orangeSocket);
    const seconds = readCargo(tree)
        .map((item) => item.data?.goldenAtSeconds)
        .filter((second) => second !== undefined);
    expect(seconds.length).toBeGreaterThan(2);
    expect(new Set(seconds).size).toBe(seconds.length);
});

it("draws a harvest that ripens in the rain from the wall-clock second it ripened", async () => {
    const { world } = await openIsland(null, 1_800_000_000, weatherGame);
    step(world);
    const seed = readTrait(findWeather(world)!, IslandWeatherTrait)!.seed;
    let day = readIslandDay(readUnixSeconds(world)) + 1;
    while (drawWeather(seed, day) !== Weather.Rain) day++;
    const { startsAtSeconds } = readWindow(seed, day)!;
    setUnixSeconds(world, startsAtSeconds);
    const tree = findSocket(world, orangeSocket);
    const { player, worker } = joinWithWorker(world);
    step(world);
    pickWithWorker(world, { player, worker, socket: orangeSocket });
    wait(world, fruits.orange.growSeconds / 1.5 + 1);

    const { growStartedAtSeconds, grown } = readTrait(tree, SocketTrait)!;
    const { perHarvest } = fruits.orange;
    //  The growth clock runs half as fast again through the window, so
    //  the wall reached the stamp a third sooner than the stamp says.
    const growthAtStart = calculateGrowthSeconds(world, startsAtSeconds);
    const ripenedAtSeconds = Math.ceil(
        startsAtSeconds + (growStartedAtSeconds - growthAtStart) / 1.5,
    );
    expect(ripenedAtSeconds).toBeLessThan(growStartedAtSeconds);
    const drawn = Array.from({ length: perHarvest }, (_, index) =>
        calculateGoldenAtSeconds({
            socket: orangeSocket,
            ripenedAtSeconds,
            index: grown - perHarvest + index,
            scaleHours,
        }),
    );
    const newest = readCargo(tree).slice(-perHarvest);
    expect(newest.map((item) => item.data?.goldenAtSeconds ?? null)).toEqual(
        drawn,
    );
});
