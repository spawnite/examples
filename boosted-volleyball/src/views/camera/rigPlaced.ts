import { useEffect, useRef } from "react";
import type { Vector3, Camera } from "three";

/** The drawn centres of the car and ball, the ball's radius and the
 *  level heading the eye follows. The ball is null when out of play. */
export interface ChaseFrame {
    car: Readonly<Vector3>;
    ball: Readonly<Vector3> | null;
    ballRadius: number;
    heading: Readonly<Vector3>;
}

/** What the player's camera rig did this frame: the camera it placed, the
 *  subjects it keeps in frame, the drawn car it follows or, for a shot
 *  such as the lobby's home, every drawn car and the shot's target, and
 *  for the chase, the ball. A shot passes null. */
export type RigPlaced = (
    camera: Camera,
    subjects: readonly Readonly<Vector3>[],
    chase: ChaseFrame | null,
) => void;

const listeners = new Set<RigPlaced>();

/** Calls `listener` each frame right after the rig places the camera, so a
 *  view that depends on the eye reads this frame's pose whatever the order
 *  of the frame's callbacks. */
export function useRigPlaced(listener: RigPlaced) {
    const listenerRef = useRef(listener);
    useEffect(() => {
        listenerRef.current = listener;
    });
    useEffect(() => {
        const call: RigPlaced = (camera, subjects, chase) =>
            listenerRef.current(camera, subjects, chase);
        listeners.add(call);
        return () => {
            listeners.delete(call);
        };
    }, []);
}

/** The rig's side: tells every listener where it placed the camera. */
export function tellRigPlaced(
    camera: Camera,
    subjects: readonly Readonly<Vector3>[],
    chase: ChaseFrame | null,
) {
    // The trail projects velocity through this view before three renders.
    camera.updateWorldMatrix(true, false);
    for (const listener of listeners) listener(camera, subjects, chase);
}
