import type { WeaponId } from "./arms";

//  Who holds the woodsman's right hand. A tool, the hatchet or the pick,
//  owns it from its equip to its unequip, and a drawn weapon stands down,
//  its pose, its model and its trigger, and comes back once the tool hangs
//  at his belt, as Rust and Valheim keep one thing in the hand.

/** What holds the right hand. */
export enum RightHand {
    Empty = "empty",
    /** A tool, from its equip to its unequip. */
    Tool = "tool",
    /** The drawn revolver or rifle. */
    Weapon = "weapon",
}

/** Whether a tool is in hand, and the weapon drawn or none. */
export interface RightHandState {
    isToolInHand: boolean;
    gun: WeaponId | null;
}

/** What holds the right hand with a tool in it or not, with `gun` drawn
 *  or none: the tool first. */
export function readRightHand({
    isToolInHand,
    gun,
}: RightHandState): RightHand {
    if (isToolInHand) return RightHand.Tool;
    return gun === null ? RightHand.Empty : RightHand.Weapon;
}
