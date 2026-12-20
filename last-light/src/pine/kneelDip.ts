import {
    createQuery,
    readGameSeconds,
    type World,
} from "@spawnite/engine/core";
import { pineKneel } from "./bossRules";
import { readKneelDipShare, readKneelDropSeconds } from "./calls";
import { PineBossTrait } from "./eventTrait";

const bosses = createQuery(PineBossTrait);

/** The last answer, by the game second it was read at, so the fort's and
 *  the tree's readers share one query a frame. */
const last = { world: null as World | null, atSeconds: NaN, share: 1 };

/** The share of their light the fort's lanterns and the Pine's crown keep
 *  this frame: they dip as the Warden's knee meets the ground at each
 *  kneel and flare back, `readKneelDipShare`; 1 otherwise. One query of
 *  the Warden a frame, and no draw or uniform of its own: each reader
 *  scales the share it writes already. */
export function readKneelDip(world: World) {
    const now = readGameSeconds(world);
    if (last.world === world && last.atSeconds === now) return last.share;
    const ends = world
        .queryFirst(bosses)
        ?.get(PineBossTrait)?.kneelEndsAtSeconds;
    const share =
        ends === undefined || ends < 0
            ? 1
            : readKneelDipShare(
                  now - (ends - pineKneel.seconds + readKneelDropSeconds()),
              );
    last.world = world;
    last.atSeconds = now;
    last.share = share;
    return share;
}
