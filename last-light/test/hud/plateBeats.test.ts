// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    BeatKind,
    countLandedBeats,
    findLandedBeat,
    listPlateBeats,
    listSoundedBeats,
    plateBeatTimes,
    plateSoundLateMs,
    readCountShare,
    readCountValue,
    readPlateShape,
    type PlateShape,
} from "../../src/hud/plateBeats";
import { ResultTone } from "../../src/hud/resultCard";
import { boardColumns } from "../../src/board/rules";
import type { Standings } from "../../src/hud/standings";

//  The night's result plate lands its parts one beat at a time, from the
//  top down: the level, which hits hardest, the four totals, the player's
//  pay, each row of the list with its numbers counting up, what the level
//  opened, and Continue. A lost night shows its seal with its title and
//  lands the rest quietly.

const full: PlateShape = {
    isHeld: true,
    rows: 8,
    totals: 4,
    hasPay: true,
    unlocks: 9,
};

const kinds = (shape: PlateShape) =>
    listPlateBeats(shape).map(({ kind, index }) => `${kind}:${index}`);

const last = (shape: PlateShape) => listPlateBeats(shape).at(-1)?.atMs ?? 0;

describe("the result plate's beats", () => {
    it("lands a held night from the top down: its level, its totals, its pay, its rows, each thing the level opened and Continue", () => {
        expect(
            kinds({
                isHeld: true,
                rows: 2,
                totals: 4,
                hasPay: true,
                unlocks: 2,
            }),
        ).toEqual([
            "level:0",
            "total:0",
            "total:1",
            "total:2",
            "total:3",
            "pay:0",
            "row:0",
            "row:1",
            "unlock:0",
            "unlock:1",
            "action:0",
        ]);
    });

    it("gives a part the plate lacks no beat", () => {
        expect(
            kinds({
                isHeld: true,
                rows: 1,
                totals: 0,
                hasPay: false,
                unlocks: 0,
            }),
        ).toEqual(["level:0", "row:0", "action:0"]);
    });

    it("shows a lost night's seal with its title and lands its totals, cost and rows after it", () => {
        const beats = listPlateBeats({
            isHeld: false,
            rows: 2,
            totals: 4,
            hasPay: true,
            unlocks: 0,
        });
        expect(beats[0]).toMatchObject({ kind: BeatKind.Level, atMs: 0 });
        expect(beats.map(({ kind }) => kind)).toEqual([
            BeatKind.Level,
            BeatKind.Total,
            BeatKind.Total,
            BeatKind.Total,
            BeatKind.Total,
            BeatKind.Pay,
            BeatKind.Row,
            BeatKind.Row,
            BeatKind.Action,
        ]);
        //  A loss counts nothing up: its numbers stand as they land.
        expect(beats.every(({ countMs }) => countMs === 0)).toBe(true);
    });

    it("keeps each beat after the one before it, the rows evenly spaced, and a held plate's numbers counting up", () => {
        const beats = listPlateBeats(full);
        for (let index = 1; index < beats.length; index++)
            expect(beats[index].atMs).toBeGreaterThan(beats[index - 1].atMs);
        const rows = beats.filter(({ kind }) => kind === BeatKind.Row);
        const gaps = rows
            .slice(1)
            .map((row, index) => row.atMs - rows[index].atMs);
        expect(new Set(gaps).size).toBe(1);
        for (const kind of [BeatKind.Row, BeatKind.Total, BeatKind.Pay])
            expect(
                beats
                    .filter((beat) => beat.kind === kind)
                    .every(({ countMs }) => countMs > 0),
            ).toBe(true);
        //  The title stands alone, then the level's stamp settles before
        //  the first total.
        const [level, total] = beats;
        expect(level).toMatchObject({
            kind: BeatKind.Level,
            atMs: plateBeatTimes.firstMs,
        });
        expect(total.atMs).toBe(level.atMs + plateBeatTimes.levelGapMs);
    });

    it("runs the fullest plate, eight rows and nine things opened, under 8 s, and a player alone's well under it", () => {
        expect(last(full)).toBeLessThan(8_000);
        expect(
            last({
                isHeld: true,
                rows: 3,
                totals: 4,
                hasPay: true,
                unlocks: 0,
            }),
        ).toBeLessThan(6_000);
    });

    it("counts the beats landed by a moment of the reveal, each at its own time", () => {
        const beats = listPlateBeats(full);
        expect(countLandedBeats(beats, -1)).toBe(0);
        expect(countLandedBeats(beats, beats[0].atMs)).toBe(1);
        expect(countLandedBeats(beats, beats[2].atMs - 1)).toBe(2);
        expect(countLandedBeats(beats, Infinity)).toBe(beats.length);
    });

    it("counts a number up from nothing, quick at first and easing into its value, never past it", () => {
        expect(readCountShare(0, 400)).toBe(0);
        expect(readCountShare(200, 400)).toBeGreaterThan(0.5);
        expect(readCountShare(400, 400)).toBe(1);
        expect(readCountShare(900, 400)).toBe(1);
        //  A beat that counts nothing stands whole at once.
        expect(readCountShare(0, 0)).toBe(1);
        expect(readCountValue(57, 0)).toBe(0);
        expect(readCountValue(57, 0.5)).toBe(29);
        expect(readCountValue(57, 1)).toBe(57);
    });

    it("finds a beat of a kind once it has landed, and none before or for a part the plate lacks", () => {
        const beats = listPlateBeats({
            isHeld: true,
            rows: 2,
            totals: 0,
            hasPay: false,
            unlocks: 1,
        });
        const unlock = beats.findIndex(({ kind }) => kind === BeatKind.Unlock);
        expect(findLandedBeat(beats, unlock, BeatKind.Unlock)).toBeNull();
        expect(findLandedBeat(beats, unlock + 1, BeatKind.Unlock)).toEqual(
            beats[unlock],
        );
        expect(findLandedBeat(beats, 2, BeatKind.Row, 1)).toBeNull();
        expect(findLandedBeat(beats, 3, BeatKind.Row, 1)).toEqual(beats[2]);
        expect(findLandedBeat(beats, beats.length, BeatKind.Pay)).toBeNull();
    });

    it("sounds a beat that lands on time, skips a backlog a late frame lands at once, and always rings the level", () => {
        const beats = listPlateBeats(full);
        const firstRow = beats.find(({ kind }) => kind === BeatKind.Row);
        const level = beats.find(({ kind }) => kind === BeatKind.Level);
        if (!firstRow || !level) throw new Error("No row or level beat.");
        //  On time: the row a frame lands sounds.
        expect(listSoundedBeats([firstRow], firstRow.atMs + 16)).toEqual([
            firstRow,
        ]);
        //  A frame past the whole reveal lands every beat at once: none is
        //  within the allowance, and the level sounds whenever it lands.
        const elapsed = last(full) + plateSoundLateMs + 1;
        const landing = beats.filter(({ atMs }) => atMs <= elapsed);
        const sounded = listSoundedBeats(landing, elapsed);
        expect(sounded).toEqual([level]);
        expect(
            listSoundedBeats([firstRow], firstRow.atMs + plateSoundLateMs + 1),
        ).toEqual([]);
    });
});

describe("the Pine's plate", () => {
    const pine = (standings: Standings | null) =>
        readPlateShape(
            { tone: ResultTone.Held },
            {
                rows: [],
                own: null,
                totals: [],
                unlocks: [],
                pine: { stamp: null, standings, win: null, lines: [] },
            },
        ).rows;

    it("lands its three columns as rows whether or not its board has reached the page", () => {
        const numbers = boardColumns.map((column) => ({
            column,
            title: "",
            value: 0,
            place: "",
        }));
        expect(pine({ numbers, columns: [] })).toBe(3);
        expect(pine({ numbers, columns: null })).toBe(3);
        expect(pine(null)).toBe(3);
    });
});
