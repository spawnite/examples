// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RallyPhase } from "../../src/ball/ball";
import {
    CenterKind,
    readCenterClock,
    readCountdownNumber,
    readScoreSides,
    readServeCall,
    isBallInGo,
    readGoClearance,
    type GoClearance,
} from "../../src/hud/scoreboard";
import { MatchPhase } from "../../src/rules/match";
import { Side } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The score display's model: each side's points, touches left and serve,
//  and what the centre tile shows.

const firstToSeven = {
    ...tuningDefaults,
    pointsToWin: 7,
    pointsCap: 9,
    winBy: 2,
    serveClockSeconds: 8,
    sideClockSeconds: 0,
};

const record = {
    phase: MatchPhase.Playing,
    orange: 3,
    blue: 2,
    servingSide: Side.Orange,
    pointSide: null,
    winner: null,
};

describe("readScoreSides", () => {
    it.each([3, 4])(
        "counts two touches against a limit of %i",
        (touchesPerSide) => {
            const sides = readScoreSides(
                record,
                { touches: 2, countSide: Side.Blue },
                { ...tuningDefaults, touchLimit: 1, touchesPerSide },
            );
            expect(sides[Side.Blue].touchesLeft).toBe(touchesPerSide - 2);
            expect(sides[Side.Orange].touchesLeft).toBe(touchesPerSide);
            expect(sides[Side.Orange].touchesPerSide).toBe(touchesPerSide);
            expect(sides[Side.Orange].points).toBe(3);
            expect(sides[Side.Blue].points).toBe(2);
        },
    );

    it("marks the serving side, and none once the match is over", () => {
        const playing = readScoreSides(record, null, tuningDefaults);
        expect(playing[Side.Orange].isServing).toBe(true);
        expect(playing[Side.Blue].isServing).toBe(false);
        const over = readScoreSides(
            { ...record, phase: MatchPhase.Over },
            null,
            tuningDefaults,
        );
        expect(over[Side.Orange].isServing).toBe(false);
    });

    it("draws no markers with the touch limit off", () => {
        const sides = readScoreSides(record, null, {
            ...tuningDefaults,
            touchLimit: 0,
        });
        expect(sides[Side.Orange].touchesPerSide).toBe(0);
    });

    it("never shows fewer than no touches", () => {
        const sides = readScoreSides(
            record,
            {
                touches: tuningDefaults.touchesPerSide + 2,
                countSide: Side.Orange,
            },
            { ...tuningDefaults, touchLimit: 1 },
        );
        expect(sides[Side.Orange].touchesLeft).toBe(0);
    });

    it("lights the side that scored through the point", () => {
        const sides = readScoreSides(
            { ...record, phase: MatchPhase.Point, pointSide: Side.Blue },
            null,
            tuningDefaults,
        );
        expect(sides[Side.Blue].hasScored).toBe(true);
        expect(sides[Side.Orange].hasScored).toBe(false);
        const after = readScoreSides(
            { ...record, pointSide: Side.Blue },
            null,
            tuningDefaults,
        );
        expect(after[Side.Blue].hasScored).toBe(false);
    });
});

describe("readCenterClock", () => {
    const base = {
        record,
        rallyPhase: RallyPhase.Rally,
        secondsServing: 0,
        secondsOnSide: 0,
        tuning: firstToSeven,
    };

    it("shows the configured target at the start of a match", () => {
        expect(
            readCenterClock({
                ...base,
                record: { ...record, orange: 0, blue: 0 },
                tuning: { ...tuningDefaults, sideClockSeconds: 0 },
            }),
        ).toEqual({
            kind: CenterKind.Target,
            label: "TO",
            // Even from 0-0 a win needs the full margin unless the cap comes first.
            value: String(
                Math.min(
                    tuningDefaults.pointsCap,
                    Math.max(tuningDefaults.pointsToWin, tuningDefaults.winBy),
                ),
            ),
            isUrgent: false,
            isMatchPoint: false,
        });
    });

    it("marks a match point in gold, its target as before", () => {
        const clock = readCenterClock({
            ...base,
            record: { ...record, orange: 6, blue: 4 },
        });
        expect(clock).toMatchObject({
            label: "TO",
            value: "7",
            isMatchPoint: true,
        });
    });

    it("marks a match point past the target with the score that wins", () => {
        const clock = readCenterClock({
            ...base,
            record: { ...record, orange: 7, blue: 6 },
        });
        expect(clock).toMatchObject({
            label: "TO",
            value: "8",
            isMatchPoint: true,
        });
    });

    it("moves the target by the margin at a close score", () => {
        expect(
            readCenterClock({
                ...base,
                record: { ...record, orange: 6, blue: 6 },
            }),
        ).toMatchObject({ label: "TO", value: "8", isMatchPoint: false });
    });

    it("counts the leader's nearer target under a wider margin", () => {
        const clock = readCenterClock({
            ...base,
            record: { ...record, orange: 6, blue: 5 },
            tuning: { ...firstToSeven, winBy: 3 },
        });
        expect(clock).toMatchObject({ label: "TO", value: "8" });
    });

    it("names the cap's target a first to, since the cap wins by one", () => {
        expect(
            readCenterClock({
                ...base,
                record: { ...record, orange: 7, blue: 7 },
            }),
        ).toMatchObject({ label: "TO", value: "9" });
    });

    it("names the cap's point a match point for both sides", () => {
        const clock = readCenterClock({
            ...base,
            record: { ...record, orange: 8, blue: 8 },
        });
        expect(clock).toMatchObject({
            label: "TO",
            value: "9",
            isMatchPoint: true,
        });
    });

    it("shows the winning score from the winning point on", () => {
        for (const phase of [MatchPhase.Point, MatchPhase.Over])
            expect(
                readCenterClock({
                    ...base,
                    record: {
                        ...record,
                        phase,
                        orange: 7,
                        blue: 4,
                        winner: Side.Orange,
                    },
                }),
            ).toMatchObject({ label: "TO", value: "7", isMatchPoint: false });
    });

    it("keeps the recorded winner's score after the rules change", () => {
        const clock = readCenterClock({
            ...base,
            record: {
                ...record,
                phase: MatchPhase.Over,
                orange: 7,
                blue: 4,
                winner: Side.Orange,
            },
            tuning: { ...firstToSeven, pointsToWin: 9 },
        });
        expect(clock).toMatchObject({ label: "TO", value: "7" });
    });

    it("counts the serve clock down while the ball waits", () => {
        const clock = readCenterClock({
            ...base,
            rallyPhase: RallyPhase.Serving,
            secondsServing: 1.24,
        });
        expect(clock).toEqual({
            kind: CenterKind.Serve,
            label: "SERVE",
            value: "7s",
            isUrgent: false,
            isMatchPoint: false,
        });
        const late = readCenterClock({
            ...base,
            rallyPhase: RallyPhase.Serving,
            secondsServing: firstToSeven.serveClockSeconds - 0.8,
        });
        expect(late.isUrgent).toBe(true);
        const gone = readCenterClock({
            ...base,
            rallyPhase: RallyPhase.Serving,
            secondsServing: firstToSeven.serveClockSeconds + 4,
        });
        expect(gone.value).toBe("0s");
    });

    it("counts the side clock in a rally where it is on", () => {
        const clock = readCenterClock({
            ...base,
            secondsOnSide: 6.5,
            tuning: { ...tuningDefaults, sideClockSeconds: 10 },
        });
        expect(clock).toEqual({
            kind: CenterKind.Side,
            label: "",
            value: ":04",
            isUrgent: false,
            isMatchPoint: false,
        });
    });

    it.each([
        ["serve", RallyPhase.Serving, 5.9, false],
        ["serve", RallyPhase.Serving, 6.5, true],
        ["side", RallyPhase.Rally, 7.5, false],
        ["side", RallyPhase.Rally, 8.5, true],
    ] as const)(
        "reads the %s clock red for its last two seconds (%s, %s s gone)",
        (_, rallyPhase, gone, isUrgent) => {
            const clock = readCenterClock({
                ...base,
                rallyPhase,
                secondsServing: gone,
                secondsOnSide: gone,
                tuning: { ...firstToSeven, sideClockSeconds: 10 },
            });
            expect(clock.isUrgent).toBe(isUrgent);
        },
    );

    it("shows the target, not a clock, through a countdown", () => {
        const clock = readCenterClock({
            ...base,
            record: { ...record, phase: MatchPhase.Countdown },
            rallyPhase: RallyPhase.Serving,
            secondsServing: 0.2,
        });
        expect(clock.kind).toBe(CenterKind.Target);
    });
});

describe("readCountdownNumber", () => {
    it.each([
        [2.6, 3],
        [2, 2],
        [1.4, 2],
        [1, 1],
        [0.3, 1],
        [0, null],
        [-1, null],
    ])("shows %s seconds left as %s", (left, number) => {
        expect(readCountdownNumber(left)).toBe(number);
    });
});

describe("the centre tile's words", () => {
    it("fit the 58u tile in every state: TO and two digits, or a clock's seconds", () => {
        const states = [
            { record },
            { record: { ...record, orange: 6, blue: 4 } },
            { record: { ...record, orange: 6, blue: 6 } },
            { record: { ...record, orange: 8, blue: 8 } },
            {
                record: {
                    ...record,
                    phase: MatchPhase.Over,
                    orange: 7,
                    blue: 4,
                    winner: Side.Orange,
                },
            },
            { rallyPhase: RallyPhase.Serving, secondsServing: 0 },
            {
                tuning: { ...tuningDefaults, sideClockSeconds: 30 },
            },
        ];
        for (const state of states) {
            const clock = readCenterClock({
                record,
                rallyPhase: RallyPhase.Rally,
                secondsServing: 0,
                secondsOnSide: 0,
                tuning: tuningDefaults,
                ...state,
            });
            expect(["TO", "SERVE", ""]).toContain(clock.label);
            expect(clock.value).toMatch(
                {
                    [CenterKind.Target]: /^\d{1,2}$/,
                    [CenterKind.Serve]: /^\d{1,2}s$/,
                    [CenterKind.Side]: /^:\d{2}$/,
                }[clock.kind],
            );
        }
    });

    it("labels the serve count and keeps the colon on the side clock", () => {
        for (const gone of [0, 1, 4.5, 8, 20]) {
            const serve = readCenterClock({
                record,
                rallyPhase: RallyPhase.Serving,
                secondsServing: gone,
                secondsOnSide: 0,
                tuning: tuningDefaults,
            });
            const side = readCenterClock({
                record,
                rallyPhase: RallyPhase.Rally,
                secondsServing: 0,
                secondsOnSide: gone,
                tuning: { ...tuningDefaults, sideClockSeconds: 10 },
            });
            expect(serve.label).toBe("SERVE");
            const left = Math.max(
                0,
                Math.ceil(tuningDefaults.serveClockSeconds - gone),
            );
            expect(serve.value).toBe(`${left}s`);
            expect(side.value).toMatch(/^:\d{2}$/);
        }
    });
});

describe("readServeCall", () => {
    /** The score after the last point, scored by `last`. */
    const at = (
        orange: number,
        blue: number,
        last: Side | null,
        winner: Side | null = null,
    ) => ({ ...record, orange, blue, pointSide: last, winner });
    const { Orange, Blue } = Side;
    const winBy3 = { ...firstToSeven, winBy: 3 };

    it.each([
        ["an early score", at(3, 2, Orange), firstToSeven, null],
        ["the tie before the target", at(5, 5, Blue), firstToSeven, null],
        [
            "the tie that first raises the target",
            at(6, 6, Blue),
            firstToSeven,
            { words: "WIN BY 2", isGold: false },
        ],
        [
            "a match point",
            at(6, 4, Orange),
            firstToSeven,
            { words: "MATCH POINT", isGold: true },
        ],
        [
            "a match point past the target",
            at(7, 6, Orange),
            firstToSeven,
            { words: "MATCH POINT", isGold: true },
        ],
        ["the second tie past the target", at(7, 7, Blue), firstToSeven, null],
        [
            "the tie the cap ends",
            at(8, 8, Blue),
            firstToSeven,
            { words: "NEXT POINT WINS", isGold: true },
        ],
        [
            "the first raise under a wider margin, at a tie",
            at(5, 5, Blue),
            winBy3,
            { words: "WIN BY 3", isGold: false },
        ],
        [
            "the first raise under a wider margin, from 6-4",
            at(6, 5, Blue),
            winBy3,
            { words: "WIN BY 3", isGold: false },
        ],
        ["a later raise under a wider margin", at(6, 5, Orange), winBy3, null],
        [
            "the tie past the first raise under a wider margin",
            at(6, 6, Blue),
            winBy3,
            null,
        ],
        [
            "the tie with no margin past one",
            at(6, 6, Blue),
            { ...firstToSeven, winBy: 1 },
            { words: "MATCH POINT", isGold: true },
        ],
        [
            "the tie where the cap is the target",
            at(6, 6, Blue),
            { ...firstToSeven, pointsCap: 7 },
            { words: "NEXT POINT WINS", isGold: true },
        ],
        [
            "a first serve whose target already stands past the points to win",
            at(0, 0, null),
            { ...firstToSeven, pointsToWin: 1 },
            { words: "WIN BY 2", isGold: false },
        ],
        ["a match already won", at(7, 4, Orange, Orange), firstToSeven, null],
    ] as const)("calls %s", (_, score, tuning, call) => {
        expect(readServeCall(score, tuning)).toEqual(call);
    });
});

describe("the held ball under GO! on the server's page", () => {
    //  GO!'s box at 1366x768, settled: 80.8 px tall, its letters' keyline
    //  ending a tenth of that above the box's foot, at about 173.6 px.
    const go = { left: 618, top: 100.9, right: 748, bottom: 181.7 };
    it.each([
        ["clear at rest, its top under GO!'s letters", 683, 275, 94, false],
        [
            "inside the box's foot, under the letters' keyline",
            683,
            270,
            95,
            false,
        ],
        ["risen into the letters", 683, 260, 95, true],
        ["risen into the letters by a downward look", 683, 230, 60, true],
        ["to the side, level with the letters", 320, 150, 60, false],
        ["over GO! whole, above its box", 683, 30, 40, false],
    ] as const)("reads a ball %s", (_, x, y, reach, isIn) => {
        const ball = {
            left: x - reach,
            top: y - reach,
            right: x + reach,
            bottom: y + reach,
        };
        expect(isBallInGo(go, ball)).toBe(isIn);
    });
});

describe("GO! on the server's page, frame by frame", () => {
    it.each([
        ["clear from the first frame", [false, false], [true, true]],
        [
            "met by the ball once shown",
            [false, true, false],
            [true, false, false],
        ],
        //  The drawn ball already over GO! as play starts, which only a
        //  look pitched down gives while the count holds the car: no GO!
        //  for that serve on the server's page. Every other page keeps
        //  GO!, since only the server's page reads the ball.
        [
            "met by the ball on the first frame",
            [true, false, false],
            [false, false, false],
        ],
    ] as const)("stands while the ball is clear, %s", (_, frames, shown) => {
        let clearance: GoClearance = "waiting";
        const seen = frames.map((isIn) => {
            clearance = readGoClearance(clearance, isIn);
            return clearance === "shown";
        });
        expect(seen).toEqual(shown);
    });
});
