import { readUnixSeconds, useWorld, useWorldRead } from "@spawnite/engine";
import { useEffect, useRef, useState } from "react";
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
    const [lines, setLines] = useState<IslandLogEntry[]>([]);
    //  What shows and what waits, read as each timer ends.
    const showingRef = useRef<IslandLogEntry[]>([]);
    const waitingRef = useRef<IslandLogEntry[]>([]);
    //  Each line's own timer, which a later line leaves running.
    const timersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
    useEffect(() => {
        const timers = timersRef.current;
        return () => {
            for (const timer of timers) clearTimeout(timer);
        };
    }, []);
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
        const show = (line: IslandLogEntry) => {
            showingRef.current = [...showingRef.current, line].slice(-most);
            setLines(showingRef.current);
            const timer = setTimeout(() => {
                timersRef.current.delete(timer);
                showingRef.current = showingRef.current.filter(
                    (each) => each !== line,
                );
                setLines(showingRef.current);
                const next = waitingRef.current.shift();
                if (next) show(next);
            }, toastSeconds * 1000);
            timersRef.current.add(timer);
        };
        for (const line of fresh) {
            if (wait && showingRef.current.length >= most)
                waitingRef.current.push(line);
            else show(line);
        }
    }, [entries, most, wait, world]);
    return lines;
}
