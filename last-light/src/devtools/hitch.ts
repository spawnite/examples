//  A page's long frames on demand, for the play check of how a hitch
//  draws: the page's own thread held, as a garbage collection or a shader
//  compile holds it, so the room runs on while the page's loop waits.

/** The page's clock, which a test replaces. */
export interface HitchClock {
    now: () => number;
    /** Runs `frame` before the page's next frame is drawn. */
    nextFrame: (frame: () => void) => void;
}

const pageClock: HitchClock = {
    now: () => performance.now(),
    nextFrame: (frame) => requestAnimationFrame(frame),
};

/** Holds the page's thread for `milliseconds`: one long frame. */
export function holdPage(milliseconds: number, clock = pageClock) {
    const until = clock.now() + milliseconds;
    //  ponytail: a busy wait, the one way a page holds its own frame; a
    //  hitch tool in the engine's devtools would serve every game.
    while (clock.now() < until) {
        /* the long frame */
    }
}

/** Holds every frame for `seconds` long enough that the page draws
 *  `framesPerSecond` frames a second, as a page that falls behind does.
 *  Resolves once the stretch ends. */
export function runSlowFrames(
    seconds: number,
    framesPerSecond: number,
    clock = pageClock,
) {
    const frameMilliseconds = 1000 / framesPerSecond;
    const end = clock.now() + seconds * 1000;
    return new Promise<void>((resolve) => {
        const frame = () => {
            const began = clock.now();
            if (began >= end) {
                resolve();
                return;
            }
            holdPage(Math.min(frameMilliseconds, end - began), clock);
            clock.nextFrame(frame);
        };
        clock.nextFrame(frame);
    });
}
