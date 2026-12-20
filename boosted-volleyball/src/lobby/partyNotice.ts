import { partyWords } from "./menuContent";

//  Who joined and who left the page's party, said once each. The page
//  keeps everyone it has seen in its party for as long as it runs, so a
//  party coming back from a match one page at a time, or a member whose
//  seat waits for a reconnect, says nothing. Only a leave forgets a
//  member, so a real rejoin is said again.

/** One member as the page reads them now: the name null while the page
 *  cannot read it yet, such as a seat still binding. */
export interface PartyNoticeMember {
    id: string;
    name: string | null;
}

/** The page's party now. */
export interface PartyNoticeNow {
    /** Null while the page has no party. */
    partyId: string | null;
    /** The page's own player, whom no notice names. */
    youId: string | null;
    /** Whether the page is in a queue's match room, whose party is the
     *  match's group: teammates leave it one page at a time at the end,
     *  which is no leave of the lobby's party. */
    isMatchRoom: boolean;
    members: readonly PartyNoticeMember[];
}

/** The party the page last saw, each member by id with their name. */
export interface PartyNoticeSeen {
    partyId: string;
    members: ReadonlyMap<string, string>;
}

/** What `readPartyNotices` reads. */
export interface PartyNoticeOptions {
    seen: PartyNoticeSeen | null;
    now: PartyNoticeNow;
    /** Everyone the page has seen in its party since it opened. */
    known: ReadonlySet<string>;
}

/** The next sight, the next memory and the lines to say for `now`. The
 *  first sight of a party sets the baseline and says nothing. */
export function readPartyNotices({ seen, now, known }: PartyNoticeOptions): {
    seen: PartyNoticeSeen | null;
    known: ReadonlySet<string>;
    lines: string[];
} {
    if (now.partyId === null || now.isMatchRoom)
        return { seen, known, lines: [] };
    const members = new Map<string, string>();
    for (const { id, name } of now.members) {
        //  A name the page cannot read now keeps the one it saw.
        const shown = name ?? seen?.members.get(id) ?? null;
        if (shown !== null) members.set(id, shown);
    }
    const next = { partyId: now.partyId, members };
    if (seen === null || seen.partyId !== now.partyId)
        return {
            seen: next,
            known: new Set([...known, ...members.keys()]),
            lines: [],
        };
    const lines: string[] = [];
    const memory = new Set(known);
    for (const [id, name] of members) {
        if (seen.members.has(id) || id === now.youId) continue;
        if (!memory.has(id)) lines.push(partyWords.joined(name));
        memory.add(id);
    }
    const ids = new Set(now.members.map((member) => member.id));
    for (const [id, name] of seen.members) {
        if (ids.has(id) || id === now.youId) continue;
        lines.push(partyWords.left(name));
        memory.delete(id);
    }
    return { seen: next, known: memory, lines };
}
