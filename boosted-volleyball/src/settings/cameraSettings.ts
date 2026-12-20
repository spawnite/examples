import type { CameraFieldOfView } from "@spawnite/engine";
import { create } from "zustand";

//  The chase camera's numbers, the player's own: Rocket League's default
//  camera and the common pro settings. Only the page reads them, so they
//  live in the player's settings, not in the room's tuning record.

/** 90 across a 16:9 screen, Rocket League's factory lens, and the range
 *  its own setting gives, 60 to 110. The player's figure is the engine's
 *  Field of view setting, which the camera's own row also sets. */
export const carLens: CameraFieldOfView = {
    degrees: 90,
    min: 60,
    max: 110,
    fixed: false,
};

/** The chase camera's settings. */
export interface CameraNumbers {
    /** Metres behind the car. RL 270 units. */
    distance: number;
    /** Metres above the car. RL 100 units. */
    height: number;
    /** Degrees the eye looks down from level, negative down. RL -3. */
    angleDegrees: number;
    /** 0 to 1: how tightly the eye swings round behind the car. RL's
     *  factory 0.5, its common pro value 0.35. */
    stiffness: number;
    /** How fast the eye moves between the chase and the ball. RL's
     *  factory 1, its median 1.5. */
    ballCamTransition: number;
    /** Whether the ball camera is on. It defaults to on in drills and
     *  matches. Press C to toggle it. */
    isBallCam: boolean;
    /** Whether the player's own heavy hit kicks the camera: on, as
     *  Rocket League's Camera Shake is by default. */
    isCameraShake: boolean;
}

/** Rocket League's factory camera,
 *  with the distance and height fitted to this car: at 2.85 m and 1.1 m
 *  it stands about as tall on the screen as Rocket League's car does on
 *  its own, with the lens unchanged. */
export const defaultCameraNumbers: Readonly<CameraNumbers> = Object.freeze({
    distance: 2.85,
    height: 1.1,
    angleDegrees: -3,
    stiffness: 0.5,
    ballCamTransition: 1,
    isBallCam: true,
    isCameraShake: true,
});

/** Each slider's range on the Settings panel, which the room also keeps
 *  a kept value within. */
export const cameraRanges: Readonly<
    Record<
        Exclude<keyof CameraNumbers, "isBallCam" | "isCameraShake">,
        readonly [number, number]
    >
> = Object.freeze({
    distance: [1.5, 5],
    height: [0.4, 2.5],
    angleDegrees: [-15, 0],
    stiffness: [0, 1],
    ballCamTransition: [0.5, 3],
});

/** The camera's settings and their setters. */
export interface CameraSettingsStore extends CameraNumbers {
    set: (changes: Partial<CameraNumbers>) => void;
    toggleBallCam: () => void;
}

/** The player's camera settings. The room keeps them in the player's own
 *  record, as `./playerSettings.ts` says, and `CarViews` puts them
 *  here as the player joins. */
export const useCameraSettings = create<CameraSettingsStore>()((set) => ({
    ...defaultCameraNumbers,
    set: (changes) => set(changes),
    toggleBallCam: () => set((state) => ({ isBallCam: !state.isBallCam })),
}));

export function readIsBallCam() {
    return useCameraSettings.getState().isBallCam;
}
