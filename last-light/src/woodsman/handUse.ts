import { useRef, useState } from "react";
import {
    ClipSlot,
    readCurrentClip,
    useAfterPose,
    useTrait,
    type Entity,
} from "@spawnite/engine";
import { healClips } from "../deep/heals";
import {
    noQuickShown,
    QuickItem,
    QuickShownTrait,
} from "../quickUse/quickHand";

//  What takes a keeper's right hand for a use, on any page: a heal's clip
//  on his upper body, which owns both hands while it plays, or the flare
//  he shows. The gun a page draws gives the hand up at once to either, and
//  `KeeperHeldProps` draws the use's item.

/** The heals' clips, by name. */
const healClipNames = new Set(Object.values(healClips).map(({ name }) => name));

/** The heal clip `entity`'s upper body draws this frame, or null: written
 *  as it changes, so a page draws what the hand holds with the motion it
 *  rides. */
export function useHealClip(entity: Entity): string | null {
    const [healClip, setHealClip] = useState<string | null>(null);
    const healClipRef = useRef(healClip);
    healClipRef.current = healClip;
    useAfterPose(entity, () => {
        const clip =
            readCurrentClip(entity, { slot: ClipSlot.UpperBody })?.clip ?? null;
        const drawn = clip !== null && healClipNames.has(clip) ? clip : null;
        if (drawn !== healClipRef.current) setHealClip(drawn);
    });
    return healClip;
}

/** Whether a heal's clip or a shown flare takes `entity`'s right hand on
 *  this page. */
export function useIsHandInUse(entity: Entity): boolean {
    const healClip = useHealClip(entity);
    const quickShown = useTrait(entity, QuickShownTrait) ?? noQuickShown;
    return healClip !== null || quickShown.item === QuickItem.Flare;
}
