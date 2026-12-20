import { healClips, HealItem } from "../deep/heals";
import { hammerItem } from "../home/materials";
import { QuickItem, type QuickShown } from "../quickUse/quickHand";

//  What the keeper holds in his hand besides a gun or a tool, on any page,
//  from what every page receives: the hotbar's item in his right hand, his
//  upper body's clip and the quick item he shows. `KeeperHeldProps.tsx`
//  draws it.

/** A thing the keeper holds that is neither a gun nor a tool. */
export enum HeldProp {
    /** The hammer, while the hotbar holds it in his hand. */
    Hammer = "hammer",
    /** A roll of cloth, through the bandage's wrap. */
    Bandage = "bandage",
    /** A small bottle, through the tonic's drink. */
    Tonic = "tonic",
    /** The night's flare, taken in hand and not yet struck. */
    Flare = "flare",
    /** The flare struck, for its throw. */
    LitFlare = "lit-flare",
}

/** What a page reads of a keeper to choose his prop. */
export interface HeldPropInput {
    /** The item the hotbar puts in his right hand. */
    rightItem: string | null;
    /** The clip his upper body draws, or null. */
    upperClip: string | null;
    /** The quick item he shows. */
    quickShown: QuickShown;
    /** A gun his hands carry on this page: it owns the hand, so no prop
     *  comes to it. A heal or the flare ends a gun's stow at once, so one
     *  still carried is drawn. */
    isGunShown: boolean;
    /** A tool in his right hand on this page, its return included: a heal
     *  or the flare takes the hand from it at once, the hammer waits. */
    isToolInHand: boolean;
}

const healProps: Readonly<Record<string, HeldProp>> = {
    [healClips[HealItem.Bandage].name]: HeldProp.Bandage,
    [healClips[HealItem.Tonic].name]: HeldProp.Tonic,
};

/** The prop in his hand, or null, as the hand holds one thing: none
 *  while a gun is carried; else a heal's item through its clip, which owns
 *  both hands while it plays, or the flare, either taking the hand from a
 *  tool's return at once; else the hammer, once no tool holds the hand. */
export function readHeldProp({
    rightItem,
    upperClip,
    quickShown,
    isGunShown,
    isToolInHand,
}: HeldPropInput): HeldProp | null {
    if (isGunShown) return null;
    const heal = upperClip === null ? undefined : healProps[upperClip];
    if (heal) return heal;
    if (quickShown.item === QuickItem.Flare)
        return quickShown.isLit ? HeldProp.LitFlare : HeldProp.Flare;
    return !isToolInHand && rightItem === hammerItem ? HeldProp.Hammer : null;
}
