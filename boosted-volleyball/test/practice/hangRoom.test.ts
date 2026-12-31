// @vitest-environment node
import { readActivityStamp } from "../../src/practice/activity";
import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
    TransformTrait,
} from "@spawnite/engine/core";
import { afterEach, describe, expect, it } from "vitest";
import { findBall } from "../../src/ball/ball";
import { noRoll } from "../../src/car/car";
import { FlipMode } from "../../src/car/flipAssist";
import type { CarControls } from "../../src/car/inputs";
import {
    DrillKind,
    drills,
    readDrill,
    readHangSpot,
} from "../../src/practice/drills";
import { tuningDefaults } from "../../src/tuning/defaults";
import { referenceJump } from "../car/simulate";
import { timeout } from "../ball/hitRoom";
import { heard, openCourt, script } from "./smash";
import { drillCourt, setPracticeTuning, standDrillCourt } from "./practiceRoom";

//  The still ball that opens the Smash pack as a player meets it, in a
//  real room on the court: from the run-up, the car drives at full
//  throttle, jumps 6 m short of the ball, and flips forward with the
//  assist 10 ticks after the jump's 12 held ticks. At the default height
//  that flip sends the hung ball up and over the net, the slam the shot is
//  for.

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
    heard.length = 0;
});

/** The approach: jump `jumpShort` metres short of the ball's x, hold it
 *  12 ticks, and flip forward `flipAfter` ticks later, in `flipMode`. */
function readApproach(
    readX: () => number,
    ballX: number,
    { jumpShort = 6, flipAfter = 10, flipMode = FlipMode.Assisted } = {},
) {
    let jumpAt = -1;
    let tick = 0;
    return (): Partial<CarControls> => {
        tick++;
        if (jumpAt < 0 && readX() >= ballX - jumpShort) jumpAt = tick;
        const since = jumpAt < 0 ? -1 : tick - jumpAt;
        const held = { throttle: 1, flipMode };
        if (since >= 0 && since < 12) return { ...held, jump: true };
        if (since >= 12 + flipAfter && since < 15 + flipAfter)
            return { ...held, jump: true };
        return held;
    };
}

/** Opens a court on the hanging ball and drives Ada's car into it on
 *  `options`' approach, until the room accepts a hit. */
async function driveIntoHungBall(options: Parameters<typeof readApproach>[2]) {
    const { room, pages, cars } = await openCourt(["Ada"], 0);
    close = () => room.close();
    const [ada] = pages;
    const [car] = cars;
    if (!ada || !car) throw new Error("Ada has no car.");
    // The same flip with a 1.5 m ball fails to cross within two seconds.
    await room.runAuthoritativeSystem((step) => {
        standDrillCourt(step);
        // At 2.5 m/s this jump misses the hung ball on the assisted run.
        setPracticeTuning(step, referenceJump);
    });
    await room.play(0.2);
    const started = sendCommand(ada.world, drills.commands.startDrill, {
        ...readActivityStamp(ada.world),
        drill: DrillKind.Smash,
    });
    await room.play(0.5);
    expect((await started).status).toBe(CommandStatus.Accepted);
    expect(readDrill(room.world).drill).toBe(DrillKind.Smash);
    const spot = readHangSpot(room.world);
    expect(spot.y).toBe(tuningDefaults.drillHangHeight);
    const pageCar = ada.findPageEntity(car);
    const readX = () =>
        (pageCar && readTrait(pageCar, TransformTrait)?.position.x) ??
        tuningDefaults.practiceSpawnX;
    const stop = script(ada, readApproach(readX, spot.x, options));
    await room.playUntil(() => heard.length > 0, { maxSeconds: 3 });
    await room.play(0.05);
    stop();
    const [hit] = heard;
    if (!hit) throw new Error("No hit.");
    return { room, hit };
}

describe("the smash pack's still ball in a room", () => {
    it(
        "takes an assisted forward flip from the run-up into the hung ball over the 5 m net",
        async () => {
            const { room, hit } = await driveIntoHungBall({});
            expect(["clean", "good"]).toContain(hit.grade);
            //  The flip made the hit: one flip, its roll still running at
            //  the contact and started before it, latched forward at the
            //  net.
            expect(hit.flipsSpent).toBe(1);
            expect(hit.rollStartSeconds).not.toBe(noRoll);
            expect(hit.rollStartSeconds).toBeLessThanOrEqual(hit.launchSeconds);
            expect(hit.rollWorldDirection.x).toBeGreaterThan(0.7);
            //  It crosses the net's plane clear over the net wall.
            const readBall = () => {
                const ball = findBall(room.world);
                const flown =
                    ball &&
                    readFlight(room.world, ball, {
                        atSeconds: readGameSeconds(room.world),
                    });
                if (!flown) throw new Error("No ball in flight.");
                return flown.position;
            };
            await room.playUntil(() => readBall().x > 0, { maxSeconds: 2 });
            expect(readBall().y).toBeGreaterThan(
                drillCourt.netHeight + drillCourt.ballRadius,
            );
        },
        timeout,
    );

    it(
        "meets the ball short of clean on the same run-up and jump with the flip withheld",
        async () => {
            //  The flip's press comes far too late to fire before the jump
            //  meets the ball.
            const { hit } = await driveIntoHungBall({ flipAfter: 600 });
            expect(hit.flipsSpent).toBe(0);
            expect(hit.rollStartSeconds).toBe(noRoll);
            expect(hit.grade).not.toBe("clean");
        },
        timeout,
    );
});
