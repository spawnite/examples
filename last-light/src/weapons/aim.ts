import { AimDepth, setCameraAim, type ViewWriter } from "@spawnite/engine";
import {
    aimLensDegrees,
    aimLensSeconds,
    aimReleaseSeconds,
    readLensZoom,
    shoulderFraming,
    weaponData,
    type WeaponId,
} from "./arms";
import { MathUtils } from "three";
import { forestEdgeCamera } from "../scenes/forestEdgeCamera";

/** The hip lens in use, in degrees across 16:9: the player's own Field of
 *  view where set, inside the camera's range, else the camera's own. */
export function readHipLensDegrees(playerDegrees: number | null) {
    if (playerDegrees === null) return forestEdgeCamera.fieldOfView;
    return MathUtils.clamp(
        playerDegrees,
        forestEdgeCamera.minFieldOfView,
        forestEdgeCamera.maxFieldOfView,
    );
}

/** Points the view's aim through the aim's lens, or its scope's where the
 *  gun has one, zoomed over the hip lens of
 *  `hipDegrees` so the aimed frame keeps its own angle, in and back out
 *  over the aim lens's blend; or lets it go. The release rides on the
 *  entry, so the engine's own let-go, on Escape or a lost focus, takes it
 *  too. */
export function writeAim(
    writer: ViewWriter,
    gun: WeaponId | null,
    hipDegrees: number = forestEdgeCamera.fieldOfView,
) {
    if (gun === null) {
        setCameraAim(writer, AimDepth.Off);
        return;
    }
    setCameraAim(writer, AimDepth.Shoulder, {
        ...shoulderFraming,
        zoom: readLensZoom(
            weaponData[gun].aimLensDegrees ?? aimLensDegrees,
            hipDegrees,
        ),
        blendSeconds: aimLensSeconds,
        blendOutSeconds: aimReleaseSeconds,
    });
}
