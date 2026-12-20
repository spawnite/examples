import { describe, expect, it } from "vitest";
import {
    DogMood,
    moodTuning,
    startMood,
    updateMood,
    type MoodSignals,
} from "../../src/farm/dogMood";

const calm: MoodSignals = {
    isStepWon: false,
    awaySpeed: 0,
    isThreatened: false,
};

/** The moods read every tenth of a second from `from` to `to`, with the
 *  signals `at` gives for each second. */
function play(
    mood: ReturnType<typeof startMood>,
    from: number,
    to: number,
    at: (seconds: number) => Partial<MoodSignals>,
) {
    const read: DogMood[] = [];
    for (
        let tick = Math.round(from * 10);
        tick <= Math.round(to * 10);
        tick += 1
    ) {
        const seconds = tick / 10;
        read.push(updateMood(mood, { ...calm, ...at(seconds) }, seconds));
    }
    return read;
}

describe("the guide dog's mood", () => {
    it("is glad for a short stretch after a step is won, then calm", () => {
        const mood = startMood();
        expect(updateMood(mood, { ...calm, isStepWon: true }, 10)).toBe(
            DogMood.Happy,
        );
        const after = play(
            mood,
            10.1,
            10 + moodTuning.happySeconds + 1,
            () => ({}),
        );
        expect(after.slice(0, 10)).toEqual(Array(10).fill(DogMood.Happy));
        expect(after.at(-1)).toBe(DogMood.Calm);
    });

    it("turns sad only when the player keeps walking away from the goal", () => {
        const mood = startMood();
        const brief = play(mood, 0, moodTuning.sadAfterSeconds - 0.3, () => ({
            awaySpeed: 3,
        }));
        expect(brief).not.toContain(DogMood.Sad);
        play(mood, 3, 4, () => ({}));
        const kept = play(
            mood,
            5,
            5 + moodTuning.sadAfterSeconds + 0.2,
            () => ({
                awaySpeed: 3,
            }),
        );
        expect(kept.at(-1)).toBe(DogMood.Sad);
    });

    it("stays sad long enough to read when the player turns back at once, then calms", () => {
        const mood = startMood();
        play(mood, 0, moodTuning.sadAfterSeconds + 0.2, () => ({
            awaySpeed: 3,
        }));
        const start = moodTuning.sadAfterSeconds + 0.3;
        const back = play(
            mood,
            start,
            start + moodTuning.leastSeconds + 1,
            () => ({}),
        );
        expect(back.slice(0, moodTuning.leastSeconds * 10 - 5)).toEqual(
            Array(moodTuning.leastSeconds * 10 - 5).fill(DogMood.Sad),
        );
        expect(back.at(-1)).toBe(DogMood.Calm);
    });

    it("is scared at once when threatened, over gladness, and calms a while after", () => {
        const mood = startMood();
        updateMood(mood, { ...calm, isStepWon: true }, 1);
        expect(updateMood(mood, { ...calm, isThreatened: true }, 1.1)).toBe(
            DogMood.Scared,
        );
        const held = play(mood, 1.2, 4, () => ({ isThreatened: true }));
        expect(new Set(held)).toEqual(new Set([DogMood.Scared]));
        const after = play(
            mood,
            4.1,
            4 + moodTuning.scaredAfterSeconds + 0.2,
            () => ({}),
        );
        expect(after.slice(0, 20)).toEqual(Array(20).fill(DogMood.Scared));
        expect(after.at(-1)).toBe(DogMood.Calm);
    });

    it("never flickers while a threat comes and goes", () => {
        const mood = startMood();
        const read = play(mood, 0, 6, (seconds) => ({
            isThreatened: Math.round(seconds * 10) % 4 === 0,
        }));
        expect(new Set(read)).toEqual(new Set([DogMood.Scared]));
    });

    it("keeps its fear over a won step and over the player walking away", () => {
        const mood = startMood();
        updateMood(mood, { ...calm, isThreatened: true }, 0);
        const read = play(mood, 0.1, 3, () => ({
            isThreatened: true,
            isStepWon: true,
            awaySpeed: 3,
        }));
        expect(new Set(read)).toEqual(new Set([DogMood.Scared]));
    });

    it("plays what is left of a win's gladness once a stronger mood clears", () => {
        //  Each row: the seconds of each win, the seconds a threat or the
        //  player walking off runs over, and the mood read at each time.
        interface Row {
            wins: number[];
            threat?: [number, number];
            away?: [number, number];
            reads: [number, DogMood][];
        }
        const rows: Row[] = [
            {
                wins: [1],
                threat: [0, 0],
                reads: [
                    [2.9, DogMood.Scared],
                    [3.1, DogMood.Happy],
                    [5.9, DogMood.Happy],
                    [6.1, DogMood.Calm],
                ],
            },
            {
                wins: [1, 2],
                threat: [0, 0],
                reads: [
                    [3.1, DogMood.Happy],
                    [6.9, DogMood.Happy],
                    [7.1, DogMood.Calm],
                ],
            },
            {
                wins: [1],
                threat: [0, 5],
                reads: [
                    [7.9, DogMood.Scared],
                    [8.1, DogMood.Calm],
                ],
            },
            {
                wins: [2.5],
                away: [0, 2],
                reads: [
                    [4.4, DogMood.Sad],
                    [4.6, DogMood.Happy],
                    [7.4, DogMood.Happy],
                    [7.6, DogMood.Calm],
                ],
            },
        ];
        for (const { wins, threat, away, reads } of rows) {
            const mood = startMood();
            const isIn = (span: [number, number] | undefined, at: number) =>
                !!span && at >= span[0] - 1e-6 && at <= span[1] + 1e-6;
            const read = new Map<number, DogMood>();
            for (let tick = 0; tick <= 90; tick += 1) {
                const seconds = tick / 10;
                read.set(
                    tick,
                    updateMood(
                        mood,
                        {
                            isStepWon: wins.some(
                                (win) => Math.round(win * 10) === tick,
                            ),
                            isThreatened: isIn(threat, seconds),
                            awaySpeed: isIn(away, seconds) ? 3 : 0,
                        },
                        seconds,
                    ),
                );
            }
            for (const [at, expected] of reads)
                expect([at, read.get(Math.round(at * 10))]).toEqual([
                    at,
                    expected,
                ]);
        }
    });
});
