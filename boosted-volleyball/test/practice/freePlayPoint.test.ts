// @vitest-environment node
import {
    CommandStatus,
    readControlled,
    readFlight,
    readGameSeconds,
    readPlayerId,
    readTrait,
    sendCommand,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { findBall, launchBall, readBallHold } from "../../src/ball/ball";
import { CarTrait, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import {
    findPracticeActivity,
    readPracticeActivity,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import { writeSession } from "../../src/practice/activityRoom";
import {
    DrillKind,
    readDrill,
    resolveDrillRep,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { findSideAt } from "../../src/rules/sides";
import { tuningDefaults } from "../../src/tuning/defaults";
import { tuning } from "../../src/tuning/tuning";

//  Free play's point, as Rocket League's Free Play scores a goal at either
//  end: a ball that lands anywhere ends the try, the page plays the
//  point's burst on that result, and after the result beat the room places
//  the car and the ball again as a next serve. Two players warming up keep
//  their places, and the ball alone comes back.

function openFreePlay(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins, room });
    const player = addPlayer(made.world, { name: "Ada" });
    //  The creator, whose tuning edits the room takes.
    setCreatorClaim(made.world, player, true);
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("The player has no car.");
    expect(readDrill(made.world).drill).toBe(DrillKind.FreePlay);
    return { ...made, player, car };
}

type FreePlay = ReturnType<typeof openFreePlay>;

function readBall(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    const flown = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    });
    if (!flown) throw new Error("A ball with no flight.");
    return flown;
}

function readCarAt(car: Entity) {
    const at = readTrait(car, TransformTrait)?.position;
    if (!at) throw new Error("A car with no pose.");
    return { x: at.x, z: at.z };
}

/** The car driven off its spawn, and the ball sent from over the near
 *  half at `velocity`. */
function sendBall(made: FreePlay, velocity: { x: number; y: number }) {
    runAuthoritativeSystemForTest(made, (step) => {
        resetCar(step, made.car, { x: -25, z: 12, yaw: 0 });
        launchBall(step, {
            position: { x: -3, y: 7, z: 0 },
            velocity: { x: velocity.x, y: velocity.y, z: 0 },
        });
    });
}

/** Steps until the ball has landed and lain `seconds` more. */
function playPastLanding(made: FreePlay, seconds: number) {
    let landedAt: number | null = null;
    for (let tick = 0; tick < 900; tick++) {
        made.step();
        landedAt ??= readBall(made.world).landedAtSeconds;
        if (
            landedAt !== null &&
            readGameSeconds(made.world) >= landedAt + seconds
        )
            return;
    }
    throw new Error("The ball never landed.");
}

/** The player's touch on the near half, as the room stamps a real hit. */
function stampTouch(made: FreePlay, touchX: number) {
    runAuthoritativeSystemForTest(made, (step) => {
        const record = findPracticeActivity(step.world);
        if (!record) throw new Error("No practice record.");
        writeSession(step, {
            record,
            change: {
                hitPlayerId: readPlayerId(made.player),
                hitSide: findSideAt(touchX),
            },
        });
    });
}

describe("free play's point", () => {
    it("places the car and the ball again as a next serve once a made point's ball has lain its beat on the far sand", ({
        createTestWorld,
    }) => {
        const made = openFreePlay(createTestWorld);
        const start = readCarAt(made.car);
        const epoch = readPracticeActivity(made.world).repEpoch;
        sendBall(made, { x: 6, y: 3 });
        //  A player's return, as a real hit over the net is judged.
        runAuthoritativeSystemForTest(made, (step) =>
            resolveDrillRep(step, {
                expectedEpoch: epoch,
                outcome: RepOutcome.Clear,
                reason: RepReason.Landed,
            }),
        );
        //  Inside the beat the ball lies where it came down, on the far
        //  sand, and the car stays where it was.
        playPastLanding(made, tuningDefaults.drillResetAfterLanding / 2);
        const lying = readBall(made.world);
        expect(lying.position.x).toBeGreaterThan(0);
        expect(readCarAt(made.car).x).toBeCloseTo(-25, 1);
        //  After it, the next serve: the car on its spawn and the ball held
        //  off the sand ahead of it, a new attempt.
        playPastLanding(made, tuningDefaults.drillResetAfterLanding + 0.1);
        expect(readCarAt(made.car).x).toBeCloseTo(start.x, 2);
        expect(readCarAt(made.car).z).toBeCloseTo(start.z, 2);
        const placed = readBall(made.world);
        expect(placed.isHeld).toBe(true);
        expect(placed.position.toArray()).toEqual(
            readBallHold(tuningDefaults).toArray(),
        );
        expect(readPracticeActivity(made.world).repEpoch).toBeGreaterThan(
            epoch,
        );
    });

    it("places the car and the ball again after the same beat where the ball came down on the near sand, touched by nobody", ({
        createTestWorld,
    }) => {
        const made = openFreePlay(createTestWorld);
        const start = readCarAt(made.car);
        //  Straight up and down on the near half, with no player's touch.
        sendBall(made, { x: 0, y: 3 });
        playPastLanding(made, tuningDefaults.drillResetAfterLanding / 2);
        const lying = readBall(made.world);
        expect(lying.isHeld).toBe(false);
        expect(lying.position.x).toBeLessThan(0);
        expect(readCarAt(made.car).x).toBeCloseTo(-25, 1);
        playPastLanding(made, tuningDefaults.drillResetAfterLanding + 0.1);
        const back = readBall(made.world);
        expect(back.isHeld).toBe(true);
        expect(back.position.toArray()).toEqual(
            readBallHold(tuningDefaults).toArray(),
        );
        expect(readCarAt(made.car).x).toBeCloseTo(start.x, 2);
        expect(readCarAt(made.car).z).toBeCloseTo(start.z, 2);
    });

    it.for([
        { sand: "far", x: 6 },
        { sand: "near", x: 0 },
    ])(
        "brings back the ball alone for two players after a landing on the $sand sand, each car where it was",
        ({ x }, { createTestWorld }) => {
            const made = openFreePlay(createTestWorld);
            const friend = addPlayer(made.world, { name: "Bo" });
            made.step(3);
            const [other] = readControlled(made.world, friend, CarTrait);
            if (!other) throw new Error("The friend has no car.");
            sendBall(made, { x, y: 3 });
            runAuthoritativeSystemForTest(made, (step) =>
                resetCar(step, other, { x: 20, z: -8, yaw: 0 }),
            );
            playPastLanding(made, tuningDefaults.drillResetAfterLanding + 0.1);
            const back = readBall(made.world);
            expect(back.isHeld).toBe(true);
            expect(back.position.toArray()).toEqual(
                readBallHold(tuningDefaults).toArray(),
            );
            expect(readCarAt(made.car).x).toBeCloseTo(-25, 1);
            expect(readCarAt(other).x).toBeCloseTo(20, 1);
        },
    );

    it("judges the landing before the ball returns, so a point at Ball returns after 0 s still lies its beat and re-serves", async ({
        createTestWorld,
    }) => {
        const made = openFreePlay(createTestWorld);
        const start = readCarAt(made.car);
        const written = sendCommand(made.world, tuning.commands.setTuning, {
            key: "ballReturnSeconds",
            value: 0,
        });
        made.step(2);
        expect((await written).status).toBe(CommandStatus.Accepted);
        sendBall(made, { x: 6, y: 3 });
        stampTouch(made, -3);
        playPastLanding(made, tuningDefaults.drillResetAfterLanding / 2);
        const lying = readBall(made.world);
        expect(lying.isHeld).toBe(false);
        expect(lying.position.x).toBeGreaterThan(0);
        expect(readCarAt(made.car).x).toBeCloseTo(-25, 1);
        playPastLanding(made, tuningDefaults.drillResetAfterLanding + 0.1);
        expect(readCarAt(made.car).x).toBeCloseTo(start.x, 2);
        expect(readCarAt(made.car).z).toBeCloseTo(start.z, 2);
    });
});
