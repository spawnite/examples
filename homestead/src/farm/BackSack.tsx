import { useFrame } from "@react-three/fiber";
import {
    readDrawnPose,
    usePixelTexture,
    useWorld,
    type DrawnPose,
    type Entity,
} from "@spawnite/engine";
import { useRef } from "react";
import { DoubleSide, Quaternion, Vector3, type Mesh } from "three";
import { readSackSize } from "./items";
import { backSack } from "./painters";

//  The Settlers' carriers show their load on the body; here a villager's
//  job load is a sack slung on the back, a size larger at each of the
//  bag's steps, with the hands left free for the tools. The player's
//  character wears none, as Stardew Valley's farmer carries nothing the
//  bag holds.
/** The sack's look: its metres across at each size, small, middling and
 *  full, the metres over the feet its middle rides, the metres it shifts
 *  on screen toward the side the back turns to, and the metres it stands
 *  off the body's card toward or away from the camera. */
export const backSackLook = {
    sizes: [0.42, 0.56, 0.7],
    height: 1.0,
    side: 0.2,
    //  Behind, far enough that the two cards never cross: a sack beside
    //  the body cut through its arm. In front, near enough that the
    //  diorama look does not read it as cover and draw the farmer through
    //  it, which hid it at 0.4 m.
    behind: 0.4,
    inFront: 0.15,
};

//  Written in place each frame.
const back = new Vector3();
const toCamera = new Vector3();
const right = new Vector3();
//  Where the body is drawn this frame, between its steps, so the sack
//  moves with the body rather than a step ahead of it.
const bodyPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};

/** What `BackSack` takes. */
export interface BackSackProps {
    /** Whose back it rides: a villager who carries, such as Hazel at her
     *  job. */
    character: Entity;
}

/** The sack on a character's back, sized by its bag's load, turned to
 *  the camera as the drawn body is, and hidden while the bag is empty.
 *  Mount it once in the view of each villager who carries. */
export function BackSack({ character }: BackSackProps) {
    const world = useWorld();
    const cardRef = useRef<Mesh>(null);
    const { map } = usePixelTexture(backSack);
    useFrame(({ camera }) => {
        const card = cardRef.current;
        if (!card) return;
        const pose = readDrawnPose(world, character, bodyPose);
        const size = readSackSize(character);
        card.visible = !!pose && size > 0;
        if (!pose || size === 0) return;
        //  The body faces -z at no turn, so its back is +z turned with it.
        //  The body is a card turned to the camera, so the sack is placed
        //  in the camera's frame: a back turned to the camera wears it in
        //  front of the card, any other behind it, slid toward the side
        //  the back turns to.
        back.set(0, 0, 1).applyQuaternion(pose.rotation);
        toCamera.set(0, 0, 1).applyQuaternion(camera.quaternion);
        right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        const isBackToCamera = back.dot(toCamera) > 0;
        card.position
            .copy(pose.position)
            .addScaledVector(right, back.dot(right) * backSackLook.side)
            .addScaledVector(
                toCamera,
                isBackToCamera ? backSackLook.inFront : -backSackLook.behind,
            );
        card.position.y += backSackLook.height;
        card.scale.setScalar(backSackLook.sizes[size - 1] ?? 0);
        card.quaternion.copy(camera.quaternion);
    });
    return (
        <mesh ref={cardRef} visible={false}>
            <planeGeometry />
            {/*  Lit a little from within, as a pickup's card is: a card
                 turned to the camera faces away from a low sun and read
                 black. */}
            <meshLambertMaterial
                map={map}
                alphaTest={0.5}
                side={DoubleSide}
                emissive="#ffe7a0"
                emissiveIntensity={0.45}
                emissiveMap={map}
            />
        </mesh>
    );
}
