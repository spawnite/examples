// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { measureCarGap, readCarBox } from "../../src/ball/contact";
import { computeHit } from "../../src/ball/hitRule";
import { measureNet } from "../../src/arena/surface";
import { airSubstepsPerSecond } from "../../src/car/air";
import { JumpPhase } from "../../src/car/car";
import type { CarControls } from "../../src/car/inputs";
import {
    aimFlip,
    FlipMode,
    readFlipMode,
    type FlipAim,
    type FlipBall,
} from "../../src/car/flipAssist";
import { measureHullOffNet, strikeBoxHalf } from "../../src/car/sprung";
import { tuningDefaults, type Tuning } from "../../src/tuning/defaults";
import { runSprung, startSprung, tickSeconds, ticksIn } from "./sprungDrive";

//  The flip's kick, one pure decision: the player's mode, where the ball
//  stands round the car, the car's attitude and the keys give the kick's
//  direction and the assist's share. The rows follow the table of the
//  assisted flip, one row for each region of the sphere round
//  the car.

// At 1.25 m the rising car misses centre by 15 cm and pitch adds over 10% down.
const tuning = { ...tuningDefaults, ballRadius: 1.15 };
const kickSize = tuning.rollKick;
const centre = new Vector3(-8, 5, 0);
const nose = new Vector3(0, 0, -1);
const rightSide = new Vector3(1, 0, 0);
const up = new Vector3(0, 1, 0);

/** A ball that flies from `offset` off the car's centre at `velocity` in
 *  a line, held by no gravity, so each row reads its own geometry, and
 *  lands `landsIn` seconds after the press: the net's plane at `netX`
 *  holds the car on the half below it, its hull level. */
function ballAt(
    offset: Vector3,
    velocity = new Vector3(),
    netX = 100,
    landsIn = Infinity,
): FlipBall {
    const start = centre.clone().add(offset);
    const ball: FlipBall = {
        radius: tuning.ballRadius,
        isBarred: () => false,
        readAt(seconds, position, into) {
            position.copy(start).addScaledVector(velocity, seconds);
            into.copy(velocity);
            return true;
        },
        measureLanding: () => landsIn,
        measureGap: (at, rotation) =>
            measureCarGap(at, rotation, start, ball.radius, readCarBox()),
        measureNetDepth: (position) => netX - position.x,
        measureBarrier(at, _, normal) {
            normal.set(-1, 0, 0);
            return netX - at.x - strikeBoxHalf.x;
        },
    };
    return ball;
}

/** Metres along the nose, to the right and up off the car's centre. */
function offset(ahead: number, right: number, above: number) {
    return new Vector3()
        .addScaledVector(nose, ahead)
        .addScaledVector(rightSide, right)
        .addScaledVector(up, above);
}

/** The car's attitude: pitched nose down by `pitch` and rolled right by
 *  `roll`, degrees. */
function attitude(pitch = 0, roll = 0) {
    return new Quaternion()
        .setFromAxisAngle(new Vector3(1, 0, 0), (-pitch * Math.PI) / 180)
        .multiply(
            new Quaternion().setFromAxisAngle(
                new Vector3(0, 0, 1),
                (-roll * Math.PI) / 180,
            ),
        );
}

interface Press {
    ball: FlipBall | null;
    mode?: FlipMode;
    /** The keys' direction in the car's frame: x right, y forward. */
    keys?: { x: number; y: number };
    rotation?: Quaternion;
    velocity?: Vector3;
    /** Whether a stick asked the direction, or the keys. */
    isStick?: boolean;
    with?: Partial<Tuning>;
}

/** The kick's direction and the assist's share for `press`, with today's
 *  kick along the keys' level direction, Assisted unless it says. */
function aim({
    ball,
    mode = FlipMode.Assisted,
    keys = { x: 0, y: 1 },
    rotation = new Quaternion(),
    velocity = new Vector3(),
    isStick = true,
    with: changes = {},
}: Press) {
    //  No car gravity, so each row reads its geometry alone: the car's own
    //  fall before the flip's height rule is the sprung car's case. The aim
    //  at the ball's centre: the aim across the ball has rows of its own.
    const rowTuning = {
        ...tuning,
        carGravity: 0,
        flipAssistAimSide: 0,
        ...changes,
    };
    const asked = offset(keys.y, keys.x, 0).normalize();
    const face = new Vector3(keys.x, 0, -keys.y)
        .normalize()
        .applyQuaternion(rotation);
    const input: FlipAim = {
        mode,
        substepSeconds: 1 / airSubstepsPerSecond,
        centre,
        velocity,
        rotation,
        asked,
        isStickAsked: isStick,
        face,
        kick: asked.clone().multiplyScalar(kickSize),
        ball,
    };
    const direction = new Vector3();
    const share = aimFlip(input, rowTuning, direction);
    return { direction, share, asked };
}

/** Degrees above the floor of a direction. */
function elevation(direction: Vector3) {
    const level = Math.hypot(direction.x, direction.z);
    return (Math.atan2(direction.y, level) * 180) / Math.PI;
}

/** Degrees between two directions' headings on the floor. */
function headingApart(a: Vector3, b: Vector3) {
    const dot =
        (a.x * b.x + a.z * b.z) / Math.hypot(a.x, a.z) / Math.hypot(b.x, b.z);
    return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
}

describe("the assisted flip's kick, by where the ball is", () => {
    it.each([
        //  [row, the ball off the car, the keys, share, kick's elevation, heading turned]
        ["ahead, level", offset(2.5, 0, 0), { x: 0, y: 1 }, 1, 0, 0],
        [
            "ahead and 20° to the right, level",
            offset(2.5, 0.91, 0),
            { x: 0, y: 1 },
            1,
            0,
            20,
        ],
        [
            "ahead and below: the spike",
            offset(1, 0, -2),
            { x: 0, y: 1 },
            1,
            -63.4,
            0,
        ],
        [
            "ahead, a little above",
            offset(2.5, 0, 0.175),
            { x: 0, y: 1 },
            1,
            4,
            0,
        ],
        [
            "14° above, where the tilt up has faded to a tenth",
            offset(2.5, 0, 0.623),
            { x: 0, y: 1 },
            1,
            1.5,
            0,
        ],
        [
            "16° above, past the line to heading alone",
            offset(2.5, 0, 0.717),
            { x: 0, y: 1 },
            1,
            0,
            0,
        ],
        [
            "ahead and above: heading alone",
            offset(1.5, 0.55, 1.5),
            { x: 0, y: 1 },
            1,
            0,
            20,
        ],
        [
            "to the right, with a side flip toward it",
            offset(0.5, 2.5, 0),
            { x: 1, y: 0 },
            1,
            0,
            11.3,
        ],
        [
            "behind, with a back flip",
            offset(-2.5, 0.5, -0.5),
            { x: 0, y: -1 },
            1,
            -11.1,
            11.3,
        ],
    ] as const)(
        "turns the kick toward a ball %s",
        (_, where, keys, share, kickElevation, turned) => {
            const press = aim({ ball: ballAt(where), keys });
            expect(press.share).toBeCloseTo(share, 3);
            expect(press.direction.length()).toBeCloseTo(1, 9);
            expect(elevation(press.direction)).toBeCloseTo(kickElevation, 0);
            expect(headingApart(press.direction, press.asked)).toBeCloseTo(
                turned,
                0,
            );
        },
    );

    const forwardKeys = { x: 0, y: 1 };
    it.each([
        ["more than 75° below", ballAt(offset(0.4, 0, -2.5))],
        ["more than 60° above", ballAt(offset(0.6, 0, 2.5))],
        ["more than 55° off the asked direction", ballAt(offset(1.5, 2.6, 0))],
        [
            "past what the kicked car reaches in the flip's time and the fade's metre past it",
            ballAt(offset(7, 0, 0)),
        ],
        [
            "across the net's plane, 1 m to the car's right, out of its reach",
            ballAt(offset(0, 3, 0), new Vector3(), centre.x + 1),
        ],
    ] as const)("keeps today's level kick for a ball %s", (name, ball) => {
        const keys = name.startsWith("across") ? { x: 1, y: 0 } : forwardKeys;
        const press = aim({ ball, keys });
        expect(press.share).toBe(0);
        expect(press.direction.y).toBe(0);
        expect(headingApart(press.direction, press.asked)).toBeCloseTo(0, 6);
    });

    it.each([
        ["nose down 40°", attitude(40, 0), 1],
        ["nose up 30°", attitude(-30, 0), 1],
        ["on its side", attitude(0, 90), 0],
        ["on its roof", attitude(0, 180), 0],
        ["nose straight down", attitude(90, 0), 0],
    ] as const)("assists a car %s as the table says", (_, rotation, share) => {
        const press = aim({ ball: ballAt(offset(1, 0, -2)), rotation });
        expect(press.share).toBeCloseTo(share, 3);
    });

    /** Metres from the car's centre to a still ball's ahead whose surface
     *  stands `gap` off the car's strike box. */
    function aheadAtGap(gap: number) {
        const far = 10;
        const farGap = measureCarGap(
            centre,
            new Quaternion(),
            centre.clone().addScaledVector(nose, far),
            tuning.ballRadius,
            readCarBox(),
        );
        return far - farGap + gap;
    }

    it.each([
        //  [the car's speed, the gap to the ball's surface, share]. The
        //  kicked car closes at its speed and the kick's 5 m/s, and 0.9 of
        //  the flip's 0.65 s of that is its reach: 2.93 m from a
        //  standstill, 11.17 m at the throttle's 14.1 m/s and 16.38 m at
        //  the boost's 23 m/s. The assist is whole to the reach and fades
        //  out over the fade's metre past it.
        [0, 2.9, 1],
        [0, 3.425, 0.5],
        [0, 4, 0],
        [14.1, 11.1, 1],
        [14.1, 12.3, 0],
        [23, 16.3, 1],
        [23, 17.5, 0],
    ] as const)(
        "reaches a still ball ahead as far as the kicked car flies in 0.9 of the flip's time, at %d m/s with the ball %d m off the box",
        (speed, gap, share) => {
            const press = aim({
                ball: ballAt(offset(aheadAtGap(gap), 0, 0)),
                velocity: offset(speed, 0, 0),
            });
            expect(press.share).toBeCloseTo(share, 3);
        },
    );

    it.each([
        //  [the car's vertical speed, the ball off the car]: kept whole with
        //  no height rule, a car falling 10 m/s drops about 7 m within the
        //  reach's time onto a ball 8 m below, and one rising 6 m/s rises
        //  onto a ball 1.5 m above.
        ["falling", -10, offset(3.6, 1, -8)],
        ["rising", 6, offset(3, 0, 1.5)],
    ] as const)(
        "reaches a ball the %s car's own motion carries it to",
        (_, rise, where) => {
            const press = aim({
                ball: ballAt(where),
                velocity: new Vector3(0, rise, 0),
                with: { carGravity: tuning.carGravity, rollVerticalKeep: 1 },
            });
            expect(press.share).toBeGreaterThan(0.5);
        },
    );

    it("reads the reach from where the car stands at the press, its drift spread to the lead", () => {
        //  With no reach time, only the press counts: the box stands 0.82 m
        //  off the ball, a share of 0.18 over the fade's metre, however far
        //  the car falls by the lead.
        const where = offset(1.8, 0, -1.65);
        const gap = measureCarGap(
            centre,
            new Quaternion(),
            centre.clone().add(where),
            tuning.ballRadius,
            readCarBox(),
        );
        const press = aim({
            ball: ballAt(where),
            velocity: new Vector3(0, -10, 0),
            with: {
                carGravity: tuning.carGravity,
                rollVerticalKeep: 1,
                flipAssistReachShare: 0,
            },
        });
        expect(gap).toBeCloseTo(0.82, 2);
        expect(press.share).toBeCloseTo(1 - gap, 3);
    });

    it("reaches no further than the car flies in a reach shorter than the lead", () => {
        //  A still ball 1.5 m off the box from a standstill: in 0.3 of the
        //  flip's time the kicked car flies 0.975 m of it, short by 0.525 m
        //  of the fade's metre.
        const press = aim({
            ball: ballAt(offset(aheadAtGap(1.5), 0, 0)),
            with: { flipAssistReachShare: 0.3 },
        });
        expect(press.share).toBeCloseTo(0.475, 2);
    });

    it.each([23, 5.1, 5, 4.9])(
        "keeps a car moving back from a ball ahead at %d m/s from swinging either side of it",
        (backward) => {
            //  A millimetre either side of dead ahead, and a ball touching
            //  the box: a car the kick cannot turn toward the ball is not
            //  assisted, and slower ones turn a hair apart.
            const velocity = offset(-backward, 0, 0);
            const kicks = [-0.001, 0, 0.001].map((aside) =>
                aim({ ball: ballAt(offset(2, aside, 0)), velocity }),
            );
            const [left, middle, right] = kicks;
            if (!left || !middle || !right) throw new Error("No kick.");
            expect(
                (left.direction.angleTo(right.direction) * 180) / Math.PI,
            ).toBeLessThan(0.5);
            expect(
                (left.direction.angleTo(middle.direction) * 180) / Math.PI,
            ).toBeLessThan(0.5);
            if (backward >= 5)
                for (const kick of kicks) expect(kick.share).toBeLessThan(1e-3);
            const touching = aim({
                ball: ballAt(offset(aheadAtGap(0), 0, 0)),
                velocity,
            });
            if (backward >= 5) expect(touching.share).toBeLessThan(1e-3);
        },
    );

    it.each([
        //  [the car's speed back, the ball's speed toward the car]
        [23, 0],
        [6, 0],
        [6, 8],
        [12, 8],
    ] as const)(
        "turns the kick a degree a millimetre at most as a ball sweeps past dead ahead of a car moving back at %d m/s, the ball coming at %d m/s",
        (backward, coming) => {
            //  No kick carries such a car at the ball's line, and the kick
            //  that turns its flight furthest toward it lies either side
            //  of it: the turn fades to the kick straight at the ball as
            //  the car's motion comes within 10° of running straight away
            //  from the line, so the side never flips.
            const velocity = offset(-backward, 0, 0);
            let last: Vector3 | null = null;
            for (let step = -300; step <= 300; step++) {
                const press = aim({
                    ball: ballAt(
                        offset(1.92, step / 1000, 0),
                        offset(-coming, 0, 0),
                    ),
                    velocity,
                });
                if (last)
                    expect(
                        (last.angleTo(press.direction) * 180) / Math.PI,
                    ).toBeLessThan(1);
                last = press.direction;
            }
        },
    );

    it("turns the kick a hair apart either side of a car moving back at the kick's 5 m/s", () => {
        //  A ball 4 m ahead and 0.3 m to the side coming at 10 m/s: at the
        //  kick's own speed the kick that turns the flight furthest is the
        //  one that stops the car, which the exact solve gives just under
        //  it, so the fade toward the line vanishes there.
        const ball = ballAt(offset(4, 0.3, 0), offset(-10, 0, 0));
        const [under, over] = [4.99999, 5.00001].map(
            (speed) => aim({ ball, velocity: offset(-speed, 0, 0) }).direction,
        );
        if (!under || !over) throw new Error("No kick.");
        expect((under.angleTo(over) * 180) / Math.PI).toBeLessThan(0.5);
    });

    it("still meets a ball coming at a car that moves back from it", () => {
        //  Moving back at 6 m/s with the ball 1.92 m ahead coming at
        //  8 m/s: the kick straight at it slows the car to 1 m/s back, and
        //  the ball reaches it.
        const press = aim({
            ball: ballAt(offset(1.92, 0, 0), offset(-8, 0, 0)),
            velocity: offset(-6, 0, 0),
        });
        expect(press.share).toBeGreaterThan(0.5);
        expect(headingApart(press.direction, nose)).toBeLessThan(1);
    });

    it("meets a ball coming back over the net as the car slides into its barrier", () => {
        //  The net's plane 1.5 m to the car's right, the car sliding toward
        //  it at 8 m/s, and a ball astride the plane 1.8 m to the right
        //  coming back over it at 10 m/s: the barrier holds the car on its
        //  half, and the ball meets it there.
        const press = aim({
            ball: ballAt(offset(0, 1.8, 0), offset(0, -10, 0), centre.x + 1.5),
            keys: { x: 1, y: 0 },
            velocity: offset(0, 8, 0),
        });
        expect(press.share).toBeGreaterThan(0.5);
    });

    it.each([
        [44, 1],
        [50, 0.5],
    ] as const)(
        "assists a ball %d° off the asked direction, whole to 45° and fading to none at the cone's 55°",
        (degrees, share) => {
            const radians = (degrees * Math.PI) / 180;
            const press = aim({
                ball: ballAt(
                    offset(2.5 * Math.cos(radians), 2.5 * Math.sin(radians), 0),
                ),
            });
            expect(press.share).toBeCloseTo(share, 3);
            expect(headingApart(press.direction, press.asked)).toBeCloseTo(
                degrees * share,
                0,
            );
        },
    );

    describe("the corridor at the ball", () => {
        interface CorridorPress {
            /** Metres off the car's centre. */
            ahead: number;
            /** Off the nose. */
            degrees: number;
            /** The corridor's metres. */
            corridor: number;
        }

        /** A still ball `ahead` metres off the car's centre and `degrees`
         *  off the nose, the car at 23 m/s along it, with the corridor at
         *  `corridor` metres. */
        const pressAt = ({ ahead, degrees, corridor }: CorridorPress) => {
            const radians = (degrees * Math.PI) / 180;
            return aim({
                ball: ballAt(
                    offset(
                        ahead * Math.cos(radians),
                        ahead * Math.sin(radians),
                        0,
                    ),
                ),
                velocity: offset(23, 0, 0),
                with: { flipAssistCorridor: corridor },
            });
        };

        it("is off at 0, so a ball 16 m ahead and 15° off still turns the flip", () => {
            expect(
                pressAt({ ahead: 16, degrees: 15, corridor: 0 }).share,
            ).toBeGreaterThan(0.9);
        });

        it("at 3 m frees a flip with a ball 16 m ahead and 15° off, past its 10.8°", () => {
            const press = pressAt({ ahead: 16, degrees: 15, corridor: 3 });
            expect(press.share).toBe(0);
            expect(headingApart(press.direction, press.asked)).toBeCloseTo(
                0,
                3,
            );
        });

        it("at 3 m fades a ball 16 m ahead and 5° off over the fade angle inside its 10.8°", () => {
            const edge = (Math.asin(3 / 16) * 180) / Math.PI;
            expect(
                pressAt({ ahead: 16, degrees: 5, corridor: 3 }).share,
            ).toBeCloseTo((edge - 5) / 10, 2);
        });

        it.each([
            [14.42, 20],
            [14.44, 20],
            [14.42, -20],
            [14.44, -20],
        ] as const)(
            "at 3 m aims up and down a ball dead ahead as with it off, %d m off and the face pitched %d° below level, either side of where the narrowed cone crosses the 12° dead zone",
            (ahead, pitch) => {
                const press = (corridor: number) =>
                    aim({
                        ball: ballAt(offset(ahead, 0, 0)),
                        velocity: offset(23, 0, 0),
                        rotation: attitude(pitch),
                        with: {
                            flipAssistCorridor: corridor,
                            flipAssistAimHeight: 1,
                        },
                    });
                const [off, on] = [press(0), press(3)];
                expect(on.share).toBe(1);
                expect(on.direction.toArray()).toEqual(off.direction.toArray());
            },
        );

        it.each([
            [44, 1],
            [50, 0.5],
        ] as const)(
            "at 3 m leaves the cone whole up close, a ball 2.5 m off and %d° off sharing %d",
            (degrees, share) => {
                const radians = (degrees * Math.PI) / 180;
                const press = aim({
                    ball: ballAt(
                        offset(
                            2.5 * Math.cos(radians),
                            2.5 * Math.sin(radians),
                            0,
                        ),
                    ),
                    with: { flipAssistCorridor: 3 },
                });
                expect(press.share).toBeCloseTo(share, 3);
            },
        );
    });

    it("leads a crossing ball by the kicked car's whole time to it, past half a second", () => {
        //  At 23 m/s with a ball 16 m ahead crossing at 4 m/s, the car
        //  meets it about 0.5 s after the press: aimed at where the ball
        //  is then, the kicked car's centre runs through the ball's.
        const velocity = offset(23, 0, 0);
        const start = offset(16, 0, 0);
        const crossing = offset(0, 4, 0);
        const press = aim({ ball: ballAt(start, crossing), velocity });
        expect(press.share).toBe(1);
        const flight = velocity
            .clone()
            .addScaledVector(press.direction, kickSize);
        let nearest = Infinity;
        for (let tick = 0; tick <= 600; tick++) {
            const seconds = tick / 600;
            const apart = start
                .clone()
                .addScaledVector(crossing, seconds)
                .addScaledVector(flight, -seconds);
            nearest = Math.min(nearest, apart.length());
        }
        expect(nearest).toBeLessThan(0.3);
    });

    it("keeps today's level kick in Assisted with no ball in play", () => {
        const press = aim({ ball: null });
        expect(press.share).toBe(0);
        expect(press.direction.toArray()).toEqual(nose.toArray());
    });

    it("aims the car's flight after the kick at the ball, not the kick alone", () => {
        //  At 10 m/s along the nose with the ball 4 m ahead and 1.2 m
        //  below, 16.7° down, a kick tilted at the ball would fly the car
        //  5.6° down and over it: the kick tilts 51.7° so the car's flight
        //  runs at the ball.
        const velocity = offset(10, 0, 0);
        const press = aim({ ball: ballAt(offset(4, 0, -1.2)), velocity });
        const flight = velocity
            .clone()
            .addScaledVector(press.direction, kickSize);
        expect(press.share).toBe(1);
        expect(elevation(flight)).toBeCloseTo(-16.7, 1);
        expect(elevation(press.direction)).toBeCloseTo(-51.7, 0);
    });

    it("tilts no further than the dive's turn where the kick cannot reach the line", () => {
        //  At 10 m/s with the ball 2 m ahead and 2 m below, no 5 m/s kick
        //  turns the car's flight 45° down: it dives its steepest, 65°.
        const press = aim({
            ball: ballAt(offset(2, 0, -2)),
            velocity: offset(10, 0, 0),
        });
        expect(press.share).toBe(1);
        expect(elevation(press.direction)).toBeCloseTo(-65, 3);
        expect(headingApart(press.direction, nose)).toBeCloseTo(0, 6);
    });

    it("turns the kick a hair apart either side of a kick solved straight down", () => {
        //  At 10 m/s with the ball 3 m ahead and 1.5 m below, the kick that
        //  carries the car at it points almost straight down: a millimetre
        //  to either side must not swing its heading.
        const velocity = offset(10, 0, 0);
        const [left, centred, right] = [-0.001, 0, 0.001].map(
            (aside) =>
                aim({ ball: ballAt(offset(3, aside, -1.5)), velocity })
                    .direction,
        );
        if (!left || !centred || !right) throw new Error("No kick.");
        expect((left.angleTo(right) * 180) / Math.PI).toBeLessThan(0.5);
        expect((left.angleTo(centred) * 180) / Math.PI).toBeLessThan(0.5);
    });

    it("tilts a hair apart either side of a backward kick solved level", () => {
        //  At 15 m/s with a still ball 3 m ahead and 1.4 m to the side, no
        //  5 m/s kick carries the car at it, and the one that turns it
        //  furthest points back of square: a millimetre below and above the
        //  car's centre solve it a hair below and above level.
        const velocity = offset(15, 0, 0);
        const [lower, higher] = [-0.001, 0.001].map((above) =>
            aim({ ball: ballAt(offset(3, 1.4, above)), velocity }),
        );
        if (!lower || !higher) throw new Error("No kick.");
        expect(lower.share).toBeGreaterThan(0.5);
        expect(
            (lower.direction.angleTo(higher.direction) * 180) / Math.PI,
        ).toBeLessThan(0.5);
    });

    it.each([8, 4, -4])(
        "reads the line to heading alone from where the ball is, a car moving %d m/s up or down",
        (rise) => {
            //  A still ball 3 m ahead, 0.5 m to the side and 0.86 m up,
            //  15.8° above the car's centre: past the 15° line the kick
            //  turns in heading alone, however the car's own motion moves
            //  its aim.
            const press = aim({
                ball: ballAt(offset(3, 0.5, 0.86)),
                velocity: new Vector3(0, rise, 0),
                with: { carGravity: tuning.carGravity },
            });
            expect(press.share).toBeGreaterThan(0.5);
            expect(Math.abs(elevation(press.direction))).toBeLessThan(1e-9);
            expect(headingApart(press.direction, nose)).toBeGreaterThan(5);
        },
    );

    it("pursues a ball no further than its landing", () => {
        //  A ball 3.5 m ahead, 1.7 m from the car's box, that lands before
        //  the car can reach it is no aim, and one that lands after is.
        const ball = (landsIn: number) =>
            aim({
                ball: ballAt(offset(3.5, 0, -1), new Vector3(), 100, landsIn),
            });
        expect(ball(0.03).share).toBe(0);
        expect(ball(0.03).direction.y).toBe(0);
        expect(ball(0.6).share).toBe(1);
    });

    it.each([
        [
            "the up and down aim's dead zone past the cone",
            { flipAssistAimHeight: 1, flipAssistAimHeightDeadZoneDegrees: 45 },
            (degrees: number) => ({
                ball: ballAt(offset(3, 0, 0)),
                rotation: attitude(degrees, 0),
            }),
            [44.999, 45.001],
        ],
        [
            "the line to heading alone at a fade of 0, a car rising 8 m/s",
            { flipAssistFadeDegrees: 0, carGravity: tuning.carGravity },
            (degrees: number) => ({
                ball: ballAt(
                    offset(
                        3,
                        0.5,
                        Math.tan((degrees * Math.PI) / 180) *
                            Math.hypot(3, 0.5),
                    ),
                ),
                velocity: new Vector3(0, 8, 0),
            }),
            [14.999, 15.001],
        ],
        [
            "a fade of 0 at a backward kick solved level, a tenth of a millimetre",
            { flipAssistFadeDegrees: 0 },
            (tenths: number) => ({
                ball: ballAt(offset(3, 1.4, tenths / 10000)),
                velocity: offset(15, 0, 0),
            }),
            [-1, 1],
        ],
    ] as const)(
        "turns the kick a hair apart either side of %s",
        (_, changes, press, [from, to]) => {
            const [a, b] = [from, to].map(
                (at) => aim({ ...press(at), with: changes }).direction,
            );
            if (!a || !b) throw new Error("No kick.");
            expect((a.angleTo(b) * 180) / Math.PI).toBeLessThan(0.5);
        },
    );

    it("assists a ball astride the net's plane, which the car meets at the barrier", () => {
        //  The ball's centre on the plane, 2.5 m to the right, half of it
        //  on the car's side: a side flip turns toward it.
        const press = aim({
            ball: ballAt(offset(0.3, 2.5, 0), new Vector3(), centre.x + 2.5),
            keys: { x: 1, y: 0 },
        });
        expect(press.share).toBeGreaterThan(0.5);
        expect(headingApart(press.direction, press.asked)).toBeGreaterThan(3);
    });

    it("allows for the car's rise as the height rule steps it", () => {
        //  A car rising 8 m/s at a ball level 3 m ahead: kept whole, with no
        //  height rule, its rise carries it further up than the rule's 0.65
        //  a substep lets it, and the kick dives further against it.
        const rising = (keep: number) =>
            elevation(
                aim({
                    ball: ballAt(offset(3, 0, 0)),
                    velocity: new Vector3(0, 8, 0),
                    with: {
                        carGravity: tuning.carGravity,
                        rollVerticalKeep: keep,
                    },
                }).direction,
            );
        expect(rising(1)).toBeLessThan(rising(0.65) - 5);
        expect(rising(0.65)).toBeLessThan(-5);
    });

    it("turns a car sliding past a ball as far toward it as the kick can", () => {
        //  Sliding 6 m/s to the left, no 5 m/s kick carries the car's
        //  flight at a ball dead ahead: the kick that turns the flight
        //  furthest toward it, square to the flight after it, turns 56.4°
        //  to the right and meets it as it passes.
        const press = aim({
            ball: ballAt(offset(2.5, 0, 0)),
            velocity: offset(0, -6, 0),
        });
        expect(press.share).toBe(1);
        expect(headingApart(press.direction, nose)).toBeCloseTo(56.4, 1);
        const flight = offset(0, -6, 0).addScaledVector(
            press.direction,
            kickSize,
        );
        expect(flight.dot(press.direction)).toBeCloseTo(0, 9);
    });

    it("caps the kick's turn in heading at its key", () => {
        const press = aim({
            ball: ballAt(offset(2.5, 0, 0)),
            velocity: offset(0, -6, 0),
            with: { flipAssistTurnDegrees: 45 },
        });
        expect(press.share).toBe(1);
        expect(headingApart(press.direction, nose)).toBeCloseTo(45, 3);
    });

    it("leads a moving ball: it aims at where the ball will be", () => {
        //  A ball 2.5 m ahead crossing to the right at 6 m/s.
        const press = aim({ ball: ballAt(offset(2.5, 0, 0), offset(0, 6, 0)) });
        const still = aim({ ball: ballAt(offset(2.5, 0, 0)) });
        expect(press.share).toBe(1);
        expect(headingApart(press.direction, nose)).toBeGreaterThan(15);
        expect(headingApart(still.direction, nose)).toBeCloseTo(0, 6);
    });

    it.each([
        ["the cone's edge", (a: number) => offset(2.5, 2.5 * Math.tan(a), 0)],
        [
            "the lowest ball",
            (a: number) =>
                offset(
                    2.5 * Math.cos(a + 0.611),
                    0,
                    -2.5 * Math.sin(a + 0.611),
                ),
        ],
    ] as const)(
        "fades the assist to none across %s, with no jump in the kick",
        (_, place) => {
            //  Steps of a tenth of a degree through the fade: no step turns
            //  the kick by more than a degree, though the lowest ball's
            //  fade takes a 65° dive away over 10°.
            let last: Vector3 | null = null;
            let shares = 0;
            for (let step = 0; step <= 300; step++) {
                const angle = ((25 + step / 10) * Math.PI) / 180;
                const press = aim({ ball: ballAt(place(angle)) });
                if (last)
                    expect(
                        (last.angleTo(press.direction) * 180) / Math.PI,
                    ).toBeLessThan(1);
                last = press.direction;
                if (press.share > 0 && press.share < 1) shares += 1;
            }
            expect(shares).toBeGreaterThan(50);
        },
    );
});

describe("the Manual kick, along the nose", () => {
    it.each([
        [
            "a car pitched 30° down flipping forward",
            attitude(30, 0),
            { x: 0, y: 1 },
            -30,
        ],
        [
            "a car pitched 80° down, held to the dive's turn",
            attitude(80, 0),
            { x: 0, y: 1 },
            -65,
        ],
        [
            "a car pitched 30° up flipping forward",
            attitude(-30, 0),
            { x: 0, y: 1 },
            0,
        ],
        [
            "a car pitched 30° up flipping back",
            attitude(-30, 0),
            { x: 0, y: -1 },
            -30,
        ],
        [
            "a car rolled 20° right flipping right",
            attitude(0, 20),
            { x: 1, y: 0 },
            -20,
        ],
    ] as const)(
        "tilts the kick along the face for %s",
        (_, rotation, keys, kickElevation) => {
            const press = aim({
                ball: ballAt(offset(1, 0, -2)),
                mode: FlipMode.Manual,
                rotation,
                keys,
            });
            expect(press.share).toBe(0);
            expect(elevation(press.direction)).toBeCloseTo(kickElevation, 3);
            expect(headingApart(press.direction, press.asked)).toBeCloseTo(
                0,
                6,
            );
        },
    );

    it("keeps the Classic kick level, a ball below or not", () => {
        const press = aim({
            ball: ballAt(offset(1, 0, -2)),
            mode: FlipMode.Classic,
            rotation: attitude(30, 0),
        });
        expect(press.share).toBe(0);
        expect(press.direction.toArray()).toEqual(nose.toArray());
    });
});

describe("the aim across the ball", () => {
    /** A forward flip with the keys `degreesRight` of a still ball 2.5 m
     *  ahead, the aim across the ball at `share` of its radius. */
    function across(degreesRight: number, share: number, isStick = true) {
        const radians = (degreesRight * Math.PI) / 180;
        return aim({
            ball: ballAt(offset(2.5, 0, 0)),
            keys: { x: Math.sin(radians), y: Math.cos(radians) },
            isStick,
            with: { flipAssistAimSide: share },
        });
    }

    it("aims at the centre inside the dead zone, or at a share of 0", () => {
        expect(across(10, 1).direction.x).toBeCloseTo(0, 9);
        expect(across(25, 0).direction.x).toBeCloseTo(0, 9);
    });

    it("slides the aim toward the side the keys lean past the dead zone", () => {
        //  25° is 13 of the 43° from the dead zone's 12° to the cone's 55°:
        //  the aim 13/43 of the radius right of the centre.
        const right = across(25, 1);
        const left = across(-25, 1);
        const slid = (tuning.ballRadius * 13) / 43;
        expect(right.share).toBe(1);
        expect(right.direction.x).toBeCloseTo(slid / Math.hypot(2.5, slid), 3);
        expect(left.direction.x).toBeCloseTo(-right.direction.x, 9);
    });

    it("aims at the centre on a direction the keys asked, whose eight steps cannot sit inside the dead zone", () => {
        expect(across(25, 1, false).direction.x).toBeCloseTo(0, 9);
        expect(across(45, 1, false).share).toBe(across(45, 0).share);
    });

    it("turns the kick by no more than a degree a step as the keys sweep past the ball", () => {
        let last: Vector3 | null = null;
        for (let step = -450; step <= 450; step++) {
            const { direction } = across(step / 10, 1);
            if (last)
                expect((last.angleTo(direction) * 180) / Math.PI).toBeLessThan(
                    1,
                );
            last = direction;
        }
    });
});

describe("the aim up and down the ball", () => {
    it.each([
        ["down 20°, at the top half", 20, 1],
        ["up 20°, at the bottom half", -20, -1],
        ["up 10°, inside the dead zone, at the centre", -10, 0],
    ] as const)("aims a car with its nose %s", (_, pitch, way) => {
        //  20° is 8 of the 43° from the dead zone's 12° to the cone's
        //  55°: the aim 8/43 of the radius off the centre.
        const press = aim({
            ball: ballAt(offset(2.5, 0, 0)),
            rotation: attitude(pitch, 0),
            with: { flipAssistAimHeight: 1 },
        });
        const slid = (way * tuning.ballRadius * 8) / 43;
        expect(press.share).toBe(1);
        expect(press.direction.y).toBeCloseTo(slid / Math.hypot(2.5, slid), 3);
    });

    it("aims at the centre at a share of 0", () => {
        const press = aim({
            ball: ballAt(offset(2.5, 0, 0)),
            rotation: attitude(-20, 0),
        });
        expect(press.direction.y).toBe(0);
    });

    it.each([
        ["50° below, a spike", -3],
        ["31° below", -1.5],
    ] as const)(
        "aims a level car at the centre of a ball %s at any share",
        (_, above) => {
            //  The car's own pitch slides the aim, never the line to the
            //  ball: a level car over a ball 50° below would read as
            //  pitched 50° up from the line, and aim at the ball's bottom.
            const press = (share: number) =>
                aim({
                    ball: ballAt(offset(2.5, 0, above)),
                    with: { flipAssistAimHeight: share },
                });
            expect(press(1).share).toBe(1);
            expect(press(1).direction.distanceTo(press(0).direction)).toBe(0);
        },
    );
});

describe("the flip's mode, from its two held buttons", () => {
    it.each([
        ["neither", false, false, FlipMode.Classic],
        ["Assisted's", true, false, FlipMode.Assisted],
        ["Manual's", false, true, FlipMode.Manual],
        ["both, which no setting holds", true, true, FlipMode.Assisted],
    ] as const)("reads %s held", (_, isAssist, isManual, mode) => {
        expect(readFlipMode(isAssist, isManual)).toBe(mode);
    });
});

describe("the assisted flip on the sprung car", () => {
    interface Flip {
        mode?: FlipMode;
        /** Where the car hovers still, its nose along -z. */
        at?: Vector3;
        rotation?: Quaternion;
        riseSpeed?: number;
        /** The ball's centre at the press, its velocity and its gravity. */
        ball: Vector3;
        ballVelocity?: Vector3;
        ballGravity?: number;
        changes?: Partial<Tuning>;
        /** What the flip holds, forward on the keys unless it says. */
        press?: Partial<CarControls>;
    }

    /** A sprung car hovering at `at` with its flip in hand flips forward at
     *  once in `mode`, Assisted unless it says, at a ball flying from
     *  `ball` on the real court. Answers the nearest the car came, its
     *  centre's nearest to the ball's, the hit where it met, and the
     *  nearest its hull came to the net's barrier. */
    function flipAt({
        mode = FlipMode.Assisted,
        at = new Vector3(-8, 7.2, 0),
        rotation,
        riseSpeed = 0,
        ball: start,
        ballVelocity = new Vector3(),
        ballGravity = 0,
        changes = {},
        press = { pitch: 1 },
    }: Flip) {
        const drive = startSprung({ ...tuning, ...changes }, { at, rotation });
        const { car } = drive;
        car.isGrounded = false;
        car.jumpPhase = JumpPhase.Airborne;
        car.hasRoll = true;
        car.hasSecondJump = true;
        car.floorTicks = 0;
        car.velocity.y = riseSpeed;
        const fly = (seconds: number, position: Vector3, velocity: Vector3) => {
            position
                .copy(start)
                .addScaledVector(ballVelocity, seconds)
                .add(new Vector3(0, (-ballGravity * seconds * seconds) / 2, 0));
            velocity
                .copy(ballVelocity)
                .add(new Vector3(0, -ballGravity * seconds, 0));
        };
        const ballCentre = new Vector3();
        const ballVelocityNow = new Vector3();
        const court = drive.court;
        court.ball = {
            radius: tuning.ballRadius,
            isBarred: () => false,
            readAt(seconds, position, velocity) {
                fly(drive.seconds + seconds, position, velocity);
                return true;
            },
            measureGap(centreAt, turn) {
                fly(drive.seconds, ballCentre, ballVelocityNow);
                return measureCarGap(
                    centreAt,
                    turn,
                    ballCentre,
                    tuning.ballRadius,
                    readCarBox(),
                );
            },
            measureLanding: () => Infinity,
            measureNetDepth: (position) =>
                measureNet(court.surface, court.side, position).clearance,
            measureBarrier: (centreAt, turn, normal) =>
                measureHullOffNet(court, centreAt, turn, normal),
        };
        let nearest = Infinity;
        let centreMiss = Infinity;
        let barrier = Infinity;
        let offAxis = Infinity;
        let hit: ReturnType<typeof computeHit> = null;
        const from = new Vector3();
        const turnFrom = new Quaternion();
        const ballFrom = new Vector3();
        const normal = new Vector3();
        const direction = new Vector3();
        from.copy(car.centre);
        turnFrom.copy(car.rotation);
        fly(0, ballFrom, ballVelocityNow);
        runSprung(
            drive,
            ticksIn(0.8),
            (tick) => ({ ...press, jump: tick === 0, flipMode: mode }),
            ({ car: moved, seconds }) => {
                if (direction.lengthSq() === 0)
                    direction.copy(moved.rollWorldDirection);
                fly(seconds, ballCentre, ballVelocityNow);
                centreMiss = Math.min(
                    centreMiss,
                    moved.centre.distanceTo(ballCentre),
                );
                const gap = measureCarGap(
                    moved.centre,
                    moved.rotation,
                    ballCentre,
                    tuning.ballRadius,
                    readCarBox(),
                );
                if (gap <= 0 && nearest > 0)
                    offAxis = new Vector3()
                        .subVectors(ballCentre, moved.centre)
                        .cross(moved.velocity.clone().normalize())
                        .length();
                nearest = Math.min(nearest, gap);
                barrier = Math.min(
                    barrier,
                    measureHullOffNet(
                        court,
                        moved.centre,
                        moved.rotation,
                        normal,
                    ),
                );
                if (!hit)
                    hit = computeHit(
                        {
                            carFrom: from,
                            carTo: moved.centre,
                            carRotationFrom: turnFrom,
                            carRotationTo: moved.rotation,
                            ballFrom,
                            ballTo: ballCentre,
                            tickSeconds,
                            roll: null,
                            carMotion: {
                                velocity: moved.velocity,
                                spin: new Vector3()
                                    .copy(moved.angularVelocity)
                                    .applyQuaternion(moved.rotation),
                            },
                            carBox: readCarBox(),
                        },
                        { ...tuning, ...changes },
                    );
                from.copy(moved.centre);
                turnFrom.copy(moved.rotation);
                ballFrom.copy(ballCentre);
            },
        );
        return {
            nearest,
            centreMiss,
            offAxis,
            barrier,
            direction,
            hit: hit as ReturnType<typeof computeHit>,
        };
    }

    /** A car hovering still 7.2 m up over a still ball 2 m ahead whose top
     *  stands 2 m under the car's centre. */
    const spike = (mode: FlipMode, riseSpeed = 0, changes = {}) =>
        flipAt({
            mode,
            riseSpeed,
            changes,
            ball: new Vector3(-8, 7.2 - 2 - tuning.ballRadius, -2),
        });

    it("dives onto a ball below and sends it down; Classic, the same flip passes over it", () => {
        const assisted = spike(FlipMode.Assisted);
        const plain = spike(FlipMode.Classic);
        expect(assisted.nearest).toBeLessThanOrEqual(0);
        expect(assisted.hit).not.toBeNull();
        expect(elevation(assisted.hit?.velocity ?? new Vector3())).toBeLessThan(
            -30,
        );
        expect(plain.nearest).toBeGreaterThan(0.3);
    });

    it.each([4, -4, -8])(
        "aims a car moving %d m/s up or down at the press through the ball's centre",
        (riseSpeed) => {
            //  The car's own vertical speed and gravity carry it as the
            //  height rule lets them, and the aim allows for that: the
            //  car's centre passes within 0.1 m of the ball's, where an aim
            //  from where the car stands at the press passes 0.2 m, 0.42 m
            //  and 0.75 m off it (measured 2026-12-05).
            const assisted = spike(FlipMode.Assisted, riseSpeed);
            expect(assisted.centreMiss).toBeLessThan(0.1);
            expect(
                elevation(assisted.hit?.velocity ?? new Vector3()),
            ).toBeLessThan(-25);
        },
    );

    it("meets a ball below with no height rule, the car's whole fall aimed for", () => {
        const assisted = spike(FlipMode.Assisted, -4, { rollVerticalKeep: 1 });
        expect(assisted.nearest).toBeLessThanOrEqual(0);
        expect(elevation(assisted.hit?.velocity ?? new Vector3())).toBeLessThan(
            -25,
        );
    });

    it("drives a ball ahead down harder from a car pitched down with the aim at its top half", () => {
        //  A ball 3 m ahead at the car's height. A level car's forward flip
        //  sends it 2.6 m/s down, and one pitched 20° down 1.6 m/s: the aim
        //  at its top half, which the slider's 1 moves 8/43 of the radius
        //  at 20°, gives back 2.3 m/s.
        const ahead = new Vector3(-8, 7.2, -3);
        const pitched = (share: number) => {
            const { hit } = flipAt({
                ball: ahead,
                rotation: attitude(20, 0),
                changes: { flipAssistAimHeight: share },
            });
            expect(hit).not.toBeNull();
            return hit?.velocity.y ?? 0;
        };
        expect(pitched(1)).toBeLessThan(pitched(0) - 0.5);
    });

    it("spikes a ball below from a level car the same at any height of the up and down slider", () => {
        const on = spike(FlipMode.Assisted, 0, { flipAssistAimHeight: 1 });
        const off = spike(FlipMode.Assisted);
        expect(on.hit).not.toBeNull();
        expect(on.hit?.velocity.y).toBe(off.hit?.velocity.y);
    });

    it.each([20, 30, 40, 50])(
        "drives a ball ahead down no more than a tenth harder than a level car from a nose %d° down",
        (pitch) => {
            //  The aim at the top half gives back what the pitch costs, and
            //  no more: measured 2026-12-05 with the slider at 1 and the
            //  cone at 55°, a level car 2.64 m/s down, a nose 20° down
            //  2.28, 40° 2.12 and 50° 1.37, none faster than the level
            //  car. A ball driven down hard is the spike's.
            const ahead = new Vector3(-8, 7.2, -3);
            const down = (rotation: Quaternion) => {
                const { hit } = flipAt({
                    ball: ahead,
                    rotation,
                    changes: { flipAssistAimHeight: 1 },
                });
                expect(hit).not.toBeNull();
                return -(hit?.velocity.y ?? 0);
            };
            expect(down(attitude(pitch, 0))).toBeLessThan(
                down(new Quaternion()) * 1.1,
            );
        },
    );

    it("aims a stick at full deflection across the ball as one a hair short of it, and the keys at the centre", () => {
        //  A ball 2.5 m off, 25° forward of a flip to the right: the stick
        //  across and the D key hold the same steer at the end of its
        //  travel, and only the stick's own input tells them apart.
        const rightFlip = (press: Partial<CarControls>) =>
            flipAt({
                ball: new Vector3(-8, 7.2, 0).add(offset(1.057, 2.266, 0)),
                press,
            }).direction;
        const full = rightFlip({ steer: 1, stickSteer: 1 });
        const short = rightFlip({ steer: 126 / 127, stickSteer: 126 / 127 });
        const keys = rightFlip({ steer: 1 });
        const apart = (a: Vector3, b: Vector3) =>
            (a.angleTo(b) * 180) / Math.PI;
        expect(apart(full, short)).toBeLessThan(0.5);
        expect(apart(full, keys)).toBeGreaterThan(2);
    });

    it("keeps a car off the net's barrier for a return across the net it cannot reach", () => {
        //  A car still by the net, a ball across it coming back over at
        //  8 m/s and running away along the net at 5 m/s: the kick's turn
        //  toward it would carry the car into the barrier and miss.
        const ball = {
            at: new Vector3(-1.08, 7, 0),
            ball: new Vector3(1.2, 6, -2),
            ballVelocity: new Vector3(-8, 0, -5),
            ballGravity: 4.25,
        };
        const assisted = flipAt(ball);
        const plain = flipAt({ ...ball, mode: FlipMode.Classic });
        expect(plain.barrier).toBeGreaterThan(0.05);
        expect(assisted.barrier).toBeGreaterThan(0.05);
    });

    it("meets a return coming back across the net that it can reach", () => {
        const assisted = flipAt({
            at: new Vector3(-1.6, 7, 0),
            ball: new Vector3(0.8, 6.6, -2.4),
            ballVelocity: new Vector3(-6, 0, 0),
        });
        expect(assisted.nearest).toBeLessThanOrEqual(0);
    });
});
