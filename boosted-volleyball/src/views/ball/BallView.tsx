import { useFrame } from "@react-three/fiber";
import { useWorld, type EntityViewProps } from "@spawnite/engine";
import { Suspense, useRef } from "react";
import type { Group } from "three";
import { BallTrait } from "../../ball/ball";
import { tuningDefaults } from "../../tuning/defaults";
import { BallModel } from "./BallModel";
import { isPageBallHidden } from "../effects/pointBall";

/** The ball at its radius: the paneled volleyball, and a plain white
 *  sphere while the model loads, out of view while a point's effect takes
 *  it and while the page waits to cut to the winners. */
export function BallView({ entity }: EntityViewProps) {
    const radius = entity.get(BallTrait)?.radius || tuningDefaults.ballRadius;
    const world = useWorld();
    const groupRef = useRef<Group>(null);
    useFrame(() => {
        const group = groupRef.current;
        if (group) group.visible = !isPageBallHidden(world, entity);
    });
    return (
        <group ref={groupRef}>
            <Suspense
                fallback={
                    <mesh>
                        <sphereGeometry args={[radius, 32, 16]} />
                        <meshStandardMaterial color="#f2f2f2" roughness={0.6} />
                    </mesh>
                }
            >
                <BallModel radius={radius} />
            </Suspense>
        </group>
    );
}
