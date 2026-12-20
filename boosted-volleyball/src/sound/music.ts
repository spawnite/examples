import {
    cuteBackgroundLoop,
    dayDreams,
    fiftyOverTheSpeedLimit,
    joyfullyLoop,
    retroSynths,
    synthwaveLoop,
} from "@spawnite/assets/sounds";
import type { MusicPlaybackResult, MusicStateOptions } from "@spawnite/engine";
import { create } from "zustand";
import {
    createPlaylist,
    peekNextTrack,
    takeNextTrack,
    type Playlist,
} from "./playlist";
import type { RoomKind } from "./musicLevel";

//  The game's music, its tracks and the session's order through them. A
//  session is one play of the game, across the rooms it moves the party
//  through. The platform loads a new page for each room, so the order is
//  kept in the tab's session storage, marked with the room the game moves
//  the party to, and taken once by a page of that room. Any other page,
//  such as a reload or a return from the store, starts a new session on
//  the hero.

/** Each track by name, the hero first, with its strong point: the second
 *  its full band comes in, about 40 ms before the attack, or 0 where it
 *  opens at full. A match's end starts its track there rather than on a
 *  quiet intro. Measured by the 2 s loudness reaching within 2 dB of the
 *  track's loud level, then the largest 100 ms rise near it. */
export const musicTracks = [
    { name: "retro-synths", url: retroSynths, strongSeconds: 15.95 },
    { name: "day-dreams", url: dayDreams, strongSeconds: 14.73 },
    {
        name: "fifty-over-the-speed-limit",
        url: fiftyOverTheSpeedLimit,
        strongSeconds: 0,
    },
    { name: "synthwave-loop", url: synthwaveLoop, strongSeconds: 0 },
    {
        name: "cute-background-loop",
        url: cuteBackgroundLoop,
        strongSeconds: 12.75,
    },
    { name: "joyfully-loop", url: joyfullyLoop, strongSeconds: 0 },
] as const;

/** A track's name, a state of the game's `<Music>`. */
export type MusicTrackName = (typeof musicTracks)[number]["name"];

/** Seconds the music falls away over as the court loads a match, or as
 *  the page leaves the room it plays in. */
const fadeOutSeconds = 0.8;
/** Seconds a track rises over, and one track crossfades into the next
 *  over. */
const fadeInSeconds = 2;

/** The session storage key the tab's order lives under. */
const storageKey = "boosted-volleyball:music";

/** How long a marked order waits for the next room's page, milliseconds:
 *  the claim's 60 s wait and the page's load, with room to spare. A tab
 *  that returns later, or one duplicated later with its storage, opens on
 *  the hero. */
const carryMilliseconds = 120_000;

/** What the tab's storage keeps: the order, the room the game is moving
 *  the party to, null where it moves none, when the move was marked, on
 *  the page's clock in milliseconds, and where the music was as the page
 *  last kept it while the move was marked, null where none played. */
interface KeptMusic {
    playlist: Playlist;
    movingTo: RoomKind | null;
    markedAt: number;
    playback: MusicPlaybackResult | null;
}

/** Whether a mark made at `markedAt` is still waiting for its page. */
function isMarkFresh(markedAt: unknown) {
    if (typeof markedAt !== "number") return false;
    const age = Date.now() - markedAt;
    return age >= 0 && age <= carryMilliseconds;
}

/** The order a page of `room` plays: the one the last page marked as it
 *  moved the party to such a room in the last two minutes, taken once,
 *  with the music's playback as that page left, or a new one where none
 *  is marked for it, the mark is older, the storage refuses, or what it
 *  holds is not an order this game kept. */
function readKept(room: RoomKind): {
    playlist: Playlist;
    playback: MusicPlaybackResult | null;
} {
    try {
        const kept = JSON.parse(
            globalThis.sessionStorage?.getItem(storageKey) ?? "null",
        ) as Partial<KeptMusic> | null;
        if (
            kept?.movingTo === room &&
            isMarkFresh(kept.markedAt) &&
            isPlaylist(kept.playlist)
        )
            return {
                playlist: kept.playlist,
                playback: readKeptPlayback(kept.playback, kept.playlist),
            };
    } catch {
        //  A new order.
    }
    return { playlist: createPlaylist(musicTracks.length), playback: null };
}

/** `value` where it is the playback of the order's playing track, at a
 *  time in it, or null. */
function readKeptPlayback(
    value: unknown,
    playlist: Playlist,
): MusicPlaybackResult | null {
    if (typeof value !== "object" || value === null) return null;
    const { state, timeSeconds } = value as Record<string, unknown>;
    const track = musicTracks.findIndex(({ name }) => name === state);
    if (
        track < 0 ||
        track !== playlist.last ||
        typeof timeSeconds !== "number" ||
        !Number.isFinite(timeSeconds) ||
        timeSeconds < 0
    )
        return null;
    return { state: musicTracks[track].name, timeSeconds };
}

const isTrack = (value: unknown) =>
    Number.isInteger(value) &&
    (value as number) >= 0 &&
    (value as number) < musicTracks.length;

/** Whether `value` is an order this game keeps: a new one, or one with a
 *  track playing and its next drawn already, as `startNextTrack` keeps it.
 *  Its bag holds each track once, the hero only once its pass has come,
 *  and the track playing only where the bag is a whole new pass. */
function isPlaylist(value: unknown): value is Playlist {
    if (typeof value !== "object" || value === null) return false;
    const { trackCount, bag, last, isHeroInBag } = value as Playlist;
    if (
        trackCount !== musicTracks.length ||
        !Array.isArray(bag) ||
        !bag.every(isTrack) ||
        new Set(bag).size !== bag.length ||
        typeof isHeroInBag !== "boolean"
    )
        return false;
    if (last === null) return bag.length === 0 && !isHeroInBag;
    return (
        isTrack(last) &&
        isHeroInBag &&
        bag.length > 0 &&
        bag.at(-1) !== last &&
        (!bag.includes(last) || bag.length === trackCount)
    );
}

function keep(kept: KeptMusic) {
    try {
        globalThis.sessionStorage?.setItem(storageKey, JSON.stringify(kept));
    } catch {
        //  A page that cannot keep it starts the next one on the hero.
    }
}

/** This page's session, opened on its first use. */
let session: KeptMusic | null = null;
/** The playback the page before kept for this one, until the page's
 *  music first starts. */
let carried: MusicPlaybackResult | null = null;

/** This page's session, kept unmarked as it opens, so a mark this page
 *  did not take is gone too. */
function openSession(room: RoomKind): KeptMusic {
    if (session) return session;
    const kept = readKept(room);
    carried = kept.playback;
    session = {
        playlist: kept.playlist,
        movingTo: null,
        markedAt: 0,
        playback: null,
    };
    keep(session);
    return session;
}

/** Opens this page's session as a page of `room`: on the order the last
 *  page marked for such a room, or a new one. Later calls keep it. */
export function startMusicSession(room: RoomKind) {
    openSession(room);
}

/** Marks the session's order for the room the game moves the party to,
 *  whose page plays on from it, or withdraws the mark with null. */
export function setPendingMove(room: RoomKind, movingTo: RoomKind | null) {
    const opened = openSession(room);
    opened.movingTo = movingTo;
    opened.markedAt = Date.now();
    keep(opened);
}

/** Keeps where the music is, as `readMusicPlayback` reads it, for the room
 *  the session's order is marked for, whose page plays on from there. A
 *  page with no move marked keeps none. */
export function keepMusicPlayback(
    room: RoomKind,
    playback: MusicPlaybackResult | null,
) {
    const opened = openSession(room);
    if (opened.movingTo === null) return;
    opened.playback = playback;
    keep(opened);
}

/** The track to load after the playing one, by its index in `musicTracks`,
 *  null before the music first starts. */
export const useMusicTrack = create(() => ({
    next: null as number | null,
}));

/** Moves the session of a page of `room` to its next track, the hero
 *  first, and gives it. */
export function startNextTrack(
    room: RoomKind,
    random: () => number = Math.random,
) {
    const opened = openSession(room);
    const track = takeNextTrack(opened.playlist, random);
    useMusicTrack.setState({ next: peekNextTrack(opened.playlist, random) });
    keep(opened);
    return track;
}

/** The track a page's music starts on as it rises from silence, by its
 *  index in `musicTracks`, and the second it starts from. The first start
 *  of a page the order was carried to plays on from where the page before
 *  left the music. Any other draws the session's next track, from its
 *  strong point where `isStrong`, such as at a match's end, or from its
 *  top. */
export function startMusic(
    room: RoomKind,
    isStrong: boolean,
    random: () => number = Math.random,
): { track: number; startSeconds: number } {
    const opened = openSession(room);
    const playback = carried;
    carried = null;
    if (playback !== null && opened.playlist.last !== null) {
        useMusicTrack.setState({
            next: peekNextTrack(opened.playlist, random),
        });
        return {
            track: opened.playlist.last,
            startSeconds: playback.timeSeconds,
        };
    }
    const track = startNextTrack(room, random);
    return {
        track,
        startSeconds: isStrong ? musicTracks[track].strongSeconds : 0,
    };
}

/** Starts the session over, as a new tab does. */
export function resetMusicSession() {
    session = null;
    carried = null;
    useMusicTrack.setState({ next: null });
    try {
        globalThis.sessionStorage?.removeItem(storageKey);
    } catch {
        //  Nothing kept.
    }
}

/** The `<Music>` states: every track played once, the playing one and
 *  `next` loaded and the rest not, so the engine lets go of a track no
 *  state loads or plays. The playing one starts from `startSeconds`. */
export function readMusicStates(
    track: number | null,
    next: number | null,
    startSeconds = 0,
): Record<MusicTrackName, MusicStateOptions> {
    return Object.fromEntries(
        musicTracks.map(({ name, url }, index) => [
            name,
            {
                url,
                loop: false,
                preload: index === track || index === next,
                startSeconds: index === track ? startSeconds : 0,
                fadeInSeconds,
                fadeOutSeconds,
            },
        ]),
    ) as Record<MusicTrackName, MusicStateOptions>;
}
