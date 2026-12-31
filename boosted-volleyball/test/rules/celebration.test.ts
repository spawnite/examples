// @vitest-environment node
import {
    addBotPlayer,
    control,
    setTrait,
    Simulation,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    it as worldIt,
} from "@spawnite/engine/testing";
import { expect, it } from "vitest";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import {
    EndBeat,
    isHeldForEnd,
    isLineUpDue,
    isSeatingOpen,
    readEndBeat,
    readHeldBeat,
    readCloseUpSeconds,
    readPointEffectSeconds,
    readPointSeconds,
    type BoardHeld,
} from "../../src/rules/celebration";
import { findMatchEntity, MatchPhase, MatchTrait } from "../../src/rules/match";
import { Side, SideTrait } from "../../src/rules/sides";

//  Where the match's end stands: the verdict, the winners' line-up, then
//  the scoreboard until the way home.

const tuning = { celebrationSeconds: 7, resultSeconds: 30 };
const over = { phase: MatchPhase.Over, winner: Side.Blue };

it.each([
    {
        what: "a match still playing",
        record: { ...over, phase: MatchPhase.Point },
        since: 1,
        isLinedUp: false,
        beat: EndBeat.None,
        left: 0,
    },
    {
        what: "an end with no winner",
        record: { ...over, winner: null },
        since: 1,
        isLinedUp: false,
        beat: EndBeat.None,
        left: 0,
    },
    {
        what: "the verdict at the win",
        record: over,
        since: 0,
        isLinedUp: false,
        beat: EndBeat.Verdict,
        left: 37,
    },
    {
        what: "the wait until the page draws the winners on their marks",
        record: over,
        since: 2.3,
        isLinedUp: false,
        beat: EndBeat.Verdict,
        left: 34.7,
    },
    {
        what: "the line-up once the page draws the winners on their marks",
        record: over,
        since: 2.1,
        isLinedUp: true,
        beat: EndBeat.Celebration,
        left: 34.9,
    },
    {
        what: "the line-up, never the verdict again, where the celebration lengthens after it",
        record: over,
        since: 1,
        isLinedUp: true,
        beat: EndBeat.Celebration,
        left: 36,
    },
    {
        what: "the scoreboard at the celebration's end",
        record: over,
        since: 7,
        isLinedUp: true,
        beat: EndBeat.Board,
        left: 30,
    },
    {
        what: "the scoreboard's last second",
        record: over,
        since: 36.5,
        isLinedUp: true,
        beat: EndBeat.Board,
        left: 0.5,
    },
    {
        what: "past the way home",
        record: over,
        since: 40,
        isLinedUp: true,
        beat: EndBeat.Board,
        left: 0,
    },
])("$what", ({ record, since, isLinedUp, beat, left }) => {
    expect(readEndBeat(record, since, tuning, isLinedUp)).toEqual({
        beat,
        secondsLeft: left,
    });
});

it.each([
    { since: 0.5, beat: EndBeat.Verdict },
    { since: 1, beat: EndBeat.Board },
])(
    "lets a celebration shorter than the verdict hold the verdict alone: $beat at $since s",
    ({ since, beat }) => {
        const short = { celebrationSeconds: 1, resultSeconds: 30 };
        expect(readEndBeat(over, since, short, false).beat).toBe(beat);
    },
);

it.each([
    {
        what: "a point still to win",
        record: { phase: MatchPhase.Point, winner: null },
        isOpen: true,
    },
    {
        what: "the winning point's flash",
        record: { phase: MatchPhase.Point, winner: Side.Orange },
        isOpen: false,
    },
    { what: "the result", record: over, isOpen: false },
])("seats a joiner during $what: $isOpen", ({ record, isOpen }) => {
    expect(isSeatingOpen(record)).toBe(isOpen);
});

it("places the winners on the first step of the end, once", () => {
    expect(isLineUpDue({ ...over, lineUpAtSeconds: null })).toBe(true);
    expect(isLineUpDue({ ...over, lineUpAtSeconds: 100 })).toBe(false);
    expect(
        isLineUpDue({
            ...over,
            phase: MatchPhase.Point,
            lineUpAtSeconds: null,
        }),
    ).toBe(false);
    expect(isLineUpDue({ ...over, winner: null, lineUpAtSeconds: null })).toBe(
        false,
    );
});

//  Orange wins. Only a winning bot keeps its keys, for its celebration.
worldIt.for([
    { phase: MatchPhase.Countdown, winner: null },
    { phase: MatchPhase.Playing, winner: null },
    { phase: MatchPhase.Point, winner: null },
    { phase: MatchPhase.Point, winner: Side.Orange },
    { phase: MatchPhase.Over, winner: Side.Orange, isHeld: true },
    {
        phase: MatchPhase.Over,
        winner: Side.Orange,
        isBoardOpen: true,
        isHeld: true,
    },
    //  A rematch and the way back to free practice both leave Over.
    { phase: MatchPhase.Off, winner: Side.Orange },
])(
    "holds every player at the match's end alone: $phase, winner $winner, board open $isBoardOpen",
    (
        { phase, winner, isBoardOpen = false, isHeld = false },
        { createTestWorld },
    ) => {
        const made = createTestWorld({ plugins: game.plugins });
        const { world } = made;
        const seated = [Side.Orange, Side.Blue].map((side) => {
            const spawnCar = () => world.spawn(CarTrait, SideTrait({ side }));
            const player = addPlayer(world, {
                name: side,
                controlled: spawnCar(),
            });
            const bot = runAuthoritativeSystemForTest(made, (step) => {
                const added = addBotPlayer(step, { name: `${side} bot` });
                if (!added) throw new Error("No bot joined.");
                control(step, added, spawnCar(), {
                    simulation: Simulation.Predicted,
                });
                return added;
            });
            return { side, player, bot };
        });
        //  The world made its own referee as it stepped.
        const match = findMatchEntity(world);
        if (!match) throw new Error("No match record.");
        runAuthoritativeSystemForTest(made, (step) => {
            setTrait(step, match, MatchTrait, {
                phase,
                winner,
                phaseAtSeconds: isBoardOpen ? -10 : 0,
            });
        });
        for (const { side, player, bot } of seated) {
            expect(isHeldForEnd(world, player), `${side} player`).toBe(isHeld);
            expect(isHeldForEnd(world, bot), `${side} bot`).toBe(
                isHeld && side !== winner,
            );
        }
    },
);

//  The beat a page shows once its board has opened: the board holds
//  through its match end, so a celebration raised after it never shows
//  the line-up a second time, until the clock goes back, as a replay
//  sought back does, or the next match end.
const shown = (frames: { at: number; now: number; beat: EndBeat }[]) => {
    let held: BoardHeld | null = null;
    return frames.map(({ at, now, beat }) => {
        const next = readHeldBeat(held, at, now, beat);
        held = next.held;
        return next.beat;
    });
};

it.each([
    {
        what: "holds the board when a raised celebration reads the line-up again",
        frames: [
            { at: 12, now: 19, beat: EndBeat.Celebration },
            { at: 12, now: 20, beat: EndBeat.Board },
            { at: 12, now: 21, beat: EndBeat.Celebration },
        ],
        beats: [EndBeat.Celebration, EndBeat.Board, EndBeat.Board],
    },
    {
        what: "shows the line-up again on a replay sought back before the board",
        frames: [
            { at: 12, now: 20, beat: EndBeat.Board },
            { at: 12, now: 16, beat: EndBeat.Celebration },
        ],
        beats: [EndBeat.Board, EndBeat.Celebration],
    },
    {
        what: "lets the next match end show its own beats",
        frames: [
            { at: 12, now: 20, beat: EndBeat.Board },
            { at: 40, now: 41, beat: EndBeat.Verdict },
            { at: 40, now: 43, beat: EndBeat.Celebration },
        ],
        beats: [EndBeat.Board, EndBeat.Verdict, EndBeat.Celebration],
    },
    {
        what: "lets go once the match is no longer over",
        frames: [
            { at: 12, now: 20, beat: EndBeat.Board },
            { at: 12, now: 50, beat: EndBeat.None },
            { at: 12, now: 51, beat: EndBeat.Celebration },
        ],
        beats: [EndBeat.Board, EndBeat.None, EndBeat.Celebration],
    },
])("$what", ({ frames, beats: expected }) => {
    expect(shown(frames)).toEqual(expected);
});

const shortMatchEnd = {
    betweenPointsSeconds: 3.5,
    celebrationSeconds: 3,
    resultSeconds: 30,
};

it("gives the winning point's effect longer than the wait before the winners, and any other point's the pause", () => {
    expect(readPointEffectSeconds(Side.Orange, shortMatchEnd)).toBe(2);
    expect(readPointEffectSeconds(null, shortMatchEnd)).toBe(3.5);
    expect(
        readPointEffectSeconds(Side.Blue, { betweenPointsSeconds: 0.8 }),
    ).toBe(0.8);
});

it("gives the winners three seconds, then thirty on the board", () => {
    expect(readPointSeconds(null, shortMatchEnd)).toBe(3.5);
    expect(readPointSeconds(Side.Orange, shortMatchEnd)).toBe(1.5);
    expect(readPointSeconds(Side.Blue, { betweenPointsSeconds: 0.8 })).toBe(
        0.8,
    );
    expect(readEndBeat(over, 3, shortMatchEnd, true)).toEqual({
        beat: EndBeat.Board,
        secondsLeft: 30,
    });
});

it.each([
    { celebrationSeconds: 3, closeUp: 1.5 },
    { celebrationSeconds: 12, closeUp: 10.5 },
    { celebrationSeconds: 1, closeUp: 0 },
    { celebrationSeconds: 0, closeUp: 0 },
])(
    "moves in on the winners $closeUp s into a $celebrationSeconds s line-up",
    ({ celebrationSeconds, closeUp }) => {
        expect(readCloseUpSeconds({ celebrationSeconds })).toBe(closeUp);
    },
);
