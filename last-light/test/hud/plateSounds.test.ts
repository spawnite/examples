// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emberTake } from "@spawnite/assets/sounds";
import { BeatKind, type PlateBeat } from "../../src/hud/plateBeats";
import {
    readBeatSounds,
    resultLevelSound,
    resultRowSound,
    resultUnlockSound,
} from "../../src/hud/plateSounds";

//  Each beat of the result plate sounds as it lands: a dry knock for a
//  row, a little higher each row, a lower one for a total, the embers
//  taken for the pay, the bell for the level, and a tink for each thing
//  it opened. A lost night's rows knock quietly and nothing else sounds.

const beat = (kind: BeatKind, index = 0): PlateBeat => ({
    kind,
    index,
    atMs: 0,
    countMs: 0,
});

const held = { isHeld: true, isRaised: true };

describe("the result plate's sounds", () => {
    it("knocks each row a little higher than the last, up to a ceiling, and each total lower than any row", () => {
        const pitches = [0, 1, 2, 7, 20].map(
            (index) => readBeatSounds(beat(BeatKind.Row, index), held)[0],
        );
        expect(pitches.every((sound) => sound?.url === resultRowSound)).toBe(
            true,
        );
        const [first, second, third, eighth, far] = pitches.map(
            (sound) => sound?.pitch ?? 0,
        );
        expect(second).toBeGreaterThan(first);
        expect(third).toBeGreaterThan(second);
        expect(far).toBe(eighth);
        const [total] = readBeatSounds(beat(BeatKind.Total, 3), held);
        expect(total.url).toBe(resultRowSound);
        expect(total.pitch).toBeLessThan(first);
    });

    it("takes the embers for the pay, rings the bell for the level, softer for a level held again, and tinks for each thing opened", () => {
        expect(
            readBeatSounds(beat(BeatKind.Pay), held).map(({ url }) => url),
        ).toContain(emberTake);
        const [rise] = readBeatSounds(beat(BeatKind.Level), held);
        const [again] = readBeatSounds(beat(BeatKind.Level), {
            isHeld: true,
            isRaised: false,
        });
        expect([rise.url, again.url]).toEqual([
            resultLevelSound,
            resultLevelSound,
        ]);
        expect(again.volume).toBeLessThan(rise.volume);
        const tinks = [0, 1].map(
            (index) => readBeatSounds(beat(BeatKind.Unlock, index), held)[0],
        );
        expect(tinks.map(({ url }) => url)).toEqual([
            resultUnlockSound,
            resultUnlockSound,
        ]);
        expect(tinks[1].pitch).toBeGreaterThan(tinks[0].pitch);
        expect(readBeatSounds(beat(BeatKind.Action), held)).toEqual([]);
    });

    it("knocks a lost night's rows and totals quietly and sounds nothing else", () => {
        const lost = { isHeld: false, isRaised: false };
        const [rowSound] = readBeatSounds(beat(BeatKind.Row), lost);
        const [heldRow] = readBeatSounds(beat(BeatKind.Row), held);
        expect(rowSound.volume).toBeLessThan(heldRow.volume);
        expect(readBeatSounds(beat(BeatKind.Total), lost)).toHaveLength(1);
        for (const kind of [BeatKind.Pay, BeatKind.Level, BeatKind.Action])
            expect(readBeatSounds(beat(kind), lost)).toEqual([]);
    });
});
