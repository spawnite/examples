import {
    createQuery,
    defineSave,
    defineSystem,
    definePlugin,
    defineTrait,
    findEntity,
    hashNumbers,
    Phase,
    readTrait,
    readUnixSeconds,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import {
    clearWeather,
    defineWeather,
    setWeather,
    weather,
    type WeatherHandle,
} from "@spawnite/engine/weather";
import { SocketTrait } from "../juice/stations";
import { islandDaySeconds } from "./dayClock";
import { PlotCrop, type Fruit } from "../land/layout";

//  The weather: each island day is calm, rainy or hot, drawn
//  from the island's seed and the day's number, so nothing is rolled that
//  a restart could roll again. Rain runs the island's growth clock half
//  as fast again, and a hot afternoon raises one fruit's juice's price.
//  Grow a Garden's rain and Stardew Valley's day-ahead forecast are the
//  precedent; the numbers are ours.

export enum Weather {
    Calm = "calm",
    Rain = "rain",
    Heat = "heat",
}

/** A row of the weather table: the share of days it falls on,
 *  its window in island hours, and what it multiplies, the growth
 *  clock's rate for rain and the hot juice's price for heat. */
export interface WeatherRow {
    chance: number;
    startHour: number;
    endHour: number;
    multiplier: number;
}

/** Throws for chances that do not sum to one, or a window that does not
 *  start before it ends within the day. */
export function requireWeatherRows(rows: Record<Weather, WeatherRow>) {
    const total = Object.values(rows).reduce((sum, row) => sum + row.chance, 0);
    if (Math.abs(total - 1) > 1e-9)
        throw new Error(
            `weather.ts: the weather rows' chances sum to ${total}, not 1.`,
        );
    for (const [weather, { startHour, endHour }] of Object.entries(rows))
        if (
            weather !== Weather.Calm &&
            !(startHour >= 0 && startHour < endHour && endHour <= 24)
        )
            throw new Error(
                `weather.ts: ${weather}'s window runs from hour ${startHour} to ${endHour}; it must start before it ends, within 0 to 24.`,
            );
    return rows;
}

export const weathers = requireWeatherRows({
    [Weather.Calm]: { chance: 0.5, startHour: 0, endHour: 0, multiplier: 1 },
    [Weather.Rain]: {
        chance: 0.25,
        startHour: 6,
        endHour: 15,
        multiplier: 1.5,
    },
    [Weather.Heat]: {
        chance: 0.25,
        startHour: 11,
        endHour: 19,
        multiplier: 1.5,
    },
});

/** The island's weather: the seed every day is drawn from, 0 until the
 *  room draws it, the island day the growth clock last settled, and the
 *  seconds of rain before that day's start, less the rain of the day the
 *  seed was drawn before it was, so the clock starts at the wall's. Then
 *  the hot day the forecast last named, 0 for none yet, and its fruit,
 *  saved as it was named, so a fruit the island grows later leaves it. */
export const IslandWeatherTrait = defineTrait(
    "islandWeather",
    {
        seed: 0,
        settledDay: 0,
        rainBeforeSeconds: 0,
        hotDay: 0,
        hotFruit: (): Fruit => PlotCrop.Lime,
    },
    {
        types: {
            seed: "uint32",
            settledDay: "uint32",
            rainBeforeSeconds: "float64",
            hotDay: "uint32",
        },
    },
);

export const weatherSaves = defineSave({
    scopes: ["world"],
    each: IslandWeatherTrait,
    version: 1,
});

const weatherQuery = createQuery(IslandWeatherTrait);

export function findWeather(world: World) {
    return findEntity(world, weatherQuery);
}

/** A day's window: its weather and the wall-clock seconds it holds. */
export interface WeatherWindow {
    weather: Weather;
    startsAtSeconds: number;
    endsAtSeconds: number;
}

const weatherSalt = 1;
const hotFruitSalt = 2;

export function readIslandDay(unixSeconds: number) {
    return Math.floor(unixSeconds / islandDaySeconds);
}

/** The conditions in the order a draw walks their chances, kept at
 *  module scope since the growth clock draws days every tick. */
const weatherOrder = Object.values(Weather);

export function drawWeather(seed: number, day: number): Weather {
    let roll = hashNumbers(seed, day, weatherSalt);
    for (const weather of weatherOrder) {
        roll -= weathers[weather].chance;
        if (roll < 0) return weather;
    }
    return Weather.Calm;
}

/** The fruits the island grows: each fruit of a planted tree, in the
 *  fruit table's order. */
export function listIslandFruits(world: World): Fruit[] {
    const grown = new Set<string>();
    for (const entity of world.query(SocketTrait)) {
        const socket = readTrait(entity, SocketTrait);
        if (socket?.planted) grown.add(socket.fruit);
    }
    return fruitOrder.filter((fruit) => grown.has(fruit));
}

/** Every fruit a tree grows, in the fruit table's order: the record makes
 *  a new fruit fail the typecheck until it is here. */
const fruitKinds: Record<Fruit, true> = {
    [PlotCrop.Lime]: true,
    [PlotCrop.Orange]: true,
    [PlotCrop.Mango]: true,
};
const fruitOrder = Object.keys(fruitKinds) as Fruit[];

/** A hot day's draw: the island's seed, the day, and the fruits it may
 *  raise. */
export interface HotFruitOptions {
    seed: number;
    day: number;
    fruits: readonly Fruit[];
}

/** The fruit whose juice a hot day raises, of `fruits`, or null for none. */
export function drawHotFruit({
    seed,
    day,
    fruits,
}: HotFruitOptions): Fruit | null {
    if (fruits.length === 0) return null;
    return fruits[
        Math.floor(hashNumbers(seed, day, hotFruitSalt) * fruits.length)
    ];
}

/** The fruit `day`'s heat raises: the one the forecast saved, or,
 *  before the room has saved it, the one it would save now. */
function readHotFruit(
    world: World,
    { seed, day }: Omit<HotFruitOptions, "fruits">,
) {
    const entity = findWeather(world);
    const weather = entity && readTrait(entity, IslandWeatherTrait);
    if (weather?.hotDay === day) return weather.hotFruit;
    return drawHotFruit({ seed, day, fruits: listIslandFruits(world) });
}

/** The day of the window the forecast shows, the one on or the next,
 *  today's or tomorrow's, when it is hot, or 0 otherwise. */
function findForecastHotDay(seed: number, unixSeconds: number) {
    const today = readIslandDay(unixSeconds);
    for (let day = today; day <= today + 1; day++) {
        const window = readWindow(seed, day);
        if (window && window.endsAtSeconds > unixSeconds)
            return window.weather === Weather.Heat ? day : 0;
    }
    return 0;
}

/** The day's window, or null on a calm day. */
export function readWindow(seed: number, day: number): WeatherWindow | null {
    const weather = drawWeather(seed, day);
    if (weather === Weather.Calm) return null;
    const { startHour, endHour } = weathers[weather];
    const dayStart = day * islandDaySeconds;
    return {
        weather,
        startsAtSeconds: dayStart + (startHour / 24) * islandDaySeconds,
        endsAtSeconds: dayStart + (endHour / 24) * islandDaySeconds,
    };
}

/** Seconds of rain between two wall-clock seconds. */
export function countRainSeconds(
    seed: number,
    fromSeconds: number,
    toSeconds: number,
) {
    let rain = 0;
    for (
        let day = readIslandDay(fromSeconds);
        day * islandDaySeconds < toSeconds;
        day++
    ) {
        const window = readWindow(seed, day);
        if (window?.weather !== Weather.Rain) continue;
        const from = Math.max(fromSeconds, window.startsAtSeconds);
        const to = Math.min(toSeconds, window.endsAtSeconds);
        if (to > from) rain += to - from;
    }
    return rain;
}

/** The island's growth clock at `unixSeconds`: the wall clock, gaining
 *  half again of each second of rain. Every tree's stamp reads it, so a
 *  restart, a planting and a full tree's pick work as on the wall. */
export function calculateGrowthSeconds(
    world: World,
    unixSeconds = readUnixSeconds(world),
) {
    const entity = findWeather(world);
    const weather = entity && readTrait(entity, IslandWeatherTrait);
    if (!weather?.seed) return unixSeconds;
    const rain =
        weather.rainBeforeSeconds +
        countRainSeconds(
            weather.seed,
            weather.settledDay * islandDaySeconds,
            unixSeconds,
        );
    return unixSeconds + (weathers[Weather.Rain].multiplier - 1) * rain;
}

/** The window on now, if any, with its hot fruit on a hot day. */
export function findWindowOn(world: World) {
    const entity = findWeather(world);
    const seed = entity && readTrait(entity, IslandWeatherTrait)?.seed;
    if (!seed) return null;
    const now = readUnixSeconds(world);
    const day = readIslandDay(now);
    const window = readWindow(seed, day);
    if (!window || now < window.startsAtSeconds || now >= window.endsAtSeconds)
        return null;
    return { ...window, hotFruit: readHotFruit(world, { seed, day }) };
}

/** The next window that starts after now, today's or one of the next
 *  `days`, with its hot fruit, or null for none so soon. */
export function findNextWindow(world: World, days = 1) {
    const entity = findWeather(world);
    const seed = entity && readTrait(entity, IslandWeatherTrait)?.seed;
    if (!seed) return null;
    const now = readUnixSeconds(world);
    const today = readIslandDay(now);
    for (let day = today; day <= today + days; day++) {
        const window = readWindow(seed, day);
        if (window && window.startsAtSeconds > now)
            return { ...window, hotFruit: readHotFruit(world, { seed, day }) };
    }
    return null;
}

/** The juice a hot afternoon raises now and its multiplier, or null. */
export function findHeat(world: World) {
    const window = findWindowOn(world);
    if (window?.weather !== Weather.Heat || !window.hotFruit) return null;
    return {
        fruit: window.hotFruit,
        multiplier: weathers[Weather.Heat].multiplier,
    };
}

/** Draws the island's seed once, from the wall clock it is drawn at, adds
 *  each ended day's rain to the record as the day ends, and saves a hot
 *  day's fruit as the forecast first names it. */
function settleWeather(step: AuthoritativeStep) {
    const entity = findWeather(step.world);
    const weather = entity && readTrait(entity, IslandWeatherTrait);
    if (!entity || !weather) return;
    const now = readUnixSeconds(step.world);
    const today = readIslandDay(now);
    if (!weather.seed) {
        const seed = Math.floor(now) % 0xffffffff || 1;
        setTrait(step, entity, IslandWeatherTrait, {
            seed,
            settledDay: today,
            rainBeforeSeconds: -countRainSeconds(
                seed,
                today * islandDaySeconds,
                now,
            ),
        });
        return;
    }
    const hotDay = findForecastHotDay(weather.seed, now);
    if (hotDay && hotDay !== weather.hotDay) {
        const hotFruit = drawHotFruit({
            seed: weather.seed,
            day: hotDay,
            fruits: listIslandFruits(step.world),
        });
        //  An island with no tree planted yet waits for one.
        if (hotFruit)
            setTrait(step, entity, IslandWeatherTrait, { hotDay, hotFruit });
    }
    if (today <= weather.settledDay) return;
    setTrait(step, entity, IslandWeatherTrait, {
        settledDay: today,
        rainBeforeSeconds:
            weather.rainBeforeSeconds +
            countRainSeconds(
                weather.seed,
                weather.settledDay * islandDaySeconds,
                today * islandDaySeconds,
            ),
    });
}

//  The island's sky in each window, as the engine's weather draws it. The
//  rain keeps more sun than a storm's, whose sun at 0.26 would darken a
//  sunny tycoon frame past its grey; the heat warms and saturates it.
/** The island's rain: a grey, cooler sky, its streaks, the ground wet. */
export const islandRain = defineWeather("rain", {
    sun: 0.55,
    fill: 0.95,
    fog: 1.6,
    exposure: 0.95,
    wind: 1.8,
    godRays: 0,
    overcastShare: 0.6,
    temperatureOffset: -0.12,
    saturationOffset: -0.3,
    rainShare: 0.6,
    ground: { wetness: 1 },
});

/** A hot afternoon: a warmer, richer frame. */
export const islandHeat = defineWeather("heat", {
    exposure: 1.03,
    temperatureOffset: 0.15,
    saturationOffset: 0.12,
});

/** The sky of each of the island's windows. */
const windowSkies: Record<Weather, WeatherHandle> = {
    [Weather.Calm]: clearWeather,
    [Weather.Rain]: islandRain,
    [Weather.Heat]: islandHeat,
};

/** The sky of the window on now. */
const readIslandSky = (world: World) =>
    windowSkies[findWindowOn(world)?.weather ?? Weather.Calm];

/** The engine's weather with the island's presets, opening settled in the
 *  window on once the island's seed is drawn, as a room that opens in the
 *  rain opens wet. */
export const islandSkies = weather({
    presets: [clearWeather, islandRain, islandHeat],
    start: (step) => {
        const entity = findWeather(step.world);
        const record = entity && readTrait(entity, IslandWeatherTrait);
        return record?.seed ? readIslandSky(step.world) : null;
    },
});

/** Sets the engine's weather to the window on now; a set to the sky it
 *  holds already writes nothing. */
function setIslandSky(step: AuthoritativeStep) {
    setWeather(step, readIslandSky(step.world));
}

export const islandWeather = definePlugin(() => ({
    name: "island-weather",
    requires: [weather],
    systems: [
        defineSystem({
            name: "settle",
            phase: Phase.Rules,
            description:
                "Draws the island's weather seed once, and adds each ended island day's rain to the growth clock's record.",
            run: settleWeather,
        }),
        defineSystem({
            name: "sky",
            phase: Phase.Rules,
            description:
                "Sets the engine's weather to the island's window on now: rain, heat or clear.",
            run: setIslandSky,
        }),
    ],
}))();

/** A fruit's name as a line starts with it: Orange from the fruit
 *  table's `orange`. */
export function nameFruit(fruit: string) {
    return `${fruit.charAt(0).toUpperCase()}${fruit.slice(1)}`;
}
