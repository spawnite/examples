// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LobbyView } from "../../src/lobby/lobbyRecord";
import { MatchRoomPhase } from "../../src/lobby/matchRoomRecord";
import { SearchState } from "../../src/lobby/search";
import { MatchPhase } from "../../src/rules/matchState";
import { Side } from "../../src/rules/sides";
import {
    isQueuedFor,
    readMusicVolume,
    readPendingMove,
    readRoomKind,
    type MusicMoment,
} from "../../src/sound/musicLevel";

//  Where the page's music plays and how loud: the lobby's menu, its
//  private setup and its search at full, practice under it, nothing from a found match through
//  its play, and quietly under the scoreboard.

/** A page in the lobby's menu, unless `overrides` says otherwise. */
function moment(overrides: Partial<MusicMoment> = {}): MusicMoment {
    return {
        lobbyView: LobbyView.Menu,
        search: SearchState.Idle,
        isInSearch: false,
        isLeaving: false,
        matchRoomPhase: null,
        match: { phase: MatchPhase.Off, winner: null },
        isEndMusicDue: false,
        ...overrides,
    };
}

const playing = { phase: MatchPhase.Playing, winner: null };
const won = { phase: MatchPhase.Over, winner: Side.Orange };

const decibels = (volume: number | null) =>
    volume === null ? null : Math.round(20 * Math.log10(volume));

describe("readMusicVolume", () => {
    it.each([
        { place: "the lobby's menu", over: {}, db: 0 },
        {
            place: "the lobby's search",
            over: { search: SearchState.Searching },
            db: 0,
        },
        {
            place: "the lobby once a match takes the player's ticket",
            over: { search: SearchState.Found, isInSearch: true },
            db: null,
        },
        {
            place: "the lobby of a player the found ticket left out",
            over: { search: SearchState.Found },
            db: 0,
        },
        {
            place: "the private match's setup, as the menu it opens from",
            over: { lobbyView: LobbyView.PrivateSetup },
            db: 0,
        },
        {
            place: "practice in the lobby",
            over: { lobbyView: LobbyView.Practice },
            db: -6,
        },
        {
            place: "practice with no lobby",
            over: { lobbyView: null },
            db: -6,
        },
        {
            place: "a court with no match record",
            over: { lobbyView: null, match: null },
            db: -6,
        },
        {
            place: "a match room as it assembles",
            over: {
                lobbyView: null,
                matchRoomPhase: MatchRoomPhase.Assembling,
            },
            db: null,
        },
        {
            place: "a match room's play",
            over: {
                lobbyView: null,
                matchRoomPhase: MatchRoomPhase.Playing,
                match: playing,
            },
            db: null,
        },
        {
            place: "a match room's countdown",
            over: {
                lobbyView: null,
                matchRoomPhase: MatchRoomPhase.Playing,
                match: { phase: MatchPhase.Countdown, winner: null },
            },
            db: null,
        },
        {
            place: "the lobby's own match, at a point",
            over: {
                lobbyView: LobbyView.Match,
                match: { phase: MatchPhase.Point, winner: null },
            },
            db: null,
        },
        {
            place: "a match over with no winner",
            over: {
                lobbyView: null,
                matchRoomPhase: MatchRoomPhase.Playing,
                match: { phase: MatchPhase.Over, winner: null },
                elapsedSeconds: 10,
            },
            db: null,
        },
        {
            place: "the way home",
            over: { lobbyView: null, matchRoomPhase: MatchRoomPhase.Home },
            db: -10,
        },
        {
            place: "a match the player leaves ahead of the party",
            over: {
                lobbyView: null,
                matchRoomPhase: MatchRoomPhase.Playing,
                match: playing,
                isLeaving: true,
            },
            db: -10,
        },
    ])("plays at $db dB in $place", ({ over, db }) => {
        expect(decibels(readMusicVolume(moment(over)))).toBe(db);
    });

    it.each([
        { lobbyView: null, matchRoomPhase: MatchRoomPhase.Playing },
        { lobbyView: LobbyView.Match, matchRoomPhase: null },
    ])(
        "plays quietly from the match end's music on, and none before",
        (place) => {
            const over = (isEndMusicDue: boolean) =>
                decibels(
                    readMusicVolume(
                        moment({ ...place, match: won, isEndMusicDue }),
                    ),
                );
            expect(over(false)).toBeNull();
            expect(over(true)).toBe(-10);
        },
    );
});

describe("isQueuedFor", () => {
    it.each([
        { queuedFor: "a\nme", id: "me", is: true },
        { queuedFor: "a", id: "me", is: false },
        { queuedFor: "mee", id: "me", is: false },
        { queuedFor: "", id: "", is: false },
    ])("reads $id in $queuedFor as $is", ({ queuedFor, id, is }) => {
        expect(isQueuedFor(queuedFor, id)).toBe(is);
    });
});

describe("readPendingMove", () => {
    it.each([
        { page: "the lobby's menu", over: {}, to: null },
        {
            page: "the lobby as a match takes the player's ticket",
            over: { search: SearchState.Found, isInSearch: true },
            to: "match",
        },
        {
            page: "the lobby of a player the found ticket left out",
            over: { search: SearchState.Found },
            to: null,
        },
        {
            page: "a match room in play",
            over: { lobbyView: null, matchRoomPhase: MatchRoomPhase.Playing },
            to: null,
        },
        {
            page: "a match room the player leaves early",
            over: {
                lobbyView: null,
                matchRoomPhase: MatchRoomPhase.Playing,
                isLeaving: true,
            },
            to: "lobby",
        },
        {
            page: "a match room on the way home",
            over: { lobbyView: null, matchRoomPhase: MatchRoomPhase.Home },
            to: "lobby",
        },
    ])("reads $page as a move to $to", ({ over, to }) => {
        expect(readPendingMove(moment(over))).toBe(to);
    });
});

describe("readRoomKind", () => {
    it.each([
        { page: "a lobby", over: {}, kind: "lobby" },
        {
            page: "a lobby playing its own match",
            over: { matchRoomPhase: MatchRoomPhase.Playing },
            kind: "lobby",
        },
        {
            page: "a match room",
            over: { lobbyView: null, matchRoomPhase: MatchRoomPhase.Playing },
            kind: "match",
        },
        {
            page: "a court with neither",
            over: { lobbyView: null },
            kind: "court",
        },
    ])("reads $page as $kind", ({ over, kind }) => {
        expect(readRoomKind(moment(over))).toBe(kind);
    });
});
