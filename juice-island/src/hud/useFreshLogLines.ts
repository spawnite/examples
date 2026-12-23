import { readUnixSeconds, useWorld, useWorldRead } from "@spawnite/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { readIslandLog, type IslandLogEntry } from "../records/islandRecord";

//  The island log's lines as they land, each shown three seconds as
//  Minecraft's toasts last, so what the log keeps and what a toast or a
//  banner says never disagree. The log as the player found it shows
//  nothing.

/** How long each line shows. */
export const toastSeconds = 3;
/** How old a line may be and still show, so the saved log does not. */
const freshSeconds = 10;

export interface FreshLogLinesOptions {
    /** Whether a line shows here. */
    accept: (entry: IslandLogEntry) => boolean;
    /** The most lines at once; one more pushes out the oldest. */
    most: number;
    /** Whether a line past the most waits its turn instead. */
    wait?: boolean;
}

/** A line on show, and when it goes, on the page's clock. */
interface ShownLine {
    line: IslandLogEntry;
    endsAt: number;
}

/** The lines on show and those that wait their turn, each oldest first. */
interface LogLines {
    showing: readonly ShownLine[];
    waiting: readonly IslandLogEntry[];
}

export function useFreshLogLines({
    accept,
    most,
    wait = false,
}: FreshLogLinesOptions) {
    const world = useWorld();
    const entries = useWorldRead((world) =>
        readIslandLog(world).map((entry) => ({ ...entry })),
    );
    //  The newest id seen, so the log as the player found it shows nothing.
    const shownRef = useRef<number | null>(null);
    const acceptRef = useRef(accept);
    acceptRef.current = accept;
    const [{ showing }, setLines] = useState<LogLines>({
        showing: [],
        waiting: [],
    });
    useEffect(() => {
        const newest = entries.at(-1)?.id ?? -1;
        const shown = shownRef.current;
        shownRef.current = newest;
        if (shown === null) return;
        //  Read as the line lands, once the room has set the clock: the
        //  saved log landing after the page's first frame is older than
        //  this.
        const freshFrom = readUnixSeconds(world) - freshSeconds;
        const fresh = entries.filter(
            (entry) =>
                entry.id > shown &&
                entry.atSeconds >= freshFrom &&
                acceptRef.current(entry),
        );
        if (fresh.length === 0) return;
        const endsAt = performance.now() + toastSeconds * 1000;
        const add = (line: IslandLogEntry) => ({ line, endsAt });
        setLines(({ showing, waiting }) => {
            if (!wait)
                return {
                    showing: [...showing, ...fresh.map(add)].slice(-most),
                    waiting,
                };
            const next = [...waiting, ...fresh];
            const free = Math.max(0, most - showing.length);
            return {
                showing: [...showing, ...next.slice(0, free).map(add)],
                waiting: next.slice(free),
            };
        });
    }, [entries, most, wait, world]);
    //  One timer for the oldest, from the lines alone, so an effect that runs
    //  again, as after an edit, still ends each line on time.
    useEffect(() => {
        const [oldest] = showing;
        if (!oldest) return;
        const timer = setTimeout(() => {
            const now = performance.now();
            const endsAt = now + toastSeconds * 1000;
            setLines(({ showing, waiting }) => {
                const kept = showing.filter((each) => each.endsAt > now);
                const free = Math.max(0, most - kept.length);
                return {
                    showing: [
                        ...kept,
                        ...waiting
                            .slice(0, free)
                            .map((line) => ({ line, endsAt })),
                    ],
                    waiting: waiting.slice(free),
                };
            });
        }, oldest.endsAt - performance.now());
        return () => clearTimeout(timer);
    }, [showing, most]);
    return useMemo(() => showing.map(({ line }) => line), [showing]);
}
