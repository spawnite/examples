import {
    readRiseCost,
    type Material,
    type Materials,
} from "../gathering/resources";
import type { GroupRecord } from "../group/group";
import { topLevel } from "./lantern";
import { findSparkFor, readSparkBand, type Spark } from "./sparks";

//  The ladder's rise as reads of a group's record and the ringer's bag:
//  which night a bell calls (M-39), and what the lantern's window says of
//  the next rise (C-05). No clock gates a rise (B-01). The ladder sets
//  which rises require a spark alongside the materials and a held night.

/** The night a bell calls: a rising night to the level above, staking
 *  the rise's materials and naming the spark the hold spends, or a repeat
 *  night at the group's own level, which stakes nothing and raises no
 *  level (N2-22). */
export interface CalledNight {
    isRising: boolean;
    /** The night table's row: the level a rising night raises to, or the
     *  group's own for a repeat. */
    level: number;
    stake: Materials;
    /** The spark a hold spends, or null. */
    spark: Spark | null;
}

/** Whether `held` holds `cost`, of each material. */
function holds(held: Materials, cost: Materials) {
    return Object.entries(cost).every(
        ([material, count]) =>
            (held[material as Material] ?? 0) >= (count ?? 0),
    );
}

/** The night a bell at `group`'s home calls, rung by a player whose bag
 *  holds `held`: a rising night whenever the group holds a spark the rise
 *  can use and the bag holds its materials, a repeat night otherwise; the
 *  ringer is asked nothing (M-39). A level-1 group's first bell is the
 *  free rise to 2. A fixture's bell that no player rings, `held` null,
 *  rises free, as such a night stakes nothing; a player who rings a
 *  fixture's bell is a ringer like any other. At the top level every bell
 *  is a repeat. */
export function readCalledNight(
    group: Pick<GroupRecord, "level" | "sparks">,
    held: Materials | null,
): CalledNight {
    const repeat = {
        isRising: false,
        level: group.level,
        stake: {},
        spark: null,
    };
    if (group.level >= topLevel) return repeat;
    const level = group.level + 1;
    if (held === null) return { isRising: true, level, stake: {}, spark: null };
    const spark = findSparkFor(group.sparks, level);
    if (readSparkBand(level) > 0 && spark === null) return repeat;
    const stake = readRiseCost(level);
    if (!holds(held, stake)) return repeat;
    return { isRising: true, level, stake: { ...stake }, spark };
}
