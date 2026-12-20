// @vitest-environment node
import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    sendCommand,
    type World,
} from "@spawnite/engine/core";
import { afterEach, describe, expect, it } from "vitest";
import { isInsideCourt, readArenaNumbers } from "../../src/arena/dimensions";
import { findBall } from "../../src/ball/ball";
import type { CarControls } from "../../src/car/inputs";
import { readActivityStamp } from "../../src/practice/activity";
import { readPackIndex } from "../../src/practice/drillShots";
import {
    DrillKind,
    DrillTrait,
    drills,
    kickoffHoldSeconds,
} from "../../src/practice/drills";
import { tuningDefaults } from "../../src/tuning/defaults";
import { timeout } from "../ball/hitRoom";
import { holdControls } from "../car/driving";
import { heard, openCourt } from "./smash";

//  The drills' applied defaults as a player meets them, in a real room on
//  the court: an untouched feed comes down in court on the player's half,
//  and one scripted press, the kind a newcomer finds within a few tries,
//  saves it back over the net. A contact alone is not a save.

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
    heard.length = 0;
});

const court = readArenaNumbers(tuningDefaults);

/** A court with Ada on `drill`, and a rep runner: each rep resets the
 *  drill and plays `script` by the seconds since the room placed the shot,
 *  read on the page's own step, until the ball lands or the rep's time
 *  passes. The page runs ahead of the room, so a script's input reaches
 *  the room a few ticks after its second. */
async function openDrill(drill: DrillKind) {
    const { room, pages } = await openCourt(["Ada"], 0);
    close = () => room.close();
    const [ada] = pages;
    if (!ada) throw new Error("Ada has no page.");
    const send = async <Result>(sent: Promise<Result>) => {
        await room.play(0.1);
        return sent;
    };
    expect(
        (
            await send(
                sendCommand(ada.world, drills.commands.startDrill, {
                    ...readActivityStamp(ada.world),
                    drill,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    let controls: (seconds: number) => Partial<CarControls> = () => ({});
    ada.onStep(() => holdControls(ada, controls(readGameSeconds(ada.world))));
    const playRep = async (
        script: (seconds: number) => Partial<CarControls>,
    ) => {
        controls = () => ({});
        await send(
            sendCommand(ada.world, drills.commands.resetDrill, {
                ...readActivityStamp(ada.world),
            }),
        );
        heard.length = 0;
        const placedAt = readPlacedAt(room.world);
        controls = (seconds) => script(seconds - placedAt);
        let crossed = false;
        for (let tick = 0; tick < (7 + kickoffHoldSeconds) * 60; tick++) {
            await room.play(1 / 60);
            const ball = findBall(room.world);
            const flown =
                ball &&
                readFlight(room.world, ball, {
                    atSeconds: readGameSeconds(room.world),
                });
            if (!flown) continue;
            if (heard.length > 0 && flown.position.x > 0) crossed = true;
            if (flown.landedAtSeconds !== null && !flown.isHeld) {
                controls = () => ({});
                return {
                    touched: heard.some((hit) => hit.car !== null),
                    crossed,
                    landing: { x: flown.position.x, z: flown.position.z },
                };
            }
        }
        controls = () => ({});
        return {
            touched: heard.some((hit) => hit.car !== null),
            crossed,
            landing: null,
        };
    };
    return { room, ada, send, playRep };
}

/** The game second the room placed the shot under way. */
function readPlacedAt(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    if (!held) throw new Error("No drill record.");
    return held.fedAtSeconds;
}

/** When a waiting player taps steer at rest, the input that launches the
 *  shot: half a second after the kickoff hold ends. */
const tapAt = kickoffHoldSeconds + 0.5;

/** A tap of steer at `tapAt`, then `script` by the seconds since it. */
function afterTap(
    script: (sinceTap: number) => Partial<CarControls> = () => ({}),
) {
    return (seconds: number): Partial<CarControls> => ({
        ...(seconds >= tapAt && seconds < tapAt + 0.05 ? { steer: 1 } : {}),
        ...(seconds >= tapAt ? script(seconds - tapAt) : {}),
    });
}

/** W held from the launch, the press itself launching the shot, at `tapAt`. */
function driveAtLaunch(seconds: number): Partial<CarControls> {
    return seconds >= tapAt ? { throttle: 1 } : {};
}

/** W from `delay` seconds after a steer tap launches the shot. */
function driveAfterLaunch(delay: number) {
    return afterTap((seconds) => ({ throttle: seconds >= delay ? 1 : 0 }));
}

/** Where the drill's shot under way stands in its pack. */
function readPackPlace(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    if (!held) throw new Error("No drill record.");
    return readPackIndex(held.drill, held);
}

/** Whether `landing` is in court on the player's half. */
function isOnPlayersHalf(landing: { x: number; z: number } | null) {
    return (
        landing !== null &&
        landing.x < 0 &&
        isInsideCourt(court, landing.x, landing.z, 0)
    );
}

describe("the drills' saves in a room", () => {
    it(
        "lands the Dig's Easy lob on the player's half, and W 0.25 s after its launch sends it back over",
        async () => {
            const { room, playRep } = await openDrill(DrillKind.Dig);
            const untouched = await playRep(afterTap());
            expect(untouched.touched).toBe(false);
            expect(isOnPlayersHalf(untouched.landing)).toBe(true);
            //  After its beat the miss plays the same shot again.
            await room.play(tuningDefaults.drillResetAfterLanding + 0.2);
            expect(readPackPlace(room.world)).toBe(0);
            const saved = await playRep(driveAfterLaunch(0.25));
            expect(saved).toMatchObject({ touched: true, crossed: true });
            //  The return is made, and after its beat the pack moves on.
            await room.play(tuningDefaults.drillResetAfterLanding + 0.2);
            expect(readPackPlace(room.world)).toBe(1);
        },
        timeout,
    );

    it(
        "meets the Dig's Easy lob with W pressed at its launch",
        async () => {
            const { playRep } = await openDrill(DrillKind.Dig);
            //  The run-up leaves room to arrive under the ball rather
            //  than pass beneath it.
            const atLaunch = await playRep(driveAtLaunch);
            expect(atLaunch.touched).toBe(true);
        },
        timeout,
    );

    it(
        "lands the wall read's short bank on the player's half, and W 1 s after its launch sends it back over",
        async () => {
            const { playRep } = await openDrill(DrillKind.WallRead);
            const untouched = await playRep(afterTap());
            expect(untouched.touched).toBe(false);
            expect(isOnPlayersHalf(untouched.landing)).toBe(true);
            //  A read: the bank comes off the wall past a car driven at
            //  the launch, so the save waits to see it.
            const saved = await playRep(driveAfterLaunch(1));
            expect(saved).toMatchObject({ touched: true, crossed: true });
        },
        timeout,
    );
});
