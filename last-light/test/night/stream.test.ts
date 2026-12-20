// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isThreatDue,
    isGapAfter,
    isThreatReleaseDue,
    readHunterCap,
    markPlaceFreed,
    readNextRelease,
    readReleaseSide,
    readLaneMouth,
    readSideOpening,
    readSideTurn,
    SideCall,
    readStreamPace,
    readStreamSide,
    type WaveLeft,
} from "../../src/night/stream";
import { requireNightKnobs, startingKnobs } from "../../src/night/table";

//  The wave's stream on numbers alone: its pace for a solo and a party, the
//  side it comes from, when its flame threats come, the place it keeps for
//  one, and its clock across a late tick and a full cap.

/** A wave of `hunters` hunters and `runners` runners, `out` hunters and
 *  `runnersOut` runners out. */
function waveOf(
    hunters: number,
    runners: number,
    out = 0,
    runnersOut = 0,
): WaveLeft {
    return {
        huntersPlanned: hunters,
        shadesLeft: hunters - out,
        runnersPlanned: runners,
        runnersLeft: runners - runnersOut,
        bitersLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
        threatAtSeconds: -1,
    };
}

describe("a wave's pace", () => {
    it("opens a solo's wave with 2 and releases one each 4 s", () => {
        expect(readStreamPace(1, startingKnobs, 3)).toEqual({
            opening: 2,
            cadenceSeconds: 4,
            threatGapSeconds: 14,
        });
    });

    it("releases one each 8 s on a repeat of the night to level 2, and the same opening", () => {
        expect(readStreamPace(1, startingKnobs, 2)).toEqual({
            opening: 2,
            cadenceSeconds: 8,
            threatGapSeconds: 14,
        });
    });

    it("slows the night to level 2 by its row's scale over the knobs' cadence", () => {
        const knobs = requireNightKnobs({ stream: { cadenceSeconds: 0.5 } });
        expect(readStreamPace(1, knobs, 2).cadenceSeconds).toBe(1);
        expect(readStreamPace(1, knobs, 12).cadenceSeconds).toBe(0.5);
    });

    it("opens every party's wave with 2 and quickens its cadence by S(n), so a wave of more bodies lasts about as long", () => {
        const four = readStreamPace(4, startingKnobs, 3);
        expect(four.opening).toBe(2);
        expect(four.cadenceSeconds).toBeCloseTo(4 / 3.25);
        const eight = readStreamPace(8, startingKnobs, 3);
        expect(eight.opening).toBe(2);
        expect(eight.cadenceSeconds).toBeCloseTo(0.64);
    });

    it("holds the threat after a solo's flame-biter 14 s, and a party's by S(n) less, as its cadence", () => {
        expect(readStreamPace(1, startingKnobs, 3).threatGapSeconds).toBe(14);
        expect(
            readStreamPace(4, startingKnobs, 3).threatGapSeconds,
        ).toBeCloseTo(14 / 3.25);
        const knobs = requireNightKnobs({ stream: { threatGapSeconds: 20 } });
        expect(readStreamPace(1, knobs, 3).threatGapSeconds).toBe(20);
        expect(() =>
            requireNightKnobs({ stream: { threatGapSeconds: -1 } }),
        ).toThrow(/gap/);
    });

    it("takes the opening and the cadence from the knobs", () => {
        const knobs = requireNightKnobs({
            stream: { opening: 4, cadenceSeconds: 2 },
        });
        expect(readStreamPace(1, knobs, 3)).toMatchObject({
            opening: 4,
            cadenceSeconds: 2,
        });
        expect(() =>
            requireNightKnobs({ stream: { cadenceSeconds: 0.2 } }),
        ).toThrow(/cadence/);
    });
});

describe("a stream's side", () => {
    it("holds its first 3 on one side, then moves after 2 and 3 in turn", () => {
        expect(
            Array.from({ length: 13 }, (_, out) => readStreamSide(out)),
        ).toEqual([0, 0, 0, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4]);
    });

    it("opens each side after the last it opened, whenever its flame threats come", () => {
        //  Each hunter count out, with a threat released there or not: the
        //  side a release comes from is never past the one after the
        //  newest the wave opened.
        for (let threatAt = 0; threatAt <= 12; threatAt++) {
            let opened = -1;
            for (let out = 0; out <= 12; out++) {
                const record = { huntersPlanned: 12, shadesLeft: 12 - out };
                const releases = out === threatAt ? [true, false] : [false];
                for (const isThreat of releases) {
                    const side = readReleaseSide(record, isThreat);
                    expect(side).toBeLessThanOrEqual(opened + 1);
                    opened = Math.max(opened, side);
                }
            }
        }
        //  A threat after 4 hunters, the newest on the second side, comes
        //  from the third, the side the fifth hunter's run also takes.
        const four = { huntersPlanned: 10, shadesLeft: 6 };
        expect(readReleaseSide(four, true)).toBe(2);
        expect(readReleaseSide(four, false)).toBe(1);
        expect(
            readReleaseSide({ huntersPlanned: 10, shadesLeft: 10 }, true),
        ).toBe(0);
    });

    it("moves a quarter turn on one lane, and half the way to the next lane on more", () => {
        expect(readSideTurn(1)).toBeCloseTo(Math.PI / 2);
        expect(readSideTurn(2)).toBeCloseTo(Math.PI / 2);
        expect(readSideTurn(4)).toBeCloseTo(Math.PI / 4);
    });

    it("opens a side once, the wave's call first, and never for a side already open", () => {
        //  The newest side opened so far, a birth's side, and its call.
        const table: [number, number, SideCall | undefined][] = [
            [-1, 0, SideCall.Wave],
            [0, 0, undefined],
            [0, 1, SideCall.Side],
            //  A threat opened side 2 while hunters still come down 1.
            [2, 1, undefined],
            [2, 2, undefined],
            [2, 3, SideCall.Side],
            [40, 41, SideCall.Side],
        ];
        for (const [opened, side, call] of table)
            expect(readSideOpening(opened, side)).toBe(call);
    });

    it("opens each side of a party's long wave once, in turn, two on one tick included", () => {
        //  A 125-hunter wave, a threat after every 9th hunter, each
        //  release in the room's order, as one tick may take them all.
        let opened = -1;
        const calls: number[] = [];
        for (let out = 0; out < 125; out++) {
            const left = { huntersPlanned: 125, shadesLeft: 125 - out };
            const releases = out > 0 && out % 9 === 0 ? [true, false] : [false];
            for (const isThreat of releases) {
                const side = readReleaseSide(left, isThreat);
                if (!readSideOpening(opened, side)) continue;
                calls.push(side);
                opened = side;
            }
        }
        expect(calls.length).toBeGreaterThan(40);
        expect(calls).toEqual(calls.map((_, index) => index));
    });

    it("places a lane's mouth on its bearing past the post", () => {
        const mouth = readLaneMouth({ x: 1, z: 2 }, 18, Math.PI / 2);
        expect(mouth.x).toBeCloseTo(1);
        expect(mouth.z).toBeCloseTo(20);
    });
});

describe("a wave's flame threats", () => {
    it("holds the first back until 0.6 of the hunters are out, and spaces the rest through those still to come", () => {
        expect(isThreatDue(waveOf(20, 4, 11), 4)).toBe(false);
        expect(isThreatDue(waveOf(20, 4, 12), 4)).toBe(true);
        expect(isThreatDue(waveOf(20, 4, 13, 1), 4)).toBe(false);
        expect(isThreatDue(waveOf(20, 4, 14, 1), 4)).toBe(true);
        expect(isThreatDue(waveOf(20, 4, 16, 2), 4)).toBe(true);
        expect(isThreatDue(waveOf(20, 4, 17, 3), 4)).toBe(false);
        expect(isThreatDue(waveOf(20, 4, 18, 3), 4)).toBe(true);
        //  The first night's one runner, in a wave of 8.
        expect(isThreatDue(waveOf(8, 1, 4), 1)).toBe(false);
        expect(isThreatDue(waveOf(8, 1, 5), 1)).toBe(true);
    });

    it("sends a threat at once once its hunters are all out, and none where none is left", () => {
        expect(isThreatDue(waveOf(4, 2, 4), 2)).toBe(true);
        expect(isThreatDue(waveOf(0, 1), 1)).toBe(true);
        expect(isThreatDue(waveOf(20, 0, 10), 0)).toBe(false);
    });

    it("keeps one place of the cap for a threat still to come, and none once every threat is out", () => {
        expect(readHunterCap(waveOf(20, 1), 8)).toBe(7);
        expect(readHunterCap(waveOf(20, 1, 6, 1), 8)).toBe(8);
    });

    it("releases a threat as its share is due while a place is free, and none before it however full the hunters stand", () => {
        //  [wave, alive of a cap of 8, released]
        const cases: [WaveLeft, number, boolean][] = [
            //  Not yet due by its share.
            [waveOf(20, 4, 11), 7, false],
            [waveOf(20, 4, 11), 3, false],
            //  The cap itself full: nothing comes.
            [waveOf(20, 4, 12), 8, false],
            //  Due by its share, into the kept place or a free one.
            [waveOf(20, 4, 12), 7, true],
            [waveOf(20, 4, 12), 3, true],
        ];
        for (const [wave, living, released] of cases)
            expect(isThreatReleaseDue(wave, 4, living, 8, 0)).toBe(released);
    });

    it("holds the gap after a flame-biter alone, so casters keep their pair and runners their pace", () => {
        const cases: [Parameters<typeof isGapAfter>[0], boolean][] = [
            ["biter", true],
            ["caster", false],
            ["breaker", false],
            ["runner", false],
        ];
        for (const [threat, holds] of cases)
            expect(isGapAfter(threat)).toBe(holds);
    });

    it("lets a due threat out only once both the cap and the gap allow it", () => {
        //  [bodies alive of a cap of 8, now against a gap that runs to 34,
        //  released]
        const cases: [number, number, boolean][] = [
            [8, 40, false],
            [7, 30, false],
            [8, 30, false],
            [7, 34, true],
        ];
        for (const [living, now, released] of cases)
            expect(
                isThreatReleaseDue(
                    { ...waveOf(20, 4, 12), threatAtSeconds: 34 },
                    4,
                    living,
                    8,
                    now,
                ),
            ).toBe(released);
    });

    it("holds a threat that is due until the gap after a flame-biter runs out", () => {
        //  [earliest second for the next threat, now, released]
        const cases: [number, number, boolean][] = [
            //  None out yet this wave.
            [-1, 0, true],
            //  The last came at 20 with a 14 s gap.
            [34, 30, false],
            [34, 33.9, false],
            [34, 34, true],
            [34, 40, true],
        ];
        for (const [threatAtSeconds, now, released] of cases)
            expect(
                isThreatReleaseDue(
                    { ...waveOf(20, 4, 12), threatAtSeconds },
                    4,
                    3,
                    8,
                    now,
                ),
            ).toBe(released);
    });
});

describe("a stream's clock", () => {
    it("keeps its own time across a release the room's births held, however late", () => {
        expect(readNextRelease(10, 2.5)).toBe(12.5);
    });

    it("counts its next release from the moment a place freed, whatever holds that birth after it", () => {
        const wave = { releaseAtSeconds: 10, isCapHeld: true };
        markPlaceFreed(wave, 13);
        expect(wave).toEqual({ releaseAtSeconds: 13, isCapHeld: false });
        //  A busy tick holds the birth on: the stamp stays the place's.
        markPlaceFreed(wave, 14);
        expect(wave.releaseAtSeconds).toBe(13);
        expect(readNextRelease(wave.releaseAtSeconds, 2.5)).toBe(15.5);
    });
});
