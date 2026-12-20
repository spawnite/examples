import { create } from "zustand";

//  The keys that open the game's menu and windows, shown once a session
//  at the foot of the screen: a strip that stands for a few seconds of
//  the first play and then goes, as Minecraft's first toasts name the
//  inventory's key and Guild Wars 2 teaches the Hero panel's. The Escape
//  menu keeps each key on its row after.

/** Milliseconds of active play the strip stands for. */
export const stripMilliseconds = 10_000;

/** How long the strip still stands and, while play runs, since when. */
export interface StripClock {
    /** Milliseconds of active play left. */
    leftMs: number;
    /** When the current run of active play began, or null while held. */
    runsFromMs: number | null;
}

export const freshStripClock: StripClock = {
    leftMs: stripMilliseconds,
    runsFromMs: null,
};

/** The clock at `atMs`, running while `isActive` and held otherwise: a
 *  hold keeps what is left, so loading, a window, the menu or a knockout
 *  never spends the strip's seconds. */
export function tickStripClock(
    clock: StripClock,
    isActive: boolean,
    atMs: number,
): StripClock {
    const leftMs = readStripLeftMs(clock, atMs);
    const runsFromMs = isActive && leftMs > 0 ? atMs : null;
    if (leftMs === clock.leftMs && runsFromMs === clock.runsFromMs)
        return clock;
    return { leftMs, runsFromMs };
}

/** The milliseconds left at `atMs`. */
export function readStripLeftMs(clock: StripClock, atMs: number) {
    if (clock.runsFromMs === null) return clock.leftMs;
    return Math.max(0, clock.leftMs - (atMs - clock.runsFromMs));
}

export interface KeyHintsState {
    /** Whether the strip has run its course on this page. */
    isStripDone: boolean;
    finishStrip: () => void;
}

export const useKeyHints = create<KeyHintsState>()((set, get) => ({
    isStripDone: false,
    finishStrip: () => {
        if (!get().isStripDone) set({ isStripDone: true });
    },
}));
