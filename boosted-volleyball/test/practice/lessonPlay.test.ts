// @vitest-environment node
import {
    addTrait,
    CommandStatus,
    readControlled,
    readGameSeconds,
    readLocalPlayer,
    sendCommand,
    setTrait,
} from "@spawnite/engine/core";
import { afterEach, describe, expect, it } from "vitest";
import { holdBall } from "../../src/ball/ball";
import { findBotCar } from "../../src/bots/court";
import { readBots } from "../../src/bots/botDrivers";
import { CarTrait, readLocalCar, setCarFromRoom } from "../../src/car/car";
import { FlipMode } from "../../src/car/flipAssist";
import {
    LessonAction,
    LessonId,
    PracticePhase,
    readActivityStamp,
    readPracticeActivity,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import { atStart, readCurrentStep } from "../../src/practice/lessonScreen";
import { readMissLine, type LessonLine } from "../../src/practice/lessonWords";
import { tuningDefaults } from "../../src/tuning/defaults";
import { boostGate, driveRings } from "../../src/practice/lessonPose";
import { Onboarding, PracticeProgressTrait } from "../../src/practice/progress";
import { findMatchEntity, RefereeTrait } from "../../src/rules/matchState";
import { Side, SideTrait } from "../../src/rules/sides";
import { Vector3 } from "three";
import { placeCar } from "../ball/hitRoom";
import { openLessonRoom, type LessonRoom } from "./lessonRoom";

//  Each step as a newcomer plays it, on the page's own input: the plain
//  way through, and the plain way to miss. A miss gives the same start
//  back at once, facing the target, whatever is still held.

let open: LessonRoom | undefined;
afterEach(async () => {
    await open?.room.close();
    open = undefined;
});

async function begin(
    lessonId: LessonId,
    link: Parameters<typeof openLessonRoom>[0] = {},
) {
    open = await openLessonRoom(link);
    await open.start(lessonId);
    return open;
}

/** Words that would tell a player they were early or late. */
const timing = /early|late|soon/i;

/** A line's words, without its glyphs. */
const lineText = (line: LessonLine) =>
    line.filter((part) => typeof part === "string").join("");

/** The most seconds from a miss to the next try. */
const quickReset = 1.5;

describe("the drive", { timeout: 60_000 }, () => {
    it("gives a player past the ring a start behind it, and keeps the rings taken", async () => {
        const play = await begin(LessonId.Drive);
        //  Straight on at full throttle: through the first ring, and past
        //  the second, which stands to the right.
        play.drive(() => ({ throttle: 1 }));
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Miss,
            beat: 1,
        });
        expect(await play.playToNextRep()).toBeLessThan(quickReset);
        play.drive(null);
        await play.room.play(0.1);
        const { centre, velocity } = play.readCar();
        expect(play.lesson()).toMatchObject({ beat: 1, attempt: 2 });
        const [, ring] = driveRings;
        expect(
            Math.hypot(centre.x - ring.x, centre.z - ring.z),
        ).toBeGreaterThan(6);
        //  Its nose on the ring: the throttle alone takes it.
        expect(velocity.length()).toBeLessThan(3);
        play.drive(() => ({ throttle: 1 }));
        await play.room.playUntil(() => play.lesson().beat === 2, {
            maxSeconds: 4,
        });
    });

    it("never resets a player who waits to read", async () => {
        const play = await begin(LessonId.Drive);
        await play.room.play(25);
        expect(play.lesson()).toMatchObject({
            attempt: 1,
            phase: PracticePhase.Running,
        });
    });
});

describe("the boost", { timeout: 60_000 }, () => {
    it.each([
        [
            "held all the way, with no throttle",
            { boost: () => true, throttle: 0 },
        ],
        [
            "tapped once, then coasting through on the throttle",
            { boost: (tick: number) => tick >= 30 && tick < 34, throttle: 1 },
        ],
        [
            "let go long before the gate",
            { boost: (tick: number) => tick < 40, throttle: 1 },
        ],
    ])("clears a pass with the boost %s", async (_, { boost, throttle }) => {
        const play = await begin(LessonId.Boost);
        play.drive(({ tick }) => ({ boost: boost(tick), throttle }));
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Crossed,
        });
    });

    it("gives a pass without the boost its start back, and the same held throttle with the boost clears", async () => {
        const play = await begin(LessonId.Boost);
        let isBoosting = false;
        play.drive(() => ({ throttle: 1, boost: isBoosting }));
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Miss,
            reason: RepReason.Crossed,
        });
        expect(await play.playToNextRep()).toBeLessThan(quickReset);
        expect(play.readCar().centre.x).toBeLessThan(boostGate.x - 18);
        isBoosting = true;
        await play.playToResult();
        expect(play.lesson().outcome).toBe(RepOutcome.Clear);
    });

    it("counts no boost from the attempt before", async () => {
        const play = await begin(LessonId.Boost);
        //  Boosted wide of the gate, then through it on the throttle.
        let isWide = true;
        play.drive(({ tick }) => ({
            throttle: 1,
            boost: isWide,
            steer: isWide && tick > 10 && tick < 40 ? 1 : 0,
        }));
        await play.playToResult();
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        expect(play.lesson().reason).not.toBe(RepReason.Crossed);
        isWide = false;
        await play.playToNextRep();
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Miss,
            reason: RepReason.Crossed,
        });
    });

    it("counts a boost still held through the reset", async () => {
        const play = await begin(LessonId.Boost);
        play.drive(({ tick, x }) => ({
            throttle: 1,
            boost: x > -8 || play.lesson().attempt > 1,
            steer: tick < 0 ? 1 : 0,
        }));
        await play.playToResult();
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        await play.playToNextRep();
        await play.playToResult();
        expect(play.lesson().outcome).toBe(RepOutcome.Clear);
    });
});

describe("the flip", { timeout: 60_000 }, () => {
    /** A jump, then W and a second press a third of a second on. */
    const flip = ({ tick }: { tick: number }) => ({
        jump: (tick >= 10 && tick < 14) || (tick >= 30 && tick < 34),
        throttle: tick >= 28 && tick < 40 ? 1 : 0,
    });

    it("asks for a flip on open sand alone first, then the same flip into a ball", async () => {
        const play = await begin(LessonId.Flip);
        await play.room.play(0.2);
        //  No ball in the way yet.
        expect(play.readBall().position.x).toBeGreaterThan(20);
        play.drive(flip);
        await play.playToResult();
        //  Done as a part of the step, not the step.
        expect(play.lesson().outcome).toBe(RepOutcome.Milestone);
        const progress = play.page.player.get(PracticeProgressTrait);
        expect(progress?.clearedLessons ?? []).not.toContain(LessonId.Flip);
        play.drive(null);
        expect(await play.playToNextRep()).toBeLessThan(3);
        await play.room.play(0.1);
        expect(play.lesson()).toMatchObject({
            lessonId: LessonId.Flip,
            beat: 1,
            attempt: 1,
        });
        expect(play.readBall().isHeld).toBe(true);
        expect(play.readBall().position.x).toBeLessThan(0);
    });

    it.each([
        ["with no direction", {}],
        ["with the car leaned aside", { steer: 1 }],
        ["backward", { throttle: -1 }],
    ])(
        "puts a second press %s on open sand back at once, with why",
        async (_, held) => {
            const play = await begin(LessonId.Flip);
            play.drive(({ tick }) => ({
                ...held,
                jump: (tick >= 10 && tick < 14) || (tick >= 30 && tick < 34),
            }));
            await play.playToResult(2);
            expect(play.lesson()).toMatchObject({
                outcome: RepOutcome.Miss,
                reason: RepReason.Press,
            });
            expect(await play.playToNextRep()).toBeLessThan(quickReset);
            expect(play.lesson().beat).toBe(0);
        },
    );

    it("gives a flip past the ball its start back, with the ball", async () => {
        const play = await begin(LessonId.Flip);
        play.drive(flip);
        await play.playToResult();
        play.drive(null);
        await play.playToNextRep();
        //  Under the ball and on.
        play.drive(() => ({ throttle: 1, steer: 0.12 }));
        await play.playToResult();
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        expect(await play.playToNextRep()).toBeLessThan(quickReset);
        expect(play.lesson()).toMatchObject({ beat: 1, attempt: 2 });
    });
});

/** Ticks a second the page steps. */
const tickRate = 60;
it.each([
    [0, /later/],
    [0.8, /sooner/],
] as const)(
    "coaches the boost direction after missing Fly with a %f s delay",
    { timeout: 60_000 },
    async (delay, correction) => {
        const play = await begin(LessonId.Lift);
        play.drive(({ tick }) => ({
            lift: true,
            boost: tick >= delay * tickRate,
        }));
        await play.playToResult();
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        expect(
            lineText(readMissLine(LessonId.Lift, play.lesson().reason)),
        ).toMatch(correction);
    },
);

//  A late touch still clears Fly. The last crossing can skim the tape.
it.each([0.15, 0.25, 0.3, 0.35, 0.45])(
    "clears Fly when the player reacts %f s after the boost cue",
    { timeout: 60_000 },
    async (reaction) => {
        const play = await begin(LessonId.Lift);
        const { netHeight, ballRadius, netThickness } = tuningDefaults;
        let cue: number | undefined;
        let clearance = Infinity;
        play.drive(({ tick }) => {
            const car = readLocalCar(play.page.world)?.get(CarTrait);
            const current = readCurrentStep(LessonId.Lift, 0, {
                ...atStart,
                isAirborne: car?.isGrounded === false,
                isLifting: car?.isLifting === true,
                height: car?.centre.y ?? 0,
            });
            if (current === 1) cue ??= tick;
            return {
                lift: true,
                boost: cue !== undefined && tick - cue >= reaction * tickRate,
            };
        });
        //  The ball's lowest underside over the net's top while it
        //  overlaps the net's plane.
        await play.room.playUntil(
            () => {
                const ball = play.readBall();
                if (
                    !ball.isHeld &&
                    Math.abs(ball.position.x) < ballRadius + netThickness / 2
                )
                    clearance = Math.min(
                        clearance,
                        ball.position.y - ballRadius - netHeight,
                    );
                return play.lesson().phase === PracticePhase.Result;
            },
            { maxSeconds: 14 },
        );
        expect(cue).toBeDefined();
        expect(play.lesson().outcome).toBe(RepOutcome.Clear);
        if (reaction <= 0.35) {
            expect(play.lesson().reason).toBe(RepReason.Crossed);
            expect(Number.isFinite(clearance)).toBe(true);
            if (reaction <= 0.3) expect(clearance).toBeGreaterThan(0.25);
        }
    },
);

it(
    "keeps a boosted smash that climbs over the ball until the car is past it, then gives the start back",
    { timeout: 60_000 },
    async () => {
        const play = await begin(LessonId.Smash);
        await play.room.play(0.2);
        const ball = play.readBall().position.clone();
        //  Space held, the boost from 0.85 s, and no press: the car climbs
        //  3 m over the ball while still behind it, then on over it.
        let highest = 0;
        play.drive(({ tick, y }) => {
            highest = Math.max(highest, y - ball.y);
            return { lift: true, boost: tick >= 0.85 * tickRate };
        });
        await play.playToResult(4);
        const { centre } = play.readCar();
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        expect(highest).toBeGreaterThan(3);
        expect(centre.x).toBeGreaterThan(ball.x);
        expect(await play.playToNextRep()).toBeLessThan(quickReset);
    },
);

it(
    "puts a fly on Space alone, which climbs over the ball, back at its start within three seconds",
    { timeout: 60_000 },
    async () => {
        const play = await begin(LessonId.Lift);
        await play.room.play(0.2);
        const from = play.readCar().centre.clone();
        play.drive(() => ({ lift: true }));
        await play.playToResult(3);
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        expect(await play.playToNextRep()).toBeLessThan(quickReset);
        play.drive(null);
        await play.room.play(0.2);
        expect(play.readCar().centre.distanceTo(from)).toBeLessThan(0.2);
    },
);

describe("the set and Kai's smash", { timeout: 60_000 }, () => {
    /** Drives under the ball, stops, and presses Set. */
    async function setToKai(play: LessonRoom) {
        const { pressSet } = await import("../../src/ball/set");
        const ballX = play.readBall().position.x;
        play.drive(({ x }) => ({
            throttle: x < ballX - 3 ? 1 : x < ballX - 0.6 ? 0.3 : 0,
        }));
        await play.room.playUntil(() => play.readCar().centre.x > ballX - 0.9, {
            maxSeconds: 8,
        });
        pressSet(play.page.world);
        await play.room.playUntil(() => !play.readBall().isHeld, {
            maxSeconds: 1,
        });
    }

    it("has Kai lift and flip into the player's own set, over the net to a point", async () => {
        const play = await begin(LessonId.Set);
        await play.room.play(0.5);
        const [kai] = readBots(play.room.world);
        if (!kai) throw new Error("No Kai.");
        const kaiCar = findBotCar(play.room.world, kai.bot);
        if (!kaiCar) throw new Error("Kai has no car.");
        await setToKai(play);
        expect(play.lesson()).toMatchObject({
            phase: PracticePhase.Running,
            beat: 1,
        });
        let wasLifted = false;
        let hasFlipped = false;
        await play.room.playUntil(
            () => {
                const state = kaiCar.get(CarTrait);
                wasLifted ||= !!state?.isLiftedOff;
                hasFlipped ||= (state?.flipsSpent ?? 0) > 0;
                return play.lesson().phase === PracticePhase.Result;
            },
            { maxSeconds: 7 },
        );
        expect({ wasLifted, hasFlipped }).toEqual({
            wasLifted: true,
            hasFlipped: true,
        });
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Handoff,
        });
        expect(play.readBall().position.x).toBeGreaterThan(0);
        //  Kai leaves with the step: the smash is the player's alone.
        play.drive(null);
        await play.playToNextRep();
        await play.room.play(0.2);
        expect(play.lesson().lessonId).toBe(LessonId.Smash);
        expect(readBots(play.room.world)).toEqual([]);
        expect(
            readControlled(play.room.world, play.page.player, CarTrait),
        ).toHaveLength(1);
    });

    it.each([1.9, 0.9, -0.4])(
        "takes the set of a car that never lets go of W, pressed %d m before the ball",
        async (before) => {
            const { pressSet } = await import("../../src/ball/set");
            const play = await begin(LessonId.Set);
            await play.room.play(0.5);
            const at = play.readBall().position.x - before;
            play.drive(() => ({ throttle: 1 }));
            await play.room.playUntil(() => play.readCar().centre.x > at, {
                maxSeconds: 6,
            });
            pressSet(play.page.world);
            await play.playToResult(9);
            expect(play.lesson()).toMatchObject({
                outcome: RepOutcome.Clear,
                reason: RepReason.Handoff,
            });
        },
    );

    it.each([0, 80])(
        "takes the press under the ball after one made too far from it, at %i ms",
        async (latency) => {
            const { pressSet, readLocalSet } =
                await import("../../src/ball/set");
            const play = await begin(LessonId.Set, { latency });
            await play.room.play(0.5);
            const ballX = play.readBall().position.x;
            //  The page's car runs ahead of the room's by the delay.
            const ada = readLocalPlayer(play.page.world);
            const readPageX = () =>
                (ada &&
                    readControlled(play.page.world, ada, CarTrait)[0]?.get(
                        CarTrait,
                    )?.centre.x) ??
                -Infinity;
            play.drive(() => ({ throttle: 1 }));
            for (const before of [4, 3, 1]) {
                await play.room.playUntil(() => readPageX() > ballX - before, {
                    maxSeconds: 6,
                });
                //  A miss leaves the key ready on the page and in the room.
                expect(readLocalSet(play.page.world)?.state).toBe("ready");
                expect(play.lesson().beat).toBe(0);
                pressSet(play.page.world);
            }
            await play.playToResult(9);
            expect(play.lesson()).toMatchObject({
                attempt: 1,
                outcome: RepOutcome.Clear,
                reason: RepReason.Handoff,
            });
        },
    );

    it("cools after the set it took, and a miss outside the lesson still costs its wait", async () => {
        const { pressSet, readLocalSet } = await import("../../src/ball/set");
        const play = await begin(LessonId.Set);
        await play.room.play(0.5);
        await setToKai(play);
        const left = () => readLocalSet(play.page.world)?.secondsLeft ?? 0;
        expect(left()).toBeGreaterThan(tuningDefaults.setCooldownSeconds - 2);
        const leave = sendCommand(
            play.page.world,
            drills.commands.lessonAction,
            {
                ...readActivityStamp(play.page.world),
                action: LessonAction.Exit,
                expectedEpoch: readPracticeActivity(play.room.world).repEpoch,
            },
        );
        const { status } = await play.room.playUntil(leave);
        expect(status).toBe(CommandStatus.Accepted);
        await play.room.play(1);
        //  A held ball far off, as the lesson's own waits, still costs it.
        await play.room.runAuthoritativeSystem((step) => {
            setCarFromRoom(step, play.car, { setReadyAtSeconds: 0 });
            const { x, z } = play.readCar().centre;
            holdBall(step, { x: x + 9, y: 1.4, z });
        });
        await play.room.play(0.3);
        expect(left()).toBe(0);
        pressSet(play.page.world);
        await play.room.play(0.3);
        expect(left()).toBeGreaterThan(tuningDefaults.setWhiffSeconds - 0.6);
        expect(play.readCar().setReadyAtSeconds).toBeGreaterThan(
            readGameSeconds(play.room.world) + 1,
        );
    });

    it("leaves the ball to Kai where the player flies up into it too", async () => {
        const play = await begin(LessonId.Set);
        await play.room.play(0.5);
        await setToKai(play);
        play.drive(() => ({ lift: true }));
        await play.room.play(0.6);
        //  Straight under the ball and rising into it.
        const below = play.readBall().position.clone();
        below.y -= 2;
        await play.room.runAuthoritativeSystem(
            placeCar(play.car, below, { velocity: new Vector3(0, 9, 0) }),
        );
        let nearest = Infinity;
        await play.room.playUntil(
            () => {
                const { position } = play.readBall();
                nearest = Math.min(
                    nearest,
                    play.readCar().centre.distanceTo(position),
                );
                return play.lesson().phase === PracticePhase.Result;
            },
            { maxSeconds: 7 },
        );
        //  Nearer than the ball's own radius: the car went through it.
        expect(nearest).toBeLessThan(1);
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Handoff,
        });
    });
});

describe("the smash", { timeout: 60_000 }, () => {
    /** Seconds after Space that the boost is added, inside the 0.6 s to
     *  1.05 s that score (test/practice/lessonSmashSweep.extended.test.ts). */
    const boostAfter = 0.85;

    /** Space held, the boost added `boostAfter` on, and one press as soon
     *  as the cue lights, or `late` ticks on. */
    function smash(late = 0, after = boostAfter) {
        let readyAt = -1;
        return ({
            tick,
            isStrikeReady,
        }: {
            tick: number;
            isStrikeReady: boolean;
        }) => {
            if (readyAt < 0 && isStrikeReady) readyAt = tick;
            const since = readyAt < 0 ? -1 : tick - readyAt - late;
            return {
                lift: true,
                boost: tick >= after * tickRate,
                jump: since >= 0 && since < 4,
            };
        };
    }

    it.each([0.7, 0.85, 1])(
        "scores with the boost added %f s after Space and the press on green",
        async (after) => {
            const play = await begin(LessonId.Smash);
            play.drive(smash(0, after));
            await play.playToResult();
            expect(play.lesson()).toMatchObject({
                outcome: RepOutcome.Clear,
                reason: RepReason.Crossed,
            });
        },
    );

    it.each([
        ["0.3 s after the cue", 0, 18],
        ["as a page 80 ms away sees the cue", 80, 4],
        ["0.2 s after a page 80 ms away sees the cue", 80, 12],
    ])("scores on a press %s", async (_, latency, late) => {
        const play = await begin(LessonId.Smash, { latency });
        play.drive(smash(late));
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Crossed,
        });
    });

    it.each([0.1, 0.3, 0.6])(
        "ends a try that jumps off the sand at once, with the lift %f s after it",
        async (liftAfter) => {
            const play = await begin(LessonId.Smash);
            await play.room.play(0.2);
            const jumpedAt = readGameSeconds(play.room.world);
            play.drive(({ tick }) => ({
                jump: tick < 4,
                lift: tick >= liftAfter * 60,
            }));
            await play.playToResult(1);
            expect(readGameSeconds(play.room.world) - jumpedAt).toBeLessThan(
                0.2,
            );
            expect(play.lesson()).toMatchObject({
                outcome: RepOutcome.Miss,
                reason: RepReason.Press,
            });
            expect(await play.playToNextRep()).toBeLessThan(quickReset);
        },
    );

    it("scores the next try with the lift held through the retry, after a jump", async () => {
        const play = await begin(LessonId.Smash);
        play.drive(({ tick }) => ({ jump: tick < 4, lift: tick >= 8 }));
        await play.playToResult(1);
        await play.playToNextRep();
        const press = smash(4);
        let from = -1;
        play.drive((sight) => {
            if (from < 0) from = sight.tick;
            return press({ ...sight, tick: sight.tick - from });
        });
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            attempt: 2,
            outcome: RepOutcome.Clear,
            reason: RepReason.Crossed,
        });
    });

    it("gives a player who holds the jump through the retry a try that waits", async () => {
        const play = await begin(LessonId.Smash);
        play.drive(() => ({ jump: true }));
        await play.playToResult(1);
        await play.playToNextRep();
        await play.room.play(1);
        expect(play.lesson()).toMatchObject({
            attempt: 2,
            phase: PracticePhase.Running,
        });
    });

    it("lets Classic jump off the sand, then lift", async () => {
        const play = await begin(LessonId.Smash);
        play.drive(({ tick }) => ({
            flipMode: FlipMode.Classic,
            jump: tick < 4,
            lift: tick >= 8,
        }));
        await play.room.play(0.6);
        expect(play.lesson()).toMatchObject({
            attempt: 1,
            phase: PracticePhase.Running,
        });
    });

    it("calls a press past the ball the same plain miss as one before it", async () => {
        const play = await begin(LessonId.Smash);
        const ballY = play.readBall().position.y;
        let pressedAt = Infinity;
        play.drive(({ tick, y }) => {
            //  Over the ball, where a flip would reach nothing.
            if (y > ballY + 1.8) pressedAt = Math.min(pressedAt, tick);
            return {
                lift: true,
                jump: tick >= pressedAt && tick < pressedAt + 4,
            };
        });
        await play.playToResult();
        expect(pressedAt).toBeLessThan(Infinity);
        const { outcome, reason } = play.lesson();
        expect(outcome).toBe(RepOutcome.Miss);
        expect(lineText(readMissLine(LessonId.Smash, reason))).not.toMatch(
            timing,
        );
    });

    it("puts a press long before the cue back within three seconds of it, as a press that met nothing", async () => {
        const play = await begin(LessonId.Smash);
        play.drive(({ tick }) => ({
            lift: true,
            jump: tick >= 30 && tick < 34,
        }));
        await play.room.play(0.5);
        const pressedAt = readGameSeconds(play.room.world);
        await play.playToResult(2);
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Miss,
            reason: RepReason.Press,
        });
        await play.playToNextRep();
        expect(readGameSeconds(play.room.world) - pressedAt).toBeLessThan(3);
    });

    it("puts a car that climbs over the ball with W held back at its start", async () => {
        const play = await begin(LessonId.Smash);
        play.drive(() => ({ lift: true, throttle: 1 }));
        await play.playToResult(3);
        expect(play.lesson().outcome).toBe(RepOutcome.Miss);
        expect(await play.playToNextRep()).toBeLessThan(quickReset);
    });

    it.each([
        ["its own side's last touch", false],
        ["no touch of its side", true],
    ])("lights the cue for a seated car after %s: %s", async (_, isLit) => {
        const play = await begin(LessonId.Smash);
        await play.room.runAuthoritativeSystem((step) => {
            const match = findMatchEntity(step.world);
            if (!match) throw new Error("No match record.");
            addTrait(step, play.car, SideTrait, { side: Side.Orange, seat: 0 });
            setTrait(step, match, RefereeTrait, {
                countSide: Side.Orange,
                touches: 1,
                toucher: isLit ? null : play.car,
            });
        });
        let wasLit = false;
        play.drive(({ tick, isStrikeReady }) => {
            wasLit ||= isStrikeReady;
            return { lift: true, boost: tick >= boostAfter * tickRate };
        });
        await play.room.play(2);
        expect(wasLit).toBe(isLit);
    });

    it("scores from rest with Space and one press, and finishes the tutorial", async () => {
        const play = await begin(LessonId.Smash);
        play.drive(smash(8));
        await play.playToResult();
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Crossed,
        });
        expect(play.readBall().position.x).toBeGreaterThan(0);
        const progress = play.page.player.get(PracticeProgressTrait);
        expect(progress?.onboarding).toBe(Onboarding.Done);
        expect(progress?.clearedLessons).toContain(LessonId.Smash);
    });

    it.each([
        ["no press at all", () => ({ lift: true })],
        [
            "a press on the ground, long before the cue",
            ({ tick }: { tick: number }) => ({
                lift: tick > 6,
                jump: tick < 4,
            }),
        ],
    ])(
        "gives %s the same start back within two seconds of the miss",
        async (_, script) => {
            const play = await begin(LessonId.Smash);
            await play.room.play(0.2);
            const from = play.readCar().centre.clone();
            const ball = play.readBall().position.clone();
            play.drive(script);
            await play.playToResult();
            expect(play.lesson().outcome).toBe(RepOutcome.Miss);
            expect(await play.playToNextRep()).toBeLessThan(quickReset);
            play.drive(null);
            await play.room.play(0.2);
            expect(play.readCar().centre.distanceTo(from)).toBeLessThan(0.2);
            expect(play.readBall().position.distanceTo(ball)).toBeLessThan(
                0.05,
            );
            expect(play.readBall().isHeld).toBe(true);
        },
    );
});
