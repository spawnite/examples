// @vitest-environment node
import { readControlled, readTrait, setTrait } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the game tests a delayed link to a room
import { StallDirection, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { playWithBots } from "../../src/bots/botDrivers";
import { CarTrait, noRoll, readLocalCar } from "../../src/car/car";
import { game } from "../../src/game";
import { MatchPhase, readMatch } from "../../src/rules/match";
import { startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";
import { holdControls } from "./driving";

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it.each([
    { stall: 0, fires: true },
    { stall: 0.25, fires: true },
    { stall: 0.6, fires: false },
])(
    "resolves a three-tick Jump and Boost after a $stall s outbound stall",
    async ({ stall, fires }) => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        await started.play(0.2);
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning record.");
            setTrait(step, record, TuningTrait, {
                serveClockSeconds: 600,
                countdownSeconds: 1,
            });
        });
        const page = await started.joinPage({
            name: "Ada",
            seed: 1,
            link: {
                latencyMilliseconds: 150,
                jitterMilliseconds: 20,
            },
        });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(playWithBots(step, page.player)).toBeFalsy();
        });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            expect(startMatch(step, { first: Side.Orange })).toBe(true);
        });
        await started.playUntil(
            () => readMatch(started.world)?.phase === MatchPhase.Playing,
            { maxSeconds: 10 },
        );
        await started.play(0.5);
        const [car] = readControlled(started.world, page.player, CarTrait);
        const local = readLocalCar(page.world);
        if (!car || !local) throw new Error("Missing driver.");
        expect(readTrait(car, CarTrait)?.isGrounded).toBe(true);
        let tick = 0;
        let predicted = noRoll;
        const stop = page.onStep(() => {
            if (tick === 0) {
                if (stall)
                    page.stallLink(stall, { direction: StallDirection.ToRoom });
                holdControls(page, { boost: true, jump: true });
            } else if (tick === 3) {
                const state = readTrait(local, CarTrait);
                expect(state?.isBoosting).toBe(true);
                predicted = state?.jumpStartSeconds ?? noRoll;
                holdControls(page, {});
            }
            tick++;
        });
        await started.play(stall + 1.5);
        stop();
        expect(predicted).toBeGreaterThan(noRoll);
        const actual = readTrait(car, CarTrait);
        const corrected = readTrait(local, CarTrait);
        if (!actual || !corrected)
            throw new Error("Missing car after correction.");
        // A late press starts both actions on the tick the room receives it.
        if (!fires) expect(actual.jumpStartSeconds).toBe(noRoll);
        else if (stall)
            expect(actual.jumpStartSeconds).toBeGreaterThan(predicted + 3 / 60);
        else expect(actual.jumpStartSeconds).toBeCloseTo(predicted, 2);
        expect(actual.boostStartSeconds).toBe(actual.jumpStartSeconds);
        expect(actual.secondJumpSeconds).toBe(noRoll);
        expect(actual.isBoosting).toBe(false);
        expect(corrected.jumpStartSeconds).toBeCloseTo(
            actual.jumpStartSeconds,
            2,
        );
        expect(corrected.boostStartSeconds).toBeCloseTo(
            actual.boostStartSeconds,
            2,
        );
        expect(corrected.isBoosting).toBe(false);
    },
    120_000,
);
