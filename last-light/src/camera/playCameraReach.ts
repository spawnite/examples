import type { PerspectiveCamera } from "three";

/** Holds the play camera's original far plane for a regional look. */
export function holdPlayCameraReach(camera: PerspectiveCamera) {
    const fullReach = camera.far;
    return {
        fullReach,
        setReach(reach = fullReach) {
            if (camera.far === reach) return;
            camera.far = reach;
            camera.updateProjectionMatrix();
        },
    };
}
