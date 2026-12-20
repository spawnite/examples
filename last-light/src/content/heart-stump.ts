import { Vector3 } from "three";
import { uniform } from "three/tsl";
import { SurfaceType, type DetailLevel } from "@spawnite/engine";
import { triangleMesh } from "@spawnite/engine/core";
import type { YardPoint } from "../landmarks/sites";

//  The Heart's stump family: one giant burnt stump split open into a
//  shallow hollow with a bed of coals, built by `models/heart-stump.py`,
//  its far level and its solid. Its one material is
//  `heartStumpMaterial.ts`, which the Heart's yard (`HeartYard.tsx`) loads
//  and lays on both levels as it spreads the kind's props.

/** The stump's model id, its far level's and its solid's. */
export const heartStumpModel = "heart-stump";
export const heartStumpFarModel = "heart-stump-far";
export const heartStumpSolidModel = "heart-stump-collision";

/** The stump's measures, the model script's own once scaled: its trunk's
 *  radius above its flare and at its foot, its height to the broken
 *  crown's lowest front, how far its hollow's mouth opens either side of
 *  its front, how high its split rises and how deep its solid's hollow
 *  runs in from the mouth's chord at most, to the coals' front; the drawn
 *  hollow runs on behind the coals. */
export const heartStumpMeasures = {
    trunkRadius: 4.22,
    footRadius: 5.46,
    height: 9.9,
    mouthHalfDegrees: 28,
    archTop: 7.8,
    hollowDepth: 1.1,
} as const;

/** Where the stump stands in the Heart's yard: off its middle toward the
 *  back, its hollow facing the gate's side, so the fight has an open half
 *  in front of the hollow and a way round behind (est.). */
export const heartStumpAt: YardPoint = { right: 0, ahead: -8 };

/** The stump's solid, the baked mesh of `models/heart-stump.py`'s third
 *  model: its flared foot and its wall bent in through a hollow 1.1 m deep
 *  from its lip, the coals' front, where the drawn one runs 2 m. */
export const heartStumpCollider = {
    shape: triangleMesh(),
    surface: SurfaceType.Wood,
};

/** How strongly the stump glows: 1 while its guardian stands, its embers
 *  dull once it has fallen. The yard eases it toward the site's state
 *  (`setHeartStumpGlow`). */
export const heartStumpGlowShare = uniform(1);
/** The share of the glow the embers keep once the guardian has fallen:
 *  the coals smoulder, the veins go dark (est.). */
export const fallenGlowShare = 0.12;

/** The point on the ground under the stump's axis, which its smoulder
 *  fades up the trunk from. The yard sets it as it lays the stump. */
export const heartStumpFoot = uniform(new Vector3());

/** How far the hour is into the night, from 0 at day to 1 at settled
 *  night, which the stump's smoke outburn and its smoulder fade in on. The
 *  yard sets it from the look's daylight each frame. */
export const heartStumpNight = uniform(0);

/** Sets the stump's glow, from 0 to 1. One Heart stands, so the family's
 *  one material carries its state. */
export function setHeartStumpGlow(share: number) {
    heartStumpGlowShare.value = share;
}

/** Reads the stump's glow, for the yard's easing and its tests. */
export const readHeartStumpGlow = () => heartStumpGlowShare.value;

/** The stump's far level: from 60 m, as the forts' tower, casting no
 *  shadow, as the content standard's far model does. */
export const heartStumpLevels: DetailLevel[] = [
    {
        model: heartStumpFarModel,
        distance: 60,
        castShadow: false,
    },
];

/** What a placement of the stump spreads: it hides a character behind it
 *  and marks the Deep's last site, so it draws at every quality level to
 *  the room's reach, near and far, with its own solid apart. */
export const heartStumpKind = {
    model: heartStumpModel,
    levels: heartStumpLevels,
    collider: false,
    conceals: true,
    cue: true,
} as const;
