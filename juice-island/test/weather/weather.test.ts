import { expect, it } from "vitest";
import { addCargo, countCargo } from "@spawnite/engine/carrying";
import {
    readTrait,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    hashNumbers,
} from "@spawnite/engine/core";
import { setUnixSeconds } from "@spawnite/engine/testing";
import { readWeather } from "@spawnite/engine/weather";
import { islandDaySeconds } from "../../src/weather/dayClock";
import { readBoatOrder, readWeatherLine } from "../../src/hud/BoatOrderCard";
import {
    CounterTrait,
    findSocket,
    SocketTrait,
    SpoutTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { limeJuice, orangeJuice } from "../../src/juice/cargo";
import { fruits } from "../../src/juice/recipes";
import { startingCoins } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import {
    calculateGrowthSeconds,
    countRainSeconds,
    drawHotFruit,
    drawWeather,
    findHeat,
    findNextWindow,
    findWeather,
    listIslandFruits,
    readWindow,
    requireWeatherRows,
    Weather,
    IslandWeatherTrait,
    weathers,
} from "../../src/weather/weather";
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
    counterSpot,
    PlotCrop,
    type Fruit,
    spoutSpot,
} from "../../src/land/layout";

/** The west lime plot's first tree, of those a fresh island opens with. */
const limeSocket = openingSockets[0];

/** A tap's worker picks socket `socket`'s tree. */
function pick(world: World, socket: number) {
    const { player, worker } = joinWithWorker(world);
    step(world);
    pickWithWorker(world, { player, worker, socket });
}

const findOne = (world: World, trait: Parameters<World["query"]>[0]) =>
    world.query(trait)[0];
const findSpoutOf = (world: World) =>
    world
        .query(SpoutTrait)
        .find((entity) => readTrait(entity, SpoutTrait)?.press === 0)!;
const findCounter = (world: World) => findOne(world, CounterTrait);
const readCoins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

const bothFruits: Fruit[] = [PlotCrop.Lime, PlotCrop.Orange];

/** A wall-clock second inside an island day of no weather of its own. */
const openedAt = 1_800_000_000;

/** The island's weather seed, which its first step draws. */
function readSeed(world: World) {
    const seed = readTrait(findWeather(world)!, IslandWeatherTrait)?.seed ?? 0;
    expect(seed).not.toBe(0);
    return seed;
}

/** The first day from `from` on whose weather is `weather`. */
function findDayFrom(world: World, weather: Weather, from: number) {
    const seed = readSeed(world);
    let day = from;
    while (drawWeather(seed, day) !== weather) day++;
    return day;
}

/** The first day after the island's day whose weather is `weather`. */
const findDay = (world: World, weather: Weather) =>
    findDayFrom(
        world,
        weather,
        Math.floor(readUnixSeconds(world) / islandDaySeconds) + 1,
    );

it("draws calm on about half the days, rain and heat on about a quarter each, the same each time", () => {
    const counts = { calm: 0, rain: 0, heat: 0 };
    for (let day = 0; day < 8000; day++) counts[drawWeather(1234, day)]++;
    expect(counts.calm / 8000).toBeCloseTo(0.5, 1);
    expect(counts.rain / 8000).toBeCloseTo(0.25, 1);
    expect(counts.heat / 8000).toBeCloseTo(0.25, 1);
    expect(drawWeather(1234, 77)).toBe(drawWeather(1234, 77));
    expect(drawHotFruit({ seed: 1234, day: 77, fruits: bothFruits })).toBe(
        drawHotFruit({ seed: 1234, day: 77, fruits: bothFruits }),
    );
});

it("draws each day's weather and hot fruit from the engine's hashNumbers of the seed and the day", () => {
    for (let day = 0; day < 40; day++) {
        const roll = hashNumbers(1234, day, 1);
        expect(drawWeather(1234, day)).toBe(
            roll < 0.5
                ? Weather.Calm
                : roll < 0.75
                  ? Weather.Rain
                  : Weather.Heat,
        );
        expect(drawHotFruit({ seed: 1234, day, fruits: bothFruits })).toBe(
            bothFruits[Math.floor(hashNumbers(1234, day, 2) * 2)],
        );
    }
});

it("places a rainy day's window in the island morning and a hot day's in the afternoon", () => {
    const days = Array.from({ length: 50 }, (_, day) => day);
    const rainy = days.find((day) => drawWeather(9, day) === Weather.Rain)!;
    const hot = days.find((day) => drawWeather(9, day) === Weather.Heat)!;
    //  Island hours 6 to 15 and 11 to 19 of a day's 1,200 s.
    expect(readWindow(9, rainy)).toEqual({
        weather: Weather.Rain,
        startsAtSeconds: rainy * islandDaySeconds + 300,
        endsAtSeconds: rainy * islandDaySeconds + 750,
    });
    expect(readWindow(9, hot)).toEqual({
        weather: Weather.Heat,
        startsAtSeconds: hot * islandDaySeconds + 550,
        endsAtSeconds: hot * islandDaySeconds + 950,
    });
    const calm = Array.from({ length: 50 }, (_, day) => day).find(
        (day) => drawWeather(9, day) === Weather.Calm,
    )!;
    expect(readWindow(9, calm)).toBeNull();
});

it("counts the rain's seconds over a span, whole windows and parts", () => {
    const rainy = Array.from({ length: 50 }, (_, day) => day).find(
        (day) => drawWeather(9, day) === Weather.Rain,
    )!;
    const { startsAtSeconds, endsAtSeconds } = readWindow(9, rainy)!;
    expect(
        countRainSeconds(9, startsAtSeconds - 500, endsAtSeconds + 500),
    ).toBe(450);
    expect(
        countRainSeconds(9, startsAtSeconds + 100, startsAtSeconds + 160),
    ).toBe(60);
    expect(countRainSeconds(9, endsAtSeconds, endsAtSeconds + 300)).toBe(0);
});

it("refuses weather rows whose chances do not sum to one, or a window that ends before it starts", () => {
    expect(() =>
        requireWeatherRows({
            ...weathers,
            calm: { ...weathers.calm, chance: 0.4 },
        }),
    ).toThrow(/chances/);
    expect(() =>
        requireWeatherRows({
            ...weathers,
            rain: { ...weathers.rain, startHour: 15, endHour: 6 },
        }),
    ).toThrow(/rain/);
});

it("starts an island's growth clock at the wall clock and runs it half as fast again in the rain", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    expect(calculateGrowthSeconds(world)).toBe(readUnixSeconds(world));

    const { startsAtSeconds } = readWindow(
        readSeed(world),
        findDay(world, Weather.Rain),
    )!;
    const before = calculateGrowthSeconds(world);
    const wallBefore = readUnixSeconds(world);
    setUnixSeconds(world, startsAtSeconds);
    const atStart = calculateGrowthSeconds(world);
    //  No rain before the window: the growth clock kept the wall's pace.
    expect(atStart - before).toBe(startsAtSeconds - wallBefore);
    setUnixSeconds(world, startsAtSeconds + 100);
    expect(calculateGrowthSeconds(world) - atStart).toBe(150);
});

it("grows a picked lime tree's harvest in 40 s in the rain", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    const { startsAtSeconds } = readWindow(
        readSeed(world),
        findDay(world, Weather.Rain),
    )!;
    setUnixSeconds(world, startsAtSeconds);
    const tree = findSocket(world, limeSocket)!;
    pick(world, limeSocket);
    expect(countCargo(tree)).toBe(0);

    wait(world, fruits.lime.growSeconds / 1.5 - 2);
    expect(countCargo(tree)).toBe(0);
    wait(world, 2);
    expect(countCargo(tree)).toBe(2);
});

it("keeps a rainy harvest's ripening through a restart", async () => {
    const first = await openIsland(null, openedAt, weatherGame);
    step(first.world);
    const { startsAtSeconds } = readWindow(
        readSeed(first.world),
        findDay(first.world, Weather.Rain),
    )!;
    setUnixSeconds(first.world, startsAtSeconds);
    pick(first.world, limeSocket);
    wait(first.world, 20);
    const saved = checkpoint(first);

    const next = await openIsland(
        saved,
        readUnixSeconds(first.world),
        weatherGame,
    );
    step(next.world);
    const tree = findSocket(next.world, limeSocket)!;
    expect(countCargo(tree)).toBe(0);
    wait(next.world, 20);
    expect(countCargo(tree)).toBe(2);
});

it("sets the engine's sky to the window on, and a restart inside a rain opens wet", async () => {
    const first = await openIsland(null, openedAt, weatherGame);
    step(first.world);
    expect(readWeather(first.world).name).toBe("clear");
    const rain = readWindow(
        readSeed(first.world),
        findDay(first.world, Weather.Rain),
    )!;
    setUnixSeconds(first.world, rain.startsAtSeconds);
    step(first.world);
    expect(readWeather(first.world).name).toBe("rain");
    const saved = checkpoint(first);

    const next = await openIsland(
        saved,
        rain.startsAtSeconds + 60,
        weatherGame,
    );
    step(next.world);
    expect(readWeather(next.world).name).toBe("rain");
    expect(readWeather(next.world).ground.wetness).toBe(1);
    setUnixSeconds(next.world, rain.endsAtSeconds);
    step(next.world);
    expect(readWeather(next.world).name).toBe("clear");
    const heat = readWindow(
        readSeed(next.world),
        findDay(next.world, Weather.Heat),
    )!;
    setUnixSeconds(next.world, heat.startsAtSeconds);
    step(next.world);
    expect(readWeather(next.world).name).toBe("heat");
});

it("settles a rainy day into the record once it ends, with the growth clock running on unbroken", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    const day = findDay(world, Weather.Rain);
    setUnixSeconds(world, (day + 1) * islandDaySeconds - 1);
    const lastOfDay = calculateGrowthSeconds(
        world,
        (day + 1) * islandDaySeconds + 1,
    );
    wait(world, 1);
    const weather = readTrait(findWeather(world)!, IslandWeatherTrait)!;
    expect(weather.settledDay).toBe(day + 1);
    //  The same moment on the clock, read before and after the settle.
    expect(
        calculateGrowthSeconds(world, (day + 1) * islandDaySeconds + 1),
    ).toBe(lastOfDay);
});

it("sells the hot juice at 1.5 times its price, rounded half up, in a hot afternoon", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    const day = findDay(world, Weather.Heat);
    const { startsAtSeconds } = readWindow(readSeed(world), day)!;
    const hot = drawHotFruit({
        seed: readSeed(world),
        day,
        fruits: listIslandFruits(world),
    });
    setUnixSeconds(world, startsAtSeconds + 10);
    const { character } = join(world);
    addCargo(requireAuthority(world), findSpoutOf(world), [
        { cargo: limeJuice },
        { cargo: orangeJuice },
    ]);
    standAt(character, spoutSpot(0));
    step(world, 60);
    standAt(character, counterSpot);
    step(world, 60);

    expect(countCargo(findCounter(world))).toBe(0);
    //  Lime's 6 becomes 9; orange's 9 becomes 13.5, rounded to 14.
    const hotPrice = hot === "lime" ? 9 + 9 : 6 + 14;
    expect(readCoins(world)).toBe(startingCoins + hotPrice);
});

it("reads the next window on the boat card in real minutes, then the one that is on", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    //  A rain after a calm day, whose line no heat before it covers.
    let day = findDay(world, Weather.Rain);
    while (drawWeather(readSeed(world), day - 1) !== Weather.Calm)
        day = findDayFrom(world, Weather.Rain, day + 1);
    const { startsAtSeconds, endsAtSeconds } = readWindow(
        readSeed(world),
        day,
    )!;

    setUnixSeconds(world, startsAtSeconds - 14 * 60 + 5);
    expect(readWeatherLine(world)?.text).toBe("Rain in 14 min");
    setUnixSeconds(world, endsAtSeconds - 6 * 60 + 5);
    expect(readWeatherLine(world)).toEqual({
        picture: "weather-rain",
        text: "Rain: 6 min left",
    });

    const hotDay = findDay(world, Weather.Heat);
    const heat = readWindow(readSeed(world), hotDay)!;
    const fruit = drawHotFruit({
        seed: readSeed(world),
        day: hotDay,
        fruits: listIslandFruits(world),
    });
    setUnixSeconds(world, heat.endsAtSeconds - 4 * 60 + 5);
    expect(readWeatherLine(world)?.text).toBe(
        `${fruit === "lime" ? "Lime" : "Orange"} ×1.5: 4 min left`,
    );
    //  The first boat asks for lime alone.
    expect(readBoatOrder(world)?.rows[0]).toMatchObject({
        label: "Lime juice",
        isHot: fruit === "lime",
    });
});

it("saves the hot juice at the forecast from the fruits the island grows, and keeps it", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    const seed = readSeed(world);
    const authority = requireAuthority(world);
    const oranges = world
        .query(SocketTrait)
        .filter(
            (entity) =>
                readTrait(entity, SocketTrait)?.fruit === PlotCrop.Orange,
        );
    const setOranges = (planted: boolean) => {
        for (const entity of oranges)
            setTrait(authority, entity, SocketTrait, { planted });
    };
    setOranges(false);

    //  A hot day whose draw over both fruits would raise the orange.
    let day = findDay(world, Weather.Heat);
    while (
        drawWeather(seed, day) !== Weather.Heat ||
        drawHotFruit({ seed, day, fruits: bothFruits }) !== PlotCrop.Orange
    )
        day++;
    const { startsAtSeconds } = readWindow(seed, day)!;

    //  The forecast names it with the island growing limes alone.
    setUnixSeconds(world, startsAtSeconds - 60);
    step(world);
    expect(findNextWindow(world)?.hotFruit).toBe(PlotCrop.Lime);
    expect(readTrait(findWeather(world)!, IslandWeatherTrait)).toMatchObject({
        hotDay: day,
        hotFruit: PlotCrop.Lime,
    });

    //  Oranges planted after the forecast leave the promise as it was.
    setOranges(true);
    setUnixSeconds(world, startsAtSeconds + 10);
    step(world);
    expect(findHeat(world)?.fruit).toBe(PlotCrop.Lime);
});

it("names tomorrow's hot juice only once today's rain, which the forecast shows first, has ended", async () => {
    const { world } = await openIsland(null, openedAt, weatherGame);
    step(world);
    const seed = readSeed(world);
    let day = findDay(world, Weather.Rain);
    while (drawWeather(seed, day + 1) !== Weather.Heat) {
        day++;
        while (drawWeather(seed, day) !== Weather.Rain) day++;
    }
    const rain = readWindow(seed, day)!;

    setUnixSeconds(world, rain.startsAtSeconds - 60);
    step(world);
    expect(readWeatherLine(world)?.text).toBe("Rain in 1 min");
    expect(readTrait(findWeather(world)!, IslandWeatherTrait)?.hotDay).not.toBe(
        day + 1,
    );

    setUnixSeconds(world, rain.endsAtSeconds + 1);
    step(world);
    expect(readTrait(findWeather(world)!, IslandWeatherTrait)?.hotDay).toBe(
        day + 1,
    );
});
