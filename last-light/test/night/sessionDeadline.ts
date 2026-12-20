//  The first session's deadline, test/night/firstSession.page.ts's: the
//  driver ends itself under the cli's eval timeout, naming the step it
//  stood in, so a run that stalls answers its log rather than the cli's
//  "did not settle".

/** The run passed its limit; the message names the step it stood in. */
export class SessionOutOfTime extends Error {}

export interface SessionDeadlineOptions {
    /** Real seconds the run may take. */
    limitSeconds: number;
    /** The wall clock, in seconds. */
    readWallSeconds(): number;
    /** The world's clock, in game seconds. */
    readGameSeconds(): number;
}

export interface SessionDeadline {
    /** Marks the step the run stands in from now. */
    enter(step: string): void;
    /** Throws `SessionOutOfTime` past the limit. */
    check(): void;
    /** A pause that throws past the limit, before it and after it. */
    wait(milliseconds: number): Promise<void>;
    /** Rejects with `SessionOutOfTime` once the limit passes, checked
     *  each second, for a race with a run whose await never pauses. */
    expire(): Promise<never>;
    /** Stops the expiry's checks, for a run that ended in time. */
    stop(): void;
}

const startStep = "the start";

export function createSessionDeadline({
    limitSeconds,
    readWallSeconds,
    readGameSeconds,
}: SessionDeadlineOptions): SessionDeadline {
    const wallStart = readWallSeconds();
    const gameStart = readGameSeconds();
    let step = startStep;
    let stepAt = wallStart;
    let timer: ReturnType<typeof setInterval> | undefined;
    const check = () => {
        const wall = readWallSeconds() - wallStart;
        if (wall <= limitSeconds) return;
        const game = readGameSeconds() - gameStart;
        throw new SessionOutOfTime(
            `out of time in ${step}, ${Math.round(readWallSeconds() - stepAt)} real s into the step; ${Math.round(wall)} real s and ${Math.round(game)} game s since the start, ${(game / wall).toFixed(2)} game s per real s`,
        );
    };
    return {
        enter(next) {
            step = next;
            stepAt = readWallSeconds();
        },
        check,
        async wait(milliseconds) {
            check();
            await new Promise((resolve) => setTimeout(resolve, milliseconds));
            check();
        },
        expire: () =>
            new Promise<never>((_, reject) => {
                clearInterval(timer);
                timer = setInterval(() => {
                    try {
                        check();
                    } catch (error) {
                        clearInterval(timer);
                        reject(error);
                    }
                }, 1000);
            }),
        stop: () => clearInterval(timer),
    };
}
