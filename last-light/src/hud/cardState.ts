//  The night's result card as one decision over plain facts: which ended
//  night's card stands, whether it shows or yields, and what becomes of each
//  ended night. `useNightResult` in src/hud/DayTrack.tsx gathers the facts
//  and applies the answer, and `ResultCard` reads it.

/** What this page has made of a night that ended. */
export enum EndFate {
    /** The page cannot yet tell whether its player defended the night,
     *  as on a join whose player, roster or character has not arrived. */
    Undecided = "undecided",
    /** The night's card stands or waits. */
    Recorded = "recorded",
    /** The night shows no card, now or later. */
    Dismissed = "dismissed",
}

/** One ended night as the page sees it this step. */
export interface EndFacts<Night> {
    night: Night;
    /** The second it ended, which orders the cards waiting. */
    endedAtSeconds: number;
    /** `Recorded` for a night the page holds a card for, or `Undecided`. */
    fate: EndFate.Recorded | EndFate.Undecided;
    /** Whether the page's player defended it, or null until the page
     *  holds what that reads. */
    isDefender: boolean | null;
    /** Whether the page never saw it fought and it ended too long ago to
     *  show a card. */
    isLate: boolean;
    /** Whether a later night stands at its lantern. */
    isRungAgain: boolean;
}

/** All the card's decision reads. */
export interface CardFacts<Night> {
    /** Every ended night but those already dismissed. */
    ends: readonly EndFacts<Night>[];
    /** The night whose card the player has seen and not continued past. */
    seen: Night | null;
    /** The night the day's track shows. */
    shown: Night | null;
    /** Whether a night of the player's own runs anywhere, one it defends or
     *  one at its group's lantern through its bell's lead, so no waiting
     *  card opens over it. */
    isOwnNightRunning: boolean;
    /** Whether a window or the map stands open. */
    isWindowOpen: boolean;
    /** Whether the game's menu stands open. */
    isMenuOpen: boolean;
    /** Whether the loading cover hides the game, and with it the card. */
    isCovered: boolean;
    /** Whether the player's character is knocked out. */
    isDowned: boolean;
}

/** What the page does with the card this step. */
export interface CardState<Night> {
    /** Nights that gain a card this step. */
    recorded: readonly Night[];
    /** Nights that lose theirs, or never get one. */
    dismissed: readonly Night[];
    /** Nights whose result the player may still be shown: not judged yet,
     *  waiting, or on screen. A lantern's rise waits on its own. */
    owed: readonly Night[];
    /** The night whose card stands, shown or yielding, or null. */
    card: Night | null;
    /** The night whose card the player has seen from now on: the card's
     *  once it shows, kept while it yields. */
    seen: Night | null;
    /** Whether the card is on screen and owns Space. Yielding, it leaves
     *  it to whatever stands over it. */
    isShown: boolean;
}

/** What the page knows of its player at the Pine's ended event. */
export interface PineEndFacts {
    /** Whether the player's character stands in its fight, or null before
     *  the page holds the character and its place. */
    isInFight: boolean | null;
    /** Whether the event's settlement has reached the page: its siege
     *  marked settled, in the step its end paid, or settled with nothing
     *  to pay as a called-off end is. */
    isPaid: boolean;
    /** Whether the player holds this end's receipt, as one its settlement
     *  counted wherever they stand. */
    isCounted: boolean;
}

/** Whether the page's player defended the Pine's ended event, or null
 *  until its settlement reaches the page, so its card opens with its pay
 *  and board, as a home night's plate opens after its settle. A player in
 *  its fight sees it, and one beyond the dark whom it counted. */
export function readPineDefender({
    isInFight,
    isPaid,
    isCounted,
}: PineEndFacts): boolean | null {
    if (!isPaid || isInFight === null) return null;
    return isInFight || isCounted;
}

/** What becomes of one ended night. */
function readFate<Night>(end: EndFacts<Night>): EndFate {
    //  A later night at its lantern retires it, whatever the page knows.
    if (end.isRungAgain) return EndFate.Dismissed;
    if (end.fate === EndFate.Recorded) return EndFate.Recorded;
    if (end.isDefender === null) return EndFate.Undecided;
    return end.isDefender && !end.isLate ? EndFate.Recorded : EndFate.Dismissed;
}

/** The card's state from `facts`, with no read of the world. */
export function readCardState<Night>({
    ends,
    seen,
    shown,
    isOwnNightRunning,
    isWindowOpen,
    isMenuOpen,
    isCovered,
    isDowned,
}: CardFacts<Night>): CardState<Night> {
    const recorded: Night[] = [];
    const dismissed: Night[] = [];
    const owed: Night[] = [];
    let newest: EndFacts<Night> | null = null;
    let isSeenStanding = false;
    let isShownStanding = false;
    for (const end of ends) {
        const fate = readFate(end);
        (fate === EndFate.Dismissed ? dismissed : owed).push(end.night);
        if (fate !== EndFate.Recorded) continue;
        if (end.fate !== EndFate.Recorded) recorded.push(end.night);
        if (end.night === seen) isSeenStanding = true;
        if (end.night === shown) isShownStanding = true;
        if (!newest || end.endedAtSeconds > newest.endedAtSeconds) newest = end;
    }
    //  A card the player has seen stays with its night until the player
    //  continues. With no night of the player's own running, the shown
    //  night's waiting card opens, else the newest waiting.
    let card: Night | null = null;
    if (isSeenStanding) card = seen;
    else if (!isOwnNightRunning)
        card = isShownStanding ? shown : (newest?.night ?? null);
    //  It yields to whatever stands over it, and shows where the player
    //  can see it, so no key takes down a card nobody saw.
    const isShown =
        card !== null &&
        !isWindowOpen &&
        !isMenuOpen &&
        !isCovered &&
        !isDowned;
    //  A card counts as seen once it shows, so one chosen behind a window,
    //  or a night that ends while the track shows it, is chosen again.
    let nextSeen: Night | null = null;
    if (isSeenStanding) nextSeen = seen;
    else if (isShown) nextSeen = card;
    return {
        recorded,
        dismissed,
        owed,
        card,
        seen: nextSeen,
        isShown,
    };
}
