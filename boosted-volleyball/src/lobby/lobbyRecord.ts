import {
    defineTrait,
    findParty,
    isPlayer,
    readPartyLeader,
    Reach,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { SearchState } from "./search";
import {
    type CourtSwitch,
    isCourtSwitchOn,
    readActiveCourt,
    readEntityCourt,
    sharedCourt,
} from "../arena/courts";

//  The lobby's record, in a module with no game import, so the practice
//  court's drills read the lobby's view and leader without a cycle.

/** What the lobby's players see over the court. */
export enum LobbyView {
    /** The menu, with the party's cars parked on the court behind it. */
    Menu = "menu",
    /** Free practice and the drills, the party's cars driven. */
    Practice = "practice",
    PrivateSetup = "private-setup",
    /** The party plays its match on the lobby's own court, where no
     *  platform runs a queue, as under `spawnite dev`. */
    Match = "match",
}

/** A search that never ran, typed as the record's `search` holds it: a
 *  state or an end reason. */
const idleSearch: string = SearchState.Idle;

/** The lobby's record, on an entity of its own that every page reads: the
 *  view, the party's leader, the search, when the search's ticket was
 *  made on the room's clock, and the party the menu last parked, by id,
 *  so a party that changes under the menu parks again. `search` is a
 *  `SearchState`, or the reason the last search ended. `queuedFor` names
 *  the search's players. */
export const LobbyTrait = defineTrait(
    "courtLobby",
    {
        view: LobbyView.Menu,
        leader: null as Entity | null,
        search: idleSearch,
        searchSince: 0,
        /** The room second Quick Play opens again at, after the platform
         *  answered `flooded`. */
        searchAgainAt: 0,
        parkedFor: "",
        /** The ids the search's ticket holds, one a line, "" with no
         *  search: a member who came later stays out of it. */
        queuedFor: "",
        /** The queue the party's search runs on, `casual` or `ranked`:
         *  the listed ticket's, else the last press's, "" before
         *  either. */
        queueName: "",
        /** Whether a queue service runs, which Ranked needs to rate its
         *  match: false in a room alone, as under `spawnite dev`. */
        hasQueueService: false,
    },
    { reach: Reach.Everyone, entities: ["leader"] },
);

/** The lobby's record entity, or undefined outside a lobby. */
export function findLobby(world: World): Entity | undefined {
    return world.queryFirst(LobbyTrait);
}

/** Home offers every activity on a personal court, including the Set
 *  partner. The shared practice harness can open each kind separately. */
export function isKindOpen(world: World, kind: CourtSwitch): boolean {
    return (
        readActiveCourt(world) === sharedCourt ||
        findLobby(world)?.get(LobbyTrait)?.view === LobbyView.Menu ||
        isCourtSwitchOn(world, kind)
    );
}

/** Each player sees their own court while the lobby stays on Home. */
export function readPageLobbyView(world: World): LobbyView | undefined {
    const view = findLobby(world)?.get(LobbyTrait)?.view;
    return view === LobbyView.Menu && readActiveCourt(world) !== sharedCourt
        ? LobbyView.Practice
        : view;
}

/** Whether the world is a lobby that shows its menu, or its own match,
 *  rather than Practice. */
export function isUnderLobbyMenu(world: World): boolean {
    //  The menu covers the shared court alone: a player's own practice
    //  court plays on under it.
    if (readActiveCourt(world) !== sharedCourt) return false;
    const view = findLobby(world)?.get(LobbyTrait)?.view;
    return view !== undefined && view !== LobbyView.Practice;
}

/** The room-mode party, not a cached page field, decides membership and leadership. */
export function isLobbyMember(world: World, player: Entity): boolean {
    return isPlayer(player) && findParty(world, player) !== null;
}

export function isLobbyLeader(world: World, player: Entity): boolean {
    if (!isPlayer(player)) return false;
    const party = findParty(world, player);
    return party !== null && readPartyLeader(world, party) === player;
}

/** Why a player may not drive the lobby's shared practice court. */
export enum PracticeGate {
    /** The menu shows, the party's cars parked behind it. */
    NotPractice = "not-practice",
    /** Another member leads the party. */
    NotLeader = "not-leader",
}

/** Why `player` may not start or reset what the lobby's party shares on
 *  its court, such as a drill: the lobby shows its menu, or another
 *  member leads. Null in Practice for the leader, and outside a lobby. */
export function readPracticeGate(
    world: World,
    player: Entity,
): PracticeGate | null {
    const record = findLobby(world)?.get(LobbyTrait);
    if (!record) return null;
    //  A player's own practice court is the player's alone to drive.
    if (readEntityCourt(player) !== sharedCourt) return null;
    if (record.view !== LobbyView.Practice) return PracticeGate.NotPractice;
    if (!isLobbyLeader(world, player)) return PracticeGate.NotLeader;
    return null;
}
