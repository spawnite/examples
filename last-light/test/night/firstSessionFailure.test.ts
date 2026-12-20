// @vitest-environment node
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    createFailureReport,
    formatFailureReadings,
    readDriverNotes,
    type SessionProgress,
} from "./firstSessionFailure";

//  The first session's failure read: what the extended check prints when a
//  step of its session fails, before the session stops.

const room = "room: lowest speed 0.5 at step 900";
const notes = [
    "0.0 s the tracker leads with first-night",
    "2.6 s planted at (0, 83)",
    "25.8 s the tracker leads with first-night",
    "120.4 s the tracker leads with level-3",
    "131.0 s cut wood",
];
const noteLines = [
    "the driver's last notes, from the page's console:",
    ...notes.map((note) => `  ${note}`),
];
const progressScript = "test/night/firstSessionProgress.page.ts";
const driverScript = "test/night/firstSession.page.ts";
const outside =
    "not read: the failure came outside the driver's step, such as at the session's start or at the test's own limit";

const progress = (
    gameSeconds: number,
    pageSeconds: number,
    overrides: Partial<SessionProgress> = {},
): SessionProgress => ({
    gameSeconds,
    pageSeconds,
    pageOrigin: 1000,
    done: ["first-night"],
    leading: "level-3",
    level: 2,
    ...overrides,
});

/** A fake `play` whose eval of the driver rejects as the cli's timeout
 *  does, whose progress reads answer `reads` in turn, as the cli prints a
 *  value with --json and without it, and which refuses any other command.
 *  A read that is a promise answers once it settles. */
function fakePlay(reads: unknown[]) {
    const timeout = new Error(
        "spawnite play eval exited with 1\nThe expression's promise did not settle in 4800 s; what it runs may still run on the page. --timeout waits longer.",
    );
    const play = vi.fn(async (args: readonly string[]) => {
        const file = args[0] === "eval" ? args[args.indexOf("--file") + 1] : "";
        if (file === driverScript) throw timeout;
        if (
            file !== progressScript ||
            args[args.indexOf("--timeout") + 1] !== "20"
        )
            throw new Error(`unexpected ${args.join(" ")}`);
        if (reads.length === 0) throw new Error("no read left");
        const read: unknown = await reads.shift();
        return JSON.stringify(args.includes("--json") ? { value: read } : read);
    });
    return { play, timeout };
}

/** Collects what the report prints. */
function capture() {
    const printed: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: string) => {
        printed.push(line);
    });
    return printed;
}

const report = (overrides = {}) =>
    createFailureReport({
        readRoom: () => room,
        readNotes: () => notes,
        pauseSeconds: 0,
        ...overrides,
    });

afterEach(() => {
    vi.restoreAllMocks();
});

describe("createFailureReport", () => {
    it("prints the live readings, then rethrows the driver's error unchanged", async () => {
        const printed = capture();
        const { play, timeout } = fakePlay([
            progress(200, 0),
            progress(1000, 102),
            progress(1002, 104),
        ]);
        const message = timeout.message;
        const stack = timeout.stack;
        const failure = report();
        await failure.markStart(play);
        const error = await failure
            .guard(play, () => play(["eval", "--file", driverScript]))
            .catch((caught: unknown) => caught);
        expect(error).toBe(timeout);
        expect(timeout.message).toBe(message);
        expect(timeout.stack).toBe(stack);
        expect(printed).toEqual([
            [
                "first session failed; where it stood before the stop:",
                room,
                "cards reached, from the driver's notes: first-night, level-3",
                "last act the driver noted: first-build; level 2; 802 game s from the held start",
                "tracker now: leads with level-3, done before it: first-night",
                "page speed: 7.71 game s per real s over 104 real s from the held start; the game clock advanced 2 s in the last 2 real s",
                ...noteLines,
            ].join("\n"),
        ]);
        //  The fallback prints nothing the guard already printed.
        failure.printFallback();
        expect(printed).toHaveLength(1);
    });

    it("prints nothing where the run passes and the session returns", async () => {
        const printed = capture();
        const { play } = fakePlay([]);
        const failure = report();
        await expect(
            failure.guard(play, () => Promise.resolve(3)),
        ).resolves.toBe(3);
        failure.markReturned();
        //  A failed assertion after it carries the driver's own log.
        failure.printFallback();
        expect(play).not.toHaveBeenCalled();
        expect(printed).toEqual([]);
    });

    it("prints the files where the stop fails after the driver returned", async () => {
        const printed = capture();
        const { play } = fakePlay([progress(0, 0)]);
        const failure = report();
        await failure.markStart(play);
        await failure.guard(play, () => Promise.resolve(3));
        failure.printFallback();
        expect(printed).toHaveLength(1);
        expect(printed[0]).toContain(
            "cards reached, from the driver's notes: first-night, level-3",
        );
        expect(printed[0]).toContain(`page speed: ${outside}`);
    });

    it("keeps the original error where every read fails too", async () => {
        const printed = capture();
        const { play } = fakePlay([]);
        const failure = new Error("spawnite play resume exited with 1");
        const broken = report({
            readRoom: () => {
                throw new Error("the room log vanished");
            },
            readNotes: () => {
                throw new Error("a dangling console log");
            },
        });
        await broken.markStart(play);
        await expect(
            broken.guard(play, () => Promise.reject(failure)),
        ).rejects.toBe(failure);
        expect(printed.join("\n")).toBe(
            [
                "first session failed; where it stood before the stop:",
                "room: not read: the room log vanished",
                "cards reached, from the driver's notes: unknown",
                "last act the driver noted: unknown; level unknown; game s from the held start unknown",
                "tracker now: not read: no read left",
                "page speed: not read: no read left",
                "the driver's notes: not read: a dangling console log",
            ].join("\n"),
        );
    });

    it("takes a reply that holds no progress as a failed read", async () => {
        const printed = capture();
        const { play, timeout } = fakePlay([
            null,
            { gameSeconds: "late", pageSeconds: 1 },
            progress(1, 2, {
                done: [{ toString: null }] as unknown as string[],
            }),
        ]);
        const failure = report();
        await failure.markStart(play);
        await expect(
            failure.guard(play, () => play(["eval", "--file", driverScript])),
        ).rejects.toBe(timeout);
        expect(printed[0]).toContain(
            "page speed: not read: the read answered no progress",
        );
    });

    it("takes a session with no console log as notes unknown", async () => {
        const printed = capture();
        const { play } = fakePlay([]);
        const failure = report({ readNotes: () => undefined });
        await failure.markStart(play);
        failure.printFallback();
        expect(printed[0]).toContain(
            "cards reached, from the driver's notes: unknown",
        );
        expect(printed[0]).toContain(
            "the driver's notes: not read: no console log written since the test's start",
        );
    });

    it("reads nothing more once the fallback printed", async () => {
        const printed = capture();
        const { play, timeout } = fakePlay([progress(0, 0)]);
        const failure = report();
        await failure.markStart(play);
        let fail = (_error: Error) => undefined as void;
        const driver = new Promise<never>((_resolve, reject) => {
            fail = reject;
        });
        const run = failure.guard(play, () => driver);
        failure.printFallback();
        fail(timeout);
        await expect(run).rejects.toBe(timeout);
        expect(play).toHaveBeenCalledTimes(1);
        expect(printed).toHaveLength(1);
    });

    it("prints the room alone where the session never started", () => {
        const printed = capture();
        const failure = report();
        failure.printFallback();
        failure.printFallback();
        expect(printed).toEqual([
            [
                "first session failed; where it stood before the stop:",
                room,
                "cards reached, from the driver's notes: unknown",
                "last act the driver noted: unknown; level unknown; game s from the held start unknown",
                `tracker now: ${outside}`,
                `page speed: ${outside}`,
                "the driver's notes: not read: this test's session never started",
            ].join("\n"),
        ]);
    });

    it("prints once where the test's limit passes during the live reads", async () => {
        const printed = capture();
        let answer: (value: unknown) => void = () => undefined;
        const late = new Promise((resolve) => {
            answer = resolve;
        });
        const { play, timeout } = fakePlay([
            progress(0, 0),
            late,
            progress(12, 12),
        ]);
        const failure = report();
        await failure.markStart(play);
        const run = failure.guard(play, () =>
            play(["eval", "--file", driverScript]),
        );
        await vi.waitFor(() => {
            expect(play).toHaveBeenCalledTimes(3);
        });
        failure.printFallback();
        answer(progress(10, 10));
        await expect(run).rejects.toBe(timeout);
        expect(printed).toHaveLength(1);
        expect(printed[0]).toContain(`page speed: ${outside}`);
    });
});

describe("formatFailureReadings", () => {
    const format = (
        first: SessionProgress,
        second: SessionProgress,
        start = { gameSeconds: 0, pageSeconds: 0, pageOrigin: 1000 },
    ) =>
        formatFailureReadings({
            room,
            notes: [],
            start,
            first: { progress: first },
            second: { progress: second },
        });

    it("says the game clock stood still where the two reads match", () => {
        expect(format(progress(300, 4800), progress(300, 4805)).at(-2)).toBe(
            "page speed: 0.06 game s per real s over 4805 real s from the held start; the game clock stood still over the last 5 real s",
        );
    });

    it("says where a clock went back", () => {
        expect(format(progress(300, 40), progress(290, 45)).at(-2)).toBe(
            "page speed: unknown, the game clock went back between the reads; the game clock went back 10 s in the last 5 real s",
        );
        expect(
            format(
                progress(300, 40),
                progress(310, 2, { pageOrigin: 2000 }),
            ).at(-2),
        ).toBe(
            "page speed: unknown, the page reloaded since the held start; the game clock advanced 10 s between the reads",
        );
        const back = format(progress(110, 5), progress(5, 10), {
            gameSeconds: 105,
            pageSeconds: 0,
            pageOrigin: 1000,
        });
        expect(back[3]).toBe(
            "last act the driver noted: none; level 2; game s from the held start unknown",
        );
        expect(back.at(-2)).toBe(
            "page speed: unknown, the game clock went back between the reads; the game clock went back 105 s in the last 5 real s",
        );
    });

    it("gives no rate where the clock went back and on again", () => {
        const lines = format(progress(99, 5), progress(104, 10), {
            gameSeconds: 100,
            pageSeconds: 0,
            pageOrigin: 1000,
        });
        expect(lines[3]).toBe(
            "last act the driver noted: none; level 2; game s from the held start unknown",
        );
        expect(lines.at(-2)).toBe(
            "page speed: unknown, the game clock went back past the held start; the game clock advanced 5 s in the last 5 real s",
        );
    });

    it("gives no rate over a page interval of nothing", () => {
        expect(
            format(progress(300, 0), progress(300, 0), {
                gameSeconds: 0,
                pageSeconds: 0,
                pageOrigin: 1000,
            }).at(-2),
        ).toBe(
            "page speed: unknown, no real time passed since the held start; the game clock stood still over the last 0 real s",
        );
    });

    it("names the act past level 3 and a tracker that leads with no card", () => {
        const lines = formatFailureReadings({
            room,
            notes: [
                "0.0 s the tracker leads with level-3",
                "900.0 s the tracker leads with rifle",
            ],
            start: undefined,
            first: { error: "spawnite play eval exited with 1" },
            second: {
                progress: progress(12, 2, {
                    done: ["first-night", "level-3"],
                    leading: null,
                    level: undefined,
                }),
            },
        });
        expect(lines.slice(2, 6)).toEqual([
            "cards reached, from the driver's notes: level-3, rifle",
            "last act the driver noted: past level 3; level unknown; game s from the held start unknown",
            "tracker now: leads with no card, done before it: first-night, level-3",
            "page speed: unknown, the clock was not read at the held start; the first read failed: spawnite play eval exited with 1",
        ]);
    });
});

describe("readDriverNotes", () => {
    it("reads the driver's notes from the newest console log since the start", () => {
        const folder = mkdtempSync(join(tmpdir(), "first-session-notes-"));
        try {
            const line = (ms: number, text: string) =>
                `[  ${ms}ms] [INFO] first session: ${text} @ http://localhost:45519/@fs/devtoolsConsole.ts:50`;
            writeFileSync(
                join(folder, "console-old.log"),
                `${line(1, "0.0 s an earlier session")}\n`,
            );
            utimesSync(join(folder, "console-old.log"), 1, 1);
            writeFileSync(
                join(folder, "console-new.log"),
                [
                    line(10, "0.0 s the tracker leads with first-night"),
                    "[  11ms] [WARNING] This page steps the room's ticks slowly @ http://localhost/x:1",
                    line(12, "2.6 s planted at (0, 83)"),
                    "",
                ].join("\n"),
            );
            writeFileSync(
                join(folder, "room.log"),
                "first session: not a console\n",
            );
            expect(readDriverNotes(folder, 1000)).toEqual([
                "0.0 s the tracker leads with first-night",
                "2.6 s planted at (0, 83)",
            ]);
            //  A log from before the start is an earlier session's.
            expect(
                readDriverNotes(folder, Date.now() + 60_000),
            ).toBeUndefined();
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    });
});
