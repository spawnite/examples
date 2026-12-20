// @vitest-environment node
import { MathUtils, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { JumpPhase } from "../../../src/car/car";
import {
    chasePitchFastestTurn,
    createChasePitch,
    readChasePitchTarget,
    stepChasePitch,
    type ChasePitchStep,
} from "../../../src/views/camera/chasePitch";

//  The chase camera's pitch up a surface: level on the floor, 60 degrees
//  up a wall, level again on the roof, never up on a drive down a wall,
//  eased within its bound, and taken whole at a placement.

const worldUp = new Vector3(0, 1, 0);

/** A car on its wheels, one off them on its own jump, and one that lost
 *  its wheels' contact without a jump, as driving off an edge leaves it. */
const onWheels = {
    isGrounded: true,
    jumpPhase: JumpPhase.Ground,
    jumpSubsteps: 0,
};
const jumped = {
    isGrounded: false,
    jumpPhase: JumpPhase.Held,
    jumpSubsteps: 3,
};
const bumped = {
    isGrounded: false,
    jumpPhase: JumpPhase.Airborne,
    jumpSubsteps: 0,
};
const degrees = MathUtils.radToDeg;
const radians = MathUtils.degToRad;

/** The surface's normal `tilt` degrees from the world's up, toward +x. */
function readNormal(tilt: number) {
    const t = radians(tilt);
    return new Vector3(-Math.sin(t), Math.cos(t), 0);
}

/** A nose `elevation` degrees above level, toward +x. */
function readNose(elevation: number) {
    const e = radians(elevation);
    return new Vector3(Math.cos(e), Math.sin(e), 0);
}

function readStep(over: Partial<ChasePitchStep>): ChasePitchStep {
    return {
        support: worldUp,
        nose: readNose(0),
        car: onWheels,
        isPlaced: false,
        deltaSeconds: 1 / 60,
        ...over,
    };
}

describe("the chase pitch's target", () => {
    //  60 degrees times the sine of the surface's tilt, tapered to level
    //  as the nose turns down.
    it.each([
        [0, 0, 0],
        [30, 30, 30],
        [60, 60, 51.96],
        [90, 90, 60],
        [90, 0, 60],
        [90, -30, 30],
        [90, -90, 0],
        [135, 45, 42.43],
        [180, 0, 0],
    ])("tilt %i, nose %i degrees up: %f degrees", (tilt, nose, expected) => {
        const target = readChasePitchTarget(readNormal(tilt), readNose(nose));
        expect(degrees(target)).toBeCloseTo(expected, 2);
    });
});

describe("the chase pitch from frame to frame", () => {
    it("stays level on the floor", () => {
        const hold = createChasePitch();
        for (let tick = 0; tick < 120; tick++)
            expect(stepChasePitch(hold, readStep({}))).toBe(0);
    });

    //  Rocket League's view up its ramp, from the car at the ramp's foot:
    //  17, 23, 37, 47 and 52 degrees at 0.25, 0.30, 0.45, 0.62 and 0.75 s,
    //  the car's tilt rising to the wall's over about 0.4 s of curve.
    it("follows Rocket League's ramp within 3 degrees", () => {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({}));
        const readings = new Map([
            [15, 17],
            [18, 23],
            [27, 37],
            [37, 47],
            [45, 52],
        ]);
        for (let tick = 1; tick <= 45; tick++) {
            const tilt = 90 * Math.min(1, tick / 60 / 0.4);
            const pitch = stepChasePitch(
                hold,
                readStep({ support: readNormal(tilt), nose: readNose(tilt) }),
            );
            const reading = readings.get(tick);
            if (reading !== undefined)
                expect(Math.abs(degrees(pitch) - reading)).toBeLessThan(3);
        }
    });

    for (const fps of [60, 120])
        it(`turns within its bound onto a wall and off it at ${fps} fps`, () => {
            const deltaSeconds = 1 / fps;
            const hold = createChasePitch();
            let last = stepChasePitch(hold, readStep({ deltaSeconds }));
            const steps = [
                ...Array.from({ length: fps * 2 }, () =>
                    readStep({
                        support: readNormal(90),
                        nose: readNose(90),
                        deltaSeconds,
                    }),
                ),
                ...Array.from({ length: fps * 5 }, () =>
                    readStep({ support: null, car: jumped, deltaSeconds }),
                ),
            ];
            for (const step of steps) {
                const pitch = stepChasePitch(hold, step);
                expect(Math.abs(pitch - last)).toBeLessThanOrEqual(
                    chasePitchFastestTurn * deltaSeconds + 1e-12,
                );
                last = pitch;
            }
            expect(last).toBe(0);
        });

    it("takes the target whole at a placement", () => {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({}));
        const pitch = stepChasePitch(
            hold,
            readStep({
                support: readNormal(90),
                nose: readNose(90),
                isPlaced: true,
            }),
        );
        expect(degrees(pitch)).toBeCloseTo(60, 9);
    });

    //  A support lost for under the grace keeps the pitch, past it the
    //  pitch eases back, and a jump ends the grace at once. The steps are
    //  a hundredth of a second, so the times are exact.
    it.each([
        ["a bump's first frame", 0.01, bumped, false],
        ["0.09 s off the wall", 0.09, bumped, false],
        ["0.11 s off the wall", 0.11, bumped, true],
        ["a one-frame jump", 0.01, jumped, true],
    ])("on %s", (_, seconds, car, isMoved) => {
        const hold = createChasePitch();
        const wall = readStep({ support: readNormal(90), nose: readNose(90) });
        stepChasePitch(hold, { ...wall, isPlaced: true });
        const ticks = Math.round(seconds / 0.01);
        let pitch = 0;
        for (let tick = 0; tick < ticks; tick++)
            pitch = stepChasePitch(
                hold,
                readStep({
                    support: null,
                    nose: readNose(90),
                    car,
                    deltaSeconds: 0.01,
                }),
            );
        if (isMoved) expect(degrees(pitch)).toBeLessThan(60 - 1e-6);
        else expect(degrees(pitch)).toBeCloseTo(60, 9);
    });

    //  Through the grace the pitch and the stand-off hold still, whatever
    //  the airborne nose does, even while the stand-off is still easing.
    it("holds still through the grace with the nose tipping down", () => {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({ isPlaced: true }));
        for (let tick = 0; tick < 10; tick++)
            stepChasePitch(
                hold,
                readStep({ support: readNormal(90), nose: readNose(0) }),
            );
        const pitch = hold.pitch;
        const standOff = { ...hold.standOff };
        expect(standOff.x).toBeGreaterThan(-0.9);
        for (let tick = 1; tick <= 5; tick++)
            expect(
                stepChasePitch(
                    hold,
                    readStep({
                        support: null,
                        nose: readNose(-6 * tick),
                        car: bumped,
                    }),
                ),
            ).toBe(pitch);
        expect(hold.standOff).toEqual(standOff);
    });
});

describe("the chase's stand-off from a wall", () => {
    /** The stand-off after `seconds` on `normal` from a settled `from`. */
    function readAfter(
        from: Vector3,
        normal: Vector3 | null,
        seconds: number,
        over: Partial<ChasePitchStep> = {},
    ) {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({ support: from, isPlaced: true }));
        for (let tick = 0; tick < Math.round(seconds * 60); tick++)
            stepChasePitch(hold, readStep({ support: normal, ...over }));
        return new Vector3(hold.standOff.x, 0, hold.standOff.z);
    }

    //  Eased from the floor for 5 s, the normal's level part, into the
    //  court: none on the floor or the roof, whole on a wall.
    it.each([
        ["the floor", 0, 0],
        ["a ramp's middle", 45, Math.SQRT1_2],
        ["a wall", 90, 1],
        ["the roof", 180, 0],
    ])("settles on %s at %f", (_, tilt, expected) => {
        const standOff = readAfter(readNormal(0), readNormal(tilt), 5);
        expect(standOff.length()).toBeCloseTo(expected, 6);
        if (expected > 0) expect(standOff.x).toBeLessThan(0);
    });

    it("eases onto a wall, never past it", () => {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({ isPlaced: true }));
        let last = 0;
        for (let tick = 0; tick < 120; tick++) {
            stepChasePitch(hold, readStep({ support: readNormal(90) }));
            const now = -hold.standOff.x;
            expect(now).toBeGreaterThanOrEqual(last);
            expect(now - last).toBeLessThan(0.06);
            expect(now).toBeLessThanOrEqual(1);
            last = now;
        }
        expect(last).toBeGreaterThan(0.99);
    });

    //  A seam's one-frame normal moves it a share of the gap, and a
    //  one-frame loss of contact keeps it.
    it("never pops at a seam or a lost frame", () => {
        const wall = readNormal(90);
        const seam = new Vector3(0, 0, -1);
        const settled = readAfter(wall, wall, 1);
        const afterSeam = (() => {
            const hold = createChasePitch();
            stepChasePitch(hold, readStep({ support: wall, isPlaced: true }));
            stepChasePitch(hold, readStep({ support: seam }));
            return new Vector3(hold.standOff.x, 0, hold.standOff.z);
        })();
        expect(afterSeam.distanceTo(settled)).toBeLessThan(0.1);
        const lost = (() => {
            const hold = createChasePitch();
            stepChasePitch(hold, readStep({ support: wall, isPlaced: true }));
            stepChasePitch(hold, readStep({ support: null, car: bumped }));
            return new Vector3(hold.standOff.x, 0, hold.standOff.z);
        })();
        expect(lost.distanceTo(settled)).toBeLessThan(1e-12);
    });

    //  Round a corner wall's curve the normal turns an eighth of a turn
    //  in half a second, and the stand-off turns with it, a little each frame.
    it("turns smoothly round a corner wall's curve", () => {
        const hold = createChasePitch();
        const side = new Vector3(0, 0, -1);
        stepChasePitch(hold, readStep({ support: side, isPlaced: true }));
        const last = new Vector3(0, 0, -1);
        for (let tick = 0; tick <= 120; tick++) {
            const turn = (Math.min(tick, 30) / 30) * (Math.PI / 4);
            const normal = new Vector3(-Math.sin(turn), 0, -Math.cos(turn));
            stepChasePitch(hold, readStep({ support: normal }));
            const now = new Vector3(hold.standOff.x, 0, hold.standOff.z);
            expect(now.distanceTo(last)).toBeLessThan(0.05);
            last.copy(now);
        }
        const middle = new Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2);
        expect(last.distanceTo(middle)).toBeLessThan(0.02);
    });

    //  Down the curve from a wall to the floor in 0.4 s, and off a wall on a
    //  jump, it eases to none with no step.
    it.each([
        ["down the ramp", false],
        ["off a wall on a jump", true],
    ])("eases out %s", (_, isJump) => {
        const hold = createChasePitch();
        stepChasePitch(
            hold,
            readStep({ support: readNormal(90), isPlaced: true }),
        );
        let last = 1;
        for (let tick = 1; tick <= 300; tick++) {
            const tilt = Math.max(0, 90 - (tick / 24) * 90);
            stepChasePitch(
                hold,
                readStep(
                    isJump
                        ? { support: null, car: jumped }
                        : { support: readNormal(tilt) },
                ),
            );
            const now = Math.hypot(hold.standOff.x, hold.standOff.z);
            expect(now).toBeLessThanOrEqual(last + 1e-12);
            expect(last - now).toBeLessThan(0.06);
            last = now;
        }
        expect(last).toBeLessThan(1e-6);
    });

    //  A placement where no wall holds the car, such as onto open ground,
    //  forgets the wall it left.
    it("forgets the wall at a placement off it", () => {
        const hold = createChasePitch();
        stepChasePitch(
            hold,
            readStep({ support: readNormal(90), isPlaced: true }),
        );
        const pitch = stepChasePitch(
            hold,
            readStep({ support: null, car: bumped, isPlaced: true }),
        );
        expect(pitch).toBe(0);
        expect(hold.standOff).toEqual({ x: 0, z: 0 });
        expect(hold.support).toBeNull();
    });

    //  The last wall holds through a jump and onto the floor and the roof,
    //  and a placement off it forgets it.
    it("keeps the last wall until a placement off it", () => {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({ isPlaced: true }));
        expect(hold.wall).toBeNull();
        stepChasePitch(hold, readStep({ support: readNormal(90) }));
        expect(hold.wall).toEqual({ x: -1, z: 0 });
        stepChasePitch(hold, readStep({ support: null, car: jumped }));
        stepChasePitch(hold, readStep({ support: readNormal(0) }));
        stepChasePitch(hold, readStep({ support: readNormal(180) }));
        expect(hold.wall?.x).toBeCloseTo(-1, 12);
        stepChasePitch(hold, readStep({ support: null, isPlaced: true }));
        expect(hold.wall).toBeNull();
    });

    //  From the floor into a held jump, the nose rising to 85 degrees, the
    //  hold stays level with no stand-off and no wall, so the air from the
    //  floor is the base's.
    it("stays level from the floor into the air", () => {
        const hold = createChasePitch();
        for (let tick = 0; tick < 120; tick++) {
            const isUp = tick >= 20;
            const pitch = stepChasePitch(
                hold,
                readStep({
                    support: isUp ? null : readNormal(0),
                    nose: readNose(Math.min(85, tick)),
                    car: isUp ? jumped : onWheels,
                    isPlaced: tick === 0,
                }),
            );
            expect(pitch).toBe(0);
            expect(Math.hypot(hold.standOff.x, hold.standOff.z)).toBe(0);
            expect(hold.wall).toBeNull();
        }
    });

    //  A placement onto the floor after a wall, as at a kickoff, forgets it.
    it("forgets the wall at a placement onto the floor", () => {
        const hold = createChasePitch();
        stepChasePitch(
            hold,
            readStep({ support: readNormal(90), isPlaced: true }),
        );
        expect(hold.wall).not.toBeNull();
        stepChasePitch(
            hold,
            readStep({ support: readNormal(0), isPlaced: true }),
        );
        expect(hold.wall).toBeNull();
    });

    it("takes a placement whole", () => {
        const hold = createChasePitch();
        stepChasePitch(hold, readStep({ isPlaced: true }));
        stepChasePitch(
            hold,
            readStep({ support: readNormal(90), isPlaced: true }),
        );
        expect(hold.standOff.x).toBeCloseTo(-1, 12);
    });
});
