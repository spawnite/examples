import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group, MeshStandardMaterial } from "three";
import {
    capsule,
    Entity,
    Faction,
    TargetableTrait,
    useEntity,
    useTrait,
    Views,
    type EntityProps,
} from "@spawnite/engine";
import { hitEffects, hitFeel } from "../hitFeel";
import { TrainingPostTrait } from "../swordplay";

//  The stake alone, so a body brushes past the crossbar's ends.
const postCollider = {
    shape: capsule({ radius: 0.18, height: 1.4 }),
    offset: [0, 0.7, 0] as const,
};

const postTraits = [
    TrainingPostTrait,
    TargetableTrait({ faction: Faction.Hostile }),
];

/** A wooden training post the sword strikes, which shakes from each blow. */
export function TrainingPost({
    position = [0, 0, 0],
    scale,
}: Pick<EntityProps, "position" | "scale">) {
    return (
        <Entity
            name="TrainingPost"
            position={position}
            scale={scale}
            traits={postTraits}
            collider={postCollider}
            ai={{ is: "a training post", actions: ["strike it"] }}
        >
            <Views>
                <PostShape />
            </Views>
        </Entity>
    );
}

/** How white the post glows as a blow lands, where 1 is full white: a
 *  share, so the wood still shows through the flash. */
const postFlashShare = 0.6;

/** The post: a stake with a crossbar, white for a frame or two as a blow
 *  lands, rocking while its shake lasts. */
function PostShape() {
    const entity = useEntity();
    const post = useTrait(entity, TrainingPostTrait);
    const groupRef = useRef<Group>(null);
    const materialsRef = useRef<(MeshStandardMaterial | null)[]>([]);
    const flashRef = useRef({ hits: 0, seconds: 0 });
    useFrame(({ clock }, deltaSeconds) => {
        if (!groupRef.current) return;
        const flash = flashRef.current;
        const hits = post?.hits ?? 0;
        if (hits !== flash.hits && hitEffects.flash)
            flash.seconds = hitFeel.flashSeconds;
        flash.hits = hits;
        for (const material of materialsRef.current)
            material?.emissive.setScalar(
                flash.seconds > 0 ? postFlashShare : 0,
            );
        flash.seconds -= deltaSeconds;
        const shake = post?.shakeSeconds ?? 0;
        groupRef.current.rotation.z =
            shake * 0.5 * Math.sin(clock.elapsedTime * 60);
    });
    return (
        <group ref={groupRef}>
            <mesh position={[0, 0.7, 0]} castShadow>
                <cylinderGeometry args={[0.13, 0.16, 1.4, 8]} />
                <meshStandardMaterial
                    ref={(material) => {
                        materialsRef.current[0] = material;
                    }}
                    color="#7a5232"
                />
            </mesh>
            <mesh position={[0, 1.05, 0]} castShadow>
                <boxGeometry args={[0.8, 0.12, 0.12]} />
                <meshStandardMaterial
                    ref={(material) => {
                        materialsRef.current[1] = material;
                    }}
                    color="#8d6138"
                />
            </mesh>
            <mesh position={[0, 0.75, 0]} castShadow>
                <cylinderGeometry args={[0.2, 0.2, 0.35, 8]} />
                <meshStandardMaterial
                    ref={(material) => {
                        materialsRef.current[2] = material;
                    }}
                    color="#b49a62"
                />
            </mesh>
        </group>
    );
}
