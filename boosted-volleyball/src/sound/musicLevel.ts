import { LobbyView } from "../lobby/lobbyRecord";
import { MatchRoomPhase } from "../lobby/matchRoomRecord";
import { SearchState } from "../lobby/search";
import { MatchPhase } from "../rules/matchState";
import type { Side } from "../rules/sides";

//  Where the page's music plays and how loud, as a car-soccer game plays
//  its menu music: at full in the lobby's menu and through its search,
//  under it in practice, and nothing while a match plays. It falls away
//  as soon as a match takes the player's ticket, while the lobby's page
//  still plays, since the platform then moves the party to the match's
//  page. A move faster than the fall cuts the rest of it. It returns
//  quietly at the match's end and on the way home.

/** How far practice's music sits under the lobby's, decibels. */
const practiceDecibels = -6;
/** How far the music at the match's end and on the way home sits under
 *  the lobby's, decibels. */
const endDecibels = -10;

/** Where the page stands, on one frame. */
export interface MusicMoment {
    /** The lobby's view, or null outside a lobby. */
    lobbyView: LobbyView | null;
    /** The lobby's search, a `SearchState` or the reason it ended. */
    search: string;
    /** Whether the search's ticket holds the page's player. */
    isInSearch: boolean;
    /** Whether the page's player is leaving the match room for home
     *  ahead of the party, on the room's word or the player's own Back to
     *  lobby. */
    isLeaving: boolean;
    /** The match room's phase, or null outside a match room. */
    matchRoomPhase: MatchRoomPhase | null;
    /** The match's phase and winner, or null with no match record. */
    match: { phase: MatchPhase; winner: Side | null } | null;
    /** Whether the match's end has reached its music: 2 s after the win
     *  with the verdict gone, and past the loss's phrase on a page that
     *  hears it. */
    isEndMusicDue: boolean;
}

const toGain = (decibels: number) => 10 ** (decibels / 20);

/** Whether the lobby's `queuedFor`, its ticket's ids one a line, holds
 *  `playerId`, as the menu reads the found match as its player's. */
export function isQueuedFor(queuedFor: string, playerId: string) {
    return playerId !== "" && queuedFor.split("\n").includes(playerId);
}

/** A match's music: quietly from its end's music on, and none before. */
function readMatchVolume({ match, isEndMusicDue }: MusicMoment) {
    if (match === null) return null;
    return isEndMusicDue ? toGain(endDecibels) : null;
}

/** The kind of room a page plays in, which a carried order must match. */
export type RoomKind = "lobby" | "match" | "court";

/** The kind of room the page stands in. */
export function readRoomKind({
    lobbyView,
    matchRoomPhase,
}: Readonly<MusicMoment>): RoomKind {
    if (lobbyView !== null) return "lobby";
    if (matchRoomPhase !== null) return "match";
    return "court";
}

/** The room the game is moving the page's player to, or null: the match
 *  that took the player's ticket, or home from a match room, with the
 *  party or ahead of it. */
export function readPendingMove({
    search,
    isInSearch,
    matchRoomPhase,
    isLeaving,
}: Readonly<MusicMoment>): RoomKind | null {
    if (matchRoomPhase === MatchRoomPhase.Home || isLeaving) return "lobby";
    if (search === SearchState.Found && isInSearch) return "match";
    return null;
}

/** Whether a court plays freely, with no match under way. */
function isFree({ match }: MusicMoment) {
    return match === null || match.phase === MatchPhase.Off;
}

/** The music's volume, 1 being the lobby's, or null for none. */
export function readMusicVolume(moment: Readonly<MusicMoment>): number | null {
    if (moment.matchRoomPhase === MatchRoomPhase.Home || moment.isLeaving)
        return toGain(endDecibels);
    if (moment.matchRoomPhase !== null) return readMatchVolume(moment);
    if (moment.search === SearchState.Found && moment.isInSearch) return null;
    //  The private setup is a menu of the lobby's, so the home's music
    //  carries into it.
    if (
        moment.lobbyView === LobbyView.Menu ||
        moment.lobbyView === LobbyView.PrivateSetup
    )
        return 1;
    if (moment.lobbyView === LobbyView.Practice)
        return toGain(practiceDecibels);
    if (moment.lobbyView === null && isFree(moment))
        return toGain(practiceDecibels);
    return readMatchVolume(moment);
}
