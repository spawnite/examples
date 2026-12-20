//  The first session's failure read: where a failed run of
//  firstSession.extended.test.ts stood, printed before the original error.
//  The driver's eval can give up while the driver still runs on the page,
//  so two short reads of firstSessionProgress.page.ts a few seconds apart
//  say whether the game clock still moved. The cards and the act come from
//  the driver's own notes, which the page's console log the session keeps
//  holds, since the tracker's live order can differ from the driver's.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Where the session stands on its page, as firstSessionProgress.page.ts
 *  reads it. */
export interface SessionProgress {
    /** The game clock, which runs with the room's speed. */
    gameSeconds: number;
    /** The page's own monotonic clock, read with the game clock. */
    pageSeconds: number;
    /** When the page's clock started, which a reload moves. */
    pageOrigin: number;
    /** The tracker's cards before the one it leads with, in its order. */
    done: string[];
    /** The card the tracker leads with, or null where it leads with none. */
    leading: string | null;
    /** The player's group's level, or undefined before the page has one. */
    level: number | undefined;
}

/** The two clocks at the held start, in seconds, and the page's origin. */
export type ClockMark = Pick<
    SessionProgress,
    "gameSeconds" | "pageSeconds" | "pageOrigin"
>;

/** One progress read, or the first line of why it failed. */
export type ProgressRead = { progress: SessionProgress } | { error: string };

/** A read the failure never asked for, since it came outside the driver's
 *  step. */
type Outside = { outside: true };

type Play = (args: readonly string[]) => Promise<string>;

export interface FailureReportOptions {
    /** The room health line, as formatRoomHealth prints it. */
    readRoom: () => string;
    /** The driver's notes, as readDriverNotes reads them. */
    readNotes: () => string[] | undefined;
    /** Real seconds between the two reads. */
    pauseSeconds?: number;
}

export interface FailureReport {
    /** Reads the clocks while the session is held, before the driver. A
     *  failed read leaves the page's speed unknown and fails nothing. */
    markStart: (play: Play) => Promise<void>;
    /** Runs `run` on a session still up, and where it fails, prints where
     *  the session stood before rethrowing the original error unchanged. */
    guard: <Result>(play: Play, run: () => Promise<Result>) => Promise<Result>;
    /** Marks the session returned and stopped, so a failed assertion after
     *  it, whose message carries the driver's log, prints nothing more. */
    markReturned: () => void;
    /** Prints what the session's files hold where the failure came outside
     *  `guard`, such as at the start, at the stop or at the test's own
     *  limit, unless the report printed or the session returned. */
    printFallback: () => void;
}

const heading = "first session failed; where it stood before the stop:";
const progressScript = "test/night/firstSessionProgress.page.ts";
/** Real seconds one progress read may take: two of them and the pause fit
 *  the 300 s the test's limit keeps past the driver's. */
const readTimeoutSeconds = 20;
const outsideLine =
    "not read: the failure came outside the driver's step, such as at the session's start or at the test's own limit";
/** Notes the print keeps, the last of the run. */
const keptNotes = 8;

/** The driver's acts by the card each opens with. */
const actByCard: Record<string, string> = {
    "first-night": "plant",
    //  The card to level 3 runs from the build through the night.
    "level-3": "first-build",
    rifle: "past level 3",
};

/** A driver's note in the session's console log, as Playwright writes
 *  it: `[  149796ms] [INFO] first session: <note> @ <source>`. */
const notePattern = /^\[\s*\d+ms\] \[INFO\] first session: (.*?)(?: @ \S+)?$/;
/** The note the driver writes as the tracker leads with a card. */
const cardPattern = /^[\d.]+ s the tracker leads with (\S+)$/;

const firstLine = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).split("\n")[0];
/** Seconds to one decimal, with no trailing zero. */
const tenths = (seconds: number) => String(Number(seconds.toFixed(1)));

/** Every driver's note in the newest of the page's console logs in the
 *  session's `folder` written since `since`, in milliseconds of the wall
 *  clock: undefined where no log is that new. */
export function readDriverNotes(
    folder: string,
    since: number,
): string[] | undefined {
    const newest = readdirSync(folder)
        .filter((name) => name.startsWith("console-") && name.endsWith(".log"))
        .map((name) => ({
            path: join(folder, name),
            time: statSync(join(folder, name)).mtimeMs,
        }))
        .filter(({ time }) => time >= since)
        .sort((a, b) => b.time - a.time)[0];
    if (!newest) return undefined;
    return readFileSync(newest.path, "utf8")
        .split("\n")
        .flatMap((line) => {
            const note = notePattern.exec(line)?.[1];
            return note === undefined ? [] : [note];
        });
}

const isProgress = (value: unknown): value is SessionProgress => {
    const read = value as Partial<SessionProgress> | null;
    return (
        typeof read === "object" &&
        read !== null &&
        Number.isFinite(read.gameSeconds) &&
        Number.isFinite(read.pageSeconds) &&
        Number.isFinite(read.pageOrigin) &&
        Array.isArray(read.done) &&
        read.done.every((card) => typeof card === "string") &&
        (read.leading === null || typeof read.leading === "string") &&
        (read.level === undefined || Number.isFinite(read.level))
    );
};

/** One progress read, which never throws. */
async function readProgress(play: Play): Promise<ProgressRead> {
    try {
        const printed = await play([
            "eval",
            "--file",
            progressScript,
            "--timeout",
            String(readTimeoutSeconds),
            "--json",
        ]);
        const { value } = (JSON.parse(printed) ?? {}) as { value?: unknown };
        return isProgress(value)
            ? { progress: value }
            : { error: "the read answered no progress" };
    } catch (error) {
        return { error: firstLine(error) };
    }
}

/** Runs `read`, or answers the first line of why it failed. */
function attempt<Value>(read: () => Value): Value | { error: string } {
    try {
        return read();
    } catch (error) {
        return { error: firstLine(error) };
    }
}

const isError = (value: unknown): value is { error: string } =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "error" in value;

/** Why the held start cannot measure the reads: no start, a reload, a game
 *  clock that went back, or no real time between them. Undefined where it
 *  can. */
function findIntervalFault(
    start: ClockMark | undefined,
    first: ProgressRead | Outside,
    second: ProgressRead | Outside,
): string | undefined {
    const reads = [first, second].flatMap((read) =>
        "progress" in read ? [read.progress] : [],
    );
    const now = reads.at(-1);
    if (!start || !now) return "the clock was not read at the held start";
    if (reads.some((read) => read.pageOrigin !== start.pageOrigin))
        return "the page reloaded since the held start";
    //  Each read against the one before it, the held start first.
    if (reads[0].gameSeconds < start.gameSeconds)
        return "the game clock went back past the held start";
    if (reads.length === 2 && reads[1].gameSeconds < reads[0].gameSeconds)
        return "the game clock went back between the reads";
    if (now.pageSeconds <= start.pageSeconds)
        return "no real time passed since the held start";
    return undefined;
}

/** The page's speed against the wall clock from the held start, and
 *  whether the game clock moved between the two reads. */
function formatSpeed(
    start: ClockMark | undefined,
    first: ProgressRead | Outside,
    second: ProgressRead | Outside,
): string {
    const last =
        "progress" in second ? second : "progress" in first ? first : undefined;
    if (!last)
        return `page speed: ${"outside" in second ? outsideLine : `not read: ${"error" in second ? second.error : ""}`}`;
    const now = last.progress;
    const fault = findIntervalFault(start, first, second);
    let rate = `unknown, ${fault}`;
    if (!fault && start) {
        const span = now.pageSeconds - start.pageSeconds;
        const ratio = ((now.gameSeconds - start.gameSeconds) / span)
            .toFixed(2)
            .replace(/\.00$/, "");
        rate = `${ratio} game s per real s over ${Math.round(span)} real s from the held start`;
    }
    let moved = "";
    if ("error" in second) moved = `the second read failed: ${second.error}`;
    else if ("error" in first) moved = `the first read failed: ${first.error}`;
    else if ("progress" in first && "progress" in second) {
        const game = second.progress.gameSeconds - first.progress.gameSeconds;
        const isSamePage =
            first.progress.pageOrigin === second.progress.pageOrigin;
        const wall = tenths(
            second.progress.pageSeconds - first.progress.pageSeconds,
        );
        if (game === 0)
            moved = isSamePage
                ? `the game clock stood still over the last ${wall} real s`
                : "the game clock stood still between the reads";
        else
            moved = `the game clock ${game > 0 ? "advanced" : "went back"} ${tenths(Math.abs(game))} s ${isSamePage ? `in the last ${wall} real s` : "between the reads"}`;
    }
    return `page speed: ${rate}; ${moved}`;
}

/** The failure read's lines: the room's health, the cards and the act
 *  from the driver's notes, the tracker as it stands, the page's speed
 *  against the wall clock, and the driver's last notes. */
export function formatFailureReadings({
    room,
    notes,
    start,
    first,
    second,
}: {
    room: string | { error: string };
    notes: string[] | undefined | { error: string };
    start: ClockMark | undefined;
    first: ProgressRead | Outside;
    second: ProgressRead | Outside;
}): string[] {
    const cards =
        notes === undefined || isError(notes)
            ? undefined
            : notes
                  .flatMap((note) => {
                      const card = cardPattern.exec(note)?.[1];
                      return card === undefined ? [] : [card];
                  })
                  //  A card read again in a row is one card, as the driver's
                  //  own list keeps it.
                  .filter((card, index, all) => card !== all[index - 1]);
    const lastCard = cards?.at(-1);
    let act = "none";
    if (!cards) act = "unknown";
    else if (lastCard !== undefined)
        act = actByCard[lastCard] ?? `none, the driver met ${lastCard}`;
    const last =
        "progress" in second ? second : "progress" in first ? first : undefined;
    const since =
        last && start && !findIntervalFault(start, first, second)
            ? `${Math.round(last.progress.gameSeconds - start.gameSeconds)} game s from the held start`
            : "game s from the held start unknown";
    let tracker = `tracker now: ${"outside" in second ? outsideLine : `not read: ${"error" in second ? second.error : ""}`}`;
    if (last) {
        const { done, leading } = last.progress;
        tracker = `tracker now: leads with ${leading ?? "no card"}, done before it: ${done.length > 0 ? done.join(", ") : "none"}`;
    }
    let noteLines: string[];
    if (notes === undefined)
        noteLines = [
            "the driver's notes: not read: no console log written since the test's start",
        ];
    else if (isError(notes))
        noteLines = [`the driver's notes: not read: ${notes.error}`];
    else if (notes.length === 0)
        noteLines = ["the driver's notes: none in the page's console log"];
    else
        noteLines = [
            "the driver's last notes, from the page's console:",
            ...notes.slice(-keptNotes).map((note) => `  ${note}`),
        ];
    let cardLine = "none";
    if (!cards) cardLine = "unknown";
    else if (cards.length > 0) cardLine = cards.join(", ");
    return [
        heading,
        isError(room) ? `room: not read: ${room.error}` : room,
        `cards reached, from the driver's notes: ${cardLine}`,
        `last act the driver noted: ${act}; level ${last?.progress.level ?? "unknown"}; ${since}`,
        tracker,
        formatSpeed(start, first, second),
        ...noteLines,
    ];
}

/** One test's failure report, which prints at most once. */
export function createFailureReport({
    readRoom,
    readNotes,
    pauseSeconds = 5,
}: FailureReportOptions): FailureReport {
    let start: ClockMark | undefined;
    //  The driver's notes are this test's only once its session started:
    //  a refused start leaves another session's log beside this one.
    let isStarted = false;
    let isPrinted = false;
    let isReturned = false;
    const print = (
        first: ProgressRead | Outside,
        second: ProgressRead | Outside,
    ) => {
        if (isPrinted) return;
        isPrinted = true;
        //  A print that fails says so and leaves the original error whole.
        const lines = attempt(() =>
            formatFailureReadings({
                room: attempt(readRoom),
                notes: isStarted
                    ? attempt(readNotes)
                    : { error: "this test's session never started" },
                start,
                first,
                second,
            }),
        );
        console.error(
            isError(lines)
                ? `${heading}\nthe readings failed: ${lines.error}`
                : lines.join("\n"),
        );
    };
    return {
        markStart: async (play) => {
            isStarted = true;
            const read = await readProgress(play);
            if ("progress" in read) {
                const { gameSeconds, pageSeconds, pageOrigin } = read.progress;
                start = { gameSeconds, pageSeconds, pageOrigin };
            }
        },
        guard: async (play, run) => {
            try {
                return await run();
            } catch (error) {
                //  The fallback may print first, at the test's own limit:
                //  no read starts after it.
                if (isPrinted) throw error;
                const first = await readProgress(play);
                if (isPrinted) throw error;
                await new Promise((resolve) =>
                    setTimeout(resolve, pauseSeconds * 1000),
                );
                if (isPrinted) throw error;
                const second = await readProgress(play);
                print(first, second);
                throw error;
            }
        },
        markReturned: () => {
            isReturned = true;
        },
        printFallback: () => {
            if (!isReturned) print({ outside: true }, { outside: true });
        },
    };
}
