import { defineTrait, Reach, type Entity } from "@spawnite/engine/core";

/** On a running home night's siege the Pine's first wave cut: the alive
 *  cap it keeps until it ends, which each wave it opens and the room's
 *  count of held places read. The room's alone and never saved: a restart
 *  ends the night with it. `cutHomeNights` in `src/night/admission.ts`
 *  writes it. */
export const NightCutTrait = defineTrait(
    "nightCut",
    { aliveCap: 0 },
    { reach: Reach.Authority },
);

/** `cap` under the cut `siege` keeps, if any. */
export const readCutCap = (siege: Entity, cap: number) => {
    const cut = siege.get(NightCutTrait);
    return cut ? Math.min(cap, cut.aliveCap) : cap;
};
