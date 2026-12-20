import {
    type SpriteGridClipOptions,
    type SpriteSheet,
} from "@spawnite/engine/2d";

/** The ways a figure's rows face, top to bottom: RPG Maker's order, which
 *  the reference's sheets keep too. */
const ways = ["down", "left", "right", "up"] as const;

/** A figure sheet's clips: idle, walk and run, each way. */
export type FigureClip = `${"idle" | "walk" | "run"}-${(typeof ways)[number]}`;

/** A sheet of a figure's idle and walk, a character's or a critter's. */
export type FigureSheet = SpriteSheet<FigureClip>;

//  The reference's rates: idle at 2.5 frames a second, walk at 8, and run
//  on the walk's frames at 13. An eight-frame walk cycle so takes 1 s, two
//  steps a second as a person walks, and the run about three.
const idleSeconds = 1 / 2.5;
const walkSeconds = 1 / 8;
const runSeconds = 1 / 13;

/** Seconds one cycle of an eight-frame walk lasts at the walk's rate and
 *  at the run's, which a drawn walk of any length keeps. */
export const walkCycleSeconds = {
    walk: 8 * walkSeconds,
    run: 8 * runSeconds,
} as const;

/** How a block of figure frames is laid out: 4 rows, down, left, right
 *  and up, each the idle and its second frame, then the walk's frames. */
export interface FigureClipsOptions {
    /** A walk cycle's frames a row: 8 for a drawn character, the contact,
     *  down, passing and high point on each leg; 4 for a critter. */
    walkFrames: number;
    /** The idle's pace over the reference's. */
    idleRate?: number;
    /** The sheet's frame the block starts on, such as a coat's block. */
    firstFrame?: number;
}

/** The clips of a block of figure frames: idle, walk and run each way.
 *  A character's sheet and a critter's coat share them. */
export function readFigureClips({
    walkFrames,
    idleRate = 1,
    firstFrame = 0,
}: FigureClipsOptions) {
    //  Filled for every way below, so every clip of the type is set.
    const clips = {} as Record<FigureClip, SpriteGridClipOptions>;
    ways.forEach((way, row) => {
        const first = firstFrame + row * (2 + walkFrames);
        const walk = Array.from(
            { length: walkFrames },
            (_, frame) => first + 2 + frame,
        );
        clips[`idle-${way}`] = {
            frames: [first, first + 1],
            durationSeconds: idleSeconds / idleRate,
        };
        clips[`walk-${way}`] = { frames: walk, durationSeconds: walkSeconds };
        clips[`run-${way}`] = { frames: walk, durationSeconds: runSeconds };
    });
    return clips;
}
