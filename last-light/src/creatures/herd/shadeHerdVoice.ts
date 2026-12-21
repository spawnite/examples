import { ShadeKind } from "../../night/shades";
import { shadeAnchors } from "../anchors";
import {
    readShadeVoiceWeight,
    ShadeVoice,
    type ShadeVoiceAsk,
} from "../shadeVoices";
import type { CreatureFile } from "../kinds";
import type { Drawn } from "./shadeHerdDrawn";

/** Asks `drawn` to say `voice` this frame, unless it asks a weightier
 *  one, as it has one mouth. */
export function raiseVoice(drawn: Drawn, voice: ShadeVoice) {
    if (
        drawn.voice === null ||
        readShadeVoiceWeight(voice) > readShadeVoiceWeight(drawn.voice)
    )
        drawn.voice = voice;
}

/** Seconds between a creature's breaths, at the most: each breathes on
 *  its own seed between three quarters of it and all of it. */
export const breathSeconds = 4;

/** Counts `drawn` down to its next breath, and asks it while it neither
 *  calls nor strikes. */
export function breathe(drawn: Drawn, seconds: number) {
    drawn.breath -= seconds;
    if (drawn.breath > 0) return;
    drawn.breath = breathSeconds * (0.75 + drawn.seed * 0.25);
    if (drawn.tell < 0 && drawn.notice < 0)
        raiseVoice(drawn, ShadeVoice.Breath);
}

/** The share of its height a creature's voice sounds from, about its
 *  mouth. */
const mouthShare = 0.7;

/** This frame's asks of the herd's voices. */
export const asks: ShadeVoiceAsk[] = [];

/** Adds the voice `drawn` asks this frame to `asks`, from its mouth, and
 *  clears it. A watcher says nothing. */
export function askVoice(drawn: Drawn, spec: CreatureFile) {
    const voice = drawn.voice;
    drawn.voice = null;
    if (voice === null || spec.kind === ShadeKind.Watcher) return;
    const { x, y, z } = drawn.feet;
    const mouth = spec.height * mouthShare;
    //  The voice follows the creature's view, whose scale its offset takes
    //  on: divided out, so its mouth stands where it stood at a point.
    const view = shadeAnchors.get(drawn.entity)?.matrixWorld.elements;
    const scale = view ? Math.hypot(view[4], view[5], view[6]) : 1;
    asks.push({
        kind: spec.voices ?? spec.kind,
        voice,
        at: { x, y: y + mouth, z },
        creature: drawn.entity,
        mouth: [0, scale > 0 ? mouth / scale : mouth, 0],
    });
}
