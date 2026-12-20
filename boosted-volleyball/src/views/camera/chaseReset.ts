import type { Vector3 } from "three";
import { createPlacementWatch, type PlacementWatch } from "./cameraPlacement";
import { createCarEyeHold, type CarEyeHold } from "./carEye";
import type { SpringFollow } from "./carFollow";
import { createChaseHeadingHold, type ChaseHeadingHold } from "./chaseHeading";
import { createChasePitch, type ChasePitch } from "./chasePitch";
import type { Swivel } from "./stickLook";

/** Mutable refs holding chase camera smoothing and ball-watch state. */
export interface ChaseRigRefs {
    follow: { current: SpringFollow };
    hold: { current: CarEyeHold };
    aim: { current: Vector3 | null };
    pitch: { current: ChasePitch };
    heading: { current: ChaseHeadingHold };
    watch: { current: PlacementWatch };
    blend: { current: number };
    look: { current: Swivel };
}

/** Resets chase smoothing, heading, and ball placement watch on a cut back
 *  from Home, Showroom, or Private Setup. Zeroes mouse swivel in place so
 *  an active middle-button pointermove listener keeps its object reference. */
export function resetChaseRig(refs: ChaseRigRefs, isBallCam: boolean): void {
    refs.follow.current.eased = null;
    refs.hold.current = createCarEyeHold();
    refs.aim.current = null;
    refs.pitch.current = createChasePitch();
    refs.heading.current = createChaseHeadingHold();
    refs.watch.current = createPlacementWatch();
    refs.blend.current = isBallCam ? 1 : 0;
    refs.look.current.yaw = 0;
    refs.look.current.pitch = 0;
}
