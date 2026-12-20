// @vitest-environment node
import { expect, it } from "vitest";
import { readArenaNumbers } from "../../src/arena/dimensions";
import {
    createLaunchOutcome,
    launchSteps,
    sweepNet,
    weighLaunch,
} from "../../src/bots/flight";
import {
    readStepsLeft,
    spendSteps,
    startPlanTick,
    tickSteps,
} from "../../src/bots/share";
import { tuningDefaults } from "../../src/tuning/defaults";

//  A weighed launch counts against the bots' share of the tick no more
//  than the steps a search reserves for it.

it("keeps a launch that flies to the weighing's horizon within its reserve", () => {
    //  Under the least gravity, a launch straight up stays aloft past the
    //  8 s the weighing steps.
    const tuning = { ...tuningDefaults, ballGravity: 1, ballDrag: 0 };
    startPlanTick();
    spendSteps(tickSteps - launchSteps);
    const outcome = weighLaunch(
        5,
        3,
        0,
        0,
        5,
        0,
        tuning,
        readArenaNumbers(tuning),
        createLaunchOutcome(),
    );
    expect(outcome.landSeconds).toBeCloseTo(8, 5);
    expect(readStepsLeft()).toBeGreaterThanOrEqual(0);
});

it("calls a launch netted only where it meets the net wall before it crosses", () => {
    //  The rows are worked by hand for a 0.9 m ball over a 3.5 m net wall.
    const tuning = {
        ...tuningDefaults,
        ballRadius: 0.9,
        ballGravity: 5,
        netHeight: 3.5,
    };
    const arena = readArenaNumbers(tuning);
    const weigh = (
        from: [number, number, number],
        velocity: [number, number, number],
    ) => {
        startPlanTick();
        return weighLaunch(
            ...from,
            ...velocity,
            tuning,
            arena,
            createLaunchOutcome(),
        );
    };
    //  Flat into the net wall from 6 m: netted, also at a speed that
    //  carries it through the wall's width inside one tick.
    expect(weigh([6, 2, 0], [-22, 2, 0]).isNetted).toBe(true);
    const through = weigh([1.2, 2, 0], [-90, 0, 0]);
    expect(through.isNetted).toBe(true);
    expect(through.landSign).toBe(1);
    //  Over the net, off the far end wall and back into the net's far face:
    //  a legal return, not netted.
    const over = weigh([-3, 5, 0], [35, 6, 0]);
    expect(over.clearance).toBeGreaterThan(0);
    expect(over.isNetted).toBe(false);
    //  Down onto the net's top before it crosses: netted.
    expect(weigh([0.05, 5, 0], [0, -2, 0]).isNetted).toBe(true);
    //  Beside the top edge moving away, and rising past the rounded edge:
    //  the ball never meets the net, as the room's sphere sweep finds.
    expect(weigh([-0.85, 4.41, 0], [-6, -0.8, 0]).isNetted).toBe(false);
    const past = weigh([-1.05, 4.25, 0], [7, 4, 0]);
    expect(past.isNetted).toBe(false);
    expect(past.landSign).toBe(1);
    //  A graze of the rounded edge that starts and ends inside one tick,
    //  clear of the edge at both ends: netted, as the room's sweep meets it.
    expect(weigh([-0.75, 4.13, 0], [28, 19, 0]).isNetted).toBe(true);
});

it("sweeps the net wall's faces, top and rounded edges as the room does", () => {
    const radius = 0.9;
    const face = 0.1;
    const height = 3.5;
    const contact = { fraction: -1, normalX: 0, normalY: 0 };
    const sweep = (from: [number, number], by: [number, number]) =>
        sweepNet(...from, ...by, radius, face, height, contact)
            ? [
                  Number(contact.fraction.toFixed(3)),
                  Number(contact.normalX.toFixed(3)),
                  Number(contact.normalY.toFixed(3)),
              ]
            : null;
    //  Into the near face below the top.
    expect(sweep([-3, 2], [4, 0])).toEqual([0.5, -1, 0]);
    //  Down onto the top between the faces.
    expect(sweep([0, 6], [0, -2])).toEqual([0.8, 0, 1]);
    //  Across the plane under the top inside one move: the near face.
    expect(sweep([-2, 2], [4, 0])).toEqual([0.25, -1, 0]);
    //  Into the rounded edge from beside and above it, leaving it clear
    //  again by the move's end.
    const graze = sweep([-0.75, 4.13], [28 / 60, 19 / 60]);
    expect(graze?.[0]).toBeLessThan(0.1);
    expect(graze?.[1]).toBeLessThan(0);
    expect(graze?.[2]).toBeGreaterThan(0);
    //  Over the top, and away from a face it starts against.
    expect(sweep([-3, 6], [6, 0])).toBeNull();
    expect(sweep([-1, 2], [-0.5, 0])).toBeNull();
    //  Starting against the face and moving into it: met at once.
    expect(sweep([-0.95, 2], [0.5, 0])).toEqual([0, -1, 0]);
});
