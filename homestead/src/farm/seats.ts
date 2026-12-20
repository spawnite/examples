import {
    createQuery,
    editTrait,
    quaternionToYaw,
    readEach,
    TransformTrait,
    TurnTrait,
    yawToQuaternion,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { VillagerTrait } from "../kits/diorama-village";
import { seats } from "./days";

//  Each bench's facing by its place's name.
const seatFacings = new Map(
    [...seats].map((seat) => [seat.name, seat.facingRadians ?? 0]),
);

const sitters = createQuery(VillagerTrait, TransformTrait, TurnTrait);

//  A body turned less than this off its bench's facing is left as it is.
const seatedSlackRadians = 1e-4;

//  ponytail: a seated villager is a standing one held still, so the kit's
//  glance and look at a near player would turn it side-on on its bench.
//  An engine seat that owns its sitter's facing, as Roblox's Seat and
//  Unity's sit target do, would take this and the drawing's offset back.
/** Keeps each villager seated at the fire facing out from its bench: a
 *  turn the kit started this step is dropped before it moves the body,
 *  and a body turned off its bench is set back. The rotation alone, so a
 *  push under way keeps. */
export function holdSeats(step: AuthoritativeStep) {
    readEach(step.world, sitters, ([villager, transform, turn], npc) => {
        const facing = villager.isAtScheduledStop
            ? seatFacings.get(villager.place)
            : undefined;
        if (facing === undefined) return;
        if (turn.turnSecondsLeft > 0)
            editTrait(step, npc, TurnTrait).turnSecondsLeft = 0;
        const off = quaternionToYaw(transform.rotation) - facing;
        if (
            Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <
            seatedSlackRadians
        )
            return;
        yawToQuaternion(facing, editTrait(step, npc, TransformTrait).rotation);
    });
}
