import { courseFinish, pickup } from "@spawnite/assets/sounds";

//  The practice's rewards as the page hears them: a flight course's ring
//  passed, its circuit finished and a lesson's step done. The ring's chime
//  climbs a major scale with each ring of the run, so a clean run rises to
//  its finish.

/** A reward of the practice. */
export enum PracticeCue {
    RingCleared = "ring-cleared",
    CourseFinished = "course-finished",
    LessonStep = "lesson-step",
}

/** One reward's play: its file, its volume, 1 being the file as recorded,
 *  and how fast it plays. */
export interface PracticeSound {
    url: string;
    volume: number;
    pitch: number;
}

/** The library's pickup chime's loudest 400 ms reads -17.6 LUFS, so 9.5 dB
 *  down puts it 3 dB under the heavy hit's file: a reward that never covers
 *  a hit. The finish's file is cut at a point's level, 1 dB under it. */
const chimeLevel = -9.5;

/** Semitones over the first ring's chime each ring plays at: up a major
 *  scale to the octave, where the rest of a long run holds. */
const ringSteps = [0, 2, 4, 5, 7, 9, 11, 12];

/** Each reward's file, the one record playback and preload both read. */
const practiceFileOf: Readonly<Record<PracticeCue, string>> = {
    [PracticeCue.RingCleared]: pickup,
    [PracticeCue.CourseFinished]: courseFinish,
    [PracticeCue.LessonStep]: pickup,
};

/** Every practice reward's file, once each, to load with the court's. */
export const practiceFiles: readonly string[] = [
    ...new Set(Object.values(practiceFileOf)),
];

/** A practice reward other than a ring passed, which names no ring. */
type PlainPracticeCue = Exclude<PracticeCue, PracticeCue.RingCleared>;

/** The sound of a ring passed, `ring` counting the course's rings from 0
 *  for the first: a ring the course has not counted, below 0 or not a
 *  number, sounds as the first. */
export function readPracticeSound(
    cue: PracticeCue.RingCleared,
    ring: number,
): PracticeSound;
/** The sound of a course's finish or a lesson's step. */
export function readPracticeSound(cue: PlainPracticeCue): PracticeSound;
export function readPracticeSound(cue: PracticeCue, ring = 0): PracticeSound {
    const url = practiceFileOf[cue];
    if (cue === PracticeCue.CourseFinished) return { url, volume: 1, pitch: 1 };
    const volume = 10 ** (chimeLevel / 20);
    if (cue === PracticeCue.LessonStep) return { url, volume, pitch: 1 };
    const counted = Number.isFinite(ring) ? Math.floor(ring) : 0;
    const step =
        ringSteps[Math.min(Math.max(counted, 0), ringSteps.length - 1)];
    return { url, volume, pitch: 2 ** (step / 12) };
}
