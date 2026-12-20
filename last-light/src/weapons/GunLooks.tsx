import { Color } from "three";
import {
    HitMark,
    HitMarker,
    Tracers,
    Views,
    type HitMarkerProps,
    type HitMarkLook,
    type TracerLook,
} from "@spawnite/engine";
import { emberHit, emberWeakSpotHit } from "@spawnite/assets/sounds";
import { listFamily } from "./arms";
import { GunFamily } from "./gunFamily";
import { readNightGlowFactor } from "../effects/heldGlow";

//  The engine's hit marker and tracers in the game's look, mounted once in
//  the scene, which takes over from the ones `weapons()` mounts. The marks
//  keep the engine's shapes, sizes and times and play the embers' hit, and
//  the herd plays the kill's burst of flame for the player whose hit it
//  was. The tracers hold their colour through the frame's exposure. Each
//  value is a starting value for the play check.

//  A gun's hit answers its report from under it: every answer in Arc
//  Raiders' and Hunt's gameplay video sits 2 to 11 dB under its report,
//  Arc's 150 to 240 ms after the shot. Over 10 ms windows
//  the body hit sits 1 dB under the report's peak, and 3 dB over the
//  report where its own peak lands, 160 ms after the shot.

/** Seconds a gun's hit sound waits after the shot, past the report's crack
 *  and boom. */
export const hitSoundDelaySeconds = 0.14;

/** Each play's pitch strays 4% either way, so a run of hits never repeats
 *  one sample. */
const hitPitch: HitMarkLook["pitch"] = [0.96, 1.04];

/** A gun's marks: the engine's, sounding a body hit, a core hit and a kill
 *  past the report, with a weak spot in the gold the creature's spark
 *  flares. */
export const gunMarks = {
    [HitMark.Hit]: {
        sounds: [emberHit],
        volume: 0.35,
        pitch: hitPitch,
        soundDelaySeconds: hitSoundDelaySeconds,
    },
    [HitMark.WeakSpot]: {
        sounds: [emberWeakSpotHit],
        volume: 0.3,
        pitch: hitPitch,
        soundDelaySeconds: hitSoundDelaySeconds,
        color: "#ffc83d",
    },
    [HitMark.Kill]: {
        sounds: [emberHit],
        volume: 0.35,
        pitch: hitPitch,
        soundDelaySeconds: hitSoundDelaySeconds,
    },
} satisfies NonNullable<HitMarkerProps["marks"]>;

//  Unreal's Niagara and Unity's HDRP hold an emissive's colour through
//  the exposure on its material, `EyeAdaptationInverse` and the Exposure
//  Weight; none blends a tracer's look by the hour (from memory). The
//  revolver's orange over 1 reads as a line of light under the night's
//  exposure of about 1.2, and the noon's 2.4 draws it twice as bright and
//  paler, so a weight of 0 holds the night's look at every hour.
//  A dash a few metres long and millimetres wide reads as a round in
//  flight, as shipped shooters draw a tracer (from memory): a line the
//  shot's length, centimetres wide where it passes the camera, reads as a
//  plank, and a green past 1 clips the orange to a pale cream.
/** Every gun's streak: a short dash of the muzzle flash's orange over 1,
 *  its green under 1 so the screen keeps it orange, held through the
 *  frame's exposure at the look it takes at night, thinner than the
 *  engine's, so it reads as a round in flight rather than a laser. */
export const gunTracer = {
    color: new Color(2.4, 0.6, 0.08).multiplyScalar(readNightGlowFactor(0)),
    exposureWeight: 0,
    opacity: 1,
    width: 0.012,
    minWidthPixels: 1.5,
    length: 4,
} satisfies Partial<TracerLook>;

//  From behind the shoulder a round's line runs nearly along the view,
//  so the shooter's own streak stands beside the gun under the flame on
//  the flash's frame, since the camera climbs on that frame, and reads as
//  a second effect; with none for the shooter the flame alone reads. Hunt:
//  Showdown draws no tracer for a revolver, and shipped shooters that keep
//  the shooter's own start it a few metres downrange (from memory).
/** A revolver's streak, which every page but the shooter's draws, as the
 *  cue that gives a shooter away: a 6 m dash of the guns' held orange, 8 mm
 *  across, flying from 1.5 m ahead of the muzzle to the hit at 300 m/s, so
 *  its first frame at 30 a second shows it from 4 m to 10 m out, and the
 *  revolver's 50 m lands in 167 ms. It fades over 50 ms. The
 *  revolver's shot is instant, so the streak is a picture of a hit
 *  already judged. */
export const revolverTracer = {
    length: 6,
    ahead: 1.5,
    speed: 300,
    fadeSeconds: 0.05,
    width: 0.008,
    minWidthPixels: 1.5,
    color: gunTracer.color,
    exposureWeight: 0,
    opacity: 1,
    hiddenFromShooter: true,
} satisfies Partial<TracerLook>;

/** Each revolver's own streak; the long guns keep every gun's look. */
export const gunTracers: Readonly<Record<string, Partial<TracerLook>>> =
    Object.fromEntries(
        listFamily(GunFamily.Revolver).map((gun) => [gun, revolverTracer]),
    );

export function GunLooks() {
    return (
        <>
            <HitMarker marks={gunMarks} />
            <Views>
                <Tracers {...gunTracer} weapons={gunTracers} />
            </Views>
        </>
    );
}
