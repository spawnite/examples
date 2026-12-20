import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { type Group, type MeshBasicMaterial } from "three";
import {
    InputType,
    readLocalCharacter,
    readPreferredInput,
    setInput,
    TransformTrait,
    useWorld,
    type Entity,
} from "@spawnite/engine";
import {
    findPickedMonster,
    findSwordTarget,
    mouseGuide,
    mouseGuideTuning,
} from "../mouseGuide";
import { projectileKinds } from "../projectiles";
import { staffCasts } from "../staff";
import { isWeaponHeld, WeaponName } from "../weapons";
import { readEffectOpacity } from "./StaffEffects";
import { pointerGround } from "./Swordplay";

/** How the pick's ring shows: its radii in metres, colour and opacity,
 *  and the dark line either side of it. */
export const guideRingLook = {
    inner: 0.55,
    outer: 0.66,
    color: "#f2e6c4",
    opacity: 0.35,
    //  The cream alone fades into snow, so a dark line holds it on any
    //  ground, as the goal ring's does, fainter than the goal's 0.65.
    edge: { color: "#2a1d0e", width: 0.03, opacity: 0.55 },
};

/** The monster the next attack would pick while the mouse guides. */
function findNextPick(
    world: Parameters<typeof findSwordTarget>[0],
    character: Entity,
) {
    if (isWeaponHeld(character, WeaponName.Staff))
        return findPickedMonster(world, character, {
            range: projectileKinds[staffCasts[0].projectile].range,
        });
    return findSwordTarget(world, character);
}

/** Fills the mouse's guide from the cursor while the mouse is the input
 *  the player last used, as the engine's prompts read it, so a nudged
 *  mouse never takes a pad player's aim,
 *  and rings the monster the next attack would pick. */
export function MouseGuide() {
    const world = useWorld();
    const ringRef = useRef<Group>(null);
    const glowRef = useRef<MeshBasicMaterial>(null);
    const edgeRefs = useRef<(MeshBasicMaterial | null)[]>([]);
    const isSetRef = useRef(false);
    useFrame(() => {
        const ring = ringRef.current;
        const character = readLocalCharacter(world);
        const at = character?.get(TransformTrait)?.position;
        const isGuided = Boolean(
            character &&
            at &&
            readPreferredInput() === InputType.KeyboardAndMouse &&
            pointerGround.isSet,
        );
        if (!isGuided || !character || !at) {
            if (isSetRef.current)
                setInput(mouseGuide.inputs.point, { x: 0, y: 0 });
            isSetRef.current = false;
            if (ring) ring.visible = false;
            return;
        }
        const { reach } = mouseGuideTuning;
        let x = (pointerGround.x - at.x) / reach;
        let y = -(pointerGround.z - at.z) / reach;
        const length = Math.hypot(x, y);
        if (length > 1) {
            x /= length;
            y /= length;
        }
        setInput(mouseGuide.inputs.point, { x, y });
        isSetRef.current = true;
        if (!ring) return;
        const body = findNextPick(world, character)?.get(
            TransformTrait,
        )?.position;
        ring.visible = body !== undefined;
        if (!body) return;
        ring.position.set(body.x, body.y + 0.04, body.z);
        const fade = readEffectOpacity();
        if (glowRef.current)
            glowRef.current.opacity = guideRingLook.opacity * fade;
        for (const edge of edgeRefs.current)
            if (edge) edge.opacity = guideRingLook.edge.opacity * fade;
    });
    const { inner, outer, edge } = guideRingLook;
    return (
        <group ref={ringRef} rotation-x={-Math.PI / 2} visible={false}>
            {(
                [
                    [inner, outer, guideRingLook.color],
                    [inner - edge.width, inner, edge.color],
                    [outer, outer + edge.width, edge.color],
                ] as const
            ).map(([from, to, color], index) => (
                <mesh key={index} renderOrder={index === 0 ? 9 : 8}>
                    <ringGeometry args={[from, to, 40]} />
                    <meshBasicMaterial
                        ref={(material) => {
                            if (index === 0) glowRef.current = material;
                            else edgeRefs.current[index - 1] = material;
                        }}
                        color={color}
                        toneMapped={false}
                        transparent
                        depthWrite={false}
                    />
                </mesh>
            ))}
        </group>
    );
}
