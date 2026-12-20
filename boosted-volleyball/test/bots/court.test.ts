// @vitest-environment node
import {
    readControlled,
    readGameSeconds,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { Presence, readCourt } from "../../src/bots/court";
import { sharedCourt } from "../../src/arena/courts";
import { CarTrait, spawnCar } from "../../src/car/car";
import { game } from "../../src/game";
import { startMatch } from "../../src/rules/rally";
import { Court } from "../../src/scenes/Court";
import { readTuning } from "../../src/tuning/tuning";
import { drillsOff } from "../ball/hitRoom";
import { holdControls } from "../car/driving";
import { startPracticeRoom } from "../practice/practiceRoom";

//  What the bots read of the court in a match: the seated cars alone. A
//  car with no seat, such as a late arrival's before the next countdown
//  seats it, plays no part, since the hit rule refuses its touches.

let room: TestRoom | undefined;

afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("leaves a car with no seat out of a match's court read, and keeps it in free practice", async () => {
    room = await startTestRoom({ game, scene: Court, kind: "match", seed: 3 });
    const started = room;
    await started.joinPage({ name: "Ada", seed: 3 });
    await started.play(0.5);
    let unseated: Entity | undefined;
    const readCars = () =>
        started.runAuthoritativeSystem((step) =>
            readCourt(step, readGameSeconds(step)).cars.map((each) => each.car),
        );

    await started.runAuthoritativeSystem((step) => {
        unseated = spawnCar(
            step,
            { x: 10, z: 4, yaw: 0, court: sharedCourt },
            readTuning(step.world),
        );
    });
    expect(await readCars()).toContain(unseated);

    await started.runAuthoritativeSystem((step) => {
        expect(startMatch(step)).toBe(true);
    });
    await started.play(0.25);
    const cars = await readCars();
    expect(cars).toHaveLength(4);
    expect(cars).not.toContain(unseated);
}, 30_000);

it.each([
    { name: "a stick held across alone", stickSteer: 1, is: Presence.Here },
    { name: "a centred stick", stickSteer: 0, is: Presence.Away },
])(
    "reads a person on $name as $is after 7 s",
    async ({ stickSteer, is }) => {
        room = await startPracticeRoom({
            game,
            seed: 3,
            testPlugins: [drillsOff()],
        });
        const started = room;
        const page = await started.joinPage({ name: "Ada", seed: 3 });
        await started.play(0.5);
        const [car] = readControlled(started.world, page.player, CarTrait);
        if (!car) throw new Error("No car.");
        const readPresence = () =>
            started.runAuthoritativeSystem(
                (step) =>
                    readCourt(step, readGameSeconds(step)).cars.find(
                        (each) => each.car === car,
                    )?.presence,
            );
        await readPresence();
        holdControls(page, { stickSteer });
        await started.play(7);
        expect(await readPresence()).toBe(is);
    },
    30_000,
);
