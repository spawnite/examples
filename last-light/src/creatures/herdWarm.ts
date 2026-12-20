import { herdWarmSeconds, type BakedKind } from "./kinds";

//  How far each herd's warm-up has come on this page, so the first kinds'
//  bound names why a kind was still cold when it tripped.

/** A herd's warm-up as it stands. */
export interface HerdWarm {
    /** Waiting on its model under its Suspense, or mounted with its bake. */
    stage: "loading" | "mounted";
    /** The frames its warm-up has counted since it mounted. */
    frames: number;
    /** The seconds its warm-up has counted, toward `herdWarmSeconds`. */
    seconds: number;
}

const warms = new Map<BakedKind, HerdWarm>();

/** Notes `kind`'s herd at `stage`, its count started afresh: a herd that
 *  mounts again, as a scene that loads again mounts it, counts anew. */
export function markHerdStage(kind: BakedKind, stage: HerdWarm["stage"]) {
    warms.set(kind, { stage, frames: 0, seconds: 0 });
}

/** Forgets `kind`'s herd, as it unmounts. */
export function forgetHerdWarm(kind: BakedKind) {
    warms.delete(kind);
}

/** Notes one frame of `kind`'s warm-up, its count now `seconds`. */
export function countHerdWarm(kind: BakedKind, seconds: number) {
    const warm = warms.get(kind);
    if (!warm) return;
    warm.frames += 1;
    warm.seconds = seconds;
}

/** `kind`'s warm-up as it stands, or none where its herd never rendered. */
export const readHerdWarm = (kind: BakedKind): HerdWarm | undefined =>
    warms.get(kind);

/** Why `kind` is still cold, in a few words, as it stands now. */
export function describeColdHerd(kind: BakedKind): string {
    const warm = warms.get(kind);
    if (!warm) return `${kind} had not mounted`;
    if (warm.stage === "loading") return `${kind}'s model had not loaded`;
    if (warm.frames === 0) return `${kind} mounted and drew no frame`;
    return `${kind} counted ${warm.seconds.toFixed(2)} of ${herdWarmSeconds} s over ${warm.frames} frames`;
}
