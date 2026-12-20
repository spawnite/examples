// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    musicTracks,
    readMusicStates,
    resetMusicSession,
    startMusic,
    startNextTrack,
    useMusicTrack,
} from "../../src/sound/music";

//  The session's tracks as the page's `<Music>` reads them: the hero first,
//  the order kept for the tab across the platform's pages, and only the
//  playing track and the next loaded.

/** A tab's session storage, standing in for the browser's. */
function stubTabStorage() {
    const kept = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (key: string, value: string) => kept.set(key, value),
        removeItem: (key: string) => kept.delete(key),
    });
}

afterEach(() => {
    vi.useRealTimers();
    resetMusicSession();
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe("startNextTrack", () => {
    it("starts the session on the hero, then names the next to load", () => {
        expect(startNextTrack("lobby", () => 0.5)).toBe(0);
        const { next } = useMusicTrack.getState();
        expect(next).not.toBeNull();
        expect(next).not.toBe(0);
        expect(startNextTrack("lobby", () => 0.5)).toBe(next);
    });

    /** A fresh module, as the next page loads it. */
    async function nextPage() {
        vi.resetModules();
        return import("../../src/sound/music");
    }

    it("carries the order onto the room the game moves the party to", async () => {
        stubTabStorage();
        const lobby = await nextPage();
        const played = [
            lobby.startNextTrack("lobby"),
            lobby.startNextTrack("lobby"),
        ];
        const peeked = lobby.useMusicTrack.getState().next;
        lobby.setPendingMove("lobby", "match");
        const match = await nextPage();
        const onMatchPage = match.startNextTrack("match");
        expect(played[0]).toBe(0);
        expect(onMatchPage).toBe(peeked);
        expect(played).not.toContain(onMatchPage);
    });

    it.each([
        {
            what: "a page the game did not move the party to",
            to: null,
            room: "lobby",
        },
        {
            what: "a reload of the room the party leaves",
            to: "match",
            room: "lobby",
        },
        { what: "a room other than the move's", to: "match", room: "court" },
    ] as const)("opens on the hero on $what", async ({ to, room }) => {
        stubTabStorage();
        const lobby = await nextPage();
        lobby.startNextTrack("lobby");
        lobby.startNextTrack("lobby");
        if (to !== null) lobby.setPendingMove("lobby", to);
        const reloaded = await nextPage();
        expect(reloaded.startNextTrack(room)).toBe(0);
    });

    it("carries the order onto one page, not onto that page reloaded", async () => {
        stubTabStorage();
        const lobby = await nextPage();
        lobby.startNextTrack("lobby");
        lobby.setPendingMove("lobby", "match");
        const match = await nextPage();
        match.startMusicSession("match");
        const reloaded = await nextPage();
        expect(reloaded.startNextTrack("match")).toBe(0);
    });

    it("clears a mark another room's page did not take, though it plays nothing", async () => {
        stubTabStorage();
        const match = await nextPage();
        match.startNextTrack("match");
        match.setPendingMove("match", "lobby");
        const otherMatch = await nextPage();
        otherMatch.startMusicSession("match");
        const lobby = await nextPage();
        expect(lobby.startNextTrack("lobby")).toBe(0);
    });

    it.each([
        { what: "a move marked just now", seconds: 0, isCarried: true },
        {
            what: "a move to a match after the claim's 60 s wait",
            seconds: 90,
            isCarried: true,
        },
        {
            what: "a tab duplicated past the limit",
            seconds: 121,
            isCarried: false,
        },
        {
            what: "a return from the store a day later",
            seconds: 86_400,
            isCarried: false,
        },
        {
            what: "a mark stamped after the page's clock",
            seconds: -5,
            isCarried: false,
        },
    ])("carries $what: $isCarried", async ({ seconds, isCarried }) => {
        stubTabStorage();
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(1_000_000_000);
        const lobby = await nextPage();
        lobby.startNextTrack("lobby");
        lobby.startNextTrack("lobby");
        const peeked = lobby.useMusicTrack.getState().next;
        lobby.setPendingMove("lobby", "match");
        vi.setSystemTime(1_000_000_000 + seconds * 1000);
        const match = await nextPage();
        expect(match.startNextTrack("match")).toBe(isCarried ? peeked : 0);
    });

    it.each([
        { arrival: 120_000, isCarried: true },
        { arrival: 120_001, isCarried: false },
    ])(
        "counts a track drawn on the way from the move's mark: at $arrival ms, carried $isCarried",
        async ({ arrival, isCarried }) => {
            stubTabStorage();
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(1_000_000_000);
            const match = await nextPage();
            match.startNextTrack("match");
            match.setPendingMove("match", "lobby");
            vi.setSystemTime(1_000_000_000 + 90_000);
            match.startNextTrack("match");
            const peeked = match.useMusicTrack.getState().next;
            vi.setSystemTime(1_000_000_000 + arrival);
            const lobby = await nextPage();
            expect(lobby.startNextTrack("lobby")).toBe(isCarried ? peeked : 0);
        },
    );

    it("opens on the hero for a mark with no stamp", async () => {
        stubTabStorage();
        const lobby = await nextPage();
        lobby.startNextTrack("lobby");
        lobby.startNextTrack("lobby");
        lobby.setPendingMove("lobby", "match");
        const kept = JSON.parse(
            sessionStorage.getItem("boosted-volleyball:music") ?? "{}",
        ) as Record<string, unknown>;
        delete kept.markedAt;
        sessionStorage.setItem(
            "boosted-volleyball:music",
            JSON.stringify(kept),
        );
        const match = await nextPage();
        expect(match.startNextTrack("match")).toBe(0);
    });

    it("keeps the move marked through a track drawn on the way", async () => {
        stubTabStorage();
        const match = await nextPage();
        match.startNextTrack("match");
        match.setPendingMove("match", "lobby");
        match.startNextTrack("match");
        const peeked = match.useMusicTrack.getState().next;
        const lobby = await nextPage();
        expect(lobby.startNextTrack("lobby")).toBe(peeked);
    });

    it("carries nothing once the move is withdrawn", async () => {
        stubTabStorage();
        const lobby = await nextPage();
        lobby.startNextTrack("lobby");
        lobby.setPendingMove("lobby", "match");
        lobby.setPendingMove("lobby", null);
        const match = await nextPage();
        expect(match.startNextTrack("match")).toBe(0);
    });

    it("starts on the hero where the tab keeps nothing or refuses", async () => {
        vi.stubGlobal("sessionStorage", {
            getItem: () => {
                throw new Error("refused");
            },
            setItem: () => {
                throw new Error("refused");
            },
            removeItem: () => {
                throw new Error("refused");
            },
        });
        const page = await nextPage();
        page.setPendingMove("lobby", "match");
        expect(page.startNextTrack("lobby")).toBe(0);
    });

    /** The track a page plays first with `kept` in the tab's storage. */
    async function firstTrackKeeping(kept: unknown) {
        stubTabStorage();
        sessionStorage.setItem(
            "boosted-volleyball:music",
            JSON.stringify({
                playlist: kept,
                movingTo: "lobby",
                markedAt: Date.now(),
            }),
        );
        const page = await nextPage();
        return page.startNextTrack("lobby");
    }

    it.each([
        { what: "a track twice", bag: [1, 2, 2], last: 3, isHeroInBag: true },
        {
            what: "the playing track next",
            bag: [1, 2],
            last: 2,
            isHeroInBag: true,
        },
        {
            what: "the playing track in a pass begun",
            bag: [2, 3],
            last: 2,
            isHeroInBag: true,
        },
        {
            what: "a track out of range",
            bag: [1, 9],
            last: 2,
            isHeroInBag: true,
        },
        { what: "a part track", bag: [1, 1.5], last: 2, isHeroInBag: true },
        {
            what: "the hero before its pass",
            bag: [0, 1],
            last: 2,
            isHeroInBag: false,
        },
        {
            what: "a played order with the hero left out",
            bag: [1],
            last: 2,
            isHeroInBag: false,
        },
        {
            what: "a played order with no next track",
            bag: [],
            last: 2,
            isHeroInBag: true,
        },
        {
            what: "a bag before the first track",
            bag: [1, 2],
            last: null,
            isHeroInBag: false,
        },
        {
            what: "a bag left by more tracks",
            bag: [1, 2],
            last: 2,
            isHeroInBag: true,
            trackCount: 7,
        },
    ])("starts on the hero where the tab keeps $what", async (kept) => {
        expect(
            await firstTrackKeeping({
                trackCount: musicTracks.length,
                ...kept,
            }),
        ).toBe(0);
    });

    it("plays on from a kept bag a new pass filled", async () => {
        const kept = {
            trackCount: musicTracks.length,
            bag: [2, 0, 4, 1, 5, 3],
            last: 2,
            isHeroInBag: true,
        };
        expect(await firstTrackKeeping(kept)).toBe(3);
    });

    it("plays on from a kept bag part way through its pass", async () => {
        const kept = {
            trackCount: musicTracks.length,
            bag: [4, 1],
            last: 3,
            isHeroInBag: true,
        };
        expect(await firstTrackKeeping(kept)).toBe(1);
    });
});

describe("startMusic", () => {
    /** A fresh module, as the next page loads it. */
    async function nextPage() {
        vi.resetModules();
        return import("../../src/sound/music");
    }

    it("starts a match's end on its track's strong point, and any other start from the top", () => {
        expect(startMusic("match", true, () => 0.5)).toEqual({
            track: 0,
            startSeconds: 15.95,
        });
        resetMusicSession();
        expect(startMusic("lobby", false, () => 0.5)).toEqual({
            track: 0,
            startSeconds: 0,
        });
    });

    it("gives each track a strong point inside its opening, at 0 for one that opens at full", () => {
        expect(
            Object.fromEntries(
                musicTracks.map(({ name, strongSeconds }) => [
                    name,
                    strongSeconds,
                ]),
            ),
        ).toEqual({
            "retro-synths": 15.95,
            "day-dreams": 14.73,
            "fifty-over-the-speed-limit": 0,
            "synthwave-loop": 0,
            "cute-background-loop": 12.75,
            "joyfully-loop": 0,
        });
    });

    it("plays on in the lobby from where the match's page left the music, once", async () => {
        stubTabStorage();
        const match = await nextPage();
        const atEnd = match.startMusic("match", true);
        const peeked = match.useMusicTrack.getState().next;
        const playing = match.musicTracks[atEnd.track].name;
        match.setPendingMove("match", "lobby");
        match.keepMusicPlayback("match", { state: playing, timeSeconds: 40 });
        match.keepMusicPlayback("match", { state: playing, timeSeconds: 42 });
        const lobby = await nextPage();
        expect(lobby.startMusic("lobby", false)).toEqual({
            track: atEnd.track,
            startSeconds: 42,
        });
        expect(lobby.useMusicTrack.getState().next).toBe(peeked);
        //  The next start draws the next track, from its top.
        expect(lobby.startMusic("lobby", false)).toEqual({
            track: peeked,
            startSeconds: 0,
        });
    });

    it.each([
        {
            what: "a move withdrawn",
            withdraw: true,
            state: null,
            room: "lobby",
        },
        { what: "silenced music", withdraw: false, state: null, room: "lobby" },
        {
            what: "a track the order is not playing",
            withdraw: false,
            state: "joyfully-loop",
            room: "lobby",
        },
        {
            what: "a room other than the move's",
            withdraw: false,
            state: "retro-synths",
            room: "court",
        },
    ] as const)(
        "carries no playback for $what",
        async ({ withdraw, state, room }) => {
            stubTabStorage();
            const match = await nextPage();
            match.startMusic("match", true, () => 0.5);
            match.setPendingMove("match", "lobby");
            match.keepMusicPlayback(
                "match",
                state === null ? null : { state, timeSeconds: 42 },
            );
            if (withdraw) {
                match.keepMusicPlayback("match", {
                    state: "retro-synths",
                    timeSeconds: 42,
                });
                match.setPendingMove("match", null);
            }
            const next = await nextPage();
            expect(next.startMusic(room, false).startSeconds).toBe(0);
        },
    );

    it("keeps no playback on a page with no move marked", async () => {
        stubTabStorage();
        const lobby = await nextPage();
        lobby.startMusic("lobby", false);
        lobby.keepMusicPlayback("lobby", {
            state: "retro-synths",
            timeSeconds: 42,
        });
        lobby.setPendingMove("lobby", "match");
        const match = await nextPage();
        expect(match.startMusic("match", true).startSeconds).not.toBe(42);
    });
});

describe("readMusicStates", () => {
    it("loads only the playing track and the next", () => {
        const states = readMusicStates(0, 3);
        const loaded = Object.entries(states)
            .filter(([, state]) => state.preload)
            .map(([name]) => name);
        expect(loaded).toEqual([musicTracks[0]?.name, musicTracks[3]?.name]);
    });

    it("plays each track once from its file and falls away in 0.8 s", () => {
        const states = readMusicStates(null, null);
        for (const { name, url } of musicTracks) {
            expect(states[name]?.url).toBe(url);
            expect(states[name]?.loop).toBe(false);
            expect(states[name]?.fadeOutSeconds).toBe(0.8);
            expect(states[name]?.preload).toBe(false);
        }
    });

    it("starts only the playing track part way in", () => {
        const states = readMusicStates(1, 3, 14.73);
        expect(states["day-dreams"]?.startSeconds).toBe(14.73);
        expect(states["synthwave-loop"]?.startSeconds).toBe(0);
        expect(readMusicStates(0, 3)["retro-synths"]?.startSeconds).toBe(0);
    });

    it("opens on the hero, Retro Synths", () => {
        expect(musicTracks[0]?.name).toBe("retro-synths");
        expect(musicTracks).toHaveLength(6);
    });
});
