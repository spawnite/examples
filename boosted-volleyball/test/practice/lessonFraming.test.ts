// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    Phase,
    readEvents,
    readGameSeconds,
    readTrait,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { BallHitEvent } from "../../src/ball/hits";
import { readBots } from "../../src/bots/botDrivers";
import { findBotCar } from "../../src/bots/court";
import { CarTrait } from "../../src/car/car";
import { readTopBandShare } from "../../src/hud/kit/topBand";
import {
    LessonId,
    PracticePhase,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import {
    findTuningEntity,
    readTuning,
    TuningTrait,
} from "../../src/tuning/tuning";
import { readCarOutline } from "../../src/views/car/drawnCar";
import { arePointsInFrame, readBallTop } from "../views/carFrame";
import { createLessonEye, readOnScreen, stepLessonEye } from "./lessonEye";
import { openLessonRoom, type LessonRoom } from "./lessonRoom";

//  The steps a newcomer could not read from the old starts, through the
//  shared ball camera at its default settings on a real room: the fly's
//  and the smash's start frame the whole car, the ball under the HUD's
//  top band and the net's top, and the set's Kai waits right of the ball
//  from the start and stays in the frame as it comes into its spike.

const hits: { car: Entity | null; atSeconds: number }[] = [];
const hitLog = definePlugin(() => ({
    name: "lesson-framing-hits",
    systems: [
        defineSystem({
            name: "logHits",
            phase: Phase.Rules,
            run: (step) => {
                if (!step.authoritative) return;
                for (const { record } of readEvents(step, BallHitEvent))
                    hits.push({
                        car: record.car,
                        atSeconds: readGameSeconds(step),
                    });
            },
        }),
    ],
}));

let open: LessonRoom | undefined;
afterEach(async () => {
    await open?.room.close();
    open = undefined;
});

/** Where the room's car stands as a page draws it, the pose the car's
 *  camera follows and its outline stands on. */
function readDrawnCar({ car }: LessonRoom) {
    const pose = readTrait(car, TransformTrait);
    if (!pose) throw new Error("The car has no pose.");
    return { position: pose.position.clone(), rotation: pose.rotation.clone() };
}

/** The HUD's top band on a 1080-row screen, in the frame's -1 to 1 units
 *  down from its top edge. */
const topBand = 2 * readTopBandShare(1080);

/** Opens `lessonId` and steps the ball camera on the room's world from
 *  its placement, calling `look` on every tick with the camera. */
async function watch(
    lessonId: LessonId,
    look?: (camera: ReturnType<typeof stepLessonEye>) => void,
) {
    hits.length = 0;
    open = await openLessonRoom({ testPlugins: [hitLog()] });
    const play = open;
    // At 1.25 m Lift misses the margin and Kai loses the handoff.
    await play.room.runAuthoritativeSystem((step) => {
        const record = findTuningEntity(step.world);
        if (!record) throw new Error("No tuning record.");
        // Kai needs the five-second boost bar for the approach.
        setTrait(step, record, TuningTrait, {
            ballRadius: 1.15,
            boostSeconds: 5,
        });
    });
    await play.start(lessonId);
    expect(readTuning(play.room.world).ballRadius).toBeCloseTo(1.15, 5);
    const eye = createLessonEye();
    let last = readGameSeconds(play.room.world);
    let isPlaced = true;
    let camera = eye.camera;
    const step = () => {
        const now = readGameSeconds(play.room.world);
        //  The wait reads its condition more than once a tick.
        if (!isPlaced && now === last) return camera;
        const car = readDrawnCar(play);
        camera = stepLessonEye(eye, play.room.world, {
            at: car.position,
            attitude: car.rotation,
            ball: play.readBall().position,
            deltaSeconds: Math.max(now - last, 1 / 60),
            isPlaced,
        });
        isPlaced = false;
        last = now;
        look?.(camera);
        return camera;
    };
    /** Plays to `isDone`, stepping the camera on every tick. */
    const playWatching = (isDone: () => boolean, maxSeconds: number) =>
        play.room.playUntil(
            () => {
                step();
                return isDone();
            },
            { maxSeconds },
        );
    const settled = readGameSeconds(play.room.world) + 0.5;
    await playWatching(() => readGameSeconds(play.room.world) >= settled, 1);
    return { play, camera: step(), playWatching };
}

describe("the lesson's frames", { timeout: 60_000 }, () => {
    it.each([LessonId.Lift, LessonId.Smash])(
        "frames the whole car, the ball and the net at the %s step's start",
        async (lessonId) => {
            const { play, camera } = await watch(lessonId);
            const car = readDrawnCar(play);
            const ball = play.readBall().position;
            const tuning = readTuning(play.room.world);
            expect(
                arePointsInFrame(
                    camera,
                    {
                        at: car.position,
                        attitude: car.rotation,
                        points: readCarOutline(),
                    },
                    0.05,
                ),
            ).toBe(true);
            expect(readOnScreen(camera, ball).isSeen).toBe(true);
            expect(readBallTop(camera, ball, tuning.ballRadius)).toBeLessThan(
                1 - topBand,
            );
            const netTop = new Vector3(0, tuning.netHeight, car.position.z);
            expect(readOnScreen(camera, netTop).isSeen).toBe(true);
        },
    );

    it("shows Kai right of the ball from the set's start, and in the frame for the last second before its spike", async () => {
        const { pressSet } = await import("../../src/ball/set");
        const seen: { atSeconds: number; isSeen: boolean }[] = [];
        const kai: { car: Entity | null } = { car: null };
        const { play, camera, playWatching } = await watch(
            LessonId.Set,
            (watching) => {
                const at = kai.car?.get(CarTrait)?.centre;
                if (at)
                    seen.push({
                        atSeconds: readGameSeconds(play.room.world),
                        isSeen: readOnScreen(watching, at.clone()).isSeen,
                    });
            },
        );
        const [partner] = readBots(play.room.world);
        kai.car = (partner && findBotCar(play.room.world, partner.bot)) ?? null;
        const kaiAt = kai.car?.get(CarTrait)?.centre;
        if (!kaiAt) throw new Error("No Kai.");
        const kaiOnScreen = readOnScreen(camera, kaiAt.clone());
        const ballOnScreen = readOnScreen(camera, play.readBall().position);
        expect(kaiOnScreen.isSeen).toBe(true);
        //  The court's +z is a player's right as the player faces the net.
        expect(kaiOnScreen.x).toBeGreaterThan(ballOnScreen.x + 0.2);
        //  The player drives under the ball, stops and sets it.
        const at = play.readBall().position.x - 0.9;
        play.drive(({ x }) => ({ throttle: x < at ? 1 : 0 }));
        await playWatching(() => play.readCar().centre.x > at, 6);
        pressSet(play.page.world);
        play.drive(null);
        await playWatching(
            () => play.lesson().phase === PracticePhase.Result,
            9,
        );
        expect(play.lesson()).toMatchObject({
            outcome: RepOutcome.Clear,
            reason: RepReason.Handoff,
        });
        const spike = hits.find((hit) => hit.car === kai.car);
        if (!spike) throw new Error("Kai never hit the ball.");
        const comingIn = seen.filter(
            ({ atSeconds }) =>
                atSeconds >= spike.atSeconds - 1 && atSeconds < spike.atSeconds,
        );
        expect(comingIn.length).toBeGreaterThan(50);
        expect(comingIn.every(({ isSeen }) => isSeen)).toBe(true);
    });
});
