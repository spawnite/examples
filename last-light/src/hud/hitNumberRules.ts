import { Vector3 } from "three";
import {
    ShotOutcomeKind,
    type Entity,
    type FloatingTextHandle,
    type ShotOutcome,
} from "@spawnite/engine";

//  The number a player's own shot dealt, floated at the wound from the
//  room's word on it: one number a shot, gold where it struck a weak spot.
//  ponytail: Holdfast and the MMORPG bind the engine's `useShotOutcome` to
//  its `FloatingText` in their own views as this does; an engine damage
//  numbers view over the two would lift the third copy.

/** One shot's number: what it took, whether a weak spot, the creature or
 *  player it struck first, and where. */
export interface HitNumber {
    amount: number;
    isWeakSpot: boolean;
    target: Entity | null;
    at: Vector3;
}

/** The number for `outcome`, or null for none: the room's word alone, as a
 *  prediction holds no damage and a shot taken back dealt none. The shot's
 *  hits are summed into one number at the first point struck. */
export function readHitNumber(outcome: ShotOutcome): HitNumber | null {
    if (
        outcome.kind !== ShotOutcomeKind.Confirmed &&
        outcome.kind !== ShotOutcomeKind.Landed
    )
        return null;
    let amount = 0;
    let isWeakSpot = false;
    let first: (typeof outcome.hits)[number] | null = null;
    for (const hit of outcome.hits) {
        if (hit.healthTaken <= 0 || hit.point === null) continue;
        amount += hit.healthTaken;
        isWeakSpot ||= hit.isWeakSpot;
        first ??= hit;
    }
    const rounded = Math.round(amount);
    if (first?.point == null || rounded <= 0) return null;
    return {
        amount: rounded,
        isWeakSpot,
        target: first.target,
        at: first.point.clone(),
    };
}

/** Seconds a number shows, rising and fading: a weak spot's a little
 *  longer. */
const bodySeconds = 0.6;
const weakSpotSeconds = 0.75;
/** Metres a second it rises. */
const riseSpeed = 0.9;

//  The numbers' look: `.ll-hit` in `styles.css`. A still number skips the
//  pop as well as the rise.
const bodyClass = "ll-hit";
const weakSpotClass = "ll-hit ll-hit-weak";
const stillClass = " ll-hit-still";

/** How `number` shows: how long, how fast it rises, and its class. A
 *  player who reduces motion sees it stand still. */
export function readHitNumberLook(number: HitNumber, isMotionReduced: boolean) {
    return {
        seconds: number.isWeakSpot ? weakSpotSeconds : bodySeconds,
        rise: isMotionReduced ? 0 : riseSpeed,
        className:
            (number.isWeakSpot ? weakSpotClass : bodyClass) +
            (isMotionReduced ? stillClass : ""),
    };
}

/** The number showing on each creature struck, so a fast gun keeps one: a
 *  later shot's takes the earlier one away at once, even when several of
 *  the room's words land in one frame. */
export class ShownHitNumbers {
    private readonly shown = new Map<Entity | null, FloatingTextHandle>();

    /** Shows `target`'s new number with `show`, taking its earlier one away. */
    place(target: Entity | null, show: () => FloatingTextHandle) {
        this.shown.get(target)?.dismiss({ fadeSeconds: 0 });
        for (const [each, handle] of this.shown)
            if (!handle.isShowing()) this.shown.delete(each);
        this.shown.set(target, show());
    }
}
