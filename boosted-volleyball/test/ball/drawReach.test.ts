// @vitest-environment node
import {
    readControlled,
    readDrawnFlight,
    readFlight,
    readGameSeconds,
    readLocalPlayer,
    readTrait,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { type TestRoom } from "@spawnite/room/testing";
import { Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { drawReach, findBall, launchBall } from "../../src/ball/ball";
import { readCarBox } from "../../src/ball/contact";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { tuningDefaults } from "../../src/tuning/defaults";
import { startPracticeRoom } from "../practice/practiceRoom";
import { drillsOff, placeCar, stubDriver, timeout } from "./hitRoom";

//  The ball's draw reach against the set's: a ball the player sees at the
//  set's edge is the ball the press reads, at 150 ms with another player
//  on the court.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

describe("the ball's draw reach", () => {
    it("covers the set's whole reach from the car's centre, with a tick of the fastest ball it takes", () => {
        const { halves, centre } = readCarBox();
        let corner = 0;
        for (const sx of [-1, 1])
            for (const sy of [-1, 1])
                for (const sz of [-1, 1])
                    corner = Math.max(
                        corner,
                        Math.hypot(
                            centre.x + sx * halves[0],
                            centre.y + sy * halves[1],
                            centre.z + sz * halves[2],
                        ),
                    );
        const { setReach, setHeightFactor, ballRadius, setFastestBall } =
            tuningDefaults;
        expect(drawReach).toBeGreaterThanOrEqual(
            corner +
                setHeightFactor * setReach +
                ballRadius +
                setFastestBall / 60,
        );
    });

    it(
        "draws a slow ball crossing the set's edge where the press reads it, at 150 ms",
        async () => {
            room = await startPracticeRoom({
                game,
                seed: 1,
                testPlugins: [drillsOff(), stubDriver()],
            });
            const started = room;
            const link = { latencyMilliseconds: 150, jitterMilliseconds: 20 };
            const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
            const bea = await started.joinPage({ name: "Bea", link, seed: 2 });
            await started.play(1);
            const [adaCar] = readControlled(
                started.world,
                ada.player,
                CarTrait,
            );
            const [beaCar] = readControlled(
                started.world,
                bea.player,
                CarTrait,
            );
            if (!adaCar || !beaCar) throw new Error("No car.");
            //  Bea across the court, so outside Ada's reach the drawn tick
            //  blends toward the room's view.
            await started.runAuthoritativeSystem((step) => {
                placeCar(adaCar, new Vector3(-10, 1, 0))(step);
                placeCar(beaCar, new Vector3(10, 1, 0))(step);
            });
            await started.play(0.5);
            const ball = findBall(ada.world);
            const player = readLocalPlayer(ada.world);
            const [car] = player
                ? readControlled(ada.world, player, CarTrait)
                : [];
            if (!ball || !car) throw new Error("No page ball or car.");
            //  Descend through both a wide dome and the default one.
            await started.runAuthoritativeSystem((step) =>
                launchBall(step, {
                    position: { x: -2, y: 3, z: 0 },
                    velocity: { x: -4, y: 3, z: 0 },
                }),
            );
            const samples: {
                reach: number;
                gap: number;
                drawnGap: number;
                apart: number;
            }[] = [];
            const stop = ada.onStep(() => {
                const flown = readFlight(ada.world, ball, {
                    atSeconds: readGameSeconds(ada.world),
                });
                const drawn = readDrawnFlight(ada.world, ball);
                if (!flown || !drawn) return;
                const pose = readTrait(car, TransformTrait);
                const state = readTrait(car, CarTrait);
                if (!pose || !state) throw new Error("No page car.");
                const box = readCarBox();
                const base = new Vector3()
                    .copy(box.centre)
                    .applyQuaternion(state.rotation)
                    .add(pose.position);
                base.y += box.halves[1];
                for (const reach of [5, tuningDefaults.setReach]) {
                    const radius = tuningDefaults.ballRadius + reach;
                    const height =
                        tuningDefaults.ballRadius +
                        tuningDefaults.setHeightFactor * reach;
                    //  Signed distance in horizontal meters after scaling the dome to a hemisphere.
                    const gapTo = (at: Vector3) =>
                        at.y < base.y
                            ? Infinity
                            : Math.hypot(
                                  at.x - base.x,
                                  at.z - base.z,
                                  ((at.y - base.y) * radius) / height,
                              ) - radius;
                    samples.push({
                        reach,
                        gap: gapTo(flown.position),
                        drawnGap: gapTo(drawn.position),
                        apart: flown.position.distanceTo(drawn.position),
                    });
                }
            });
            await started.play(2.4);
            stop();
            //  Check both the default and a wider slider setting. The
            //  same flight passes each edge at a different speed.
            for (const [reach, mostDisagreements, maxMean] of [
                [5, 2, 0.25],
                [tuningDefaults.setReach, 3, 0.2],
            ] as const) {
                const edge = samples.filter(
                    (sample) =>
                        sample.reach === reach && Math.abs(sample.gap) <= 1,
                );
                expect(edge.length).toBeGreaterThan(30);
                const inReach = (gap: number) => gap <= 0;
                const inside = edge.filter(({ gap }) => inReach(gap)).length;
                expect(inside).toBeGreaterThan(5);
                expect(edge.length - inside).toBeGreaterThan(5);
                const disagreements = edge.filter(
                    ({ gap, drawnGap }) => inReach(gap) !== inReach(drawnGap),
                );
                expect(disagreements.length).toBeLessThanOrEqual(
                    mostDisagreements,
                );
                const mean =
                    edge.reduce((sum, sample) => sum + sample.apart, 0) /
                    edge.length;
                expect(mean).toBeLessThan(maxMean);
            }
        },
        timeout,
    );
});
