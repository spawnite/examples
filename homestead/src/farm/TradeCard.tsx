import { useFrame } from "@react-three/fiber";
import {
    readTrait,
    TransformTrait,
    usePixelTexture,
    type Entity,
} from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
import { DoubleSide, Vector3, type Mesh, type Vector3Tuple } from "three";
import type { FarmItem } from "./items";
import { farmPickups } from "./Pickups";

/** Where a character holds a thing out: metres over its transform, which
 *  stands at its feet, to its waist-high hands, and ahead of it. */
const handReach = { height: 0.85, ahead: 0.35 };

//  Written in place each frame by a card that follows a hand.
const hand = new Vector3();
const ahead = new Vector3();

/** What `TradeCard` takes. */
export interface TradeCardProps {
    item: FarmItem;
    /** Where it shows, in its parent's space, or the character whose hand
     *  holds it, which it follows. */
    at: Vector3Tuple | Entity;
    /** Seconds from its mount it shows from, and hides at. */
    showSeconds: number;
    hideSeconds: number;
    /** Metres across.
     *  @defaultValue `0.45` */
    size?: number;
    /** Called once as it hides, or as it unmounts before that, with where
     *  it stood in the world, such as to fly it on into the bag. Unknown
     *  where it unmounts before its first frame. */
    onHidden?: (at?: Vector3Tuple) => void;
}

/** An item's picture held in a trade between two moments, turned to the
 *  camera: the goods resting on the stall's counter, or the seed in the
 *  farmer's hand before the bag takes it. Key it by the trade, so each
 *  counts from its own mount. */
export function TradeCard({
    item,
    at,
    showSeconds,
    hideSeconds,
    size = 0.45,
    onHidden,
}: TradeCardProps) {
    const { map } = usePixelTexture(farmPickups[item].texture);
    const cardRef = useRef<Mesh>(null);
    const ageRef = useRef(0);
    const isHiddenRef = useRef(false);
    //  Where it last stood in the world, kept for an unmount, which runs
    //  after its mesh is gone.
    const [last] = useState(() => new Vector3());
    const onHiddenRef = useRef(onHidden);
    useEffect(() => {
        onHiddenRef.current = onHidden;
    });
    //  A card cut short, by its holder leaving or the next trade, still
    //  lets go of what it held, so a flight waiting on it lands.
    useEffect(
        () => () => {
            if (isHiddenRef.current) return;
            isHiddenRef.current = true;
            onHiddenRef.current?.(
                ageRef.current > 0 ? last.toArray() : undefined,
            );
        },
        [],
    );
    useFrame(({ camera }, deltaSeconds) => {
        const card = cardRef.current;
        if (!card || ageRef.current >= hideSeconds) return;
        ageRef.current += deltaSeconds;
        const transform = Array.isArray(at)
            ? undefined
            : readTrait(at, TransformTrait);
        if (transform) {
            ahead.set(0, 0, -1).applyQuaternion(transform.rotation).setY(0);
            hand.copy(transform.position)
                .addScaledVector(ahead.normalize(), handReach.ahead)
                .setY(transform.position.y + handReach.height);
            card.position.copy(card.parent?.worldToLocal(hand) ?? hand);
        }
        card.visible =
            ageRef.current >= showSeconds && ageRef.current < hideSeconds;
        card.quaternion.copy(camera.quaternion);
        card.getWorldPosition(last);
        if (ageRef.current >= hideSeconds && !isHiddenRef.current) {
            isHiddenRef.current = true;
            onHidden?.(last.toArray());
        }
    });
    return (
        <mesh
            ref={cardRef}
            position={Array.isArray(at) ? at : undefined}
            scale={size}
            visible={false}
        >
            <planeGeometry />
            {/* Lit as a pickup is, so it reads in the stall's shade. */}
            <meshLambertMaterial
                map={map}
                alphaTest={0.5}
                side={DoubleSide}
                emissive="#ffe7a0"
                emissiveIntensity={0.35}
                emissiveMap={map}
            />
        </mesh>
    );
}
