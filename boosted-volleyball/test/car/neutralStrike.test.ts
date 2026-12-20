// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { isStrikeOpen, isStrikeReady, pressInAir } from "../../src/car/air";
import { createCarState, facingBlueYaw, JumpPhase } from "../../src/car/car";
import { FlipMode, type FlipBall } from "../../src/car/flipAssist";
import { restingControls, type CarControls } from "../../src/car/inputs";
import { strikeBoxHalf } from "../../src/car/sprung";
import { measureCarGap, readCarBox } from "../../src/ball/contact";
import { tuningDefaults } from "../../src/tuning/defaults";

//  A press of jump with no direction held, after the lift's take-off, in
//  Assisted alone: a forward flip into a ball it clearly reaches, and the
//  double jump of every other neutral press.

const tuning = tuningDefaults;
const centre = new Vector3(-8, 5, 0);
const up = new Vector3(0, 1, 0);

/** A still ball, or one at `velocity`, `ahead` of the car toward the net,
 *  `right` of it and `above` it, metres. */
function ballAt(
    { ahead = 2.5, right = 0, above = 0 },
    velocity = new Vector3(),
    isBarred = false,
): FlipBall {
    const start = centre.clone().add(new Vector3(ahead, above, right));
    return {
        radius: tuning.ballRadius,
        isBarred: () => isBarred,
        readAt(seconds, position, into) {
            position.copy(start).addScaledVector(velocity, seconds);
            into.copy(velocity);
            return true;
        },
        measureLanding: () => Infinity,
        measureGap: (at, rotation) =>
            measureCarGap(at, rotation, start, tuning.ballRadius, readCarBox()),
        measureNetDepth: (position) => -position.x,
        measureBarrier(at, _, normal) {
            normal.set(-1, 0, 0);
            return -at.x - strikeBoxHalf.z;
        },
    };
}

/** A car in the air at `centre`, level, its nose at the net unless `yaw`
 *  turns it, taken off with the lift. */
function liftedCar({ yaw = facingBlueYaw, rise = 3 } = {}) {
    const car = createCarState(yaw, { bars: tuning, isSprung: true });
    car.centre.copy(centre);
    car.rotation.copy(new Quaternion().setFromAxisAngle(up, yaw));
    car.velocity.set(0, rise, 0);
    car.isGrounded = false;
    car.isLiftedOff = true;
    car.jumpPhase = JumpPhase.Airborne;
    car.hasRoll = true;
    car.hasSecondJump = true;
    return car;
}

const assisted: CarControls = {
    ...restingControls,
    flipMode: FlipMode.Assisted,
};

/** What a press did: a flip and its push, or a double jump. */
function press(
    car: ReturnType<typeof liftedCar>,
    controls: Partial<CarControls>,
    ball: FlipBall | null,
) {
    const before = car.velocity.clone();
    pressInAir(car, { ...assisted, ...controls, jump: true }, tuning, 1, ball);
    const push = car.velocity.clone().sub(before);
    return {
        push,
        isFlip: car.flipsSpent > 0,
        isDoubleJump: !car.hasSecondJump,
    };
}

describe("a neutral press after the lift", () => {
    it.each([
        ["level with the car", ballAt({})],
        ["0.6 m below it", ballAt({ above: -0.6 })],
        ["a little above it", ballAt({ above: 0.4 })],
        ["20° to the right", ballAt({ right: 0.9 })],
        ["coming toward the car", ballAt({ ahead: 3 }, new Vector3(-4, 0, 0))],
    ])("flips forward into a ball %s", (_, ball) => {
        const { push, isFlip, isDoubleJump } = press(liftedCar(), {}, ball);
        expect(isFlip).toBe(true);
        expect(isDoubleJump).toBe(false);
        expect(push.length()).toBeCloseTo(tuning.rollKick, 5);
        expect(push.x).toBeGreaterThan(tuning.rollKick * 0.6);
    });

    it.each([
        ["no ball", null],
        [
            "a ball above, as in a save from under it",
            ballAt({ ahead: 1.5, above: 1.8 }),
        ],
        ["a ball straight overhead", ballAt({ ahead: 0, above: 2.5 })],
        ["a ball behind", ballAt({ ahead: -2.5 })],
        [
            "a ball whose next touch by the car is a fault",
            ballAt({}, new Vector3(), true),
        ],
        ["a ball out of the flip's reach", ballAt({ ahead: 7 })],
        ["a ball at the car's side", ballAt({ ahead: 0.3, right: 2.5 })],
        ["a ball far under the nose", ballAt({ ahead: 1, above: -3 })],
        [
            "a ball flying away faster than the flip",
            ballAt({}, new Vector3(16, 0, 0)),
        ],
    ])("double jumps with %s", (_, ball) => {
        const { push, isFlip, isDoubleJump } = press(liftedCar(), {}, ball);
        expect(isFlip).toBe(false);
        expect(isDoubleJump).toBe(true);
        expect(push.y).toBeCloseTo(tuning.doubleJumpSpeed, 5);
    });

    it("double jumps once the climb has carried it well over the ball", () => {
        const climbing = () => liftedCar({ rise: 8.9 });
        const below = (above: number) => ballAt({ ahead: 3.7, above });
        expect(press(climbing(), {}, below(-0.8)).isFlip).toBe(true);
        expect(press(climbing(), {}, below(-3)).isDoubleJump).toBe(true);
    });

    it("double jumps in front of its own wall, where a forward strike would send the ball back", () => {
        const car = liftedCar({ yaw: -facingBlueYaw });
        expect(press(car, {}, ballAt({ ahead: -2.5 })).isDoubleJump).toBe(true);
    });

    it("double jumps after a jump from the floor", () => {
        const car = liftedCar();
        car.isLiftedOff = false;
        expect(press(car, {}, ballAt({})).isDoubleJump).toBe(true);
    });

    it.each([FlipMode.Classic, FlipMode.Manual])(
        "double jumps in flip mode %s",
        (flipMode) => {
            const { isFlip, isDoubleJump } = press(
                liftedCar(),
                { flipMode },
                ballAt({}),
            );
            expect(isFlip).toBe(false);
            expect(isDoubleJump).toBe(true);
        },
    );

    it("keeps the double jump where the flip is spent", () => {
        const car = liftedCar();
        car.flipsSpent = tuning.airFlips;
        const { push } = press(car, {}, ballAt({}));
        expect(push.x).toBeCloseTo(0, 5);
    });
});

describe("what counts as no direction", () => {
    it.each([
        ["W just let go, its take-off hold still on", {}, true],
        [
            "a stick's noise",
            { stickPitch: -0.06, steer: 0.07, stickSteer: 0.07 },
            true,
        ],
        ["W and S together", { pitch: 0, throttle: 0 }, true],
        ["a stick leaned a third forward", { stickPitch: 0.3 }, true],
        ["a stick leaned a third back", { stickPitch: -0.3 }, false],
        [
            "a stick leaned a third aside",
            { steer: 0.3, stickSteer: 0.3 },
            false,
        ],
    ] as const)("%s: a strike is %s", (_, controls, isStrike) => {
        const car = liftedCar();
        car.isPitchHeldBack = true;
        expect(press(car, controls, ballAt({})).isFlip).toBe(isStrike);
    });

    it.each([
        ["W", { pitch: 1 }, new Vector3(1, 0, 0)],
        ["S", { pitch: -1 }, new Vector3(-1, 0, 0)],
        ["A", { steer: -1 }, new Vector3(0, 0, -1)],
        ["D", { steer: 1 }, new Vector3(0, 0, 1)],
    ] as const)("%s flips its own way", (_, controls, way) => {
        const { push, isFlip } = press(liftedCar(), controls, ballAt({}));
        expect(isFlip).toBe(true);
        expect(push.clone().normalize().dot(way)).toBeGreaterThan(0.9);
    });
});

it("can still come only for a car the lift took off, with its flip left", () => {
    expect(isStrikeOpen(liftedCar(), tuning)).toBe(true);
    const jumped = liftedCar();
    jumped.isLiftedOff = false;
    expect(isStrikeOpen(jumped, tuning)).toBe(false);
    const spent = liftedCar();
    press(spent, {}, null);
    expect(isStrikeOpen(spent, tuning)).toBe(false);
});

it("says ahead of the press what the press does", () => {
    for (let ahead = -3; ahead <= 8; ahead += 0.5)
        for (let above = -3; above <= 3; above += 0.5) {
            const ball = ballAt({ ahead, above });
            const isReady = isStrikeReady(liftedCar(), tuning, ball);
            expect(press(liftedCar(), {}, ball).isFlip).toBe(isReady);
        }
});
