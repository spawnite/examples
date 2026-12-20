import {
    type HitZoneFadeBlend,
    type HitZoneLine,
    type ModelGait,
} from "@spawnite/engine";
import { ashenThrowerFile, ThrowerClip } from "../creatures/kinds";
import { ShadeKind, shadeSurfaces } from "../night/shades";
import { AshenMode, stalkFrom } from "./ashenModel";
import { coreMultiplier, CreatureZone } from "./cores";

//  The thrower's model as the engine judges it, as `ashenModel.ts` gives
//  the common's: its fitted shapes, its head on its head bone, and the
//  loops its records play.

/** The thrower's head, its weak spot, on its `Head` bone: the fitted head
 *  shape, renamed and at the weak spot's multiplier. Every other fitted
 *  shape is its body at 1x (`spawnite model check` lists the set). */
const throwerHead: HitZoneLine = {
    name: CreatureZone.Core,
    bone: "Head",
    multiplier: coreMultiplier,
    surface: shadeSurfaces[ShadeKind.Caster].core,
};

/** The lines the model registers over its fitted shapes. */
export const throwerHitZones: HitZoneLine[] = [throwerHead];

//  The stalk at every run, as the common's. The stride speeds are the
//  file's at its draw scale, which a gait takes as given: the engine paces
//  a scaled body's feet by the clip's own stride.
const gaitSpeeds = ashenThrowerFile.gaitSpeeds ?? { stalk: 5, gallop: 7 };
export const throwerGaits: readonly ModelGait[] = [
    { mode: AshenMode.Prowl, clip: ThrowerClip.Idle, blendSpeed: 0 },
    {
        mode: AshenMode.Prowl,
        clip: ThrowerClip.Stalk,
        blendSpeed: stalkFrom,
        strideSpeed: gaitSpeeds.stalk,
    },
    { mode: AshenMode.Channel, clip: ThrowerClip.Channel, blendSpeed: 0 },
];

/** What the thrower's model wears beside its manifest entry, which
 *  `../models.ts` registers in its one registration of the model. */
export const throwerModelExtras = {
    hitZones: throwerHitZones,
    //  The herd mixes two whole posed bodies in a fade.
    hitZoneFadeBlend: "posed" as `${HitZoneFadeBlend.Posed}`,
    gaits: throwerGaits,
};
