import {
    defaultPoseLevels,
    PoseInterpolation,
    type PoseLevel,
} from "@spawnite/engine/core";

/** How often another keeper's body is posed by how much of the screen's
 *  height it spans: the engine's two levels, then one past about 10 m
 *  from the camera, under 0.16 of the screen's height at the camera's
 *  lens, posed 10 times a second and blended between, as Unreal's
 *  animation budget allocator interpolates a far mesh. A far keeper's
 *  shot, reload or hit is drawn within about half a tenth of a second,
 *  or about a tenth after another, in the place of one of the level's
 *  poses. It saved
 *  about 1.1 ms of a 17 ms frame standing with 30 others in view on the
 *  reference desktop. */
export const keeperPoseLevels: readonly PoseLevel[] = [
    ...defaultPoseLevels,
    {
        screenSize: 0.16,
        posesPerSecond: 10,
        framesPerPose: 3,
        interpolateSkippedFrames: PoseInterpolation.Always,
    },
];
