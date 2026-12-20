import {
    createQuery,
    defineEvent,
    emitEvent,
    findTimeOfDay,
    Not,
    readEach,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { barnRules } from "./barn";
import { FarmMapTrait, LeftMapTrait } from "./maps";
import { isThirsty, PlotTrait, soakPlot } from "./plot";
import { isSprinkled } from "./upgrades";

//  The tinker's sprinklers, the farm's rules and not the kit's. A
//  sprinkler waters its plot's stage the step the stage's wait begins,
//  as Stardew Valley's waters each crop day's soil, since a stage here
//  lasts seconds where Stardew Valley's lasts a day. So a sprinkled plot
//  never waits thirsty, and a villager tending it pours nothing.

/** When a sprinkler waters. */
export enum SprinklerTiming {
    /** Each stage as its wait begins, at any hour. */
    StageStart = "stage-start",
    /** Only in the morning's first hour, from the barn's dawn: a stage
     *  that begins later waits for a can. */
    Dawn = "dawn",
}

/** When the farm's sprinklers water: the one switch between the two. */
export const sprinklerTiming: SprinklerTiming = SprinklerTiming.StageStart;

/** Whether a sprinkler at `timing` waters at `hour`, the clock's or
 *  undefined on a map with none. */
export function isSprinklingHour(
    timing: SprinklerTiming,
    hour: number | undefined,
) {
    if (timing === SprinklerTiming.StageStart) return true;
    return (
        hour !== undefined &&
        hour >= barnRules.dawnHour &&
        hour < barnRules.dawnHour + 1
    );
}

/** A sprinkler watered `plot`'s stage, on the plot. */
export const PlotSprinkledEvent = defineEvent("plotSprinkled");

const standingPlots = createQuery(PlotTrait, Not(LeftMapTrait));

/** Waters each thirsty plot of the map that stands where a sprinkler
 *  step bought reaches it. */
export function sprinklePlots(step: AuthoritativeStep) {
    const map = step.world.get(FarmMapTrait)?.map;
    if (!map || !isSprinkled(step.world, map)) return;
    if (!isSprinklingHour(sprinklerTiming, findTimeOfDay(step.world))) return;
    readEach(step.world, standingPlots, (_, plot) => {
        if (!isThirsty(plot)) return;
        soakPlot(step, plot);
        emitEvent(step, PlotSprinkledEvent, { entity: plot });
    });
}
