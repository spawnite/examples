import {
    addOrSetTrait,
    MachinePausedTrait,
    readGameSeconds,
    setTrait,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isGrowingCropStage } from "../kits/diorama-village";
import { farmCrops } from "./crops";
import { FarmMapTrait } from "./maps";
import {
    isThirsty,
    plotCropStages,
    plotGrowth,
    PlotMachine,
    PlotTrait,
    WateredTrait,
    wateringRules,
    type PlotState,
} from "./plot";
import { SprinklerTiming, sprinklerTiming } from "./sprinklers";
import { isSprinkled } from "./upgrades";
import type { RunOptions } from "./sleep";
import { countUp } from "./tally";

//  A plot's own timer, apart from the sleep that runs it, so a job's run
//  can age a plot it never reached without importing the sleep, which
//  imports the jobs.

/** Whether a hold stands over `entity`'s machine wait, so a night
 *  passes it by as the hold stops the clock it counts. */
export const isTimerHeld = (entity: Entity, waitHeldAtSeconds: number | null) =>
    waitHeldAtSeconds !== null || entity.has(MachinePausedTrait);

/** Whether a sprinkler waters each stage of `world`'s plots as it
 *  begins, so skipped time waters them as played time does. */
function isSprinkledAtEachStage(world: World) {
    const map = world.get(FarmMapTrait)?.map;
    return (
        sprinklerTiming === SprinklerTiming.StageStart &&
        !!map &&
        isSprinkled(world, map)
    );
}

/** Runs `plot` on by `seconds`: through its crop's stages, and its soil
 *  drying. A held wait stays where it stands. On a map a sprinkler
 *  waters at each stage's start, each stage the run enters, and a thirsty
 *  one it starts in, takes the watering's share off as it would played.
 *  Counts into `run` a crop that ripened. */
export function advancePlot(
    writer: Authority,
    world: World,
    plot: Entity,
    { seconds, run }: RunOptions,
) {
    const record = plot.get(PlotTrait);
    if (!record) return;
    const { value, context, waitedSeconds } = PlotMachine.read(plot);
    //  The stage a sprinkler last watered in the run, and the seconds
    //  before the run's end it did, written once the run ends.
    let sprinkled = null as PlotState | null;
    let sprinkledSecondsAgo = 0;
    if (
        waitedSeconds !== undefined &&
        !isTimerHeld(plot, record.waitHeldAtSeconds)
    ) {
        const isSprinkledHere = isSprinkledAtEachStage(world);
        const { growSeconds } = farmCrops[context.crop];
        let state = value;
        let waited = waitedSeconds + seconds;
        //  A stage the run enters began `waited` seconds before its end,
        //  and its sprinkler watered it then.
        const sprinkle = (stageState: PlotState, secondsAgo: number) => {
            const stage = plotCropStages[stageState];
            if (!isSprinkledHere || !isGrowingCropStage(stage)) return;
            sprinkled = stageState;
            sprinkledSecondsAgo = secondsAgo;
            waited += growSeconds[stage] * wateringRules.share;
        };
        if (isThirsty(plot)) sprinkle(state, seconds);
        for (
            let next = plotGrowth[state];
            next !== undefined;
            next = plotGrowth[state]
        ) {
            const stage = plotCropStages[state];
            if (!isGrowingCropStage(stage)) break;
            const stageSeconds = growSeconds[stage];
            if (waited < stageSeconds) break;
            waited -= stageSeconds;
            state = next;
            sprinkle(state, waited);
        }
        if (state === "ripe" && value !== "ripe")
            countUp(run.ripened, farmCrops[context.crop].item);
        setTrait(writer, plot, PlotTrait, {
            state,
            waitStartAtSeconds: plotGrowth[state]
                ? readGameSeconds(world) - waited
                : null,
            waitHeldAtSeconds: null,
        });
    }
    const watered = plot.get(WateredTrait);
    if (watered)
        setTrait(writer, plot, WateredTrait, {
            atSeconds: watered.atSeconds - seconds,
        });
    if (sprinkled)
        addOrSetTrait(writer, plot, WateredTrait, {
            state: sprinkled,
            atSeconds: readGameSeconds(world) - sprinkledSecondsAgo,
        });
}
