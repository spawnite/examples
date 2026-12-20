// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import type { MusicProps } from "@spawnite/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LobbyTrait, LobbyView } from "../../src/lobby/lobbyRecord";
import {
    MatchRoomPhase,
    MatchRoomTrait,
} from "../../src/lobby/matchRoomRecord";
import { MatchTrait } from "../../src/rules/match";
import { SearchState } from "../../src/lobby/search";
import { MatchPhase } from "../../src/rules/matchState";
import { Side, SideTrait } from "../../src/rules/sides";
import { CourtMusic } from "../../src/sound/CourtMusic";
import {
    endMusicSeconds,
    lossMusicHoldSeconds,
    noteLossCue,
} from "../../src/sound/matchEnd";
import { tuningDefaults } from "../../src/tuning/defaults";
import {
    musicTracks,
    resetMusicSession,
    useMusicTrack,
} from "../../src/sound/music";

//  The court's music view, its engine hooks standing in for a room: which
//  track it names and how loud, as the page moves from the lobby to a match
//  and back.

/** A stand-in entity: what each trait reads. */
interface FakeEntity {
    get: (trait: unknown) => unknown;
}

/** The page the hooks read, and the `<Music>` props last drawn. */
const page = vi.hoisted(() => ({
    lobby: undefined as FakeEntity | undefined,
    matchRoom: undefined as FakeEntity | undefined,
    match: undefined as FakeEntity | undefined,
    gameSeconds: 0,
    /** Whether the room's first load is in: joined, the scene mounted. */
    settled: true,
    /** The page's player's id. */
    me: "me",
    /** Whether a file has decoded, as `isSoundReady` reads it. */
    isReady: (() => true) as (url: string) => boolean,
    /** The page's player's arrival record. */
    arrival: undefined as { isLeaving: boolean } | undefined,
    music: undefined as MusicProps | undefined,
    drawn: [] as (string | null)[],
    /** Where the music is, as `readMusicPlayback` reads it. */
    playback: null as { state: string; timeSeconds: number } | null,
    /** Where the player's Back to lobby stands, a `MatchReturnState`. */
    returnState: "idle",
    /** The page's own car. */
    ownCar: undefined as FakeEntity | undefined,
    /** The page's world, one object for the test. */
    world: {},
    /** Whether the page still shows the verdict past its 2 s, as while the
     *  winners have yet to reach their marks. */
    isVerdictHeld: false,
    /** The celebration's seconds, the board opening after them. */
    celebrationSeconds: 5.5,
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorld: () => page.world,
    useQuery: () => [],
    useTrait: () => undefined,
    usePlayer: () => ({ get: () => page.arrival }),
    useControlled: () => [page.ownCar],
    isSoundReady: (url: string) => page.isReady(url),
    readMusicPlayback: () => page.playback,
    useLoading: { getState: () => ({ settled: page.settled }) },
    Music: (props: MusicProps) => {
        page.music = props;
        page.drawn.push(props.state);
        return null;
    },
}));
vi.mock("@spawnite/engine/matches", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/matches")>()),
    readMatchResultsState: () => ({
        backToLobby: { state: page.returnState },
    }),
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readLocalPlayer: () => undefined,
    readGameSeconds: () => page.gameSeconds,
    isPlayer: () => true,
    readPlayerId: () => page.me,
}));
vi.mock("../../src/lobby/lobbyRecord", async (importOriginal) => {
    const record =
        await importOriginal<typeof import("../../src/lobby/lobbyRecord")>();
    //  The module's own read calls its own `findLobby`, which this mock
    //  cannot reach. The page stands on the shared court, where it shows
    //  the lobby's view as it is. The stand-in entity's record is untyped.
    const readPageLobbyView = () =>
        (
            page.lobby?.get(record.LobbyTrait) as
                | { view: ReturnType<typeof record.readPageLobbyView> }
                | undefined
        )?.view;
    return { ...record, findLobby: () => page.lobby, readPageLobbyView };
});
vi.mock("../../src/lobby/matchRoomRecord", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/lobby/matchRoomRecord")
    >()),
    findMatchRoom: () => page.matchRoom,
}));
vi.mock("../../src/rules/match", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/rules/match")>()),
    findMatchEntity: () => page.match,
}));

//  The match's end as the page shows it, from the stand-in record and
//  clock: the verdict for its 2 s, or while `page.isVerdictHeld` holds it,
//  then the line-up, then the board. The read itself is tested with a room
//  in test/views/effects/endLineUp.test.ts.
vi.mock("../../src/views/effects/endLineUp", async () => {
    const { EndBeat } = await import("../../src/rules/celebration");
    const { MatchPhase } = await import("../../src/rules/matchState");
    //  Read at each call: the match's module reaches this one through the
    //  car's view, so its trait may not be made yet here.
    const rules = await import("../../src/rules/match");
    return {
        readShownEndBeat: () => {
            const record = page.match?.get(rules.MatchTrait) as
                { phase: MatchPhase; phaseAtSeconds: number } | undefined;
            if (record?.phase !== MatchPhase.Over)
                return { beat: EndBeat.None, secondsLeft: 0 };
            const since = page.gameSeconds - record.phaseAtSeconds;
            const beat =
                since >= page.celebrationSeconds
                    ? EndBeat.Board
                    : since < 2 || page.isVerdictHeld
                      ? EndBeat.Verdict
                      : EndBeat.Celebration;
            return { beat, secondsLeft: 0 };
        },
    };
});
const entity = (trait: unknown, record: unknown): FakeEntity => ({
    get: (asked) => (asked === trait ? record : undefined),
});

/** A match room's match that orange won at 100 s, on blue's page. */
function loseMatch() {
    page.matchRoom = entity(MatchRoomTrait, {
        phase: MatchRoomPhase.Playing,
    });
    page.ownCar = entity(SideTrait, { side: Side.Blue });
    page.match = entity(MatchTrait, {
        phase: MatchPhase.Over,
        winner: Side.Orange,
        phaseAtSeconds: 100,
    });
}

let renderer: Awaited<ReturnType<typeof create>> | undefined;
afterEach(async () => {
    await renderer?.unmount();
    renderer = undefined;
    Object.assign(page, {
        lobby: undefined,
        matchRoom: undefined,
        match: undefined,
        settled: true,
        arrival: undefined,
        isReady: () => true,
        music: undefined,
        drawn: [],
        playback: null,
        returnState: "idle",
        ownCar: undefined,
        world: {},
        isVerdictHeld: false,
        celebrationSeconds: 5.5,
    });
    resetMusicSession();
    vi.unstubAllGlobals();
});

/** The states `<Music>` was last told to preload, in the tracks' order. */
const preloaded = () =>
    Object.entries(page.music?.states ?? {})
        .filter(([, state]) => state.preload)
        .map(([name]) => name);

/** Ends `state`'s track, as the engine calls the Music's `onEnded`. */
async function end(state: string) {
    await act(async () => page.music?.onEnded?.(state));
}

/** Steps two frames: one to read the page, one to draw what it read. */
async function frames() {
    await act(async () => {
        renderer ??= await create(<CourtMusic />);
    });
    await act(async () => renderer?.advanceFrames(2, 1 / 60));
}

const decibels = () => Math.round(20 * Math.log10(page.music?.volume ?? 0));

/** A tab's session storage, standing in for the browser's, and its map. */
function stubTabStorage() {
    const kept = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => kept.set(key, value),
        removeItem: (key: string) => kept.delete(key),
    });
    return kept;
}

/** What the tab keeps for the music's session. */
const readKept = (kept: Map<string, string>) =>
    JSON.parse(kept.get("boosted-volleyball:music") ?? "null") as {
        movingTo: string | null;
        playback: { state: string; timeSeconds: number } | null;
    } | null;

describe("CourtMusic", () => {
    it("opens on the hero in the lobby, and dips it in practice", async () => {
        page.lobby = entity(LobbyTrait, { view: LobbyView.Menu });
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(decibels()).toBe(0);
        page.lobby = entity(LobbyTrait, { view: LobbyView.Practice });
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(decibels()).toBe(-6);
    });

    it("loads the next track only once the playing one is ready", async () => {
        page.isReady = () => false;
        page.lobby = entity(LobbyTrait, { view: LobbyView.Menu });
        await frames();
        expect(preloaded()).toEqual(["retro-synths"]);
        page.isReady = (url) => url === musicTracks[0].url;
        await frames();
        expect(preloaded()).toEqual([
            "retro-synths",
            musicTracks[useMusicTrack.getState().next ?? 0].name,
        ]);
    });

    it("plays each track once, starts the named next as it ends, and loads two at most over three draws", async () => {
        page.lobby = entity(LobbyTrait, { view: LobbyView.Menu });
        await frames();
        const played = [page.music?.state];
        for (let draw = 0; draw < 3; draw += 1) {
            const playing = page.music?.state ?? "";
            expect(page.music?.states[playing]?.loop).toBe(false);
            const named = useMusicTrack.getState().next ?? 0;
            await end(playing);
            await frames();
            expect(page.music?.state).toBe(musicTracks[named].name);
            expect(page.music?.state).not.toBe(playing);
            expect(preloaded()).toHaveLength(2);
            expect(preloaded()).toContain(page.music?.state);
            played.push(page.music?.state);
        }
        expect(new Set(played).size).toBe(4);
    });

    it("draws no track for an end that comes once the music fell silent, nor for another state's end", async () => {
        const lobby = (search: string) =>
            entity(LobbyTrait, {
                view: LobbyView.Menu,
                search,
                queuedFor: "me",
            });
        page.lobby = lobby(SearchState.Searching);
        await frames();
        await end("day-dreams");
        expect(page.music?.state).toBe("retro-synths");
        const named = useMusicTrack.getState().next ?? 0;
        page.lobby = lobby(SearchState.Found);
        //  The end lands on the frame that silences the music, before the
        //  view lets the track go.
        await act(async () => {
            await renderer?.advanceFrames(1, 1 / 60);
            page.music?.onEnded?.("retro-synths");
        });
        await frames();
        expect(useMusicTrack.getState().next).toBe(named);
        page.lobby = lobby(SearchState.Searching);
        await frames();
        expect(page.music?.state).toBe(musicTracks[named].name);
        expect(preloaded()).toHaveLength(2);
    });

    it("falls silent in a match, then plays the next track quietly from 2 s after the win", async () => {
        page.lobby = entity(LobbyTrait, { view: LobbyView.Menu });
        await frames();
        page.lobby = undefined;
        page.matchRoom = entity(MatchRoomTrait, {
            phase: MatchRoomPhase.Playing,
        });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Playing,
            winner: null,
            phaseAtSeconds: 0,
        });
        await frames();
        expect(page.music?.state).toBeNull();
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Orange,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 100 + endMusicSeconds - 0.05;
        await frames();
        expect(page.music?.state).toBeNull();
        page.gameSeconds = 100 + endMusicSeconds;
        await frames();
        expect(page.music?.state).not.toBeNull();
        expect(page.music?.state).not.toBe("retro-synths");
        expect(decibels()).toBe(-10);
        //  The return names its new track at once, never the hero again.
        const silent = page.drawn.lastIndexOf(null);
        expect(
            page.drawn
                .slice(silent + 1)
                .every((state) => state === page.music?.state),
        ).toBe(true);
    });

    it("holds the music while the page still shows the verdict past its 2 s", async () => {
        loseMatch();
        page.isVerdictHeld = true;
        page.gameSeconds = 100 + endMusicSeconds + 1;
        await frames();
        expect(page.music?.state).toBeNull();
        page.isVerdictHeld = false;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
    });

    it("plays the music on a celebration short enough to go straight to the board", async () => {
        loseMatch();
        page.celebrationSeconds = 1;
        page.gameSeconds = 100 + endMusicSeconds;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
    });

    it("holds the music on a losing page while the loss's phrase falls", async () => {
        loseMatch();
        page.gameSeconds = 100.2;
        await frames();
        noteLossCue(page.world, 100, 100.2);
        page.gameSeconds = 100.2 + lossMusicHoldSeconds - 0.1;
        await frames();
        expect(page.music?.state).toBeNull();
        page.gameSeconds = 100.2 + lossMusicHoldSeconds;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(decibels()).toBe(-10);
    });

    it("keeps holding the music for a started phrase when the page's car goes", async () => {
        loseMatch();
        page.gameSeconds = 100.2;
        await frames();
        noteLossCue(page.world, 100, 100.2);
        page.ownCar = undefined;
        page.gameSeconds = 100 + endMusicSeconds;
        await frames();
        expect(page.music?.state).toBeNull();
    });

    it("plays the music 2 s after the win on a losing page whose phrase played none", async () => {
        loseMatch();
        noteLossCue(page.world, 100, null);
        page.gameSeconds = 100 + endMusicSeconds;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
    });

    it.each([
        ["a match room's", true],
        ["a court's", false],
    ])(
        "starts %s track at its strong point at the match's end",
        async (_, isMatchRoom) => {
            if (isMatchRoom)
                page.matchRoom = entity(MatchRoomTrait, {
                    phase: MatchRoomPhase.Playing,
                });
            page.match = entity(MatchTrait, {
                phase: MatchPhase.Over,
                winner: Side.Blue,
                phaseAtSeconds: 100,
            });
            page.gameSeconds = 100 + tuningDefaults.celebrationSeconds;
            await frames();
            expect(page.music?.state).toBe("retro-synths");
            expect(page.music?.states["retro-synths"]?.startSeconds).toBe(
                15.95,
            );
        },
    );

    it("starts a match room's track at its strong point where the music first rises as the room heads home", async () => {
        page.matchRoom = entity(MatchRoomTrait, { phase: MatchRoomPhase.Home });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Blue,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 101;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(page.music?.states["retro-synths"]?.startSeconds).toBe(15.95);
    });

    it("keeps where the music is as the match room heads home, and as the page goes", async () => {
        const kept = stubTabStorage();
        const listeners = new Map<string, () => void>();
        vi.stubGlobal(
            "addEventListener",
            (type: string, listener: () => void) =>
                listeners.set(type, listener),
        );
        vi.stubGlobal("removeEventListener", () => undefined);
        page.matchRoom = entity(MatchRoomTrait, {
            phase: MatchRoomPhase.Playing,
        });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Blue,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 100 + tuningDefaults.celebrationSeconds;
        await frames();
        const playing = page.music?.state ?? "";
        page.playback = { state: playing, timeSeconds: 30 };
        page.matchRoom = entity(MatchRoomTrait, { phase: MatchRoomPhase.Home });
        await frames();
        expect(readKept(kept)).toMatchObject({
            movingTo: "lobby",
            playback: { state: playing, timeSeconds: 30 },
        });
        page.playback = { state: playing, timeSeconds: 33 };
        await act(async () => listeners.get("pagehide")?.());
        expect(readKept(kept)?.playback).toEqual({
            state: playing,
            timeSeconds: 33,
        });
    });

    it("keeps the track's start where the move comes before the track sounds", async () => {
        const kept = stubTabStorage();
        page.matchRoom = entity(MatchRoomTrait, { phase: MatchRoomPhase.Home });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Blue,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 101;
        await frames();
        expect(page.playback).toBeNull();
        expect(readKept(kept)).toMatchObject({
            movingTo: "lobby",
            playback: { state: "retro-synths", timeSeconds: 15.95 },
        });
    });

    it("keeps the song on the player's own Back to lobby, lets a refusal go and keeps it again on a retry", async () => {
        const kept = stubTabStorage();
        page.matchRoom = entity(MatchRoomTrait, {
            phase: MatchRoomPhase.Playing,
        });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Blue,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 100 + tuningDefaults.celebrationSeconds;
        await frames();
        const playing = page.music?.state ?? "";
        page.playback = { state: playing, timeSeconds: 30 };
        page.returnState = "returning";
        await frames();
        expect(readKept(kept)).toMatchObject({
            movingTo: "lobby",
            playback: { state: playing, timeSeconds: 30 },
        });
        page.returnState = "refused";
        await frames();
        expect(readKept(kept)?.movingTo).toBeNull();
        page.returnState = "returning";
        await frames();
        expect(readKept(kept)?.movingTo).toBe("lobby");
        expect(page.music?.state).toBe(playing);
    });

    it("keeps where an ended track was last heard, before the page hears of its end", async () => {
        const kept = stubTabStorage();
        const listeners = new Map<string, () => void>();
        vi.stubGlobal(
            "addEventListener",
            (type: string, listener: () => void) =>
                listeners.set(type, listener),
        );
        vi.stubGlobal("removeEventListener", () => undefined);
        page.matchRoom = entity(MatchRoomTrait, { phase: MatchRoomPhase.Home });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Blue,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 101;
        page.playback = { state: "retro-synths", timeSeconds: 79.6 };
        await frames();
        page.playback = null;
        await act(async () => listeners.get("pagehide")?.());
        expect(readKept(kept)?.playback).toEqual({
            state: "retro-synths",
            timeSeconds: 79.6,
        });
    });

    it("plays on in the lobby from where the page before kept the music", async () => {
        const kept = stubTabStorage();
        //  The page before: a match's end on the hero, heading home.
        const { setPendingMove, keepMusicPlayback, startMusic } =
            await import("../../src/sound/music");
        startMusic("match", true);
        setPendingMove("match", "lobby");
        keepMusicPlayback("match", { state: "retro-synths", timeSeconds: 42 });
        const carried = kept.get("boosted-volleyball:music") ?? "";
        resetMusicSession();
        kept.set("boosted-volleyball:music", carried);
        page.lobby = entity(LobbyTrait, { view: LobbyView.Menu });
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(page.music?.states["retro-synths"]?.startSeconds).toBe(42);
    });

    it("falls away from the first frame a match takes the player's ticket, on the lobby's page", async () => {
        page.lobby = entity(LobbyTrait, {
            view: LobbyView.Menu,
            search: SearchState.Searching,
            queuedFor: "friend\nme",
        });
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        const found = page.drawn.length;
        page.lobby = entity(LobbyTrait, {
            view: LobbyView.Menu,
            search: SearchState.Found,
            queuedFor: "friend\nme",
        });
        await frames();
        expect(page.drawn.slice(found).every((state) => state === null)).toBe(
            true,
        );
        //  A claim that gives the ticket back starts the next track.
        page.lobby = entity(LobbyTrait, {
            view: LobbyView.Menu,
            search: SearchState.Searching,
            queuedFor: "friend\nme",
        });
        await frames();
        expect(page.music?.state).not.toBeNull();
        expect(page.music?.state).not.toBe("retro-synths");
    });

    /** The tab's storage, and the room its kept order is marked for. */
    function stubMarkedStorage() {
        const kept = stubTabStorage();
        return () => readKept(kept)?.movingTo;
    }

    it("marks the order for the match that takes the player's ticket, carrying no music, and withdraws it", async () => {
        const kept = stubTabStorage();
        const movingTo = () => readKept(kept)?.movingTo;
        //  The song the engine still reads on the frame the ticket silences.
        page.playback = { state: "retro-synths", timeSeconds: 7 };
        const lobby = (search: string) =>
            entity(LobbyTrait, {
                view: LobbyView.Menu,
                search,
                queuedFor: "me",
            });
        page.lobby = lobby(SearchState.Searching);
        await frames();
        expect(movingTo()).toBeNull();
        page.lobby = lobby(SearchState.Found);
        await frames();
        expect(movingTo()).toBe("match");
        expect(readKept(kept)?.playback).toBeNull();
        page.lobby = lobby(SearchState.Searching);
        await frames();
        expect(movingTo()).toBeNull();
        vi.unstubAllGlobals();
    });

    it.each([
        {
            way: "a player who leaves the match early",
            match: { phase: MatchPhase.Playing, winner: null },
            roomPhase: MatchRoomPhase.Playing,
            isLeaving: true,
        },
        {
            way: "a player who goes back from the result early",
            match: { phase: MatchPhase.Over, winner: Side.Orange },
            roomPhase: MatchRoomPhase.Playing,
            isLeaving: true,
        },
        {
            way: "the party sent home from a match with no winner",
            match: { phase: MatchPhase.Over, winner: null },
            roomPhase: MatchRoomPhase.Home,
            isLeaving: false,
        },
    ])(
        "marks the order for home for $way, through the tracks it plays",
        async ({ match, roomPhase, isLeaving }) => {
            const movingTo = stubMarkedStorage();
            page.matchRoom = entity(MatchRoomTrait, {
                phase: MatchRoomPhase.Playing,
            });
            page.match = entity(MatchTrait, {
                phase: MatchPhase.Playing,
                winner: null,
                phaseAtSeconds: 0,
            });
            await frames();
            expect(page.music?.state).toBeNull();
            page.matchRoom = entity(MatchRoomTrait, { phase: roomPhase });
            page.match = entity(MatchTrait, { ...match, phaseAtSeconds: 0 });
            page.arrival = { isLeaving };
            await frames();
            expect(page.music?.state).not.toBeNull();
            expect(decibels()).toBe(-10);
            expect(movingTo()).toBe("lobby");
            //  A track that ends on the way keeps the mark.
            const playing = page.music?.state ?? "";
            await end(playing);
            await frames();
            expect(page.music?.state).not.toBe(playing);
            expect(movingTo()).toBe("lobby");
            vi.unstubAllGlobals();
        },
    );

    it("starts the named next where a silence, an end and a return land before one render", async () => {
        const lobby = (search: string) =>
            entity(LobbyTrait, {
                view: LobbyView.Menu,
                search,
                queuedFor: "me",
            });
        page.lobby = lobby(SearchState.Searching);
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        const named = useMusicTrack.getState().next ?? 0;
        await act(async () => {
            page.lobby = lobby(SearchState.Found);
            await renderer?.advanceFrames(1, 1 / 60);
            page.music?.onEnded?.("retro-synths");
            page.lobby = lobby(SearchState.Searching);
            await renderer?.advanceFrames(1, 1 / 60);
        });
        await frames();
        expect(page.music?.state).toBe(musicTracks[named].name);
    });

    it("plays on for a player who came after the ticket was made", async () => {
        page.lobby = entity(LobbyTrait, {
            view: LobbyView.Menu,
            search: SearchState.Found,
            queuedFor: "friend",
        });
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(decibels()).toBe(0);
    });

    it("waits for the room before it reads an empty page as a free court", async () => {
        page.settled = false;
        await frames();
        expect(page.drawn.every((state) => state === null)).toBe(true);
        expect(useMusicTrack.getState().next).toBeNull();
        page.settled = true;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
        expect(decibels()).toBe(-6);
        //  A later cover keeps the track playing.
        page.settled = false;
        await frames();
        expect(page.music?.state).toBe("retro-synths");
    });

    it("keeps the track it named for a match page that opens covered", async () => {
        page.lobby = entity(LobbyTrait, { view: LobbyView.Menu });
        await frames();
        const named = useMusicTrack.getState().next;
        await renderer?.unmount();
        renderer = undefined;
        page.lobby = undefined;
        page.settled = false;
        await frames();
        expect(page.music?.state).toBeNull();
        page.settled = true;
        page.matchRoom = entity(MatchRoomTrait, {
            phase: MatchRoomPhase.Playing,
        });
        page.match = entity(MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Orange,
            phaseAtSeconds: 100,
        });
        page.gameSeconds = 100 + endMusicSeconds - 0.05;
        await frames();
        expect(page.music?.state).toBeNull();
        page.gameSeconds = 100 + endMusicSeconds;
        await frames();
        expect(page.music?.state).not.toBeNull();
        expect(page.music?.state).toBe(
            named === null ? null : musicTracks[named].name,
        );
    });
});
