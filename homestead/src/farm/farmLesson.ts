import {
    readEvents,
    readGameSeconds,
    setTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { farmCrops } from "./crops";
import { findHomePlot, GuideStep, readGuideStep } from "./guide";
import { isGrowingCropStage } from "../kits/diorama-village";
import { plotCropStages, PlotTrait, PlotWateredEvent } from "./plot";

//  A watering takes a share of a stage's seconds off, about a second of
//  the first wheat's, which no player sees happen. So the lesson's
//  watering ends the stage it lands in: the crop visibly jumps on at the
//  press, and the dog's line says why. Every later watering keeps the
//  share.
/** Ends the home plot's stage at the lesson's watering, while the guide
 *  asks for it. */
export function growLessonWatering(step: AuthoritativeStep) {
    const { world } = step;
    //  Read at every guide step, so the lesson starts from its own watering.
    const waterings = readEvents(step, PlotWateredEvent);
    if (readGuideStep(world) !== GuideStep.Water) return;
    const home = findHomePlot(world);
    for (const { entity } of waterings) {
        if (!home || entity !== home) continue;
        const record = home.get(PlotTrait);
        if (!record) continue;
        const stage = plotCropStages[record.state];
        if (!isGrowingCropStage(stage)) continue;
        setTrait(step, home, PlotTrait, {
            waitStartAtSeconds:
                readGameSeconds(step) -
                farmCrops[record.crop].growSeconds[stage],
        });
    }
}
