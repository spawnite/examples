// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MatchPhase } from "../../src/rules/matchState";
import {
    createCountHeard,
    readCountBeat,
    stepCountSound,
    type CountBeat,
    type CountMoment,
} from "../../src/sound/countBeats";

//  The count before a serve as the page hears it: a tick on each number
//  and GO! once, on the page's clock, for a match's first serve,
//  silent while it waits for the pages, and every later serve's count.

describe("readCountBeat", () => {
    it.each([
        { leftSeconds: 4, countSeconds: 3, expected: null },
        {
            leftSeconds: 3,
            countSeconds: 3,
            expected: { beat: 3, sinceSeconds: 0 },
        },
        {
            leftSeconds: 2.5,
            countSeconds: 3,
            expected: { beat: 3, sinceSeconds: 0.5 },
        },
        {
            leftSeconds: 2,
            countSeconds: 3,
            expected: { beat: 2, sinceSeconds: 0 },
        },
        {
            leftSeconds: 0.25,
            countSeconds: 3,
            expected: { beat: 1, sinceSeconds: 0.75 },
        },
        {
            leftSeconds: 0,
            countSeconds: 3,
            expected: { beat: "go", sinceSeconds: 0 },
        },
        {
            leftSeconds: -0.3,
            countSeconds: 3,
            expected: { beat: "go", sinceSeconds: 0.3 },
        },
        //  A count of no whole length starts its first beat short.
        {
            leftSeconds: 2.5,
            countSeconds: 2.5,
            expected: { beat: 3, sinceSeconds: 0 },
        },
        {
            leftSeconds: 1,
            countSeconds: 1,
            expected: { beat: 1, sinceSeconds: 0 },
        },
    ])(
        "reads $leftSeconds s left of a $countSeconds s count",
        ({ leftSeconds, countSeconds, expected }) => {
            expect(readCountBeat(leftSeconds, countSeconds)).toEqual(expected);
        },
    );
});

/** A frame `leftSeconds` before the serve goes live, in `phase`, of the
 *  count that began at `phaseAtSeconds`. */
function frame(
    leftSeconds: number,
    phase = MatchPhase.Countdown,
    phaseAtSeconds = 10,
    countSeconds = 3,
): CountMoment {
    return { phase, phaseAtSeconds, leftSeconds, countSeconds };
}

/** The beats `frames` sound, in order, on one page. */
function hear(frames: readonly CountMoment[]): (CountBeat | null)[] {
    const heard = createCountHeard();
    return frames.map((each) => stepCountSound(heard, each));
}

describe("stepCountSound", () => {
    it("ticks 3, 2 and 1 once the first count's wait ends and sounds GO! once, as the play begins", () => {
        expect(
            hear([
                frame(Infinity, MatchPhase.Countdown, 5),
                frame(Infinity, MatchPhase.Countdown, 5),
                frame(3),
                frame(2.98),
                frame(2),
                frame(1),
                frame(0.02),
                frame(0),
                frame(-0.02),
                frame(-0.01, MatchPhase.Playing, 15),
                frame(-2, MatchPhase.Playing, 15),
            ]),
        ).toEqual([null, null, 3, null, 2, 1, null, "go", null, null, null]);
    });

    it("sounds GO! where the room's play arrives before the page's clock reaches it", () => {
        expect(
            hear([frame(1), frame(0.05), frame(-0.03, MatchPhase.Playing, 15)]),
        ).toEqual([1, null, "go"]);
    });

    it("plays a later serve's one beat and GO!, and every serve's count anew", () => {
        expect(
            hear([
                frame(1, MatchPhase.Countdown, 10, 1),
                frame(0, MatchPhase.Countdown, 10, 1),
                frame(-1, MatchPhase.Point, 12, 1),
                frame(1, MatchPhase.Countdown, 14, 1),
                frame(-0.01, MatchPhase.Playing, 15, 1),
            ]),
        ).toEqual([1, "go", null, 1, "go"]);
    });

    it("plays no beat it reaches late, such as on a page that joins mid count, and the next on time", () => {
        expect(hear([frame(1.4), frame(1), frame(-0.6)])).toEqual([
            null,
            1,
            null,
        ]);
    });

    it("plays a later serve's tick where its count reaches the page a slow link's trip late", () => {
        expect(
            hear([
                frame(0.65, MatchPhase.Countdown, 10, 1),
                frame(0, MatchPhase.Countdown, 10, 1),
            ]),
        ).toEqual([1, "go"]);
    });

    it("plays no GO! of a count the page never saw, nor anything outside a count", () => {
        expect(
            hear([
                frame(-0.01, MatchPhase.Playing, 15),
                frame(1, MatchPhase.Off),
                frame(1, MatchPhase.Over),
            ]),
        ).toEqual([null, null, null]);
    });
});
