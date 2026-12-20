//  The work a room's bots may do in one tick, counted in car steps: the
//  planner's simulated steps, the tables it reads them from, the launches
//  it weighs and the keep-clear's dodge. Counted rather than timed, so the
//  same steps give the same plans in a replay.

/** The car steps a room's bots simulate in one tick, all their work
 *  together, so planning never stalls the room's tick: 1.5 to 2.5 ms at
 *  1.5 to 2.5 µs a step on this server (2026-12-02, load 32). A longer
 *  search runs on over the next ticks. */
export const tickSteps = 1000;

/** What one step of the sprung car counts as: 13 to 24 µs a step on a
 *  desktop (2026-12-03, load 50 to 85%), against about 2 µs a unit. The
 *  longest move kept then fits one tick's share. */
export const sprungStepUnits = 8;

/** The car steps a room's bots have left this tick. */
let tickStepsLeft = Infinity;
/** Every car step counted since the module loaded. */
let stepsTaken = 0;

/** Starts a tick's share of car steps for a room's bots. */
export function startPlanTick() {
    tickStepsLeft = tickSteps;
}

/** The car steps every bot has counted so far. */
export function readPlanSteps() {
    return stepsTaken;
}

/** The car steps left of this tick's share. */
export function readStepsLeft() {
    return tickStepsLeft;
}

/** Counts `steps` car steps, or work that costs as much, against the
 *  tick's share. */
export function spendSteps(steps: number) {
    stepsTaken += steps;
    tickStepsLeft -= steps;
}

/** Runs `run` with no share to keep to, as a test's whole search does,
 *  and gives the tick its share back after. */
export function runUnshared<T>(run: () => T): T {
    const share = tickStepsLeft;
    tickStepsLeft = Infinity;
    try {
        return run();
    } finally {
        tickStepsLeft = share;
    }
}
