import { findTimeOfDay, type World } from "@spawnite/engine/core";
import { barnRules, isNightHour } from "./barn";
import { FarmCalendarTrait } from "./weather";

/** The farm's hours since its first dawn: the farm's day, which turns
 *  at dawn, and the hour into it, so the hours from midnight to dawn
 *  count to the day before. Rises through a night, a sleep and the time
 *  away, as the day and the hour are the whole game's, whichever system
 *  reads it in a step: on the step the clock passes dawn, before
 *  `turnWeather` turns the calendar, the calendar still reads the night,
 *  and the day it is about to turn to counts already. */
export function readFarmHours(world: World) {
    const calendar = world.get(FarmCalendarTrait);
    const hour = findTimeOfDay(world) ?? 0;
    const isUnturnedDawn =
        calendar?.isNight === true &&
        !isNightHour(hour) &&
        hour >= barnRules.dawnHour;
    const day = (calendar?.day ?? 0) + (isUnturnedDawn ? 1 : 0);
    return day * 24 + (hour < barnRules.dawnHour ? hour + 24 : hour);
}

/** The farm's day of the farm hour `hours`, which turns at dawn. */
export const readHoursDay = (hours: number) =>
    Math.floor((hours - barnRules.dawnHour) / 24);
