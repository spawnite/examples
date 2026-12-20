import { type StripView } from "./searchStrip";

/** What decides the Rank page's Select. */
export interface RankSelectFacts {
    /** Whether Play Ranked takes a press. */
    canPlay: boolean;
    strip: StripView | null;
}

/** Whether the Rank page's foot offers Select: only while it presses an
 *  open Play Ranked. The search strip carries Cancel and its shortcut, and
 *  the page's Back button its own. */
export function isRankSelectShown(facts: RankSelectFacts): boolean {
    return facts.canPlay && !facts.strip;
}
