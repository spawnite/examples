// A lesson as a player meets it: a real room, one page, and what the page
// holds each tick on its own input.
import {
    CommandStatus,
    readControlled,
    readFlight,
    readGameSeconds,
    readLocalPlayer,
    readTrait,
    sendCommand,
} from "@spawnite/engine/core";
import { findBall } from "../../src/ball/ball";
import { CarTrait } from "../../src/car/car";
import { isCarStrikeCued } from "../../src/car/cars";
import { FlipMode } from "../../src/car/flipAssist";
import type { CarControls } from "../../src/car/inputs";
import { game } from "../../src/game";
import {
    LessonId,
    LessonTrait,
    PracticePhase,
    readActivityStamp,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import { holdControls } from "../car/driving";
import { startPracticeRoom } from "./practiceRoom";

/** What the driver sees on a tick: ticks since the script began, and the
 *  room's own car and ball. */
export interface LessonSight {
    tick: number;
    x: number;
    y: number;
    isGrounded: boolean;
    isStrikeReady: boolean;
}

interface LessonRoomOptions {
    /** The page's one-way delay to the room, milliseconds. */
    latency?: number;
    /** Plugins the room adds for the test alone, such as a hit log. */
    testPlugins?: Parameters<typeof startPracticeRoom>[0]["testPlugins"];
}

export async function openLessonRoom({
    latency = 0,
    testPlugins,
}: LessonRoomOptions = {}) {
    const room = await startPracticeRoom({ game, seed: 1, testPlugins });
    const page = await room.joinPage({
        name: "Ada",
        seed: 1,
        link: {
            latencyMilliseconds: latency,
            jitterMilliseconds: latency / 4,
        },
    });
    await room.play(1);
    const [car] = readControlled(room.world, page.player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    const ada = readLocalPlayer(page.world);
    const [pageCar] = ada ? readControlled(page.world, ada, CarTrait) : [];
    if (!pageCar) throw new Error("Ada's page has no car.");
    const lesson = () => {
        const record = room.world.queryFirst(LessonTrait)?.get(LessonTrait);
        if (!record) throw new Error("No lesson.");
        return record;
    };
    const readCar = () => {
        const state = readTrait(car, CarTrait);
        if (!state) throw new Error("No car record.");
        return state;
    };
    const readBall = () => {
        const ball = findBall(room.world);
        const flown =
            ball &&
            readFlight(room.world, ball, {
                atSeconds: readGameSeconds(room.world),
            });
        if (!flown) throw new Error("No ball.");
        return flown;
    };
    let script: ((sight: LessonSight) => Partial<CarControls>) | null = null;
    let tick = 0;
    page.onStep(() => {
        if (!script) return holdControls(page, {});
        const { centre, isGrounded } = readCar();
        holdControls(page, {
            aerialSafety: true,
            flipMode: FlipMode.Assisted,
            ...script({
                tick: tick++,
                x: centre.x,
                y: centre.y,
                isGrounded,
                //  The cue as the page draws it.
                isStrikeReady: isCarStrikeCued(
                    page.world,
                    pageCar,
                    readGameSeconds(page.world),
                ),
            }),
        });
    });
    return {
        room,
        page,
        car,
        lesson,
        readCar,
        readBall,
        async start(lessonId: LessonId) {
            const started = sendCommand(
                page.world,
                drills.commands.startLesson,
                { ...readActivityStamp(page.world), lessonId },
            );
            const { status } = await room.playUntil(started);
            if (status !== CommandStatus.Accepted)
                throw new Error(`The room refused ${lessonId}.`);
        },
        /** Holds what `next` answers on each tick from now, or nothing. */
        drive(next: typeof script) {
            script = next;
            tick = 0;
        },
        /** Plays until the rep under way has its result. */
        playToResult: (maxSeconds = 12) =>
            room.playUntil(() => lesson().phase === PracticePhase.Result, {
                maxSeconds,
            }),
        /** Plays from a result until the next rep runs, and gives its
         *  seconds on the room's clock. */
        async playToNextRep(maxSeconds = 16) {
            const from = readGameSeconds(room.world);
            await room.playUntil(
                () => lesson().phase === PracticePhase.Running,
                { maxSeconds },
            );
            return readGameSeconds(room.world) - from;
        },
    };
}

export type LessonRoom = Awaited<ReturnType<typeof openLessonRoom>>;
