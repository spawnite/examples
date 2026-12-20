import type { Vector3 } from "three";
import { localDeck, type StageSlot } from "./lobbyStage";

/** Radius of the arrival ring and the gap to a friend's tag on the sand. */
export const tagRadius = 0.86;

interface TagFootOptions {
    eye: Vector3;
    out: Vector3;
    rear?: boolean;
    own?: boolean;
}

/** Anchor the rear tag above the roof. Between the front tires there
 * isn't enough sand for a name at the smallest supported text size. */
export function readTagFoot(
    slot: Pick<StageSlot, "x" | "z">,
    { eye, out, rear, own }: TagFootOptions,
): Vector3 {
    if (rear) return out.set(slot.x, 0.59, slot.z);
    const toward = Math.atan2(eye.z - slot.z, eye.x - slot.x);
    // The foreground deck is wider than the arrival ring. Keep the
    // player's name just beyond its near lip.
    const radius = own ? localDeck.length + 0.115 : tagRadius;
    return out.set(
        slot.x + Math.cos(toward) * radius,
        0.03,
        slot.z + Math.sin(toward) * radius,
    );
}
