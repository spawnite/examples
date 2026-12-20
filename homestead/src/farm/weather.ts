import {
    createQuery,
    defineTrait,
    findTimeOfDay,
    random,
    readGameSeconds,
    readEach,
    setTrait,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import {
    clearWeather,
    createWeatherReading,
    rainWeather,
    readWeather,
    setWeather,
    snowWeather,
    type WeatherHandle,
} from "@spawnite/engine/weather";
import { isNightHour } from "./barn";
import {
    isThirsty,
    PlotMachine,
    PlotTrait,
    soakPlot,
    WateredTrait,
} from "./plot";

//  Stardew Valley turns four seasons of 28 days and draws each day's
//  weather once, at the day's change: rain on 18% of spring and fall
//  days, 13 to 20% of summer's, snow on 63% of winter's, its first days
//  sunny and its third rainy, and the rain waters every crop. Animal
//  Crossing turns its seasons by the real date and its weather by the
//  hour, from a seed fixed for the island. No source read shows weather
//  in Hay Day, only seasonal decorations. The
//  farm's day is 20 minutes, so a season is a week of its days, a day
//  draws one spell of a few hours that a reload keeps, and its second
//  morning rains, so every new farm meets the rain that waters it.

/** The farm's seasons, in their order. */
export enum FarmSeason {
    Spring = "spring",
    Summer = "summer",
    Fall = "fall",
    Winter = "winter",
}

/** A spell's weather, each one of the plugin's presets by its name. */
export enum FarmWeather {
    Clear = "clear",
    Rain = "rain",
    Snow = "snow",
}

/** A day's spell: its weather from one hour to another. */
export interface FarmSpell {
    weather: FarmWeather;
    fromHour: number;
    toHour: number;
}

/** The weather's rules: the days a season lasts, the chance of each
 *  season's spell, the hours one starts between, how long it lasts and
 *  the hour it ends by, and the day that always rains. */
export const weatherRules = {
    seasonDays: 7,
    spells: {
        [FarmSeason.Spring]: { weather: FarmWeather.Rain, chance: 0.2 },
        [FarmSeason.Summer]: { weather: FarmWeather.Rain, chance: 0.15 },
        [FarmSeason.Fall]: { weather: FarmWeather.Rain, chance: 0.2 },
        [FarmSeason.Winter]: { weather: FarmWeather.Snow, chance: 0.6 },
    },
    spellStartHours: [7, 13],
    spellHours: [4, 9],
    lastHour: 22,
    firstRainDay: 2,
} as const;

const seasonOrder = Object.values(FarmSeason);

/** The season of the farm's `day`, counted from 0. */
export const readSeason = (day: number) =>
    seasonOrder[
        Math.floor(day / weatherRules.seasonDays) % seasonOrder.length
    ] as FarmSeason;

/** The spell `day` draws with `roll`, which returns 0 to 1, or null for a
 *  clear day. The days before the first rain day stand clear, for the
 *  first session's guide, and the first rain day always rains. */
export function drawSpell(day: number, roll: () => number): FarmSpell | null {
    const { weather, chance } = weatherRules.spells[readSeason(day)];
    if (day < weatherRules.firstRainDay) return null;
    if (day !== weatherRules.firstRainDay && roll() >= chance) return null;
    const [earliest, latest] = weatherRules.spellStartHours;
    const [shortest, longest] = weatherRules.spellHours;
    const fromHour = earliest + roll() * (latest - earliest);
    const hours = shortest + roll() * (longest - shortest);
    return {
        weather,
        fromHour,
        toHour: Math.min(fromHour + hours, weatherRules.lastHour),
    };
}

/** On the world: the farm's day, counted from 0 at a new farm and
 *  turned at each dawn, the day's spell or null for a clear one, and
 *  whether the hour last read stood in the night, null before the first
 *  read. */
export const FarmCalendarTrait = defineTrait("farmCalendar", {
    day: 0,
    spell: (): FarmSpell | null => null,
    isNight: null as boolean | null,
});

const presets: Record<FarmWeather, WeatherHandle> = {
    [FarmWeather.Clear]: clearWeather,
    [FarmWeather.Rain]: rainWeather,
    [FarmWeather.Snow]: snowWeather,
};

/** The weather the farm stands in at `hour`. */
export function readFarmWeather(world: World, hour: number) {
    const spell = world.get(FarmCalendarTrait)?.spell;
    return spell && hour >= spell.fromHour && hour < spell.toHour
        ? spell.weather
        : FarmWeather.Clear;
}

/** At the dawn that ends a night, turns the farm's day and draws its
 *  spell; then sets the weather the hour stands in, at once on the first
 *  read, so a farm that opens in the rain opens wet. A sleep's jump to
 *  the morning ends the night too. It runs after the save's hour is back
 *  on the clock. */
export function turnWeather(step: AuthoritativeStep) {
    const { world } = step;
    const hour = findTimeOfDay(world);
    const calendar = world.get(FarmCalendarTrait);
    if (hour === undefined || !calendar) return;
    const isNight = isNightHour(hour);
    const isFirstRead = calendar.isNight === null;
    if (calendar.isNight === true && !isNight) {
        const day = calendar.day + 1;
        setTrait(step, world, FarmCalendarTrait, {
            day,
            spell: drawSpell(day, () => random(step)),
            isNight,
        });
    } else if (calendar.isNight !== isNight)
        setTrait(step, world, FarmCalendarTrait, { isNight });
    setWeather(
        step,
        presets[readFarmWeather(world, hour)],
        isFirstRead ? { blendSeconds: 0, settled: true } : {},
    );
}

//  The soil keeps its dark while the rain falls, a set a second rather
//  than a step, and dries over the can's minute once it stops. A stage
//  that begins in the rain is watered on its first step, whatever the
//  soil's last set.
const soakSeconds = 1;
const soakWetness = 0.5;
const plots = createQuery(PlotTrait);
const reading = createWeatherReading();

/** While it rains and the ground stands half wet, waters every open
 *  plot: its soil darkens with the ground round it, and a stage that
 *  still takes a watering grows a share faster, as a can's does. */
export function rainOnPlots(step: AuthoritativeStep) {
    const { name, ground } = readWeather(step, reading);
    if (name !== rainWeather.name || (ground.wetness ?? 0) < soakWetness)
        return;
    const now = readGameSeconds(step);
    readEach(step.world, plots, (_, plot) => {
        if (plot.has(PlotMachine.is.wild)) return;
        const watered = plot.get(WateredTrait);
        const isFresh = watered && now - watered.atSeconds < soakSeconds;
        if (isFresh && !isThirsty(plot)) return;
        soakPlot(step, plot);
    });
}
