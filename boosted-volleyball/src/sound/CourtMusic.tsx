import { useFrame } from "@react-three/fiber";
import {
    isSoundReady,
    Music,
    type MusicPlaybackResult,
    readMusicPlayback,
    useLoading,
    usePlayer,
    useWorld,
} from "@spawnite/engine";
import { isPlayer, readGameSeconds, readPlayerId } from "@spawnite/engine/core";
import {
    MatchReturnState,
    readMatchResultsState,
} from "@spawnite/engine/matches";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findLobby, LobbyTrait, readPageLobbyView } from "../lobby/lobbyRecord";
import { readPrivateLeave } from "../lobby/privateLeave";
import { SearchState } from "../lobby/search";
import { ArrivalTrait } from "../lobby/matchRoom";
import { findMatchRoom, MatchRoomTrait } from "../lobby/matchRoomRecord";
import { findMatchEntity, MatchTrait } from "../rules/match";
import { EndBeat } from "../rules/celebration";
import { MatchPhase } from "../rules/matchState";
import { readShownEndBeat } from "../views/effects/endLineUp";
import { isEndMusicDue } from "./matchEnd";
import {
    keepMusicPlayback,
    musicTracks,
    readMusicStates,
    setPendingMove,
    startMusic,
    startMusicSession,
    startNextTrack,
    useMusicTrack,
} from "./music";
import {
    isQueuedFor,
    readMusicVolume,
    readPendingMove,
    readRoomKind,
    type RoomKind,
    type MusicMoment,
} from "./musicLevel";

//  The game's music on the court's page, as `musicLevel.ts` places it:
//  each frame reads where the page stands and sets the music's volume only
//  when it changes. Each time the music starts from silence it starts the
//  session's next track, the hero first, from its strong point at a
//  match's end. A page the order was carried to plays on from where the
//  page before left the music, which that page keeps while its move is
//  marked and as it goes. Nothing is read before the room's
//  first load is in, since a page under its loading screen holds none of
//  the room's records yet and would read as a free court.

/** Seconds the music takes to reach a new volume, such as practice's. */
const volumeSeconds = 1;

/** The court's music. */
export function CourtMusic() {
    const world = useWorld();
    const me = usePlayer();
    const myId = me && isPlayer(me) ? readPlayerId(me) : "";
    //  Whether the room's first load is in. A later cover keeps it.
    const isInRef = useRef(false);
    //  The kind of room the page stands in, once the room is in.
    const roomRef = useRef<RoomKind>("court");
    //  The room the game was moving the player to, on the last frame.
    const moveRef = useRef<RoomKind | null>(null);
    //  When the page last kept where the music is, on its clock.
    const keptAtRef = useRef(0);
    //  This mount's track, drawn as the music starts from silence, so a
    //  return never names the track before it, and whether its file has
    //  decoded, which lets the next one load.
    const [track, setTrack] = useState<number | null>(null);
    const trackRef = useRef(track);
    //  The second this mount's track started from.
    const [startSeconds, setStartSeconds] = useState(0);
    const startSecondsRef = useRef(startSeconds);
    //  Where this mount's track was last read playing, which an end the
    //  page has yet to hear of keeps.
    const lastPlaybackRef = useRef<MusicPlaybackResult | null>(null);
    const [isTrackReady, setIsTrackReady] = useState(false);
    const isTrackReadyRef = useRef(isTrackReady);
    const startTrack = (next: number | null, from = 0) => {
        trackRef.current = next;
        startSecondsRef.current = from;
        lastPlaybackRef.current = null;
        isTrackReadyRef.current = false;
        setTrack(next);
        setStartSeconds(from);
        setIsTrackReady(false);
    };
    const [volume, setVolume] = useState<number | null>(null);
    const volumeRef = useRef(volume);
    //  The last volume heard, which a fade to silence keeps.
    const heardRef = useRef(1);
    //  Where the page's music is, for the page a move goes to: where its
    //  track plays, where it was last read playing once it has ended, or
    //  where it starts while it has yet to sound. Null where the page has
    //  silenced it.
    const readPlayback = useCallback((): MusicPlaybackResult | null => {
        const playing = trackRef.current;
        if (volumeRef.current === null || playing === null) return null;
        const name = musicTracks[playing].name;
        const read = readMusicPlayback(world);
        if (read?.state === name) lastPlaybackRef.current = read;
        return (
            lastPlaybackRef.current ?? {
                state: name,
                timeSeconds: startSecondsRef.current,
            }
        );
    }, [world]);
    //  What each frame reads, made once.
    const moment = useMemo<MusicMoment>(
        () => ({
            lobbyView: null,
            search: SearchState.Idle,
            isInSearch: false,
            isLeaving: false,
            matchRoomPhase: null,
            match: null,
            isEndMusicDue: false,
        }),
        [],
    );
    useFrame(() => {
        isInRef.current ||= useLoading.getState().settled;
        if (!isInRef.current) return;
        const playing = trackRef.current;
        if (
            playing !== null &&
            !isTrackReadyRef.current &&
            isSoundReady(musicTracks[playing].url)
        ) {
            isTrackReadyRef.current = true;
            setIsTrackReady(true);
        }
        const lobby = findLobby(world)?.get(LobbyTrait);
        moment.lobbyView = readPageLobbyView(world) ?? null;
        moment.search = lobby?.search ?? SearchState.Idle;
        moment.isInSearch = isQueuedFor(lobby?.queuedFor ?? "", myId);
        //  A private rematch drops the leaver's arrival record. The
        //  contest still knows this player went home.
        moment.isLeaving =
            !!me &&
            isPlayer(me) &&
            (readPrivateLeave(world).isOnMenu ||
                me.get(ArrivalTrait)?.isLeaving === true ||
                readMatchResultsState(me).backToLobby.state ===
                    MatchReturnState.Returning);
        moment.matchRoomPhase =
            findMatchRoom(world)?.get(MatchRoomTrait)?.phase ?? null;
        const match = findMatchEntity(world)?.get(MatchTrait);
        moment.match = match ?? null;
        //  On the page's own clock, once the page has left the verdict,
        //  held on a losing page while the loss's phrase falls.
        moment.isEndMusicDue =
            match?.phase === MatchPhase.Over &&
            match.winner !== null &&
            readShownEndBeat(world).beat !== EndBeat.Verdict &&
            isEndMusicDue(world, match.phaseAtSeconds, readGameSeconds(world));
        //  The page takes a carried order on its first frame in, so a
        //  reload of a page the order was marked for opens on the hero.
        roomRef.current = readRoomKind(moment);
        startMusicSession(roomRef.current);
        const move = readPendingMove(moment);
        const isMarked = move !== moveRef.current;
        if (isMarked) setPendingMove(roomRef.current, move);
        moveRef.current = move;
        const next = readMusicVolume(moment);
        //  The track starts and stops on the frame that sees the music
        //  start or stop, so edges that land before one render still each
        //  draw or let go.
        if (next !== volumeRef.current) {
            if (next !== null && volumeRef.current === null) {
                //  A match's end: a match room's music rises only for it,
                //  at its end's music or as the room heads home, and a
                //  court's at its end's music.
                const started = startMusic(
                    roomRef.current,
                    roomRef.current === "match" || moment.isEndMusicDue,
                );
                startTrack(started.track, started.startSeconds);
            }
            if (next === null) startTrack(null);
            volumeRef.current = next;
            setVolume(next);
        }
        //  Where the music is, for the page the move goes to, as the move
        //  is marked and every half second after.
        const now = performance.now();
        if (move !== null && (isMarked || now - keptAtRef.current >= 500)) {
            keptAtRef.current = now;
            keepMusicPlayback(roomRef.current, readPlayback());
        }
    });
    //  The page keeps where the music is as it goes, which the last frame
    //  before the move may not have reached.
    useEffect(() => {
        const keepAsItGoes = () => {
            if (moveRef.current === null) return;
            keepMusicPlayback(roomRef.current, readPlayback());
        };
        globalThis.addEventListener?.("pagehide", keepAsItGoes);
        return () => globalThis.removeEventListener?.("pagehide", keepAsItGoes);
    }, [readPlayback]);
    const isOn = volume !== null;
    if (volume !== null) heardRef.current = volume;
    //  The session's next track as the playing one ends. An end that comes
    //  as the music falls silent, or another state's, draws none.
    const onEnded = (ended: string) => {
        const playing = trackRef.current;
        if (playing === null || ended !== musicTracks[playing].name) return;
        startTrack(startNextTrack(roomRef.current));
    };
    const next = useMusicTrack((session) => session.next);
    const state = isOn && track !== null ? musicTracks[track].name : null;
    return (
        <Music
            states={readMusicStates(
                track,
                isTrackReady ? next : null,
                startSeconds,
            )}
            state={state}
            onEnded={onEnded}
            volume={heardRef.current}
            volumeSeconds={volumeSeconds}
        />
    );
}
