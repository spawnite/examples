import {
    type HitZoneFadeBlend,
    type HitZoneLine,
    type ModelGait,
} from "@spawnite/engine";
import { ashenRunnerFile, RunnerClip } from "../creatures/kinds";
import { AshenMode, ashenHeadLines, stalkFrom } from "./ashenModel";

//  The runner's model as the engine judges it, as `ashenModel.ts` gives
//  the common's: its fitted shapes, its head on its head bone, and the
//  loops its records play.

/** The lines the model registers over its fitted shapes: the common's
 *  head line, its head the weak spot on its `Head` bone, as the room
 *  counts it a common; the fitted shapes are its own, its shoulder
 *  included (`spawnite model check` lists the set). */
export const runnerHitZones: HitZoneLine[] = ashenHeadLines;

//  Its jog at every run, as the common's stalk: at its 4.8 m a second the
//  jog plays near its pace, where its run would play at 0.69. The stride
//  speed is the file's, as `test/creatures/ashenKinds.test.ts` measures it
//  and pins every kind's pace.
const { gaitSpeeds } = ashenRunnerFile;
export const runnerGaits: readonly ModelGait[] = [
    { mode: AshenMode.Prowl, clip: RunnerClip.Idle, blendSpeed: 0 },
    {
        mode: AshenMode.Prowl,
        clip: RunnerClip.Stalk,
        blendSpeed: stalkFrom,
        strideSpeed: gaitSpeeds.stalk,
    },
    //  Planted at the lantern for its fuse: its swell's crouch.
    { mode: AshenMode.Channel, clip: RunnerClip.Swell, blendSpeed: 0 },
];

/** What the runner's model wears beside its manifest entry, which
 *  `../models.ts` registers in its one registration of the model. */
export const runnerModelExtras = {
    hitZones: runnerHitZones,
    //  The herd mixes two whole posed bodies in a fade.
    hitZoneFadeBlend: "posed" as `${HitZoneFadeBlend.Posed}`,
    gaits: runnerGaits,
};
