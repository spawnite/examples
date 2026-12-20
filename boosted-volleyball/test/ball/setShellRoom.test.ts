// @vitest-environment node
import {
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readEvents,
    readFlight,
    readGameSeconds,
    readLocalPlayer,
    readTrait,
    setTrait,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import type { TestRoom } from "@spawnite/room/testing";
import { Matrix4, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { findBall, holdBall, launchBall } from "../../src/ball/ball";
import { pressSet } from "../../src/ball/set";
import { placeSetBase } from "../../src/ball/setDome";
import {
    readSetPressGuesses,
    SetPressedEvent,
} from "../../src/ball/setPresses";
import { CarTrait, facingBlueYaw, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import { Side } from "../../src/rules/sides";
import { tuningDefaults as tuning } from "../../src/tuning/defaults";
import { createBallClear } from "../../src/views/ball/ballClear";
import { createLanterns, lanternLook } from "../../src/views/set/setLantern";
import { startPracticeRoom } from "../practice/practiceRoom";
import { drillsOff } from "./hitRoom";

//  What a press of Set draws against what the room decides, on one clock in
//  a real room, with and without a delay: a ball that touches the drawn
//  shell is taken, one that stops short is not, and a miss never shows its
//  shell on a ball that comes in after it.

let room: TestRoom | undefined;
afterEach(() => room?.close());

async function openSetRoom(latency: number) {
    /** Every press the room judged, in order. */
    const judged: boolean[] = [];
    const log = definePlugin(() => ({
        name: "press-log",
        systems: [
            defineSystem({
                name: "logPresses",
                phase: Phase.Rules,
                run: (step) => {
                    for (const { record } of readEvents(step, SetPressedEvent))
                        judged.push(record.isSet);
                },
            }),
        ],
    }));
    const opened = await startPracticeRoom({
        game,
        seed: 1,
        testPlugins: [drillsOff(), log()],
    });
    room = opened;
    const page = await opened.joinPage({
        name: "Ada",
        seed: 1,
        link: {
            latencyMilliseconds: latency,
            jitterMilliseconds: latency / 4,
        },
    });
    await opened.play(1);
    const [car] = readControlled(opened.world, page.player, CarTrait);
    const ada = readLocalPlayer(page.world);
    const [pageCar] = ada ? readControlled(page.world, ada, CarTrait) : [];
    if (!car || !pageCar) throw new Error("Ada has no car.");
    const lanterns = createLanterns(createBallClear());
    return {
        room: opened,
        page,
        car,
        judged,
        /** Presses, and gives the page's guess with the room's answer. */
        async press() {
            judged.length = 0;
            pressSet(page.world);
            await opened.play(0.5);
            const guess = readSetPressGuesses(page.world).at(-1);
            return {
                guessed: guess?.isSet,
                reached: guess?.isReached,
                judged: [...judged],
            };
        },
        /** The ball and the shell of a press that missed, as Ada's page
         *  draws them now. */
        drawMiss(press: Parameters<typeof lanterns.draw>[0]) {
            const now = readGameSeconds(page.world);
            const ball = findBall(page.world);
            const flown =
                ball && readFlight(page.world, ball, { atSeconds: now });
            const pose = readTrait(pageCar, TransformTrait);
            const state = readTrait(pageCar, CarTrait);
            if (!flown || !pose || !state) throw new Error("Nothing to draw.");
            const centre = placeSetBase(
                pose.position,
                state.rotation,
                new Vector3(),
            );
            const at = new Vector3().copy(flown.position);
            lanterns.begin();
            const isDrawn = lanterns.draw(press, {
                age: now - press.startSeconds,
                centre,
                tuning,
                ball: at,
                ballRadius: tuning.ballRadius,
            });
            lanterns.finish();
            const matrix = new Matrix4();
            lanterns.mesh.getMatrixAt(0, matrix);
            return {
                ball: at,
                centre,
                radius: isDrawn ? matrix.elements[0] : 0,
            };
        },
    };
}

/** Meters from the car's middle to a held ball that touches the shell. */
const shell = {
    side: tuning.setReach + tuning.ballRadius,
    top: tuning.setReach * tuning.setHeightFactor + tuning.ballRadius,
};
/** Meters either side of touching that a case stands its ball. */
const near = 0.05;

describe.each([0, 80])("a press at %i ms", (latency) => {
    it.each([
        { name: "beside", x: 0, z: 1 },
        { name: "on the other side", x: 0, z: -1 },
        { name: "ahead", x: 1, z: 0 },
        { name: "above", x: 0, z: 0 },
    ])(
        "takes a ball $name that touches the shell, and none short of it",
        async ({ name, x, z }) => {
            const court = await openSetRoom(latency);
            for (const gap of [-near, near]) {
                let base = new Vector3();
                const stand = () =>
                    court.room.runAuthoritativeSystem((step) => {
                        resetCar(step, court.car, {
                            x: -12,
                            z: 0,
                            yaw: facingBlueYaw,
                        });
                        //  Level with the roof at the side, where the
                        //  shell is widest.
                        const out = shell.side + gap;
                        holdBall(
                            step,
                            name === "above"
                                ? {
                                      x: base.x,
                                      y: base.y + shell.top + gap,
                                      z: base.z,
                                  }
                                : {
                                      x: base.x + x * out,
                                      y: Math.max(
                                          tuning.ballRadius,
                                          base.y + 0.01,
                                      ),
                                      z: base.z + z * out,
                                  },
                        );
                    });
                await stand();
                await court.room.play(0.4);
                const pose = readTrait(court.car, TransformTrait);
                const state = readTrait(court.car, CarTrait);
                if (!pose || !state) throw new Error("No pose.");
                base = placeSetBase(
                    pose.position,
                    state.rotation,
                    new Vector3(),
                );
                await stand();
                await court.room.play(0.4);
                const isTaken = gap < 0;
                expect(await court.press(), `${gap} m off`).toEqual({
                    guessed: isTaken,
                    reached: false,
                    judged: [isTaken],
                });
            }
        },
        60_000,
    );

    it("tells the lantern a ball refused at the net stood in reach", async () => {
        const court = await openSetRoom(latency);
        //  Over the car's roof, nearer the net than the strip allows.
        await court.room.runAuthoritativeSystem((step) => {
            resetCar(step, court.car, { x: -2.2, z: 0, yaw: facingBlueYaw });
            holdBall(step, { x: -1.2, y: 3.2, z: 0 });
        });
        await court.room.play(0.6);
        expect(await court.press()).toEqual({
            guessed: false,
            reached: true,
            judged: [false],
        });
    }, 60_000);

    it("never shows a miss on a ball that reaches the car after it", async () => {
        const court = await openSetRoom(latency);
        await court.room.runAuthoritativeSystem((step) => {
            resetCar(step, court.car, { x: -24, z: 0, yaw: facingBlueYaw });
            setTrait(step, court.car, CarTrait, {
                velocity: new Vector3(18, 0, 0),
            });
            //  Head on at 30 m/s, over the roof as they meet.
            launchBall(step, {
                position: { x: -4, y: 1.6, z: 0 },
                velocity: { x: -12, y: tuning.ballGravity * 0.36, z: 0 },
            });
        });
        const read = { took: false, side: Side.Orange, startSeconds: Infinity };
        /** Meters from the ball to the nearest point of a shell this big
         *  over the roof. */
        const measureGap = (
            { ball, centre }: { ball: Vector3; centre: Vector3 },
            radius: number,
        ) => {
            const across = Math.hypot(ball.x - centre.x, ball.z - centre.z);
            const above = ball.y - centre.y;
            let least = Infinity;
            for (let degrees = 0; degrees <= 90; degrees++) {
                const angle = (degrees * Math.PI) / 180;
                least = Math.min(
                    least,
                    Math.hypot(
                        across - radius * Math.cos(angle),
                        above -
                            radius * tuning.setHeightFactor * Math.sin(angle),
                    ),
                );
            }
            return least - tuning.ballRadius;
        };
        const wholeGap = () =>
            measureGap(court.drawMiss(read), tuning.setReach);
        await court.room.playUntil(() => wholeGap() < 2.2, { maxSeconds: 2 });
        court.judged.length = 0;
        pressSet(court.page.world);
        let nearest = Infinity;
        let widest = 0;
        for (let tick = 0; tick < 40; tick++) {
            await court.room.play(1 / 60);
            const guess = readSetPressGuesses(court.page.world).at(-1);
            if (!guess) continue;
            expect(guess.isSet).toBe(false);
            read.startSeconds = guess.atSeconds;
            const drawn = court.drawMiss(read);
            nearest = Math.min(nearest, measureGap(drawn, tuning.setReach));
            widest = Math.max(widest, drawn.radius);
            //  Smallest, it stands on the roof, where the car itself meets
            //  the ball. The slope is within 4 cm, as drawn.
            if (drawn.radius > lanternLook.miss.leastRadius + 0.01)
                expect(
                    measureGap(drawn, drawn.radius),
                    `tick ${tick}`,
                ).toBeGreaterThan(-0.04);
        }
        expect(court.judged).toEqual([false]);
        //  The ball did come in, past where the whole shell had stood.
        expect(nearest).toBeLessThan(-0.3);
        expect(widest).toBeGreaterThan(0.9 * tuning.setReach);
    }, 60_000);
});
