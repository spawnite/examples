//  Whether Home welcomes a member to the party: once a join, kept for the
//  tab, so the return from the party's match, which mounts Home anew,
//  and a lead that passes inside the party say nothing.

/** The tab's mark that the player was welcomed to the party they are in,
 *  cleared once the player is back in a lobby of their own. */
const storageKey = "sandshot.home.welcomed";

function isWelcomed(): boolean {
    try {
        return globalThis.sessionStorage?.getItem(storageKey) !== null;
    } catch {
        return false;
    }
}

function markWelcomed(isMember: boolean) {
    try {
        if (isMember) globalThis.sessionStorage?.setItem(storageKey, "1");
        else globalThis.sessionStorage?.removeItem(storageKey);
    } catch {
        //  A tab that cannot keep it welcomes again on each mount.
    }
}

/** Notes what Home shows now, and answers whether it welcomes the player:
 *  true at a member's first Home in a party, false on any later mount in
 *  it. `isMember` is false in a lobby of the player's own.
 *  ponytail: a member who moves straight from one party to another with
 *  no lobby of their own between is not welcomed to the second; a party
 *  id that stays the same across the trip to a match would lift it. */
export function takeJoinWelcome(isMember: boolean): boolean {
    const wasWelcomed = isWelcomed();
    markWelcomed(isMember);
    return isMember && !wasWelcomed;
}
