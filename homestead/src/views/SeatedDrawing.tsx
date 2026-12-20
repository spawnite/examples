import { useFrame } from "@react-three/fiber";
import { useTrait, type Entity } from "@spawnite/engine";
import { useRef, type ReactNode } from "react";
import { MathUtils, Quaternion, Vector3, type Group } from "three";
import { seats } from "../farm/days";
import type { Place } from "../kits/diorama-village";
import {
    isAtScheduledStop,
    VillagerTrait,
} from "../kits/diorama-village/townsfolk";

/** The idle a seated villager plays: the sheet's `sit-idle-<way>` rows,
 *  a breath on the bench. Its walk stays its own, so it rises to walk. */
export const seatedClips = { idle: "sit-idle" } as const;

/** The seat `villager` keeps now, arrived at it, or undefined. */
export function useSeat(villager: Entity): Place | undefined {
    //  Read for its rerender: the stop the check below reads.
    useTrait(villager, VillagerTrait);
    for (const seat of seats)
        if (isAtScheduledStop(villager, seat)) return seat;
    return undefined;
}

//  The drawing eases to the seat and back over about a third of a second,
//  a step's length, so it neither jumps onto the bench nor off it.
const easeRate = 10;

//  Scratch the frame writes into, shared by every villager on the page.
const body = new Vector3();
const offset = new Vector3();
const parentTurn = new Quaternion();

/** What `SeatedDrawing` takes. */
export interface SeatedDrawingProps {
    /** The seat its villager keeps, or undefined while it keeps none. */
    seat: Place | undefined;
    /** The villager's look. */
    children: ReactNode;
}

//  ponytail: the body stands where the bench's collider stops it, a
//  capsule's radius off the seat, so the drawing alone moves onto the
//  seat. An engine seat, as Roblox's Seat or a Unity sit target, that
//  takes a character's body out of the way would lift it.
/** Draws `children`, a villager's look, on its seat while it keeps one,
 *  its feet on the seat's point however near its body came, and back at
 *  its body once it rises. */
export function SeatedDrawing({ seat, children }: SeatedDrawingProps) {
    const groupRef = useRef<Group>(null);
    //  The offset from the body on the ground, eased toward the seat.
    const eased = useRef(new Vector3());
    useFrame((_, deltaSeconds) => {
        const group = groupRef.current;
        const parent = group?.parent;
        if (!group || !parent) return;
        parent.getWorldPosition(body);
        const goalX = seat ? seat.at[0] - body.x : 0;
        const goalZ = seat ? seat.at[2] - body.z : 0;
        const current = eased.current;
        current.x = MathUtils.damp(current.x, goalX, easeRate, deltaSeconds);
        current.z = MathUtils.damp(current.z, goalZ, easeRate, deltaSeconds);
        //  The seat is on the ground, and the body the group sits in may
        //  stand turned.
        offset.set(current.x, 0, current.z);
        offset.applyQuaternion(parent.getWorldQuaternion(parentTurn).invert());
        group.position.copy(offset);
    });
    return <group ref={groupRef}>{children}</group>;
}
