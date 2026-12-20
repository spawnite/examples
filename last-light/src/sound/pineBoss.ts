//  What a page plays of the Pine's boss, from what it sees of it each
//  frame: the toll as the event calls it, a roar the first time the page
//  sees it in that event, its slam's and its strike's tells, its kneel, and the
//  Pine held after it. The boss's own voice, a guardian's, gives its
//  wind-up and its death cry (`src/creatures/shadeVoices.ts`). A frame that
//  starts the page's hearing, its first or a join's, plays nothing of what
//  already stood.
//
//  The toll and the held sting play only to a page whose player stands
//  near the fight, though every page records them, so one that walks in
//  later plays neither. The boss streams to a page only within the room's
//  interest radius, so a kneel, a rise or a tell plays only for a boss the
//  page also saw the frame before, and one that leaves and comes back
//  plays nothing it missed. The files are `pineBossCues.ts`'s.

/** A sound of the Pine's boss. */
export enum BossCue {
    /** The event calls it, as the third wave falls. */
    Call = "call",
    /** The page sees it for the first time in this event. */
    Arrival = "arrival",
    /** Its slam's wind-up, or its strike's on the tree, starts. */
    Tell = "tell",
    /** Its slam hits the ground. */
    Slam = "slam",
    /** It kneels. */
    Kneel = "kneel",
    /** The Pine is held after it. */
    Held = "held",
}

/** What a page sees this frame of the Pine's event: whether its player
 *  stands near the fight, whether the event has called its boss, the boss
 *  by its entity's id, or null while none streams to the page, its kneels
 *  and whether it kneels or tells now, and whether the event ended held. */
export interface SeenBoss {
    isNear: boolean;
    isCalled: boolean;
    boss: number | null;
    kneels: number;
    isKneeling: boolean;
    isTelling: boolean;
    isHeld: boolean;
}

/** What a page heard of the boss last frame, and whether it saw one in
 *  this event. */
export interface HeardBoss extends SeenBoss {
    hadBoss: boolean;
}

export const createHeardBoss = (): HeardBoss => ({
    isNear: false,
    isCalled: false,
    boss: null,
    kneels: 0,
    isKneeling: false,
    isTelling: false,
    isHeld: false,
    hadBoss: false,
});

/** The cues `seen` plays after `heard`, and `heard` moved on to it. `seen`
 *  is null where the page sees no Pine's event; `isBaseline` marks a frame
 *  that starts the page's hearing. */
export function stepHeardBoss(
    heard: HeardBoss,
    seen: SeenBoss | null,
    isBaseline: boolean,
): BossCue[] {
    const cues: BossCue[] = [];
    if (!seen) {
        Object.assign(heard, createHeardBoss());
        return cues;
    }
    const isSeenAgain = seen.boss !== null && seen.boss === heard.boss;
    if (!isBaseline) {
        if (seen.isCalled && !heard.isCalled && seen.isNear)
            cues.push(BossCue.Call);
        if (seen.boss !== null && !heard.hadBoss) cues.push(BossCue.Arrival);
        if (isSeenAgain) {
            //  Its rise roars in its own voice, the notice the room sets.
            if (seen.kneels > heard.kneels) cues.push(BossCue.Kneel);
            if (seen.isTelling && !heard.isTelling) cues.push(BossCue.Tell);
        }
        if (
            seen.isHeld &&
            !heard.isHeld &&
            seen.isNear &&
            (heard.hadBoss || heard.isCalled)
        )
            cues.push(BossCue.Held);
    }
    Object.assign(heard, seen, {
        hadBoss: heard.hadBoss || seen.boss !== null,
    });
    return cues;
}
