import {
    nodeGathers,
    NodeKind,
    nodeHealth,
    readHitDamage,
    readStrokePay,
    readVariedYield,
    toolTiers,
    type ToolTier,
} from "../../src/gathering/resources";
import { readYieldRoll, readStrokeRoll } from "../../src/gathering/yieldDraws";

//  What the plain tree at a site holds and pays, read from the rule's own
//  draws, so a test of one tree reads its amounts and `yieldDraws.test.ts`
//  alone pins their averages.

const tree = nodeGathers[NodeKind.MarkedTree];

/** The wood the tree at `siteId` holds: a plain tree's, as its site draws
 *  it, before a rich one's times. */
export const readTreeTotal = (siteId: string) =>
    readVariedYield(tree, tree.yield, readYieldRoll(siteId));

export interface TreePaysOptions {
    /** What the tree's first stroke found: its site's plain wood where left
     *  out. */
    total?: number;
    tier?: ToolTier;
    /** The health it stands at, whole where left out, and what its strokes
     *  have paid before. */
    health?: number;
    paid?: number;
}

/** What each hit at `tier` pays from the tree at `siteId`, to its fall. */
export function readTreePays(
    siteId: string,
    {
        total = readTreeTotal(siteId),
        tier = toolTiers[0],
        health = nodeHealth,
        paid = 0,
    }: TreePaysOptions = {},
): number[] {
    const pays: number[] = [];
    let left = health;
    let sum = paid;
    while (left > 0) {
        left = Math.max(left - readHitDamage(tree, tier.gatherRate), 0);
        const roll = readStrokeRoll(siteId, left);
        const pay = readStrokePay(tree, total, tier, sum, left, roll);
        pays.push(pay);
        sum += pay;
    }
    return pays;
}
