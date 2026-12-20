import { describe, expect, it } from "vitest";
import {
    emptyPackRun,
    hearPackRep,
    isBallWaiting,
    isPackDone,
    readJudgedShot,
    readPracticeShown,
    RepResult,
    startPackRun,
    watchPackRun,
    type HeardRep,
    type PackRun,
} from "../../../src/hud/practice/packRun";
import { RepOutcome } from "../../../src/practice/activity";
import { DrillKind } from "../../../src/practice/drills";
import { readPackShots } from "../../../src/practice/drillShots";

//  A pack's run as the page keeps it from the room's rep results, and
//  what practice's screen shows for it.

const rep = (
    repEpoch: number,
    outcome: RepOutcome,
    change: Partial<HeardRep> = {},
): HeardRep => ({
    drillId: DrillKind.Dig,
    repEpoch,
    outcome,
    ...change,
});

/** The run after hearing each `[epoch, outcome, shot]` in order, of a
 *  four-shot Dig pack in activity 3. */
function hear(heard: readonly [number, RepOutcome, number][]): PackRun {
    return heard.reduce(
        (run, [epoch, outcome, shot]) =>
            hearPackRep(run, rep(epoch, outcome), {
                activityId: 3,
                shot,
                length: 4,
            }),
        startPackRun(DrillKind.Dig, 3, 4),
    );
}

const { Clear, Miss } = RepOutcome;

describe("a pack's run", () => {
    it("marks a made shot made and a missed one missed, and keeps the rep's result", () => {
        const run = hear([
            [1, Clear, 0],
            [2, Miss, 1],
        ]);
        expect(run.made).toEqual([true, false, false, false]);
        expect(run.missed).toEqual([false, true, false, false]);
        expect(run.lastResult).toBe(RepResult.Missed);
        expect(run.lastEpoch).toBe(2);
    });

    it("keeps a shot made first try when the player steps back and misses it", () => {
        const run = hear([
            [1, Clear, 0],
            [2, Miss, 0],
        ]);
        expect(run.made).toEqual([true, false, false, false]);
        expect(run.missed).toEqual([false, false, false, false]);
        expect(run.lastResult).toBe(RepResult.Missed);
    });

    it("counts the first result of an epoch alone", () => {
        const run = hear([
            [1, Clear, 0],
            [1, Miss, 0],
        ]);
        expect(run.missed).toEqual([false, false, false, false]);
        expect(run.lastResult).toBe(RepResult.Made);
    });

    it("counts nothing that is no result: a milestone, a lesson's rep or free play's", () => {
        const at = { activityId: 3, shot: 0, length: 4 };
        const start = startPackRun(DrillKind.Dig, 3, 4);
        for (const other of [
            rep(1, RepOutcome.Milestone),
            rep(1, RepOutcome.None),
            rep(1, Clear, { drillId: null }),
            rep(1, Clear, { drillId: DrillKind.FreePlay }),
        ])
            expect(hearPackRep(start, other, at)).toBe(start);
    });

    it("starts a new run for another drill or activity", () => {
        const other = hearPackRep(
            hear([[1, Clear, 0]]),
            rep(2, Clear, { drillId: DrillKind.Smash }),
            { activityId: 3, shot: 1, length: 4 },
        );
        expect(other.drill).toBe(DrillKind.Smash);
        expect(other.made).toEqual([false, true, false, false]);
    });

    it("keeps a finished run whatever a later ball does, until a pick starts it again", () => {
        const done = hear([
            [1, Clear, 0],
            [2, Clear, 1],
            [3, Clear, 2],
            [4, Clear, 3],
        ]);
        //  The first shot placed after the pack's end, launched and missed.
        for (const outcome of [Miss, Clear])
            expect(
                hearPackRep(done, rep(5, outcome), {
                    activityId: 3,
                    shot: 0,
                    length: 4,
                }),
            ).toBe(done);
        expect(isPackDone(done)).toBe(true);
    });

    it("keeps its run while the page watches the same pack, and starts empty on another", () => {
        const run = hear([[1, Clear, 0]]);
        expect(watchPackRun(run, DrillKind.Dig, 3, 4)).toBe(run);
        expect(watchPackRun(run, DrillKind.Dig, 4, 4).made).toEqual([
            false,
            false,
            false,
            false,
        ]);
        expect(watchPackRun(run, DrillKind.Smash, 3, 4).drill).toBe(
            DrillKind.Smash,
        );
        expect(
            watchPackRun(emptyPackRun, DrillKind.Dig, 3, 6).made,
        ).toHaveLength(6);
    });
});

describe("what practice's screen shows", () => {
    it("shows free play's clean court with no plate", () => {
        expect(
            readPracticeShown({
                drill: DrillKind.FreePlay,
                repEpoch: 0,
                shot: 0,
                run: emptyPackRun,
            }),
        ).toEqual({ kind: "free" });
    });

    it("shows the rep's result during its beat, until the next placement raises the epoch", () => {
        const run = hear([[1, Miss, 0]]);
        const at = (repEpoch: number) =>
            readPracticeShown({ drill: DrillKind.Dig, repEpoch, shot: 0, run });
        expect(at(1)).toMatchObject({ kind: "pack", result: RepResult.Missed });
        expect(at(2)).toMatchObject({ kind: "pack", result: null, end: null });
    });

    it.each([
        {
            name: "a first miss, held for another try",
            heard: [[1, Miss, 0]] as [number, RepOutcome, number][],
            shot: 0,
            isRetry: true,
        },
        {
            name: "a miss on a shot made before, stepped back to",
            heard: [
                [1, Clear, 0],
                [2, Miss, 0],
            ] as [number, RepOutcome, number][],
            shot: 0,
            isRetry: true,
        },
        {
            name: "a make that moves on to the next shot",
            heard: [
                [1, Miss, 0],
                [2, Clear, 0],
            ] as [number, RepOutcome, number][],
            shot: 1,
            isRetry: false,
        },
        {
            name: "a miss stepped away from, to another shot",
            heard: [[1, Miss, 0]] as [number, RepOutcome, number][],
            shot: 1,
            isRetry: false,
        },
    ])(
        "says the shot under way comes again after $name: $isRetry",
        ({ heard, shot, isRetry }) => {
            const run = hear(heard);
            //  The next placement, past the last result's beat.
            const repEpoch = (run.lastEpoch ?? 0) + 1;
            expect(
                readPracticeShown({
                    drill: DrillKind.Dig,
                    repEpoch,
                    shot,
                    run,
                }),
            ).toMatchObject({ isRetry });
        },
    );

    it("shows the end plate once every shot is made and the last beat is over, with the shots made first try", () => {
        const run = hear([
            [1, Clear, 0],
            [2, Miss, 1],
            [3, Clear, 1],
            [4, Clear, 2],
            [5, Clear, 3],
        ]);
        const at = (repEpoch: number, change: Partial<PackRun> = {}) =>
            readPracticeShown({
                drill: DrillKind.Dig,
                repEpoch,
                shot: 0,
                run: { ...run, ...change },
            });
        expect(at(5)).toMatchObject({ result: RepResult.Made, end: null });
        expect(at(6)).toMatchObject({
            result: null,
            missed: [false, true, false, false],
            end: { firstTry: 3, length: 4 },
        });
    });
});

describe("the shot a result judged", () => {
    const [first, second] = readPackShots(DrillKind.Dig);
    it.each([
        {
            name: "the pack's entry, with its pace",
            shotId: `${second.id}:easy`,
            shot: 1,
        },
        { name: "the entry alone", shotId: first.id, shot: 0 },
        {
            name: "another pack's entry",
            shotId: `${readPackShots(DrillKind.Smash)[0].id}:easy`,
            shot: null,
        },
        { name: "no shot", shotId: "", shot: null },
        {
            name: "an id that only starts alike",
            shotId: `${first.id}x`,
            shot: null,
        },
    ])("reads $name as $shot", ({ shotId, shot }) => {
        expect(readJudgedShot(DrillKind.Dig, shotId)).toBe(shot);
    });
});

describe("the ball that waits for the first input", () => {
    const waiting = (change: Partial<Parameters<typeof isBallWaiting>[0]>) =>
        isBallWaiting({
            drill: DrillKind.Dig,
            isBallHeld: true,
            isFeedBlocked: false,
            isKickoffHeld: false,
            ...change,
        });

    it("waits while a pack's ball is held, and not once it flies", () => {
        expect(waiting({})).toBe(true);
        expect(waiting({ isBallHeld: false })).toBe(false);
        for (const drill of [
            DrillKind.Smash,
            DrillKind.WallRead,
            DrillKind.Serve,
            DrillKind.Hang,
        ])
            expect(waiting({ drill })).toBe(true);
    });

    it("never waits in free play, or on a held feed", () => {
        expect(waiting({ drill: DrillKind.FreePlay })).toBe(false);
        expect(waiting({ isFeedBlocked: true })).toBe(false);
    });

    it("waits for no input in the shot's kickoff hold, so its cue comes as the hold ends", () => {
        expect(waiting({ isKickoffHeld: true })).toBe(false);
    });
});
