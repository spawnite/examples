import {
    Bob,
    box,
    Entity,
    Pickup,
    type Position,
    RigidBodyType,
    sounds,
    Spin,
} from "@spawnite/engine";

/** One coin: it turns, bobs, and goes into the wallet of whoever reaches it,
 *  with a chime. It stands on its edge, so its face shows as it turns.
 *  Its body follows the bob, so the ball bounces off it where it is drawn. */
export interface CoinProps {
    position: Position;
}

export function Coin({ position }: CoinProps) {
    return (
        <Entity
            position={position}
            body={{ bodyType: RigidBodyType.Kinematic }}
            collider={{ shape: box({ size: [0.8, 0.8, 0.1] }) }}
            view={CoinView}
        >
            <Spin speed={2} />
            <Bob height={0.2} />
            <Pickup reward={1} sound={sounds.pickup} />
        </Entity>
    );
}

/** How a coin is drawn on a page: a gold disc, turned up onto its edge. A
 *  room never mounts it. */
function CoinView() {
    return (
        <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.4, 0.4, 0.1, 24]} />
            <meshStandardMaterial color="gold" />
        </mesh>
    );
}
