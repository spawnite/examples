import { useQueryFirst, useWorldRead } from "@spawnite/engine";
import { findTimeOfDay, type World } from "@spawnite/engine/core";
import {
    DayDial,
    DialWeather,
    useDayHour,
    type DayDialProps,
} from "../kits/diorama-village";
import { barnRules } from "./barn";
import { goalPictures } from "./goalPictures";
import { SleepDoorTrait, isBedtime } from "./sleep";
import { FarmWeather, readFarmWeather } from "./weather";

/** The dial's sky for each of the farm's spells. */
const dialWeathers: Record<FarmWeather, DialWeather> = {
    [FarmWeather.Clear]: DialWeather.Clear,
    [FarmWeather.Rain]: DialWeather.Rain,
    [FarmWeather.Snow]: DialWeather.Snow,
};

/** The weather the farm stands in now, clear with no clock. */
function readWeatherNow(world: World) {
    const hour = findTimeOfDay(world);
    return hour === undefined
        ? FarmWeather.Clear
        : readFarmWeather(world, hour);
}

/** The farm's clock in the minimap's top right corner: the dial at the
 *  farm's hour with the spell the hour stands in drawn in its sky, and the
 *  bed pulsing on it from bedtime to the wake hour, on a map with a door
 *  to sleep at: the farmhouse's or the inn's. */
export function FarmClock({ className }: Pick<DayDialProps, "className">) {
    const hour = useDayHour();
    const weather = useWorldRead(readWeatherNow);
    const door = useQueryFirst(SleepDoorTrait);
    if (hour === undefined) return null;
    return (
        <DayDial
            hour={hour}
            dawnHour={barnRules.dawnHour}
            duskHour={barnRules.duskHour}
            weather={dialWeathers[weather]}
            badge={
                door && isBedtime(hour)
                    ? { image: goalPictures.bed, label: "Sleep" }
                    : undefined
            }
            className={className}
        />
    );
}
