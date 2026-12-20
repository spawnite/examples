// @vitest-environment node
import { courseFinish, pickup } from "@spawnite/assets/sounds";
import { describe, expect, it } from "vitest";
import {
    PracticeCue,
    practiceFiles,
    readPracticeSound,
} from "../../src/sound/practiceCues";

//  Which file each practice reward plays, how loud and at what pitch: a
//  ring's chime climbing a major scale with each ring passed, the circuit's
//  finish and a lesson's step.

/** A semitone's pitch ratio. */
const semitone = (steps: number) => 2 ** (steps / 12);

describe("a practice reward's sound", () => {
    it.each([
        [0, 0],
        [1, 2],
        [2, 4],
        [3, 5],
        [4, 7],
        [5, 9],
        [6, 11],
        [7, 12],
        [8, 12],
        [30, 12],
    ])("plays ring %i's chime %i semitones over the first's", (ring, steps) => {
        const sound = readPracticeSound(PracticeCue.RingCleared, ring);
        expect(sound.url).toBe(pickup);
        expect(sound.pitch).toBeCloseTo(semitone(steps), 10);
    });

    it("plays a ring counted below zero, or not as a number, as the first", () => {
        for (const ring of [-2, Number.NaN, Infinity, -Infinity])
            expect(readPracticeSound(PracticeCue.RingCleared, ring).pitch).toBe(
                1,
            );
        expect(readPracticeSound(PracticeCue.RingCleared, 2.7).pitch).toBe(
            semitone(4),
        );
    });

    it("asks a ring passed for its ring, and nothing else for one", () => {
        // @ts-expect-error A ring passed names its ring.
        readPracticeSound(PracticeCue.RingCleared);
        // @ts-expect-error A lesson's step names none.
        readPracticeSound(PracticeCue.LessonStep, 5);
    });

    it("plays a ring's and a lesson step's chime 9.5 dB under its file, 3 dB under the heavy hit's", () => {
        for (const sound of [
            readPracticeSound(PracticeCue.RingCleared, 0),
            readPracticeSound(PracticeCue.LessonStep),
        ])
            expect(sound.volume).toBeCloseTo(10 ** (-9.5 / 20), 10);
    });

    it("plays a lesson's step as the chime at its own pitch", () => {
        expect(readPracticeSound(PracticeCue.LessonStep)).toEqual({
            url: pickup,
            volume: 10 ** (-9.5 / 20),
            pitch: 1,
        });
    });

    it("plays the circuit's finish as its own file at its level", () => {
        expect(readPracticeSound(PracticeCue.CourseFinished)).toEqual({
            url: courseFinish,
            volume: 1,
            pitch: 1,
        });
    });

    it("lists every reward's file to load, once each", () => {
        expect(practiceFiles).toEqual([pickup, courseFinish]);
    });

    it("loads the file each reward plays", () => {
        const played = [
            readPracticeSound(PracticeCue.RingCleared, 3),
            readPracticeSound(PracticeCue.CourseFinished),
            readPracticeSound(PracticeCue.LessonStep),
        ];
        for (const { url } of played) expect(practiceFiles).toContain(url);
        expect(played).toHaveLength(Object.values(PracticeCue).length);
    });
});
