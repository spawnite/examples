import { useFrame } from "@react-three/fiber";
import { useWorld, Views, type Entity } from "@spawnite/engine";
import { useRef, useState, type ReactNode } from "react";
import { Quaternion, Vector3, type Group } from "three";
import { readDrawnDoorwayStep } from "./doors";

/** What `DoorwayStep` takes. */
export interface DoorwayStepProps {
    /** The villager it draws. */
    entity: Entity;
    /** Its look, handed whether the door draws it stepping through the
     *  doorway now, so the look plays its walk while the body stands. */
    children: (isStepping: boolean) => ReactNode;
}

//  Scratch the frame writes into, shared by every villager on the page.
const drawnStep: [number, number] = [0, 0];
const offset = new Vector3();
const body = new Vector3();
const parentTurn = new Quaternion();

/** Draws `children`, a villager's look, where its door's crossing draws
 *  it: stepping into the doorway as it goes in, and out of it onto the
 *  step as it comes out, while its body stands on the step. The look
 *  learns when the step starts and ends, as the door's phase says, so it
 *  plays its walk for the step:
 *  `<DoorwayStep entity={entity}>{(isStepping) => <Look walking={isStepping} />}</DoorwayStep>`. */
export function DoorwayStep({ entity, children }: DoorwayStepProps) {
    return (
        <Views>
            <DoorwayStepOnPage entity={entity}>{children}</DoorwayStepOnPage>
        </Views>
    );
}

//  ponytail: each NPC's drawing finds its crossing among every house each
//  frame, a few hundred trait reads on a village's page; a map of the
//  crossings' villagers, made once a frame, lifts it once a map holds
//  hundreds of NPCs and houses.
function DoorwayStepOnPage({ entity, children }: DoorwayStepProps) {
    const world = useWorld();
    const groupRef = useRef<Group>(null);
    //  Set only as the step starts or ends, so the look draws again twice
    //  a crossing.
    const [isStepping, setIsStepping] = useState(false);
    useFrame(() => {
        const parent = groupRef.current?.parent;
        if (!parent) return;
        //  From the body as it is drawn this frame, so the step ends at the
        //  doorway however the body's drawing is smoothed. One read of the
        //  crossing gives the step and whether the walk plays.
        parent.getWorldPosition(body);
        const stepping = readDrawnDoorwayStep(world, entity, body, drawnStep);
        if (stepping !== isStepping) setIsStepping(stepping);
        const [x, z] = drawnStep;
        //  The step is on the ground, and the body the group sits in may
        //  stand turned.
        offset.set(x, 0, z);
        offset.applyQuaternion(parent.getWorldQuaternion(parentTurn).invert());
        groupRef.current?.position.copy(offset);
    });
    return <group ref={groupRef}>{children(isStepping)}</group>;
}
