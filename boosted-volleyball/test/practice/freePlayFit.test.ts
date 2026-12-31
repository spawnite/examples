// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isBallPlaceable,
    isInsideCourt,
    readArenaNumbers,
} from "../../src/arena/dimensions";
import { readCurveRadius } from "../../src/arena/surface";
import {
    fitFreePlay,
    freePlayBallAhead,
    readBallHold,
} from "../../src/ball/ball";
import { readCarStance } from "../../src/car/car";
import { tuningDefaults, tuningEntries } from "../../src/tuning/defaults";
import { measureClearance } from "./courtClearance";

//  Free play's car and ball fitted to a court together, as a pure
//  decision: a table of courts and spawns, then every corner of the ranges
//  of the keys that move or bound them, each against the court's own
//  collision boxes.

const { footprintRadius } = readCarStance(tuningDefaults);

function fit(keys: Partial<typeof tuningDefaults>) {
    const tuning = { ...tuningDefaults, ...keys };
    const court = readArenaNumbers(tuning);
    return {
        court,
        radius: tuning.ballRadius,
        ...fitFreePlay(court, tuning, footprintRadius),
    };
}

/** The fit is fair: the car on the flat floor and clear of the net, the
 *  ball over the floor and clear of every box, straight ahead of the car
 *  towards the net on its line, `freePlayBallAhead` ahead unless the net's
 *  clearance shortens it, and never touching the car. A curved shell's
 *  own fit may move the ball a few centimetres in from that. */
function expectFair({ court, radius, car, ball }: ReturnType<typeof fit>) {
    expect(isInsideCourt(court, car.x, car.z, footprintRadius)).toBe(true);
    expect(Math.abs(car.x)).toBeGreaterThanOrEqual(
        court.netThickness / 2 + footprintRadius,
    );
    expect(ball.y).toBeGreaterThanOrEqual(radius);
    expect(measureClearance(court, ball)).toBeGreaterThanOrEqual(radius);
    if (readCurveRadius(court) > 0)
        expect(isBallPlaceable(court, ball, radius)).toBe(true);
    expect(Math.sign(ball.x)).toBe(Math.sign(car.x));
    //  A curved court's shell may nudge the ball a few centimetres in.
    expect(Math.abs(ball.z - car.z)).toBeLessThan(0.1);
    const ahead = Math.abs(car.x) - Math.abs(ball.x);
    expect(ahead).toBeGreaterThanOrEqual(footprintRadius + radius - 1e-9);
    const netClear = court.netThickness / 2 + radius;
    if (Math.abs(ball.x) > netClear + 1e-9)
        expect(Math.abs(ahead - freePlayBallAhead)).toBeLessThan(0.1);
}

describe("free play's fit", () => {
    it("holds the ball at the serve's height or clear of the shell, 7 m straight ahead of the default spawn, as the hold every caller reads", () => {
        const fitted = fit({});
        expect(fitted.car).toEqual({ x: -14, z: 0 });
        for (const ball of [fitted.ball, readBallHold(tuningDefaults)]) {
            expect(ball.x).toBe(-7);
            expect(ball.z).toBe(0);
            // The curved court keeps a centimetre clear of the sand.
            expect(ball.y).toBe(
                Math.max(
                    tuningDefaults.serveBallHeight,
                    tuningDefaults.ballRadius + 0.01,
                ),
            );
            expect(ball.y).toBeGreaterThan(tuningDefaults.ballRadius);
        }
        expectFair(fitted);
    });

    it("keeps the 1.15 m ball over 20 cm off the sand at the 1.4 m hold", () => {
        const tuning = {
            ...tuningDefaults,
            ballRadius: 1.15,
            serveBallHeight: 1.4,
        };
        for (const ball of [fit(tuning).ball, readBallHold(tuning)])
            expect(ball.y).toBeGreaterThan(tuning.ballRadius + 0.2);
    });

    it.for([
        {
            name: "a spawn past the side wall on a flat court",
            keys: { practiceSpawnZ: 40, curveRadius: 0 },
        },
        {
            name: "a spawn past the end wall",
            keys: { practiceSpawnX: -50 },
        },
        {
            name: "a spawn by a thick net under the largest ball",
            keys: { practiceSpawnX: -2, netThickness: 1, ballRadius: 1.5 },
        },
        {
            name: "a spawn off to the side by a deep corner cut",
            keys: {
                arenaLength: 32,
                arenaWidth: 30,
                cornerCut: 14,
                curveRadius: 6,
                practiceSpawnX: -50,
                practiceSpawnZ: -40,
            },
        },
    ] as const)(
        "keeps the car and ball on the court together for $name",
        ({ keys }) => {
            expectFair(fit(keys));
        },
    );

    //  Every corner of the ranges of the keys that move the car or the
    //  ball or bound them, the spawn's line at its middle too.
    const keys = [
        "arenaLength",
        "arenaWidth",
        "roofHeight",
        "topEdge",
        "cornerCut",
        "curveRadius",
        "netThickness",
        "ballRadius",
        "serveBallHeight",
        "practiceSpawnX",
    ] as const;
    const corners = keys
        .reduce<Record<string, number>[]>(
            (rows, key) =>
                rows.flatMap((row) => [
                    { ...row, [key]: tuningEntries[key].min },
                    { ...row, [key]: tuningEntries[key].max },
                ]),
            [{}],
        )
        .flatMap((row) =>
            [-40, 0, 40].map((practiceSpawnZ) => ({ ...row, practiceSpawnZ })),
        );

    it(`fits all ${corners.length} corners of the keys' ranges`, () => {
        for (const row of corners)
            try {
                expectFair(fit(row));
            } catch (error) {
                throw new Error(`At ${JSON.stringify(row)}: ${String(error)}`, {
                    cause: error,
                });
            }
    }, 60_000);
});
