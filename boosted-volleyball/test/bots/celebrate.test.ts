// @vitest-environment node
import {
    readGameSeconds,
    readInput,
    readTrait,
    setTrait,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { afterEach, describe, expect, it } from "vitest";
import { addBot, BotRole, readBots } from "../../src/bots/botDrivers";
import {
    celebration,
    CelebrationMove,
    readCelebrationMove,
    readWinnerControls,
    writeCelebrationControls,
} from "../../src/bots/celebrate";
import {
    driving,
    restingControls,
    type CarControls,
} from "../../src/car/inputs";
import { game } from "../../src/game";
import { readCloseUpSeconds } from "../../src/rules/celebration";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
    readCelebrationSpot,
    readMatch,
} from "../../src/rules/match";
import { readSeatedCars, startMatch } from "../../src/rules/rally";
import { Side } from "../../src/rules/sides";
import { readBestSeat } from "../../src/rules/stats";
import { Court } from "../../src/scenes/Court";
import { readTuning } from "../../src/tuning/tuning";
import { timeout } from "../ball/hitRoom";
import { referenceJump } from "../car/simulate";
import { setPracticeTuning, startPracticeRoom } from "../practice/practiceRoom";

//  A winning bot's celebration as a timeline, in seconds since the line-up
//  placed the cars: nothing at first, then a jump, a double jump or a lift on the spot
//  in turn, each seat on its own beat.

describe("a winning bot's celebration", () => {
    it.each([0, 1])(
        "leaves time for seat %i to land before results",
        (seat) => {
            expect(readCelebrationMove(0.35, seat, 2.9)?.move).toBe(
                CelebrationMove.Jump,
            );
            expect(readCelebrationMove(2.05, seat, 2.9)?.move).toBe(
                CelebrationMove.Jump,
            );
            expect(readCelebrationMove(2.05, seat, 2.3)).toBeNull();
            expect(readCelebrationMove(2.05, seat, 5)?.move).toBe(
                CelebrationMove.DoubleJump,
            );
        },
    );
    it("waits for the line-up, then acts at once", () => {
        for (const seat of [0, 1]) {
            expect(readCelebrationMove(0, seat, 6)).toBeNull();
            expect(
                readCelebrationMove(celebration.startSeconds - 0.01, seat, 6),
            ).toBeNull();
        }
        expect(
            readCelebrationMove(celebration.startSeconds, 0, 6),
        ).toMatchObject({
            seconds: 0,
        });
    });

    it("waits for the double jump to land before lifting", () => {
        expect(readCelebrationMove(3, 0, 8)?.move).toBe(
            CelebrationMove.DoubleJump,
        );
        expect(readCelebrationMove(4.1, 0, 8)?.move).toBe(CelebrationMove.Lift);
    });

    it("keeps the two seats out of step", () => {
        const starts = (seat: number) => {
            const found: number[] = [];
            for (let tick = 0; tick < 6 * 60; tick++) {
                const move = readCelebrationMove(tick / 60, seat, 10);
                if (move && move.seconds < 1 / 60) found.push(tick);
            }
            return found;
        };
        const shared = starts(0).filter((tick) => starts(1).includes(tick));
        expect(starts(0).length).toBeGreaterThan(2);
        expect(starts(1).length).toBeGreaterThan(2);
        expect(shared).toEqual([]);
    });

    it.each([
        { move: CelebrationMove.Jump, at: 0.02, jump: true, lift: false },
        { move: CelebrationMove.Jump, at: 0.5, jump: false, lift: false },
        { move: CelebrationMove.DoubleJump, at: 0.05, jump: true, lift: false },
        { move: CelebrationMove.DoubleJump, at: 0.2, jump: false, lift: false },
        { move: CelebrationMove.DoubleJump, at: 0.35, jump: true, lift: false },
        { move: CelebrationMove.Lift, at: 0.2, jump: false, lift: true },
        { move: CelebrationMove.Lift, at: 0.8, jump: false, lift: false },
    ])(
        "presses $move at $at s: jump $jump, lift $lift, and drives nowhere",
        ({ move, at, jump, lift }) => {
            const controls: CarControls = { ...restingControls, throttle: 1 };
            writeCelebrationControls(controls, { move, seconds: at });
            expect(controls).toEqual({ ...restingControls, jump, lift });
        },
    );
});

let room: TestRoom | undefined;
afterEach(() => room?.close(), timeout);

describe("the winning bots in a match's end", () => {
    it(
        "land back on their marks before the camera moves in while the losing bots stay still",
        async () => {
            room = await startPracticeRoom({ game, scene: Court, seed: 1 });
            const started = room;
            await started.play(0.2);
            await started.runAuthoritativeSystem((step) => {
                // The close-up is timed for this jump. At 8 m/s a winner
                // is still airborne when the camera moves in.
                setPracticeTuning(step, referenceJump);
                for (const sign of [-1, 1] as const)
                    for (const role of [BotRole.Front, BotRole.Back])
                        addBot(step, { role, sign });
            });
            await started.play(0.2);
            await started.runAuthoritativeSystem((step) =>
                startMatch(step, { first: Side.Blue }),
            );
            await started.play(1);
            const tuning = readTuning(started.world);
            const seated = readSeatedCars(started.world);
            expect(seated).toHaveLength(4);
            //  Before the end, no car's bot has a winner's keys.
            const keys = { ...restingControls };
            for (const { car } of seated)
                expect(
                    readWinnerControls(keys, started.world, car, tuning),
                ).toBeNull();
            //  Orange wins on the next tick's point.
            await started.runAuthoritativeSystem((step) => {
                const entity = findMatchEntity(step.world);
                if (!entity) throw new Error("No match.");
                setTrait(step, entity, MatchTrait, {
                    phase: MatchPhase.Point,
                    winner: Side.Orange,
                    phaseAtSeconds: readGameSeconds(step),
                });
            });
            await started.playUntil(
                () => readMatch(started.world)?.phase === MatchPhase.Over,
            );
            const heightOf = (car: Entity) =>
                readTrait(car, TransformTrait)?.position.y ?? 0;
            //  Through the verdict the winners rest where play left them,
            //  then the line-up places them and they celebrate from there.
            const isPlaced = () =>
                readMatch(started.world)?.lineUpAtSeconds != null;
            const rest = new Map(seated.map(({ car }) => [car, heightOf(car)]));
            //  Count separate rises from the ground after placement.
            const jumps = new Map<Entity, number>();
            const airborne = new Set<Entity>();
            //  The winners' bots, on orange's half.
            const winners = readBots(started.world).filter(
                ({ sign }) => sign < 0,
            );
            expect(winners).toHaveLength(2);
            //  The inputs that move a car, as its room reads them.
            const { inputs } = driving;
            const axes = [
                inputs.throttle,
                inputs.steer,
                inputs.stickSteer,
                inputs.pitch,
                inputs.stickPitch,
            ];
            const buttons = [
                inputs.boost,
                inputs.jump,
                inputs.lift,
                inputs.slide,
                inputs.airRoll,
            ];
            //  One room tick a step, so no tick's keys go unread.
            const tickSeconds = 1 / 60;
            const ticks = Math.ceil(readCloseUpSeconds(tuning) / tickSeconds);
            for (let tick = 0; tick < ticks; tick++) {
                const wasPlaced = isPlaced();
                await started.play(tickSeconds);
                //  Through the verdict the winners' cars take resting
                //  keys, whatever they held in the rally, the tick that
                //  places them included, since a car reads its keys before
                //  the rules place it. A jump the rally began may still
                //  carry a car up for a moment.
                if (!wasPlaced)
                    for (const { bot } of winners) {
                        for (const input of axes)
                            expect(readInput(bot, input)).toBe(0);
                        for (const input of buttons)
                            expect(readInput(bot, input)).toBe(false);
                    }
                if (!isPlaced()) continue;
                for (const { car, side } of seated) {
                    const height = heightOf(car);
                    if (!wasPlaced) rest.set(car, height);
                    const rise = height - (rest.get(car) ?? 0);
                    if (side !== Side.Orange) expect(rise).toBeLessThan(0.1);
                    if (rise < 0.1) airborne.delete(car);
                    if (rise > 0.3 && !airborne.has(car)) {
                        airborne.add(car);
                        jumps.set(car, (jumps.get(car) ?? 0) + 1);
                    }
                }
            }
            expect(isPlaced()).toBe(true);
            const nearSeat = readBestSeat(started.world, Side.Orange);
            for (const { car, side, seat } of seated) {
                expect(jumps.get(car) ?? 0, `${side} seat ${seat}`).toBe(
                    side === Side.Orange ? 1 : 0,
                );
                if (side !== Side.Orange) continue;
                expect(
                    heightOf(car) - (rest.get(car) ?? 0),
                    `seat ${seat}`,
                ).toBeLessThan(0.1);
                //  Back near its mark, as the end's camera frames it.
                const spot = readCelebrationSpot(
                    tuning,
                    side,
                    seat,
                    undefined,
                    nearSeat,
                );
                const at = readTrait(car, TransformTrait)?.position;
                expect(
                    Math.hypot((at?.x ?? 0) - spot.x, (at?.z ?? 0) - spot.z),
                ).toBeLessThan(1.5);
            }
        },
        timeout,
    );
});
