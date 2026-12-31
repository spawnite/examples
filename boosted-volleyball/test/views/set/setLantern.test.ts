// @vitest-environment node
import { Matrix4, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { readCarBox } from "../../../src/ball/contact";
import { readSetTier, SetTier } from "../../../src/ball/set";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    placeSetBase,
    readSetDome,
    readSetShell,
} from "../../../src/ball/setDome";
import { Side } from "../../../src/rules/sides";
import { createBallClear } from "../../../src/views/ball/ballClear";
import {
    createLanterns,
    lanternLook,
    lanternSeconds,
    type LanternPress,
    readBandLight,
    readLanternFrame,
    readLanternStart,
    setLanternDev,
} from "../../../src/views/set/setLantern";

//  The default reach of the shell from the middle of the strike box.
const reach = tuningDefaults.setReach;

/** Draws one press `age` seconds in round a car at the origin with the
 *  ball at `ball`; answers how many instances it wrote and whether it
 *  drew. */
function drawAt(
    age: number,
    {
        took = true,
        ball = new Vector3(
            0,
            0.5 + 1.15 + (reach * tuningDefaults.setHeightFactor) / 2,
            0,
        ),
        isBandShown = true,
    } = {},
) {
    setLanternDev.isBandShown = isBandShown;
    const lanterns = createLanterns(createBallClear());
    lanterns.begin();
    const drew = lanterns.draw(
        { side: Side.Orange, took, startSeconds: 0 },
        {
            age,
            centre: new Vector3(0, 0.5, 0),
            tuning: tuningDefaults,
            ball,
            ballRadius: 1.15,
        },
    );
    lanterns.finish();
    return { drew, count: lanterns.mesh.count };
}

const atStart = { ...setLanternDev };

afterEach(() => {
    Object.assign(setLanternDev, atStart);
});

const frameOf = (age: number, took = true, each = reach) =>
    readLanternFrame({ took }, age, each);

/** A frame that must still be visible at this point in the press. */
function activeFrame(age: number, took: boolean, distance = reach) {
    const frame = frameOf(age, took, distance);
    if (!frame) throw new Error(`No frame at ${age} s for set=${took}`);
    return frame;
}

/** Every frame of a press, a few milliseconds apart. */
function eachFrame(took: boolean) {
    const frames = [];
    for (let age = 0; age < lanternSeconds + 0.05; age += 0.005) {
        const frame = frameOf(age, took);
        if (frame) frames.push({ age, frame });
    }
    return frames;
}

describe("the press's hex band", () => {
    it.each([true, false])(
        "follows the roof and closes over it at the applied limits (set %s)",
        (took) => {
            const lanterns = createLanterns(createBallClear());
            const press = { side: Side.Orange, took, startSeconds: 0 };
            const centre = new Vector3(-12, 1, 4);
            for (const [setReach, setHeightFactor, ballRadius] of [
                [1, 2, 1.15],
                [0.5, 1, 0.4],
                [8, 3, 1.5],
            ] as const) {
                const tuning = {
                    ...tuningDefaults,
                    setReach,
                    setCleanReach: 0.3,
                    setHeightFactor,
                    ballRadius,
                };
                //  The shell stands where the ball's surface touches it,
                //  one ball radius inside the limit on its center.
                const radius = setReach;
                const height = setReach * setHeightFactor;
                for (const age of took ? [0, 0.15, 0.4, 0.5] : [0, 0.05]) {
                    centre.z += 1;
                    lanterns.begin();
                    lanterns.draw(press, {
                        age,
                        centre,
                        tuning,
                        ball: new Vector3(25, 12, 0),
                        ballRadius,
                    });
                    lanterns.finish();
                    expect(lanterns.mesh.count).toBe(1);
                    const matrix = new Matrix4();
                    lanterns.mesh.getMatrixAt(0, matrix);
                    expect(new Vector3().setFromMatrixPosition(matrix)).toEqual(
                        centre,
                    );
                    if (took && age < 0.4) {
                        expect(matrix.elements[5]).toBeLessThan(height);
                        continue;
                    }
                    expect(activeFrame(age, took).front).toBe(1);
                    //  A ball that touches the shell from the side or from
                    //  above is at the press's limit, to a millimeter.
                    const side = matrix.elements[0] + ballRadius;
                    const top = matrix.elements[5] + ballRadius;
                    const tierOf = (across: number, above: number) =>
                        readSetTier(across, above, tuning, ballRadius);
                    expect(tierOf(side - 0.001, 0)).toBe(SetTier.Loose);
                    expect(tierOf(side + 0.001, 0)).toBeNull();
                    expect(tierOf(0, top - 0.001)).toBe(SetTier.Loose);
                    expect(tierOf(0, top + 0.001)).toBeNull();
                    const vertices =
                        lanterns.mesh.geometry.getAttribute("position");
                    let error = 0,
                        floor = Infinity,
                        crown = 0;
                    const point = new Vector3();
                    for (let index = 0; index < vertices.count; index++) {
                        point
                            .fromBufferAttribute(vertices, index)
                            .applyMatrix4(matrix)
                            .sub(centre);
                        floor = Math.min(floor, point.y);
                        crown = Math.max(crown, point.y);
                        error = Math.max(
                            error,
                            Math.abs(
                                Math.hypot(
                                    point.x / radius,
                                    point.z / radius,
                                    point.y / height,
                                ) - 1,
                            ),
                        );
                    }
                    expect(error).toBeLessThan(1e-5);
                    expect(floor).toBeCloseTo(0);
                    expect(crown).toBeCloseTo(height);
                }
            }
        },
    );

    it("stands within 4 cm of where a press takes a ball that touches its slope", () => {
        const shell = readSetShell(readSetDome(reach, tuningDefaults), 1.15);
        for (let degrees = 0; degrees <= 90; degrees += 1) {
            const angle = (degrees * Math.PI) / 180;
            const across = shell.radius * Math.cos(angle);
            const above = shell.height * Math.sin(angle);
            const normal = new Vector3(
                across / shell.radius ** 2,
                above / shell.height ** 2,
                0,
            ).normalize();
            //  The ball's center, its surface `gap` off the shell there.
            const tierAt = (gap: number) =>
                readSetTier(
                    across + normal.x * (1.15 + gap),
                    above + normal.y * (1.15 + gap),
                    tuningDefaults,
                );
            expect(tierAt(-0.04), `${degrees} degrees, inside`).not.toBeNull();
            expect(tierAt(0.001), `${degrees} degrees, outside`).toBeNull();
        }
    });

    it("shrinks a miss on the roof to 0.4 m or 40% of a shorter reach", () => {
        for (const setReach of [0.5, 1, reach, 3]) {
            const lanterns = createLanterns(createBallClear());
            lanterns.begin();
            lanterns.draw(
                { side: Side.Orange, took: false, startSeconds: 0 },
                {
                    age: 0.05,
                    centre: new Vector3(),
                    tuning: { ...tuningDefaults, setReach },
                    ball: new Vector3(0, 1.15, 0),
                    ballRadius: 1.15,
                },
            );
            lanterns.finish();
            const matrix = new Matrix4();
            lanterns.mesh.getMatrixAt(0, matrix);
            expect(matrix.elements[0]).toBeCloseTo(
                Math.min(0.4, 0.4 * setReach),
            );
        }
    });

    it.each([0.5, 3.5, 8])(
        "holds a set's %f m edge before fading in place",
        (distance) => {
            const frame = (age: number) => activeFrame(age, true, distance);
            expect(frame(0.1).radius).toBeLessThan(distance / 2);
            expect(frame(0.25).radius).toBeGreaterThan(frame(0.1).radius);
            expect(frame(0.25).radius).toBeLessThan(distance);
            expect(frame(0.4).radius).toBeCloseTo(distance);
            expect(frame(0.5).radius).toBeCloseTo(distance);
            expect(frame(0.5).fade).toBe(frame(0.4).fade);
            const fading = frame(0.75);
            expect(fading.radius).toBeCloseTo(distance);
            expect(fading.fade).toBeLessThan(frame(0.5).fade);
        },
    );

    it("climbs a set's band, beats at its onset and its crest, and clears within a second", () => {
        //  Lit low on the shell by 0.05 s, as the rim opens.
        expect(readBandLight(frameOf(0.05)?.front ?? -1)).toBeGreaterThan(0.5);
        let last = -Infinity;
        for (const { frame } of eachFrame(true)) {
            expect(frame.front).toBeGreaterThanOrEqual(last);
            last = frame.front;
        }
        const { crest, onset } = lanternLook.set;
        expect(frameOf(onset.at)?.crest).toBe(onset.light);
        expect(frameOf(crest.at)?.crest).toBe(1);
        expect(frameOf(crest.to)?.crest).toBe(0);
        expect(frameOf(0.2)?.fade).toBe(1);
        expect(frameOf(0.2)?.cool).toBe(0);
        expect(lanternLook.set.out.to).toBeLessThanOrEqual(1);
        expect(frameOf(lanternLook.set.out.to)).toBeNull();
    });

    it("never leaves the rim standing alone, a set or a miss", () => {
        for (const took of [true, false])
            for (const { age, frame } of eachFrame(took))
                //  Wherever the rim shows, the band shows at least half as
                //  bright beside it.
                expect(
                    readBandLight(frame.front),
                    `${took ? "set" : "miss"} at ${age.toFixed(3)} s`,
                ).toBeGreaterThanOrEqual(frame.rim * 0.5);
    });

    it("shows a miss whole from the press, then drops it onto the roof", () => {
        const { miss } = lanternLook;
        //  The first frame stands at the reach the press was judged by.
        const first = activeFrame(0, false);
        expect(first.swell).toBe(1);
        expect(first.front).toBe(1);
        expect(first.rim).toBe(1);
        expect(first.fade).toBe(miss.light);
        expect(activeFrame(0, true).swell).toBe(0);
        let last = first;
        for (const { age, frame } of eachFrame(false)) {
            //  It only ever shrinks, so it never reaches for a ball that
            //  comes in after the press.
            expect(frame.swell).toBeLessThanOrEqual(last.swell);
            expect(frame.front).toBeLessThanOrEqual(last.front);
            expect(frame.fade).toBeLessThanOrEqual(last.fade);
            expect(frame.cool).toBe(1);
            if (age <= miss.holdSeconds) expect(frame.swell).toBe(1);
            last = frame;
        }
        expect(last.swell).toBeLessThan(0.5);
        expect(last.front).toBeLessThan(0.5);
        //  Long enough to see the gap it left, and gone before a set's
        //  shell starts to fade.
        expect(miss.holdSeconds).toBeGreaterThanOrEqual(0.15);
        expect(miss.out.to).toBeGreaterThanOrEqual(0.3);
        expect(miss.out.to).toBeLessThanOrEqual(lanternLook.set.out.from);
        expect(frameOf(miss.out.to, false)).toBeNull();
    });

    it.each([
        { closing: 10, gap: 0.5 },
        { closing: 20, gap: 1 },
        { closing: 20, gap: 2 },
        { closing: 36, gap: 3 },
    ])(
        "keeps a miss off a ball that comes in from $gap m away at $closing m/s",
        ({ closing, gap }) => {
            const lanterns = createLanterns(createBallClear());
            const press = { side: Side.Orange, took: false, startSeconds: 0 };
            let least = reach;
            for (const { age } of eachFrame(false)) {
                //  The ball comes in level with the roof, and passes over.
                const surface = reach + gap - closing * age;
                lanterns.begin();
                lanterns.draw(press, {
                    age,
                    centre: new Vector3(0, 1, 0),
                    tuning: tuningDefaults,
                    ball: new Vector3(surface + 1.15, 1, 0),
                    ballRadius: 1.15,
                });
                lanterns.finish();
                const matrix = new Matrix4();
                lanterns.mesh.getMatrixAt(0, matrix);
                const size = matrix.elements[0];
                const label = `${age.toFixed(3)} s after the press`;
                expect(size, label).toBeLessThanOrEqual(least + 1e-6);
                least = size;
                //  Nearer than this, the car itself meets the ball.
                if (surface > 0.45)
                    expect(size, label).toBeLessThanOrEqual(surface + 1e-6);
            }
        },
    );

    /** The radius the lantern last drew, meters. */
    const readDrawnRadius = (lanterns: ReturnType<typeof createLanterns>) => {
        const matrix = new Matrix4();
        lanterns.mesh.getMatrixAt(0, matrix);
        return matrix.elements[0];
    };

    /** Draws `press` at each frame of `ages` round a roof at 1 m with the
     *  ball at `ball`, and gives each radius it drew, null where it drew
     *  nothing. */
    function drawEach(
        press: LanternPress,
        ages: readonly number[],
        ball: Vector3,
        lanterns = createLanterns(createBallClear()),
    ) {
        return ages.map((age) => {
            lanterns.begin();
            const drew = lanterns.draw(press, {
                age,
                centre: new Vector3(0, 1, 0),
                tuning: tuningDefaults,
                ball,
                ballRadius: 1.15,
            });
            lanterns.finish();
            return drew ? readDrawnRadius(lanterns) : null;
        });
    }

    const holding = [0, 0.05, 0.1, lanternLook.miss.holdSeconds];

    it("keeps a miss whole over a ball below the roof, which no shell meets", () => {
        const press = { side: Side.Orange, took: false, startSeconds: 0 };
        //  Three meters under the roof, a meter across.
        for (const radius of drawEach(press, holding, new Vector3(1, -2, 0)))
            expect(radius).toBeCloseTo(reach);
    });

    //  The ball's surface half a meter from the center of the shell.
    const inside = new Vector3(1.65, 1, 0);

    it("keeps a miss whole on a ball it reached but refused, for its speed or the net", () => {
        const press = {
            side: Side.Orange,
            took: false,
            startSeconds: 0,
            isReached: true,
        };
        for (const radius of drawEach(press, holding, inside))
            expect(radius).toBeCloseTo(reach);
    });

    it("pushes a miss back off a ball the press found out of reach, though drawn inside", () => {
        //  The page draws a later frame than the press's tick, so a ball
        //  that came on can stand inside the shell by the first one.
        const press = { side: Side.Orange, took: false, startSeconds: 0 };
        for (const radius of drawEach(press, holding, inside))
            expect(radius).toBeLessThanOrEqual(0.5 + 1e-6);
    });

    it.each([
        { isGuessSet: true, heard: 3 },
        { isGuessSet: true, heard: 10 },
        { isGuessSet: false, heard: 3 },
        { isGuessSet: false, heard: 10 },
    ])(
        "only moves on from the size it drew when the room overrules a guess of a set ($isGuessSet) on frame $heard",
        ({ isGuessSet, heard }) => {
            const press = {
                side: Side.Orange,
                took: isGuessSet,
                startSeconds: 0,
            };
            const lanterns = createLanterns(createBallClear());
            const far = new Vector3(6, 1, 0);
            const ages = Array.from({ length: 50 }, (_, index) => index / 60);
            const guessed = drawEach(
                press,
                ages.slice(0, heard),
                far,
                lanterns,
            );
            const before = guessed.at(-1) ?? 0;
            press.took = !isGuessSet;
            for (const [index, radius] of drawEach(
                press,
                ages.slice(heard),
                far,
                lanterns,
            ).entries()) {
                if (radius === null) break;
                const label = `frame ${index} after the room's word`;
                if (isGuessSet)
                    expect(radius, label).toBeLessThanOrEqual(before + 1e-6);
                else
                    expect(radius, label).toBeGreaterThanOrEqual(before - 1e-6);
            }
        },
    );

    it("draws nothing once its seconds are over", () => {
        expect(drawAt(lanternLook.set.out.to).drew).toBe(false);
        expect(drawAt(lanternLook.miss.out.to, { took: false }).drew).toBe(
            false,
        );
    });
});

describe("the upright dome's base", () => {
    it.each([0, Math.PI / 3, Math.PI / 2, Math.PI])(
        "starts at the highest corner even at %f radians of roll",
        (angle) => {
            const rotation = new Quaternion().setFromAxisAngle(
                new Vector3(0, 0, 1),
                angle,
            );
            const at = new Vector3(10, 8, -4);
            const box = readCarBox();
            const center = new Vector3()
                .copy(box.centre)
                .applyQuaternion(rotation)
                .add(at);
            const base = placeSetBase(at, rotation, new Vector3());
            expect(base.x).toBeCloseTo(center.x);
            expect(base.z).toBeCloseTo(center.z);
            expect(base.y).toBeCloseTo(
                center.y +
                    Math.abs(Math.sin(angle)) * box.halves[0] +
                    Math.abs(Math.cos(angle)) * box.halves[1],
            );
        },
    );
});

describe("a heard press's start", () => {
    it("keeps the page's own press at its tick and starts another car's when heard", () => {
        expect(readLanternStart({ startSeconds: 20 }, true, 20.15)).toBe(20);
        expect(readLanternStart({ startSeconds: 20 }, false, 20.15)).toBe(
            20.15,
        );
    });
});

describe("the band over the ball", () => {
    it("is off by default", () => {
        expect(setLanternDev.isBandShown).toBe(false);
    });

    it("covers the ball with two halves once its center enters the growing dome", () => {
        expect(drawAt(0.08).count).toBe(1);
        expect(drawAt(0.4).count).toBe(3);
    });

    it("never shows for a ball out of reach", () => {
        for (const ball of [
            new Vector3(
                0,
                0.5 + 1.15 + reach * tuningDefaults.setHeightFactor + 0.01,
                0,
            ),
            new Vector3(0, 0, 0),
            new Vector3(reach + 1.15 + 0.01, 0.5, 0),
        ])
            expect(drawAt(0.4, { ball }).count).toBe(1);
    });

    it("stays off behind its flag", () => {
        expect(drawAt(0.4, { isBandShown: false }).count).toBe(1);
    });
});
