//  A page's one deadline, which every waiter sees alike: one that waits
//  before it has passed runs as it passes, and one that comes after runs at
//  once.

/** One deadline, armed once, and the waiters it starts. */
export interface StartDeadline {
    /** Starts the wait, once: a later call keeps the first deadline. */
    arm(): void;
    /** Runs `run` once the deadline has passed, at once where it has.
     *  Answers what lets it go unrun. */
    wait(run: () => void): () => void;
}

/** A deadline `seconds` after its first `arm`. */
export function createStartDeadline(seconds: number): StartDeadline {
    let isArmed = false;
    let hasPassed = false;
    const waiting = new Set<() => void>();
    return {
        arm() {
            if (isArmed) return;
            isArmed = true;
            setTimeout(() => {
                hasPassed = true;
                for (const run of waiting) run();
                waiting.clear();
            }, seconds * 1000);
        },
        wait(run) {
            if (hasPassed) {
                run();
                return () => undefined;
            }
            //  Its own entry, so one function given twice is two waiters.
            const entry = () => run();
            waiting.add(entry);
            return () => {
                waiting.delete(entry);
            };
        },
    };
}
