import { useFrame } from "@react-three/fiber";
import {
    daylightSettings,
    PointLight,
    useLookDaylight,
    type PointLightObject,
    type PointLightProps,
} from "@spawnite/engine";
import { useRef } from "react";
import { MathUtils, Vector3 } from "three";
import { noonHour } from "../scenes/forestLooks";

/** What a `SunFill` takes: a point light's place, colour, strength at the
 *  noon look's hour and reach, whether it is a cue, and how far from the
 *  camera it burns. */
export type SunFillProps = Pick<
    PointLightProps,
    "name" | "position" | "color" | "intensity" | "distance" | "cue"
> & {
    /** Metres from the camera within which it burns, fading out over the
     *  last quarter, the same at every quality level; it burns at any
     *  distance when left out. */
    cameraRange?: number;
};

/** The share of `cameraRange` a fill fades out over. */
const fadeShare = 0.25;

//  The light's place in the world, written each frame.
const at = new Vector3();

/** How high the sun stands at the noon look's hour on the engine's arc,
 *  where the fill is whole. */
const noonElevationRadians =
    daylightSettings.dayCycle.peakElevation *
    Math.sin((Math.PI * noonHour) / daylightSettings.dayCycle.daylightHours);

/** Options for `readSunFillIntensity`: the sun's vertical direction, camera
 *  distance in metres, noon candela intensity, and optional camera cutoff. */
export interface SunFillIntensityOptions {
    readonly sunDirectionY: number;
    readonly distanceFromCamera: number;
    readonly intensity: number;
    readonly cameraRange?: number;
}

/** A fill's intensity at `sunDirectionY`, `distanceFromCamera` metres from
 *  the camera, given its noon `intensity` and optional `cameraRange`: whole
 *  from noon down to 0 at sunset and fading out over the last quarter of
 *  `cameraRange`. */
export function readSunFillIntensity({
    sunDirectionY,
    distanceFromCamera,
    intensity,
    cameraRange,
}: SunFillIntensityOptions): number {
    const elevation = Math.asin(MathUtils.clamp(sunDirectionY, -1, 1));
    const share = MathUtils.clamp(elevation / noonElevationRadians, 0, 1);
    const near =
        cameraRange === undefined
            ? 1
            : Math.min(
                  1,
                  Math.max(
                      0,
                      (cameraRange - distanceFromCamera) /
                          (cameraRange * fadeShare),
                  ),
              );
    return intensity * share * near;
}

/** A fill that stands for the sunlit ground's bounce: its light follows the
 *  sun's height as the rig draws it, whole from the noon look's height,
 *  out from sunset to sunrise. */
export function SunFill({
    intensity = 1,
    cameraRange,
    ...light
}: SunFillProps) {
    const daylight = useLookDaylight();
    const ref = useRef<PointLightObject>(null);
    useFrame(({ camera }) => {
        if (!ref.current) return;
        //  The rig's own sun, a first bell's column mixed in by the page's
        //  lighting hour.
        ref.current.intensity = readSunFillIntensity({
            sunDirectionY: daylight.sunDirection.y,
            distanceFromCamera: ref.current
                .getWorldPosition(at)
                .distanceTo(camera.position),
            intensity,
            cameraRange,
        });
    });
    return <PointLight ref={ref} intensity={intensity} decay={2} {...light} />;
}
