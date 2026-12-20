import {
    type HitZoneFadeBlend,
    type HitZoneLine,
    type ModelGait,
} from "@spawnite/engine";
import { AshenClip, ashenFile } from "../creatures/kinds";
import { ShadeKind, shadeSurfaces } from "../night/shades";
import { coreMultiplier, CreatureZone } from "./cores";

//  The common Ashen's model as the engine judges it: its fitted shapes,
//  its head on its head bone, and the loops its records play, which the
//  room poses a shot's moment from and the herd draws from.

/** The modes the common's locomotion record plays. */
export enum AshenMode {
    /** Rest, the stalk and the gallop, by the speed the room measures. */
    Prowl = "prowl",
    /** The drain's loop, while it channels a lantern's flame. */
    Channel = "channel",
}

/** The common's head, its weak spot, on its `Head` bone: the fitted head
 *  shape, renamed and at the weak spot's multiplier. Every other fitted
 *  shape is its body at 1x (`spawnite model check` lists the set). */
const ashenHead: HitZoneLine = {
    name: CreatureZone.Core,
    bone: "Head",
    multiplier: coreMultiplier,
    surface: shadeSurfaces[ShadeKind.Shade].core,
};

/** The fitted left shoulder held to 0.12 m round its ends, under the
 *  fit's 0.137: at its lunge's wind-up the head dips beside it, where the
 *  fitted shape stands ahead of the drawn head's front and a shot at the
 *  head would meet the shoulder first
 *  (`test/creatures/ashenHitRead.test.tsx`).
 *  ponytail: a game line over one fitted shape, until a visible weak spot
 *  scores ahead of a fitted body shape in the engine. */
const ashenLeftShoulder: HitZoneLine = { bone: "LeftShoulder", radius: 0.12 };

/** The head's lines alone, which a kind with its own fitted shoulder
 *  registers. */
export const ashenHeadLines: HitZoneLine[] = [ashenHead];

/** The lines the model registers over its fitted shapes. */
export const ashenHitZones: HitZoneLine[] = [ashenHead, ashenLeftShoulder];

/** Metres a second from which the Ashen's stalk plays whole, under every
 *  speed it runs at, so a steady gait plays one clip, as the herd's shader
 *  draws two at most. */
export const stalkFrom = 1.5;

//  The stalk at every run: at 3.2 m/s the gallop plays at under half its
//  stride's pace. The stride speeds are the file's, as
//  `test/creatures/ashen.test.ts` measures them.
const gaitSpeeds = ashenFile.gaitSpeeds ?? { stalk: 5, gallop: 7 };
export const ashenGaits: readonly ModelGait[] = [
    { mode: AshenMode.Prowl, clip: AshenClip.Idle, blendSpeed: 0 },
    {
        mode: AshenMode.Prowl,
        clip: AshenClip.Stalk,
        blendSpeed: stalkFrom,
        strideSpeed: gaitSpeeds.stalk,
    },
    { mode: AshenMode.Channel, clip: AshenClip.Drain, blendSpeed: 0 },
];

/** What the Ashen's model wears beside its manifest entry, which
 *  `../models.ts` registers in its one registration of the model. */
export const ashenModelExtras = {
    hitZones: ashenHitZones,
    //  The herd mixes two whole posed bodies in a fade.
    hitZoneFadeBlend: "posed" as `${HitZoneFadeBlend.Posed}`,
    gaits: ashenGaits,
};
