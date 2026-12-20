// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    isBallPlaceable,
    isInsideCourt,
    readArenaNumbers,
} from "../../src/arena/dimensions";
import { readCurveRadius } from "../../src/arena/surface";
import { readCarStance } from "../../src/car/car";
import { fitHangDrill, hangRunUp } from "../../src/practice/drills";
import { tuningDefaults, tuningEntries } from "../../src/tuning/defaults";
import { measureClearance } from "./courtClearance";

//  The hanging-ball drill's fit of its car and ball to a court, as a pure
//  decision: a table of courts, the wide shot to either side, then every
//  corner of the keys' ranges, each checked against the court's own
//  collision boxes.

const { footprintRadius } = readCarStance(tuningDefaults);

function fit(keys: Partial<typeof tuningDefaults>, askedZ = 0) {
    const tuning = { ...tuningDefaults, ...keys };
    const court = readArenaNumbers(tuning);
    return {
        court,
        radius: tuning.ballRadius,
        askedZ,
        ...fitHangDrill({ court, tuning, footprintRadius, askedZ }),
    };
}

/** The fit is fair: the car on the flat floor on the centre line, the
 *  ball over the floor and clear of every box, in front of the car on the
 *  same half and to the side asked, no farther, and the whole run-up kept
 *  unless the ball sits at the net's clearance. */
function expectFair({
    court,
    radius,
    askedZ,
    car,
    ball,
}: ReturnType<typeof fit>) {
    expect(isInsideCourt(court, car.x, car.z, footprintRadius)).toBe(true);
    expect(ball.y).toBeGreaterThanOrEqual(radius);
    const at = new Vector3(ball.x, ball.y, ball.z);
    expect(measureClearance(court, at)).toBeGreaterThanOrEqual(radius);
    if (readCurveRadius(court) > 0)
        expect(isBallPlaceable(court, at, radius)).toBe(true);
    expect(Math.sign(ball.x)).toBe(Math.sign(car.x));
    expect(car.z).toBe(0);
    expect(ball.z * askedZ).toBeGreaterThanOrEqual(0);
    expect(Math.abs(ball.z)).toBeLessThanOrEqual(Math.abs(askedZ));
    const runUp = Math.abs(car.x) - Math.abs(ball.x);
    expect(runUp).toBeGreaterThanOrEqual(footprintRadius + radius);
    const netClear = court.netThickness / 2 + radius;
    if (Math.abs(ball.x) > netClear + 1e-9)
        expect(runUp).toBeCloseTo(hangRunUp, 6);
}

describe("the hanging ball's fit", () => {
    it("flags a ball held inside a wide top edge, so its clearance check can fail", () => {
        //  A high ball 3 m from a short court's end, under a low roof.
        const court = {
            ...readArenaNumbers(tuningDefaults),
            length: 32,
            roofHeight: 10,
            topEdge: 6,
            curveRadius: 0,
        };
        expect(
            measureClearance(court, new Vector3(-12.9913, 8, 0)),
        ).toBeLessThan(tuningDefaults.ballRadius);
    });

    it.for([
        {
            name: "the defaults",
            keys: {},
            car: -14,
            ball: { x: -4, y: tuningDefaults.drillHangHeight },
        },
        {
            name: "a far ball on the default court",
            keys: { drillHangFromNet: 20 },
            car: -30,
            ball: { x: -20, y: tuningDefaults.drillHangHeight },
        },
        {
            name: "the orange half",
            keys: { practiceSpawnX: 14 },
            car: 14,
            ball: { x: 4, y: tuningDefaults.drillHangHeight },
        },
        {
            name: "the lowest height under the largest ball",
            keys: { drillHangHeight: 1, ballRadius: 1.5 },
            car: -14,
            ball: { x: -4, y: 1.5 },
        },
    ] as const)("places $name", ({ keys, car, ball }) => {
        const fitted = fit(keys);
        expect(fitted.car).toEqual({ x: car, z: 0 });
        expect(fitted.ball.x).toBeCloseTo(ball.x, 9);
        expect(fitted.ball.y).toBe(ball.y);
        expect(fitted.ball.z).toBe(0);
        expectFair(fitted);
    });

    it.for([
        { name: "the default court", keys: {} },
        {
            name: "the shortest, narrowest court",
            keys: { arenaLength: 32, arenaWidth: 30 },
        },
        { name: "the orange half", keys: { practiceSpawnX: 14 } },
    ] as const)(
        "hangs the wide shot its whole default to either side on $name",
        ({ keys }) => {
            for (const sign of [1, -1]) {
                const askedZ = sign * tuningDefaults.drillHangWideZ;
                const fitted = fit(keys, askedZ);
                expect(fitted.ball.z).toBe(askedZ);
                expect(fitted.ball.x).toBe(fit(keys).ball.x);
                expectFair(fitted);
            }
        },
    );

    it("brings the wide shot in where the side wall's foot curve leaves no room for it", () => {
        const keys = { arenaWidth: 30, curveRadius: 6 };
        const fitted = fit(keys, tuningEntries.drillHangWideZ.max);
        expect(fitted.ball.z).toBeGreaterThan(0);
        expect(fitted.ball.z).toBeLessThan(tuningEntries.drillHangWideZ.max);
        expectFair(fitted);
    });

    it.for([
        {
            name: "a far ball on the shortest court",
            keys: { arenaLength: 32, drillHangFromNet: 20 },
        },
        {
            name: "a high ball by a wide top edge on the shortest court",
            keys: {
                arenaLength: 32,
                roofHeight: 10,
                topEdge: 6,
                curveRadius: 0,
                drillHangFromNet: 17,
                drillHangHeight: 8,
            },
        },
    ] as const)(
        "keeps the whole run-up and brings the ball in for $name",
        ({ keys }) => {
            const fitted = fit(keys);
            expect(Math.abs(fitted.ball.x)).toBeLessThan(keys.drillHangFromNet);
            expect(
                Math.abs(fitted.car.x) - Math.abs(fitted.ball.x),
            ).toBeCloseTo(hangRunUp, 6);
            expectFair(fitted);
        },
    );

    it("shortens the run-up only where the floor ends short of it past the net", () => {
        const fitted = fit({
            arenaLength: 32,
            curveRadius: 6,
            netThickness: 1,
            ballRadius: 1.5,
            drillHangFromNet: 1,
        });
        expect(Math.abs(fitted.ball.x)).toBeCloseTo(0.5 + 1.5, 9);
        expect(Math.abs(fitted.car.x) - Math.abs(fitted.ball.x)).toBeLessThan(
            hangRunUp,
        );
        expectFair(fitted);
    });

    //  Every corner of the ranges of the keys that move the ball or bound it.
    const corners = (
        [
            "arenaLength",
            "arenaWidth",
            "roofHeight",
            "topEdge",
            "cornerCut",
            "curveRadius",
            "netThickness",
            "ballRadius",
            "drillHangHeight",
            "drillHangFromNet",
            "drillHangWideZ",
        ] as const
    ).reduce<Record<string, number>[]>(
        (rows, key) =>
            rows.flatMap((row) => [
                { ...row, [key]: tuningEntries[key].min },
                { ...row, [key]: tuningEntries[key].max },
            ]),
        [{}],
    );

    it(`fits all ${corners.length} corners of the keys' ranges`, () => {
        for (const row of corners) {
            const tuning = { ...tuningDefaults, ...row };
            const court = readArenaNumbers(tuning);
            const askedZ = tuning.drillHangWideZ;
            const fitted = {
                court,
                radius: tuning.ballRadius,
                askedZ,
                ...fitHangDrill({ court, tuning, footprintRadius, askedZ }),
            };
            try {
                expectFair(fitted);
            } catch (error) {
                throw new Error(`At ${JSON.stringify(row)}: ${String(error)}`, {
                    cause: error,
                });
            }
        }
    });
});
