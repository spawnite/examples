import { readField, type Entity } from "@spawnite/engine/core";
import {
    coilBoundarySeconds,
    commonStrikeSeconds,
    readBlowClipSeconds,
} from "./claw";
import {
    isHeavyBodied,
    readCreatureBlowSeconds,
    ShadeKind,
    ShadeTrait,
    SiegeShadeTrait,
} from "./shades";
import {
    blowSeconds,
    commonPlant,
    flameBiter,
    heavyWardBlow,
    hunterLanternBlow,
} from "./table";
import { pineBossStrike } from "../pine/bossRules";

/** Seconds into a heavy's blow on the ward at `nowSeconds`, on its claw's
 *  clock, from `nextAtSeconds`, the game seconds its next blow lands at:
 *  through the wind-up before it, and on from the blow before it, which
 *  landed `heavyWardBlow.intervalSeconds` earlier; -1 for none. A reader
 *  plays its clip only as far as the clip runs, so a run's first wind-up
 *  shows no blow before it. */
export function readWardBlowSeconds(
    nextAtSeconds: number,
    nowSeconds: number,
    kind: ShadeKind = ShadeKind.Breaker,
    isFlameBiter = false,
) {
    if (nextAtSeconds < 0) return -1;
    const windUp = readWardWindUpSeconds(kind);
    const interval = readWardIntervalSeconds(kind, isFlameBiter);
    const toNext = nextAtSeconds - nowSeconds;
    if (toNext <= windUp) return windUp - toNext;
    return windUp + interval - toNext;
}

/** Seconds of `kind`'s wind-up before a blow on the ward or the lantern:
 *  the Pine's Warden's on its tree is its strike's whole tell, which every
 *  page plays its blow clip over. */
function readWardWindUpSeconds(kind: ShadeKind) {
    if (kind === ShadeKind.Warden) return pineBossStrike.windUpSeconds;
    return isHeavyBodied(kind)
        ? blowSeconds.heavy.windUp
        : blowSeconds.common.windUp;
}

/** Seconds from one blow of `kind` on the ward or the lantern to the next. */
function readWardIntervalSeconds(kind: ShadeKind, isFlameBiter = false) {
    if (isHeavyBodied(kind)) return heavyWardBlow.intervalSeconds;
    return isFlameBiter
        ? flameBiter.intervalSeconds
        : hunterLanternBlow.intervalSeconds;
}

/** Seconds into `shade`'s blow clip, its wind-up stretched over the
 *  clip's (`readBlowClipSeconds`), from `clawSeconds`, its cast's clock as
 *  a page or a step reads it, or for a heavy with no cast, from its blow
 *  on a ward night's ward at `nowSeconds`; -1 outside both, and while a
 *  common walks on through its tell before its coil. */
export function readShadeClipSeconds(
    shade: Entity,
    clawSeconds: number,
    nowSeconds: number,
) {
    const isCommon = readField(shade, ShadeTrait, "kind") === ShadeKind.Shade;
    return readStretchedSeconds(
        shade,
        clawSeconds,
        nowSeconds,
        isCommon ? commonPlant.coilSeconds : undefined,
    );
}

/** Seconds into `shade`'s blow as `readShadeClipSeconds` reads it, with a
 *  common's coil over its whole tell: what its red and its voices follow,
 *  which warn from the tell's first frame. */
export function readShadeTellSeconds(
    shade: Entity,
    clawSeconds: number,
    nowSeconds: number,
) {
    return readStretchedSeconds(shade, clawSeconds, nowSeconds);
}

function readStretchedSeconds(
    shade: Entity,
    clawSeconds: number,
    nowSeconds: number,
    coilSeconds?: number,
) {
    let seconds = clawSeconds;
    const kind = readField(shade, ShadeTrait, "kind") ?? ShadeKind.Shade;
    //  Field by field, since every recorded creature reads it each step and
    //  most hold no blow on the ward.
    const next = readField(shade, SiegeShadeTrait, "wardBlowAtSeconds") ?? -1;
    //  A cast runs on the creature's own tell, and a blow on the ward or
    //  the lantern on the kind's. Both play a common's coil and strike as
    //  the records' clip plays do, so a page never re-places the play.
    if (seconds >= 0)
        return readBlowClipSeconds(
            seconds,
            readCreatureBlowSeconds(shade).windUp,
            kind === ShadeKind.Shade ? commonStrikeSeconds : 0,
            coilSeconds,
        );
    const windUp = readWardWindUpSeconds(kind);
    if (next >= 0) {
        const isFlameBiter = readField(shade, SiegeShadeTrait, "isFlameBiter");
        seconds = readWardBlowSeconds(next, nowSeconds, kind, isFlameBiter);
        const interval = readWardIntervalSeconds(kind, isFlameBiter);
        const runAt =
            readField(shade, SiegeShadeTrait, "wardRunAtSeconds") ?? -1;
        if (runAt >= 0) {
            //  Whether a blow landed in this run: a run's first wind-up
            //  has no strike before it, however its stored times round or
            //  however far behind the room a page draws.
            const hasStruck = next - interval > runAt;
            const toNext = next - nowSeconds;
            if (!hasStruck && toNext > readWardWindUpSeconds(kind)) seconds = 0;
            //  A wind-up's quiet start, before its coil, plays the strike
            //  before it on to its end.
            else if (
                hasStruck &&
                coilSeconds !== undefined &&
                seconds < windUp - coilSeconds - coilBoundarySeconds
            )
                seconds += interval;
        }
    }
    return readBlowClipSeconds(
        seconds,
        windUp,
        kind === ShadeKind.Shade ? commonStrikeSeconds : 0,
        coilSeconds,
    );
}
