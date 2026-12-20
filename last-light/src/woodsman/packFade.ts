import type { NearCameraFadeProps } from "@spawnite/engine";

/** Metres from the camera over which the rucksack fades while a gun is
 *  aimed, on the aim's own blend. Out of the aim it draws whole, since the
 *  play camera on a steep look up comes as close as the aim does. Every
 *  sampled close aim, standing, crouched and walking at every pitch, stood
 *  0.32 to 0.90 m from the pack with the eye 0.75 m back.
 *  The aim's eye ships 1.15 m back, which stands the pack at most 1.30 m
 *  off, so the pack is gone from 1.45 m in. The band starts at the play
 *  camera's level distance, so the fade spreads over the camera's whole
 *  travel in and eases with it. */
export const packFadeBand = {
    fadeStart: 2.4,
    fadeEnd: 1.45,
    whileAiming: true,
} as const satisfies NearCameraFadeProps;

/** The nearest metres from the camera to the rucksack the table read: the
 *  close aim's farthest, with the aim's eye this far back, and the play
 *  camera's nearest at a level look. */
export const packDistances = {
    closeAimFarthest: 0.9,
    measuredEyeBack: 0.75,
    playCameraLevelNearest: 2.44,
} as const;
