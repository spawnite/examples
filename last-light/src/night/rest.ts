import type { Material, Materials } from "../gathering/resources";
import type { GroupRecord } from "../group/group";

//  What follows a lost night: a tenth of the stake kept and the rest
//  returned, and on the nights from level 4 a rest of the bell while the
//  lantern dims. The nights to levels 2 and 3 have no rest, so a new
//  player rings again straight after the loss card. The rest replaces the
//  dark until dawn: the dim stops the bell and nothing else, so the
//  claim's light, the map's light and the home respawn carry on. The
//  group keeps the rest's end, so a room's restart keeps it too.

/** Seconds the bell rests after a lost night from `restFromLevel`. */
export const restSeconds = 300;
/** The first night's level a loss rests the bell on. */
export const restFromLevel = 4;
/** The share of a lost night's stake kept, of each material, rounded up,
 *  so a staked loss always costs at least 1. A working number the economy
 *  run checks. */
export const keptShare = 0.1;

/** What a lost night keeps of `stake`: a tenth of each material, rounded
 *  up. */
export function readKeptStake(stake: Readonly<Materials>): Materials {
    const kept: Materials = {};
    for (const [material, count] of Object.entries(stake) as [
        Material,
        number,
    ][])
        if (count > 0) kept[material] = Math.ceil(count * keptShare);
    return kept;
}

/** What a lost night gives back of `stake`: all but its kept tenth. */
export function readStakeBack(stake: Readonly<Materials>): Materials {
    const kept = readKeptStake(stake);
    const back: Materials = {};
    for (const [material, count] of Object.entries(stake) as [
        Material,
        number,
    ][]) {
        const left = count - (kept[material] ?? 0);
        if (left > 0) back[material] = left;
    }
    return back;
}

/** The share of its light and flame a resting lantern draws: low, as the
 *  sign that its bell rests. A look value, provisional for the play
 *  check. */
export const restFlameShare = 0.4;

/** Whether a lost night to `level` rests the bell. */
export const isRestingLevel = (level: number) => level >= restFromLevel;

/** Seconds `group`'s bell still rests at Unix second `nowSeconds`, or 0.
 *  On the room or a page. */
export const readGroupRestLeft = (
    group: Pick<GroupRecord, "restEndsAtSeconds">,
    nowSeconds: number,
) => Math.max(group.restEndsAtSeconds - nowSeconds, 0);

/** The share of its light and flame a home draws for its bell's rest:
 *  `restFlameShare` while its `group`'s bell rests at Unix second
 *  `nowSeconds`, and whole otherwise. */
export const readRestDim = (
    group: Pick<GroupRecord, "restEndsAtSeconds"> | undefined,
    nowSeconds: number,
) => (group && readGroupRestLeft(group, nowSeconds) > 0 ? restFlameShare : 1);
