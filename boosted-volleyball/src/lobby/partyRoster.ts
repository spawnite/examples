import { plateWords } from "./homeContent";

//  The party as the home lists it, from the party's own record rather
//  than the players this room holds: a member in another room, such as a
//  match still running or a page still loading, keeps a place, so the
//  count, the marks and the free spots agree.

/** Where a member is, as the home shows it. */
export enum RosterPlace {
    /** On the sand with a car. */
    Lobby = "lobby",
    /** On a court of their own, their tag beside the parked cars. */
    Practicing = "practicing",
    /** Their seat waits for a reconnect, the plate's own state. */
    Held = "held",
    /** In another room, with no player in this one. */
    Absent = "absent",
}

/** A member this room holds a player for. */
export interface RosterBound {
    name: string;
    isHeld: boolean;
    isPracticing: boolean;
}

/** What the roster reads. */
export interface RosterFacts {
    /** Every member's id in the party's order, `readPartyMemberIds`. */
    memberIds: readonly string[];
    /** The party's leader by id, `readPartyLeaderId`, so a leader away
     *  keeps the crown. */
    leaderId: string | null;
    /** The members this room holds a player for, by id. */
    bound: ReadonlyMap<string, RosterBound>;
    /** Names this page has seen for its party's members, by id. */
    knownNames: ReadonlyMap<string, string>;
}

/** One member as the home lists them. */
export interface RosterEntry {
    id: string;
    name: string;
    place: RosterPlace;
    isLeader: boolean;
}

/** Every member of the party, in its order, each with a place. */
export function readPartyRoster(facts: RosterFacts): RosterEntry[] {
    return facts.memberIds.map((id) => {
        const bound = facts.bound.get(id);
        const isLeader = id === facts.leaderId;
        if (bound === undefined)
            return {
                id,
                name: facts.knownNames.get(id) || plateWords.partyMember,
                place: RosterPlace.Absent,
                isLeader,
            };
        return {
            id,
            //  A returning member's name can land a frame after them.
            name: bound.name || facts.knownNames.get(id) || "",
            place: bound.isHeld
                ? RosterPlace.Held
                : bound.isPracticing
                  ? RosterPlace.Practicing
                  : RosterPlace.Lobby,
            isLeader,
        };
    });
}

/** Names this page has seen for its party's members. Page state that
 *  outlives a room change, so a friend gone to a match keeps their name. */
const seenNames = new Map<string, string>();

/** No names from the app, as outside it. */
const noAppNames: ReadonlyMap<string, string> = new Map();

/** Keeps each named member's name, the page's own `names` and then the
 *  app's `appNames`, which win as the names the app's own Party sheet
 *  shows, and answers every name kept so far. */
export function noteMemberNames(
    names: Iterable<readonly [string, string]>,
    appNames: ReadonlyMap<string, string> = noAppNames,
): ReadonlyMap<string, string> {
    for (const source of [names, appNames])
        for (const [id, name] of source)
            if (name !== "") seenNames.set(id, name);
    return seenNames;
}
