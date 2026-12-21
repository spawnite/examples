import { readSecondsSince, readSecondsUntil } from "@spawnite/engine";
import {
    followKnock,
    HeavyKnock,
    heavyKnocks,
    measureKnock,
    measureStagger,
    readHitchShare,
    readKnockReturnSpeed,
} from "../shadeHits";
import { ashenSpeeds } from "../../night/table";
import { HeavyHitchTrait } from "../flinch";
import { ChaseTrait } from "@spawnite/engine/core";
import type { Drawn } from "./shadeHerdDrawn";

/** Draws `drawn` off its feet by its hits' knocks, over `seconds` since
 *  its last draw: where they throw it, or, on the heavy and a guardian,
 *  following them home no faster than the room's slow allows. */
export function readShove(drawn: Drawn, seconds: number) {
    //  A creature drawn from its records keeps the flinch the herd read.
    if (drawn.isRecorded) return;
    const target = readKnockTarget(drawn, knockTarget);
    if (!drawn.isKnockFollowed) {
        drawn.shoveX = target.x;
        drawn.shoveZ = target.z;
        return;
    }
    drawnKnock.x = drawn.shoveX;
    drawnKnock.z = drawn.shoveZ;
    followKnock(drawnKnock, target, readKnockHomeSpeed(drawn) * seconds);
    drawn.shoveX = drawnKnock.x;
    drawn.shoveZ = drawnKnock.z;
}

const knockTarget = { x: 0, z: 0 };
const drawnKnock = { x: 0, z: 0 };

/** The knock `drawn`'s hits throw it now, written to `out`: its last
 *  hit's, and on the heavy and a guardian the last stumble's the room
 *  holds, on the room's clock, so it plays once on every page. */
function readKnockTarget(drawn: Drawn, out: { x: number; z: number }) {
    const { stagger, entity } = drawn;
    const knock = stagger ? measureKnock(drawn.staggered, stagger) : 0;
    out.x = stagger ? stagger.awayX * knock : 0;
    out.z = stagger ? stagger.awayZ * knock : 0;
    const hitch =
        drawn.isKnockFollowed && entity.isAlive()
            ? entity.get(HeavyHitchTrait)
            : undefined;
    if (hitch && hitch.stumbledAtSeconds >= 0 && hitch.knockMetres > 0) {
        const stumble = measureStagger(
            readSecondsSince(entity, HeavyHitchTrait, hitch.stumbledAtSeconds),
            hitch.knockMetres,
            heavyKnocks[HeavyKnock.Stumble].seconds,
            true,
        );
        out.x += hitch.knockAwayX * stumble;
        out.z += hitch.knockAwayZ * stumble;
    }
    return out;
}

/** Metres a second the heavy's or a guardian's knock comes home at most:
 *  the pace the room's slow takes off it, read from the room's hitch and
 *  its chase speed, as `readKnockReturnSpeed` bounds it, at the heavy's
 *  pace where the room stands it still. */
function readKnockHomeSpeed({ entity }: Drawn) {
    if (!entity.isAlive()) return Infinity;
    const speed = entity.get(ChaseTrait)?.speed;
    if (speed === undefined) return Infinity;
    const hitch = entity.get(HeavyHitchTrait);
    const share = hitch
        ? readHitchShare(
              readSecondsUntil(
                  entity,
                  HeavyHitchTrait,
                  hitch.stumbleUntilAtSeconds,
              ),
              readSecondsUntil(
                  entity,
                  HeavyHitchTrait,
                  hitch.glanceUntilAtSeconds,
              ),
          )
        : 1;
    return readKnockReturnSpeed(speed, share, ashenSpeeds.heavy);
}
