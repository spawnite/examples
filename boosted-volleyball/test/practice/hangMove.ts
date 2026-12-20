import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { expect } from "vitest";
import { findBall } from "../../src/ball/ball";
import { FlipMode } from "../../src/car/flipAssist";
import type { CarControls } from "../../src/car/inputs";
import {
    readActivityStamp,
    readPracticeActivity,
} from "../../src/practice/activity";
import { readPackIndex } from "../../src/practice/drillShots";
import {
    DrillKind,
    DrillTrait,
    drills,
    readHangSpot,
} from "../../src/practice/drills";
import { holdControls } from "../car/driving";
import { heard, openCourt } from "./smash";

//  A scripted move at the hanging ball on a keyboard's own inputs, at the
//  default settings: W is the throttle and the pitch together, A and D
//  steer all the way or not at all, Aerial Safety is on, so W held through
//  a take-off keeps the nose level until it is let go, and the flip is
//  Assisted. A flip is W with a jump press.

/** One move at a hanging ball: drive at it or stand, take off, climb on
 *  the lift, then flip forward into it. */
export interface HangMove {
    /** Whether W is held on the sand before the take-off. */
    isDriving: boolean;
    /** Whether the rear boost fires on the sand. */
    isBoostingOnSand: boolean;
    /** The ball's distance across the sand at which the car takes off. */
    takeoffWithin: number;
    /** Whether the take-off is a jump, else the lift alone. */
    isJumping: boolean;
    /** Whether W stays held through the climb, which Aerial Safety holds
     *  level where W was held at the take-off. */
    isHoldingW: boolean;
    /** Seconds after the take-off the rear boost fires, null for none. */
    boostAfterSeconds: number | null;
    /** The flip comes once the car's centre is this high against the
     *  ball's... */
    flipAbove: number;
    /** ...and this near it across the sand. */
    flipWithin: number;
    /** Metres short of the ball, toward the car's own end, the approach
     *  aims at until it is near, so the car meets the ball heading for
     *  the net. */
    aimShort: number;
}

/** Ticks the jump is held on take-off, and the flip's press. */
const jumpTicks = 12;
const flipTicks = 3;
/** How far off the heading the ball must be before A or D is held. */
const steerDeadZone = 0.12;

/** The keys for `move` at the ball `spot`, read each tick from the car's
 *  pose on the page. */
function readHangKeys(pageCar: Entity | null, spot: Vector3, move: HangMove) {
    const forward = new Vector3();
    let tick = 0;
    let takeoffAt = -1;
    let flipAt = -1;
    return (): Partial<CarControls> => {
        tick++;
        const pose = pageCar && readTrait(pageCar, TransformTrait);
        if (!pose) return {};
        const at = pose.position;
        forward.set(0, 0, -1).applyQuaternion(pose.rotation);
        const across = Math.hypot(spot.x - at.x, spot.z - at.z);
        const aim = across > move.aimShort + 2 ? move.aimShort : 0;
        const toX = spot.x - aim - at.x;
        const toZ = spot.z - at.z;
        //  Right of the heading is a positive steer.
        const turn = (forward.x * toZ - forward.z * toX) / Math.hypot(toX, toZ);
        const steer =
            tick < 3 || turn > steerDeadZone
                ? 1
                : turn < -steerDeadZone
                  ? -1
                  : 0;
        const keys = {
            throttle: move.isDriving ? 1 : 0,
            boost: move.isBoostingOnSand,
            steer,
            aerialSafety: true,
            flipMode: FlipMode.Assisted,
        };
        if (takeoffAt < 0 && across <= move.takeoffWithin) takeoffAt = tick;
        if (takeoffAt < 0) return keys;
        const since = tick - takeoffAt;
        if (
            flipAt < 0 &&
            since > jumpTicks + 2 &&
            at.y - spot.y >= move.flipAbove &&
            across <= move.flipWithin
        )
            flipAt = tick;
        if (flipAt < 0)
            return {
                ...keys,
                throttle: move.isHoldingW ? 1 : 0,
                boost:
                    move.boostAfterSeconds !== null &&
                    since >= move.boostAfterSeconds * 60,
                jump: move.isJumping && since < jumpTicks,
                lift: true,
            };
        return { ...keys, throttle: 1, jump: tick - flipAt < flipTicks };
    };
}

/** Where the drill's shot under way stands in its pack. */
export function readPackPlace(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    if (!held) throw new Error("No drill record.");
    return readPackIndex(held.drill, held);
}

/** What one move at a hanging ball did. */
export interface HangShotResult {
    landing: Vector3 | null;
    /** The car's first hit of the ball, if any. */
    hit: (typeof heard)[number] | null;
    /** Where the pack stands after the rep's beat. */
    place: number;
}

/** Keeps a room's close as soon as the room opens, so a step that throws
 *  still closes it. */
export type KeepClose = (close: () => Promise<void>) => void;

/** A court on the hanging ball, its rep waiting at a pack entry. */
export type HangCourt = Awaited<ReturnType<typeof openCourt>> & {
    page: TestPage;
    car: Entity;
};

/** The pack's entries a court steps through at most before its place. */
const maxSteps = 8;

/** Opens a court on the hanging ball and steps its pack to the entry
 *  `place`, each command accepted. */
export async function openHangCourt(
    place: number,
    keep: KeepClose,
): Promise<HangCourt> {
    heard.length = 0;
    const court = await openCourt(["Ada"], 0);
    const { room, pages, cars } = court;
    keep(() => room.close());
    const [page] = pages;
    const [car] = cars;
    if (!page || !car) throw new Error("Ada has no car.");
    const send = async <Result>(sent: Promise<Result>) => {
        await room.play(0.1);
        return sent;
    };
    const started = await send(
        sendCommand(page.world, drills.commands.startDrill, {
            ...readActivityStamp(page.world),
            drill: DrillKind.Hang,
        }),
    );
    expect(started.status).toBe(CommandStatus.Accepted);
    for (
        let step = 0;
        step < maxSteps && readPackPlace(room.world) < place;
        step++
    ) {
        const stepped = await send(
            sendCommand(page.world, drills.commands.stepShot, {
                ...readActivityStamp(page.world),
                direction: "next",
                expectedEpoch: readPracticeActivity(page.world).repEpoch,
            }),
        );
        expect(stepped.status).toBe(CommandStatus.Accepted);
    }
    expect(readPackPlace(room.world)).toBe(place);
    await room.play(0.4);
    return { ...court, page, car };
}

/** Opens a court on the hanging ball at its pack entry `place`, plays
 *  `move` at it, and reads what came of it. */
export async function playHangShot(
    place: number,
    move: HangMove,
    keep: KeepClose,
): Promise<HangShotResult> {
    const { room, page, car } = await openHangCourt(place, keep);
    const spot = readHangSpot(room.world);
    const keys = readHangKeys(
        page.findPageEntity(car),
        new Vector3(spot.x, spot.y, spot.z),
        move,
    );
    const stop = page.onStep(() => holdControls(page, keys()));
    let landing: Vector3 | null = null;
    for (let tick = 0; tick < 6 * 60 && !landing; tick++) {
        await room.play(1 / 60);
        const ball = findBall(room.world);
        const flown =
            ball &&
            readFlight(room.world, ball, {
                atSeconds: readGameSeconds(room.world),
            });
        if (flown && flown.landedAtSeconds !== null && !flown.isHeld)
            landing = flown.position.clone();
    }
    stop();
    holdControls(page, {});
    await room.play(1.4);
    return {
        landing,
        hit: heard.find((one) => one.car !== null) ?? null,
        place: readPackPlace(room.world),
    };
}
