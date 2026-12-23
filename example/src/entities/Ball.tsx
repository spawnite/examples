import {
    Entity,
    type EntityProps,
    RigidBodyType,
    sphere,
} from "@spawnite/engine";
import { Roll } from "../behaviours/Roll";

/** One ball: it falls to the ground and rolls away when the character
 *  walks into it or kicks it, and its Roll says whether it still rests
 *  on its spot. */
export function Ball({ position }: Required<Pick<EntityProps, "position">>) {
    return (
        <Entity
            position={position}
            body={{ bodyType: RigidBodyType.Dynamic }}
            collider={{
                shape: sphere({ radius: 0.5 }),
                //  A ball is pushed and kicked, never stood on.
                characterStepUp: false,
            }}
            view={BallView}
        >
            <Roll spot={position} />
        </Entity>
    );
}

/** How a ball is drawn on a page: a red sphere its radius across. A room
 *  never mounts it. */
function BallView() {
    return (
        <mesh>
            <sphereGeometry args={[0.5, 24, 16]} />
            <meshStandardMaterial color="tomato" />
        </mesh>
    );
}
