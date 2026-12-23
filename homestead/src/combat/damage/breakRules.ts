/** How a kind of prop breaks. */
export interface BreakRule {
    /** The blows at which it drops each stage, the last bringing it down;
     *  empty where it never breaks whole. */
    stages: readonly number[];
    /** Why it never breaks whole, where it does not. */
    keeps: string;
    /** Whether it has a body a blade meets. */
    hasBody: boolean;
    /** Blows a span takes, where its spans break one at a time: a fence's,
     *  a bridge's rail. 0 where it has none. */
    spanHits: number;
    /** Metres of it that fall away from the last blow, a tree or a
     *  lamppost; 0 where it bursts where it stands. */
    fallReach: number;
    /** The stump that still blocks once it is down, or null where nothing
     *  of it does. */
    stump: { radius: number; height: number } | null;
    /** A floor a player crosses the map on, which never gives way. */
    keepsFloor: boolean;
}

const breaks = (
    stages: readonly number[],
    fields: Partial<BreakRule> = {},
): BreakRule => ({
    stages,
    keeps: "",
    hasBody: true,
    spanHits: 0,
    fallReach: 0,
    stump: null,
    keepsFloor: false,
    ...fields,
});
const keeps = (reason: string, fields: Partial<BreakRule> = {}) =>
    breaks([], { keeps: reason, ...fields });

/** How the prop of `kind` with `fields` breaks, or null for a kind this
 *  game never placed. */
export function readBreakRule(
    kind: string,
    fields: Readonly<Record<string, unknown>>,
): BreakRule | null {
    const size = typeof fields.size === "number" ? fields.size : 0.6;
    const height = typeof fields.height === "number" ? fields.height : 5.4;
    switch (kind) {
        case "crate":
        case "haystack":
            return breaks([1]);
        case "barrel":
        case "handcart":
        case "market-stall":
        case "notice-board":
        case "stump":
            return breaks([2]);
        //  The glass on the first blow, the post on the second.
        case "lamppost":
            return breaks([1, 2], { fallReach: 2.4 });
        case "grave":
            return breaks([3]);
        case "rock":
            return breaks(size <= 0.6 ? [3] : [3, 6]);
        //  A sapling under 3 m leans on the first blow and falls on the
        //  second, as Stardew's young trees go in one or two.
        case "tree":
            return breaks(height < 3 ? [1, 2] : [3, 4], {
                fallReach: height * 0.55,
                stump: { radius: 0.05 * height + 0.12, height: 0.45 },
            });
        case "root":
            if (fields.thickness === "fine") return breaks([2]);
            if (fields.thickness === "thick") return breaks([4, 8]);
            if (fields.thickness === "mark")
                return keeps("drawn flat in the ground with no body", {
                    hasBody: false,
                });
            return keeps(
                "the great tree's mass roots carry the dais and wall the square: they scar and shake, as the tree does",
            );
        case "house":
            return breaks([6, 12, 18]);
        case "ruined-cottage":
            return breaks(fields.collapsed ? [10] : [6, 12]);
        case "gate-post":
            return breaks(fields.fallen ? [6] : [4, 8]);
        case "well":
            return breaks(fields.fallen ? [8] : [5, 10]);
        case "mill-frame":
            return breaks([5, 10]);
        case "fence":
            return keeps("breaks a span at a time, never as one run", {
                spanHits: 2,
            });
        case "bridge":
            return keeps(
                "its deck is the brook's crossing: its rails break a span at a time",
                { spanHits: 3, keepsFloor: true },
            );
        case "great-tree":
            return keeps(
                "the shrine's tree, 20 m over the dais: it takes cuts and shakes but stands, so the map keeps its centre",
            );
        case "wall-torch":
            return keeps(
                "mounted 2.4 m up the shrine's wall, over the blade, with no body",
                { hasBody: false },
            );
        case "god-rays":
        case "particle-area":
            return keeps("light and air, with nothing to strike", {
                hasBody: false,
            });
        default:
            return null;
    }
}
