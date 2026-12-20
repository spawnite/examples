import { defineTrait, Reach } from "@spawnite/engine/core";

/** A door sent, from the send until the platform says it landed. */
export interface TownDoor {
    /** The door's id, which names its commit and its deposit. */
    id: string;
    /** The status reads asked since the send. */
    asks: number;
    /** The reads and settles sent that have no answer yet. */
    unanswered: number;
    /** Whether the farm gave up waiting and asked the platform to settle
     *  the send. */
    isSettling: boolean;
    /** Whether the settle found the send never landed: the farm stays held
     *  until the page's save loads the last save, which holds the goods. */
    isUnsent: boolean;
}

/** On the player while the door's commit has no yes. Not kept: a page
 *  that loads again reads its note instead. */
export const TownDoorTrait = defineTrait(
    "townDoor",
    (): TownDoor => ({
        id: "",
        asks: 0,
        unanswered: 0,
        isSettling: false,
        isUnsent: false,
    }),
    { reach: Reach.Owner },
);
