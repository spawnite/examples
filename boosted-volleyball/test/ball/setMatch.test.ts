// @vitest-environment node
import {
    CommandStatus,
    readGameSeconds,
    readControlled,
    readLocalPlayer,
    readTrait,
    sendCommand,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestPage, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import {
    findBall,
    launchBall,
    RallyPhase,
    RallyTrait,
} from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { SetRefusal } from "../../src/ball/refusals";
import { isSideSetSpent, readLocalSet } from "../../src/ball/set";
import { CarTrait, facingBlueYaw, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import { startMatch } from "../../src/rules/rally";
import { Side, SideTrait } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { readCountdownSeconds } from "../../src/rules/match";
import { tuningDefaults } from "../../src/tuning/defaults";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { startPracticeRoom } from "../practice/practiceRoom";

//  The set in a match on a real room, with the rules: a seated car's set
//  is its side's touch, which the referee counts; the side's set stays
//  spent while the ball stays on its half, comes back once the ball
//  crosses, and comes back with a new rally.

const timeout = 120_000;
const link = { latencyMilliseconds: 80, jitterMilliseconds: 10 };

let room: TestRoom | undefined;
afterEach(() => room?.close());

/** The room's ball, rallying. */
function readRally(started: TestRoom) {
    const ball = findBall(started.world);
    const rally = ball && readTrait(ball, RallyTrait);
    if (!ball || !rally) throw new Error("No ball.");
    return { ball, rally };
}

/** Puts Ada's car on orange's half facing the net, and a slow ball rising
 *  a metre and a half over its roof: inside the clean reach. */
async function feedAda(started: TestRoom, car: Entity) {
    await started.runAuthoritativeSystem((step) => {
        resetCar(step, car, { x: -10, z: 0, yaw: facingBlueYaw });
        launchBall(step, {
            position: { x: -10, y: 2.2, z: 0 },
            velocity: { x: 0, y: 2, z: 0 },
        });
    });
    await started.play(0.3);
}

/** Ada's page presses F on the ball it sees, and the room plays on until
 *  the answer is back. */
async function pressSet(started: TestRoom, ada: TestPage) {
    const pageBall = findBall(ada.world);
    const player = readLocalPlayer(ada.world);
    const [pageCar] = player ? readControlled(ada.world, player, CarTrait) : [];
    if (!pageBall || !pageCar) throw new Error("No page ball or car.");
    return started.playUntil(
        sendCommand(
            ada.world,
            balls.commands.set,
            { ball: pageBall },
            { entity: pageCar },
        ),
        { maxSeconds: 2 },
    );
}

it(
    "counts a seated car's set as its side's touch, keeps the side's set spent on its half, and gives it back after a crossing and with a new rally",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(1);
        await started.runAuthoritativeSystem((step) => {
            const record = findTuningEntity(step.world);
            if (!record) throw new Error("No tuning record.");
            //  A short cooldown, so the side's set is what refuses.
            setTrait(step, record, TuningTrait, { setCooldownSeconds: 0.5 });
            expect(startMatch(step, { first: Side.Blue })).toBe(true);
        });
        const [car] = readControlled(started.world, ada.player, CarTrait);
        if (!car) throw new Error("Ada has no car.");
        expect(car.get(SideTrait)?.side).toBe(Side.Orange);

        //  Blue's idle server times out, and the room's lob starts the
        //  rally.
        await started.playUntil(
            () => readRally(started).rally.phase === RallyPhase.Rally,
            {
                maxSeconds:
                    readCountdownSeconds(
                        { orange: 0, blue: 0 },
                        tuningDefaults,
                    ) +
                    tuningDefaults.serveClockSeconds +
                    2,
            },
        );

        //  Ada sets: orange's touch, and orange's set spent.
        await feedAda(started, car);
        expect(await pressSet(started, ada)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        await started.playUntil(
            () => readRally(started).rally.lastToucher === car,
            { maxSeconds: 2 },
        );
        const { ball } = readRally(started);
        expect(readRally(started).rally).toMatchObject({
            touchSide: Side.Orange,
            setSide: Side.Orange,
        });
        //  The referee counts it as orange's first touch.
        await started.play(0.2);
        expect(readRally(started).rally.touches).toBe(1);
        expect(isSideSetSpent(ball, Side.Orange)).toBe(true);

        //  Past the cooldown, the ball still rising on orange's half: the
        //  side's set is spent, at no cost.
        await started.play(0.5);
        const readyAt = car.get(CarTrait)?.setReadyAtSeconds;
        expect(await pressSet(started, ada)).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.SideSetSpent,
        });
        expect(car.get(CarTrait)?.setReadyAtSeconds).toBe(readyAt);

        //  Over to blue's half: the possession ends and the spend with it.
        await started.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: -3, y: 6, z: 0 },
                velocity: { x: 9, y: 3, z: 0 },
            });
        });
        await started.playUntil(
            () => readRally(started).rally.setSide === null,
            { maxSeconds: 2 },
        );
        expect(isSideSetSpent(ball, Side.Orange)).toBe(false);

        //  Back on orange's half, orange sets again.
        await feedAda(started, car);
        expect(await pressSet(started, ada)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        await started.playUntil(
            () => readRally(started).rally.setSide === Side.Orange,
            { maxSeconds: 2 },
        );
        const spentRally = readRally(started).rally.setPossession;

        //  The ball lands, the point is played out, and the next rally
        //  gives orange its set back.
        await started.playUntil(
            () =>
                readRally(started).rally.phase === RallyPhase.Rally &&
                readRally(started).rally.phaseAtSeconds > 0 &&
                readRally(started).rally.setPossession === spentRally &&
                !isSideSetSpent(ball, Side.Orange),
            { maxSeconds: 30 },
        );
        await feedAda(started, car);
        expect(await pressSet(started, ada)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        await started.playUntil(() => isSideSetSpent(ball, Side.Orange), {
            maxSeconds: 2,
        });
        expect(readRally(started).rally.setPossession).not.toBe(spentRally);
    },
    timeout,
);

it(
    "puts the page's set clock back to the room's when the room refuses a set the page took",
    async () => {
        room = await startPracticeRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({
            name: "Ada",
            link: { latencyMilliseconds: 150, jitterMilliseconds: 20 },
            seed: 1,
        });
        await started.play(1);
        const [car] = readControlled(started.world, ada.player, CarTrait);
        if (!car) throw new Error("Ada has no car.");
        await feedAda(started, car);
        //  The room sends the ball far off, and Ada presses on the ball
        //  her page still shows over her roof: her page sets it, and the
        //  room, with the ball out of reach, charges the whiff.
        await started.runAuthoritativeSystem((step) => {
            launchBall(step, {
                position: { x: 10, y: 6, z: 0 },
                velocity: { x: 0, y: 2, z: 0 },
            });
        });
        const pageBall = findBall(ada.world);
        const pagePlayer = readLocalPlayer(ada.world);
        const [pageCar] = pagePlayer
            ? readControlled(ada.world, pagePlayer, CarTrait)
            : [];
        if (!pageBall || !pageCar) throw new Error("No page ball or car.");
        let answer: unknown;
        void sendCommand(
            ada.world,
            balls.commands.set,
            { ball: pageBall },
            { entity: pageCar },
        ).then((result) => (answer = result));
        //  The longest cooldown the page shows before the room's word.
        let pageMost = 0;
        await started.playUntil(
            () => {
                pageMost = Math.max(
                    pageMost,
                    readLocalSet(ada.world)?.secondsLeft ?? 0,
                );
                return answer !== undefined;
            },
            { maxSeconds: 2 },
        );
        //  The page took the set and showed its cooldown.
        expect(pageMost).toBeGreaterThan(tuningDefaults.setWhiffSeconds);
        expect(answer).toMatchObject({
            status: CommandStatus.Refused,
            reason: SetRefusal.OutOfReach,
        });
        //  The room charged a live whiff by its word.
        const wordAt = readGameSeconds(started.world);
        const roomReadyAt = car.get(CarTrait)?.setReadyAtSeconds ?? -Infinity;
        expect(roomReadyAt - wordAt).toBeGreaterThan(0);
        expect(roomReadyAt - wordAt).toBeLessThanOrEqual(
            tuningDefaults.setWhiffSeconds,
        );
        //  The page's set clock, NaN where the page has no car of its own,
        //  so a missing car reads as wrong.
        const readPageReadyAt = () => {
            const player = readLocalPlayer(ada.world);
            const [own] = player
                ? readControlled(ada.world, player, CarTrait)
                : [];
            return own?.get(CarTrait)?.setReadyAtSeconds ?? NaN;
        };
        //  The last time after the room's word the page's clock stood apart
        //  from the room's.
        let lastWrong = wordAt;
        await started.playUntil(
            () => {
                if (!(Math.abs(readPageReadyAt() - roomReadyAt) < 1e-3))
                    lastWrong = readGameSeconds(started.world);
                return readGameSeconds(started.world) > wordAt + 1;
            },
            { maxSeconds: 2 },
        );
        expect(lastWrong - wordAt).toBeLessThan(1 / 30);
        expect(car.get(CarTrait)?.setReadyAtSeconds).toBe(roomReadyAt);
        expect(readPageReadyAt()).toBeCloseTo(roomReadyAt, 3);
    },
    timeout,
);
