import { MathUtils } from "three";
import type { Gun } from "./arms";

//  The revolver's hammer, as the drawn gun shows it: a single action's
//  falls with the shot and is drawn back by the thumb before the next, and
//  a double action's rests down, since its trigger cocks and drops it
//  within the press.

/** How far `gun`'s hammer stands cocked, from 0 down to 1 cocked,
 *  `sinceShotSeconds` after its last shot, Infinity for none. */
export function readHammerCock(gun: Gun, sinceShotSeconds: number) {
    const { cock } = gun;
    if (!cock) return 0;
    return MathUtils.smoothstep(
        sinceShotSeconds,
        cock.startSeconds,
        cock.startSeconds + cock.strokeSeconds,
    );
}
