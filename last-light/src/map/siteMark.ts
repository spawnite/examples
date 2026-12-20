import { formatClock } from "../hud/clock";
import { isCacheTaken, readNextCacheSeconds } from "../landmarks/cache";
import { SiteState, type SiteStateEntry } from "../landmarks/siteStates";
import {
    isGuardedSite,
    isGuardianSite,
    SiteKind,
    type LandmarkSite,
} from "../landmarks/sites";
import type { MarkStateTone } from "./MarkCard";

//  A guarded site's state as its mark on the map reads it: the tone its
//  badge draws, and the card's state line. A fight is one to join.
//  A watch held by the Deep's body cap waits for room. After a clear,
//  the card counts down to the guards' return and to a fallen guardian's.

/** What a site's mark says of its state. */
export interface SiteMark {
    /** The card's state line. */
    state: string;
    tone: MarkStateTone;
    /** The card's lines for each other state the site holds at once,
     *  such as a fort's guardian countdown beside its watch's fight. */
    notes: string[];
}

/** The state line of a site with nothing to report. */
export const siteReadyLine = "Ready";

/** One state a site holds: its card's line and its tone. */
interface HeldState {
    line: string;
    tone: MarkStateTone;
}

/** The mark of `site` from its ledger entry at `nowSeconds`, ready where
 *  the entry holds no state; null for an unguarded site, which has none. Its
 *  state line takes the first state it holds of a fight, its guardian's
 *  countdown and its guards' countdown, and its notes the rest. */
export function describeSiteMark(
    site: LandmarkSite,
    entry: SiteStateEntry | null,
    nowSeconds: number,
    cacheTakenAt = -1,
): SiteMark | null {
    if (!isGuardedSite(site)) return null;
    if (
        site.kind === SiteKind.PvpCache &&
        isCacheTaken(cacheTakenAt, nowSeconds)
    ) {
        const left = formatClock(readNextCacheSeconds(nowSeconds) - nowSeconds);
        return { state: `Cache arms in ${left}`, tone: "dark", notes: [] };
    }
    const held: HeldState[] = [];
    if (entry?.state === SiteState.Fight)
        held.push({
            line: "In a fight: join it",
            tone: "danger",
        });
    if (entry?.state === SiteState.PatrolReturning)
        held.push({
            line: entry.isGuardianWaiting
                ? "Guardian returning"
                : site.kind === SiteKind.SulfurWorking
                  ? "Guards waiting"
                  : "Patrol returning",
            tone: "dark",
        });
    if (isGuardianSite(site) && entry && entry.guardianAtSeconds > nowSeconds) {
        const left = formatClock(entry.guardianAtSeconds - nowSeconds);
        held.push({
            line: `Guardian back in ${left}`,
            tone: "dark",
        });
    }
    if (entry && entry.returnAtSeconds > nowSeconds) {
        const left = formatClock(entry.returnAtSeconds - nowSeconds);
        held.push({
            line: `Guards back in ${left}`,
            tone: "dark",
        });
    } else if (entry && entry.returnAtSeconds >= 0)
        //  Its return passed, and its guards wait for a player to near it.
        held.push({
            line: "Guards back soon",
            tone: "dark",
        });
    const [first, ...rest] = held;
    if (!first)
        return {
            state: siteReadyLine,
            tone: "ink",
            notes: [],
        };
    return {
        state: first.line,
        tone: first.tone,
        notes: rest.map((each) => each.line),
    };
}

/** The lines a site's card adds for `mark` above its kind's: its own
 *  state while a signal's state stands in its place, and its notes. */
export function listSiteCardNotes(
    mark: SiteMark | null,
    isSignalled: boolean,
): string[] {
    if (!mark) return [];
    return isSignalled ? [mark.state, ...mark.notes] : mark.notes;
}
