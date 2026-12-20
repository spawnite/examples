// @vitest-environment node
import {
    CommandStatus,
    readControlled,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { findBall } from "../../src/ball/ball";
import { CarTrait } from "../../src/car/car";
import { FlipMode } from "../../src/car/flipAssist";
import { game } from "../../src/game";
import {
    LessonId,
    LessonTrait,
    PracticePhase,
    RepOutcome,
    RepReason,
    readActivityStamp,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import { findLessonLanding } from "../../src/views/effects/freePlayPoint";
import { readTuning } from "../../src/tuning/tuning";
import { holdControls } from "../car/driving";
import { flipOnOpenSand, isFlipBallUp } from "./lessonWorld";
import { playAtMost, startPracticeRoom } from "./practiceRoom";

//  The flip step played as a player plays it, on the page's own input: the
//  boost at the held ball, a jump a few metres short, a forward flip
//  into it on the default Assisted flip. The ball lands on the far floor,
//  and the page reads that one landing for the burst.

let room: TestRoom | undefined;

afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Ticks a press is held. */
const tapTicks = 3;
/** Metres short of the ball's centre the jump and the flip come: the
 *  middle timing of `lessonFlipSweep.extended.test.ts`. */
const jumpShort = 7.5;
const flipShort = 2.5;

it("lands a real flip's ball on the far floor, and shows the page one landing to burst", async () => {
    room = await startPracticeRoom({ game, seed: 1 });
    const started = room;
    const ada = await started.joinPage({
        name: "Ada",
        seed: 1,
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
    });
    await started.play(1);
    const [car] = readControlled(started.world, ada.player, CarTrait);
    if (!car) throw new Error("Ada has no car.");
    let isDriving = false;
    let jumpTick = -1;
    let flipTick = -1;
    let tick = 0;
    /** Where each launch the page drew landing came down, by its time. */
    const landings = new Map<number, number>();
    /** The farthest the room's ball flew along the court. */
    let farthestX = -Infinity;
    ada.onStep(() => {
        const ball = findBall(started.world);
        const flown = ball
            ? readFlight(started.world, ball, {
                  atSeconds: readGameSeconds(started.world),
              })
            : null;
        if (isDriving && flown)
            farthestX = Math.max(farthestX, flown.position.x);
        const landing = findLessonLanding(ada.world);
        const down =
            landing &&
            readFlight(ada.world, landing.ball, {
                atSeconds: landing.atSeconds,
            });
        if (down) landings.set(landing.launchedAtSeconds, down.position.x);
        if (!isDriving) return holdControls(ada, {});
        const ballX = -readTuning(started.world).lessonFlipFromNet;
        const x = readTrait(car, CarTrait)?.centre.x ?? -Infinity;
        if (jumpTick < 0 && x >= ballX - jumpShort) jumpTick = tick;
        if (
            jumpTick >= 0 &&
            flipTick < 0 &&
            tick >= jumpTick + tapTicks + 1 &&
            x >= ballX - flipShort
        )
            flipTick = tick;
        const isJump =
            (jumpTick >= 0 && tick < jumpTick + tapTicks) ||
            (flipTick >= 0 && tick < flipTick + tapTicks);
        holdControls(ada, {
            flipMode: FlipMode.Assisted,
            //  W pitches the flip forward on the keys.
            throttle: 1,
            boost: jumpTick < 0,
            jump: isJump,
        });
        tick++;
    });
    const start = sendCommand(ada.world, drills.commands.startLesson, {
        ...readActivityStamp(ada.world),
        lessonId: LessonId.Flip,
    });
    expect((await started.playUntil(start)).status).toBe(
        CommandStatus.Accepted,
    );
    await started.play(0.2);
    //  The flip on open sand, then the ball.
    await started.runAuthoritativeSystem((step) => flipOnOpenSand(step, car));
    await started.playUntil(() => isFlipBallUp(started.world), {
        maxSeconds: 5,
    });
    await started.play(0.2);
    landings.clear();
    isDriving = true;
    const lesson = () =>
        started.world.queryFirst(LessonTrait)?.get(LessonTrait);
    await playAtMost(
        started,
        () => lesson()?.phase === PracticePhase.Result,
        8,
    );
    isDriving = false;
    expect(flipTick).toBeGreaterThan(jumpTick);
    expect(lesson()).toMatchObject({
        phase: PracticePhase.Result,
        outcome: RepOutcome.Clear,
        reason: RepReason.Crossed,
    });
    //  Crossed is the room's word for a landing on the far floor, which
    //  the dead ball's hop takes up at once.
    expect(farthestX).toBeGreaterThan(3);
    //  The page's record catches up with the room's result.
    await started.play(0.3);
    const [at, ...others] = landings.values();
    expect(at).toBeGreaterThan(0);
    expect(others).toEqual([]);
}, 60_000);
