import { expect, it } from "vitest";
import { placeBatch, type WorkHours } from "../../src/farm/workHours";

//  A 400 s day with a morning shift, a break from 100 s to 150 s, and an
//  afternoon shift to 300 s, then the night.
const hours: WorkHours = {
    dayShifts: [
        { startSeconds: 0, endSeconds: 100 },
        { startSeconds: 150, endSeconds: 300 },
    ],
    daySeconds: 400,
};

it("lands a batch ready inside a shift when it is ready, its growth on elapsed time", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 0,
            labourSeconds: 20,
            readySeconds: 50,
        }),
    ).toEqual({ labourEndSeconds: 20, readyAtSeconds: 70, landSeconds: 70 });
});

it("lands a crop that ripens in the break at the next shift's start", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 0,
            labourSeconds: 20,
            readySeconds: 100,
        }).landSeconds,
    ).toBe(150);
});

it("lands a bake that finishes unattended in the night at the next morning's shift", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 250,
            labourSeconds: 40,
            readySeconds: 100,
        }).landSeconds,
    ).toBe(400);
});

it("finishes labour that ends within one step past a shift's end there, as live play finishes the act under way", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 95,
            labourSeconds: 6,
            readySeconds: 0,
            longestStepSeconds: 6,
        }),
    ).toEqual({ labourEndSeconds: 101, readyAtSeconds: 101, landSeconds: 101 });
});

it("pauses labour that runs more than one step past a shift's end and takes it up at the next shift", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 90,
            labourSeconds: 20,
            readySeconds: 5,
            longestStepSeconds: 6,
        }),
    ).toEqual({ labourEndSeconds: 160, readyAtSeconds: 165, landSeconds: 165 });
});

it("finishes labour past a later day's last shift by one step rather than skip that day whole", () => {
    //  250 s of shifts a day: 503 s from 0 leaves 153 s for the second
    //  day's afternoon, 3 s past its 150 s.
    expect(
        placeBatch(hours, {
            labourFromSeconds: 0,
            labourSeconds: 503,
            readySeconds: 0,
            longestStepSeconds: 6,
        }).labourEndSeconds,
    ).toBe(400 + 150 + 153);
});

it("starts labour asked for outside the shifts at the next shift, the next day's where the night holds none", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 320,
            labourSeconds: 30,
            readySeconds: 0,
        }).landSeconds,
    ).toBe(430);
});

it("carries labour longer than a day's shifts through the whole days it fills", () => {
    //  250 s of shifts a day: 700 s of labour from 0 fills two days and
    //  200 s of the third's.
    expect(
        placeBatch(hours, {
            labourFromSeconds: 0,
            labourSeconds: 700,
            readySeconds: 0,
        }).landSeconds,
    ).toBe(800 + 250);
});

it("starts a bake once the oven is free, though the batch's labour ended sooner", () => {
    //  A long gather, then a short one: the second batch waits on the oven
    //  the first holds until it lands, at 100 s.
    expect(
        placeBatch(null, {
            labourFromSeconds: 70,
            stationFreeSeconds: 100,
            labourSeconds: 12,
            readySeconds: 30,
        }),
    ).toEqual({ labourEndSeconds: 82, readyAtSeconds: 130, landSeconds: 130 });
});

it("keeps a batch whose labour ends after the oven frees on its own labour", () => {
    expect(
        placeBatch(null, {
            labourFromSeconds: 12,
            stationFreeSeconds: 42,
            labourSeconds: 70,
            readySeconds: 30,
        }),
    ).toEqual({ labourEndSeconds: 82, readyAtSeconds: 112, landSeconds: 112 });
});

it("works every second where the villager keeps no hours", () => {
    expect(
        placeBatch(null, {
            labourFromSeconds: 320,
            labourSeconds: 30,
            readySeconds: 100,
        }),
    ).toEqual({ labourEndSeconds: 350, readyAtSeconds: 450, landSeconds: 450 });
});

it("never lands a batch for a villager with no shift in the day", () => {
    expect(
        placeBatch(
            { dayShifts: [], daySeconds: 400 },
            { labourFromSeconds: 0, labourSeconds: 10, readySeconds: 10 },
        ).landSeconds,
    ).toBe(Infinity);
});

it("walks back from the post at the next shift's start for a batch ready in the break", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 70,
            labourSeconds: 10,
            readySeconds: 40,
            returnSeconds: 6,
        }).landSeconds,
    ).toBe(156);
});

it("finishes a walk back that starts inside a shift past its end, as live play finishes the order under way", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 50,
            labourSeconds: 10,
            readySeconds: 37,
            returnSeconds: 6,
        }).landSeconds,
    ).toBe(103);
});

it("walks back whole at the next shift for a batch ready as the shift ends", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 50,
            labourSeconds: 10,
            readySeconds: 40,
            returnSeconds: 6,
        }).landSeconds,
    ).toBe(156);
});

it("reads a shift's fractional end on a later day as closed, a second's rounding aside", () => {
    const fractional: WorkHours = {
        dayShifts: [
            { startSeconds: 0, endSeconds: 160.1 },
            { startSeconds: 300, endSeconds: 500 },
        ],
        daySeconds: 1200,
    };
    expect(
        placeBatch(fractional, {
            labourFromSeconds: 1340,
            labourSeconds: 10,
            readySeconds: 10.1,
            returnSeconds: 6,
        }).landSeconds,
    ).toBe(1506);
    expect(
        placeBatch(fractional, {
            labourFromSeconds: 1340,
            labourSeconds: 10,
            readySeconds: 9.1,
            returnSeconds: 6,
        }).landSeconds,
    ).toBeCloseTo(1365.1);
});

it("walks back from the post for a batch ready after the shift reopens, no longer than its wait", () => {
    expect(
        placeBatch(hours, {
            labourFromSeconds: 70,
            labourSeconds: 10,
            readySeconds: 75,
            returnSeconds: 6,
        }).landSeconds,
    ).toBe(161);
    expect(
        placeBatch(hours, {
            labourFromSeconds: 150,
            labourSeconds: 10,
            readySeconds: 4,
            returnSeconds: 6,
        }).landSeconds,
    ).toBe(168);
});

it("puts a batch from idle whose fetch ends past a shift into its station at the next shift, after the walk back", () => {
    //  The fetch starts a second before the break and finishes past it,
    //  as live play finishes the act under way, but no put-in follows it.
    expect(
        placeBatch(hours, {
            labourFromSeconds: 99,
            labourSeconds: 20,
            fillSeconds: 4,
            readySeconds: 30,
            longestStepSeconds: 5,
            returnSeconds: 3,
            landingSeconds: 2,
        }),
    ).toEqual({ labourEndSeconds: 153, readyAtSeconds: 183, landSeconds: 188 });
});

it("collects a batch from idle ready outside every shift at the next one, after the walk back", () => {
    //  The bake comes ready in the night.
    expect(
        placeBatch(hours, {
            labourFromSeconds: 280,
            labourSeconds: 30,
            fillSeconds: 5,
            readySeconds: 30,
            longestStepSeconds: 5,
            returnSeconds: 3,
            landingSeconds: 2,
        }),
    ).toEqual({ labourEndSeconds: 285, readyAtSeconds: 315, landSeconds: 405 });
});
