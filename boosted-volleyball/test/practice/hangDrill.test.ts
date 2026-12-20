// @vitest-environment node
import {
    CommandStatus,
    readControlled,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
    setTrait,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { arenas, readArena } from "../../src/arena/arena";
import { isBallPlaceable } from "../../src/arena/dimensions";
import {
    BallTrait,
    findBall,
    launchBall,
    RallyTrait,
} from "../../src/ball/ball";
import { Side } from "../../src/rules/sides";
import { CarTrait, readCarStance, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import {
    DrillKind,
    DrillRefusal,
    drills,
    readDrill,
    readDrillResets,
    readHangSpot,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";
import {
    tuningDefaults,
    tuningEntries,
    TuningGroup,
} from "../../src/tuning/defaults";
import { readAppliedTuning, tuning } from "../../src/tuning/tuning";

//  The still ball that opens the Smash pack, on the hanging ball's keys:
//  the ball hangs still near the net on the player's own half, at a height
//  a jump and a forward flip meet, until a car touches it, and the rep
//  starts over a moment after it lands, the car back on its run-up. Rocket
//  League's Custom Training holds each shot's ball still until the
//  player's first touch in the same way.

function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins, room });
    const player = addPlayer(made.world, { name: "Ada" });
    //  The creator, whose tuning edits the room takes.
    setCreatorClaim(made.world, player, true);
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("The player has no car.");
    return { ...made, player, car };
}

type Practice = ReturnType<typeof openPractice>;

async function settle<Result>(
    made: CreateTestWorldResult,
    sent: Promise<Result>,
) {
    made.step(2);
    return sent;
}

function readBall(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    const flown = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    });
    if (!flown) throw new Error("A ball with no flight.");
    return { ball, flown };
}

/** Starts the Smash pack, which opens on its still ball. */
function startHang(made: CreateTestWorldResult) {
    return settle(
        made,
        sendCommand(made.world, drills.commands.startDrill, {
            ...readActivityStamp(made.world),
            drill: DrillKind.Smash,
        }),
    );
}

async function setTuning(
    made: CreateTestWorldResult,
    key:
        | "drillHangHeight"
        | "drillHangFromNet"
        | "ballRadius"
        | "arenaLength"
        | "roofHeight"
        | "practiceSpawnZ",
    value: number,
) {
    const written = await settle(
        made,
        sendCommand(made.world, tuning.commands.setTuning, { key, value }),
    );
    expect(written.status, key).toBe(CommandStatus.Accepted);
}

/** Applies the staged arena keys, as the creator's Rebuild arena does. */
async function rebuildArena(made: CreateTestWorldResult) {
    const rebuilt = await settle(
        made,
        sendCommand(made.world, arenas.commands.rebuildArena, {}),
    );
    expect(rebuilt.status).toBe(CommandStatus.Accepted);
}

/** The hang spot at the defaults: the default spawn's half, on the
 *  court's centre line. */
const defaultSpot = {
    x: -tuningDefaults.drillHangFromNet,
    y: tuningDefaults.drillHangHeight,
    z: 0,
};

/** The car's run-up behind the ball, metres along x. */
const runUp = 10;

/** Lands a touched ball and plays out the drill's reset delay after it. */
function touchAndLand(made: Practice) {
    runAuthoritativeSystemForTest(made, (step) => {
        launchBall(step, {
            position: readHangSpot(step.world),
            velocity: { x: 6, y: 2, z: 0 },
        });
        resetCar(step, made.car, { x: -6, z: 0, yaw: 0 });
    });
    made.step(2);
    for (let tick = 0; tick < 600; tick++) {
        if (readBall(made.world).flown.landedAtSeconds !== null) break;
        made.step();
    }
    expect(readBall(made.world).flown.landedAtSeconds).not.toBeNull();
    made.step(Math.ceil(tuningDefaults.drillResetAfterLanding * 60) + 4);
}

/** Whether the hung ball sits where nothing holds it inside the court's
 *  shell, under the roof, over the floor, clear of the net and in front of
 *  the car on its run-up. */
function expectFairHang(made: Practice) {
    const tuned = readAppliedTuning(made.world);
    const court = readArena(made.world);
    if (!court) throw new Error("No arena.");
    const spot = readHangSpot(made.world);
    const car = readTrait(made.car, TransformTrait)?.position;
    if (!car) throw new Error("A car with no pose.");
    const { footprintRadius } = readCarStance(tuned);
    expect(spot.y).toBeGreaterThanOrEqual(tuned.ballRadius);
    expect(spot.y).toBeLessThanOrEqual(court.roofHeight - tuned.ballRadius);
    expect(Math.abs(spot.x)).toBeGreaterThanOrEqual(
        court.netThickness / 2 + tuned.ballRadius,
    );
    expect(isBallPlaceable(court, spot, tuned.ballRadius)).toBe(true);
    //  The car on the same half, behind the ball, the ball clear of it.
    expect(Math.sign(car.x)).toBe(Math.sign(spot.x));
    expect(Math.abs(car.x) - Math.abs(spot.x)).toBeGreaterThanOrEqual(
        footprintRadius + tuned.ballRadius,
    );
    expect(car.z).toBeCloseTo(spot.z, 6);
    const { flown } = readBall(made.world);
    expect(flown.isHeld).toBe(true);
    //  The ball streams at four decimals.
    expect(flown.position.x).toBeCloseTo(spot.x, 3);
    expect(flown.position.y).toBeCloseTo(spot.y, 3);
    expect(flown.position.z).toBeCloseTo(spot.z, 3);
}

describe("the smash pack's still ball", () => {
    it("hangs the ball still near the net on the spawn's half, the car at rest on its run-up facing it", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const resets = readDrillResets(made.world);
        expect((await startHang(made)).status).toBe(CommandStatus.Accepted);
        expect(readDrill(made.world).drill).toBe(DrillKind.Smash);
        expect(readHangSpot(made.world)).toEqual(defaultSpot);
        const at = readTrait(made.car, TransformTrait)?.position;
        expect(at?.x).toBeCloseTo(defaultSpot.x - runUp, 6);
        expect(at?.z).toBeCloseTo(0, 6);
        expect(readTrait(made.car, CarTrait)?.velocity.length()).toBe(0);
        //  It hangs where it is for 1.5 s, neither falling, which the
        //  ball's gravity would show as half a metre in half a second, nor
        //  sent back to free play's hold.
        for (let check = 0; check < 3; check++) {
            const { flown } = readBall(made.world);
            expect(flown.isHeld).toBe(true);
            expect(flown.position.x).toBeCloseTo(defaultSpot.x, 6);
            expect(flown.position.y).toBeCloseTo(defaultSpot.y, 6);
            expect(flown.position.z).toBeCloseTo(defaultSpot.z, 6);
            made.step(30);
        }
        expect(readDrillResets(made.world)).toBe(resets + 1);
    });

    it("reads its height and its distance from the net from two Practice keys, and moves a hung ball when one changes", async ({
        createTestWorld,
    }) => {
        for (const key of ["drillHangHeight", "drillHangFromNet"] as const)
            expect(tuningEntries[key].group).toBe(TuningGroup.Practice);
        const made = openPractice(createTestWorld);
        await startHang(made);
        await setTuning(made, "drillHangHeight", 4.5);
        await setTuning(made, "drillHangFromNet", 5);
        made.step(2);
        const { flown } = readBall(made.world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.x).toBeCloseTo(-5, 6);
        expect(flown.position.y).toBeCloseTo(4.5, 6);
    });

    it("places the car itself, a fixed run-up behind the ball on the centre line, which Set spawn here does not move", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startHang(made);
        //  A practice spawn off the centre line moves neither.
        await setTuning(made, "practiceSpawnZ", 6);
        await rebuildArena(made);
        runAuthoritativeSystemForTest(made, (step) =>
            resetCar(step, made.car, { x: -18, z: 6, yaw: -Math.PI / 2 }),
        );
        const edited = await settle(
            made,
            sendCommand(
                made.world,
                drills.commands.setDrillSpawn,
                readActivityStamp(made.world),
            ),
        );
        expect(edited).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.FixedSpawn,
        });
        await settle(
            made,
            sendCommand(
                made.world,
                drills.commands.resetDrill,
                readActivityStamp(made.world),
            ),
        );
        expect(readHangSpot(made.world)).toEqual(defaultSpot);
        const at = readTrait(made.car, TransformTrait)?.position;
        expect(at?.x).toBeCloseTo(defaultSpot.x - runUp, 6);
        expect(at?.z).toBeCloseTo(0, 6);
        expectFairHang(made);
    });

    it("keeps the run-up behind a far ball, and the ball in front of the car on a short court", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startHang(made);
        await setTuning(made, "drillHangFromNet", 20);
        made.step(2);
        expect(readHangSpot(made.world).x).toBeCloseTo(-20, 6);
        expect(readTrait(made.car, TransformTrait)?.position.x).toBeCloseTo(
            -20 - runUp,
            6,
        );
        expectFairHang(made);
        //  The shortest court has no room for 20 m and a run-up behind it.
        await setTuning(made, "arenaLength", 32);
        await rebuildArena(made);
        expectFairHang(made);
        //  The ball comes in towards the net and the whole run-up stays.
        const car = readTrait(made.car, TransformTrait)?.position.x ?? 0;
        expect(
            Math.abs(car) - Math.abs(readHangSpot(made.world).x),
        ).toBeCloseTo(runUp, 6);
    });

    it("lets an edit made during a rep wait for the next, and moves a hanging ball at once", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startHang(made);
        const resets = readDrillResets(made.world);
        runAuthoritativeSystemForTest(made, (step) => {
            launchBall(step, {
                position: readHangSpot(step.world),
                velocity: { x: 6, y: 6, z: 0 },
            });
        });
        made.step(2);
        await setTuning(made, "drillHangHeight", 4.5);
        made.step(2);
        //  The ball in play flies on, the rep not reset.
        expect(readBall(made.world).flown.isHeld).toBe(false);
        expect(readDrillResets(made.world)).toBe(resets);
        for (let tick = 0; tick < 600; tick++) {
            if (readBall(made.world).flown.landedAtSeconds !== null) break;
            made.step();
        }
        made.step(Math.ceil(tuningDefaults.drillResetAfterLanding * 60) + 4);
        expect(readDrillResets(made.world)).toBe(resets + 1);
        expect(readBall(made.world).flown.position.y).toBeCloseTo(4.5, 3);
        //  An edit while it hangs moves it and starts the rep over.
        await setTuning(
            made,
            "drillHangHeight",
            tuningDefaults.drillHangHeight,
        );
        made.step(2);
        expect(readDrillResets(made.world)).toBe(resets + 2);
        expect(readBall(made.world).flown.position.y).toBeCloseTo(
            tuningDefaults.drillHangHeight,
            3,
        );
        expectFairHang(made);
    });

    it.for([
        [
            "the lowest height under the largest ball",
            { drillHangHeight: 1, ballRadius: 1.5 },
        ],
        [
            "the highest height under the lowest roof",
            { drillHangHeight: 8, roofHeight: 10 },
        ],
        [
            "the nearest distance with the largest ball",
            { drillHangFromNet: 1, ballRadius: 1.5 },
        ],
    ] as const)(
        "fits the ball inside the court at %s",
        async ([, values], { createTestWorld }) => {
            const made = openPractice(createTestWorld);
            await startHang(made);
            for (const [key, value] of Object.entries(values))
                await setTuning(made, key as keyof typeof values, value);
            await rebuildArena(made);
            made.step(2);
            expectFairHang(made);
        },
    );

    it("lets a touched ball fly, and starts the rep over a moment after it lands, the car's bars and set and the side's spent set with it", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startHang(made);
        const resets = readDrillResets(made.world);
        const fresh = readTrait(made.car, CarTrait);
        //  A touch that sends the ball away, the
        //  side's set spent, the car's bars spent and its set cooling, as
        //  a rep leaves them.
        runAuthoritativeSystemForTest(made, (step) => {
            const ball = launchBall(step, {
                position: defaultSpot,
                velocity: { x: 6, y: 2, z: 0 },
            });
            if (ball)
                setTrait(step, ball, RallyTrait, {
                    touches: 2,
                    setSide: Side.Blue,
                });
            resetCar(step, made.car, { x: -6, z: 0, yaw: 0 });
            setTrait(step, made.car, CarTrait, {
                boostLeftSeconds: 0,
                liftLeftSeconds: 0,
                setReadyAtSeconds: readGameSeconds(step) + 30,
            });
        });
        made.step(2);
        expect(readBall(made.world).flown.isHeld).toBe(false);
        for (let tick = 0; tick < 600; tick++) {
            if (readBall(made.world).flown.landedAtSeconds !== null) break;
            made.step();
        }
        expect(readBall(made.world).flown.landedAtSeconds).not.toBeNull();
        //  Lying just short of the reset's delay, nothing has moved.
        made.step(Math.floor(tuningDefaults.drillResetAfterLanding * 60) - 2);
        expect(readDrillResets(made.world)).toBe(resets);
        made.step(4);
        expect(readDrillResets(made.world)).toBe(resets + 1);
        const { ball, flown } = readBall(made.world);
        expect(flown.isHeld).toBe(true);
        expect(flown.position.x).toBeCloseTo(defaultSpot.x, 6);
        expect(flown.position.y).toBeCloseTo(defaultSpot.y, 6);
        const at = readTrait(made.car, TransformTrait)?.position;
        expect(at?.x).toBe(tuningDefaults.practiceSpawnX);
        const state = readTrait(made.car, CarTrait);
        expect(state?.boostLeftSeconds).toBe(fresh?.boostLeftSeconds);
        expect(state?.liftLeftSeconds).toBe(fresh?.liftLeftSeconds);
        expect(state?.setReadyAtSeconds).toBeLessThanOrEqual(
            readGameSeconds(made.world),
        );
        const rally = readTrait(ball, RallyTrait);
        expect(rally?.setSide).toBeNull();
    });

    it.for([
        ["at the same spot", {}],
        ["at a spot the new size moves", { drillHangFromNet: 1 }],
    ] as const)(
        "hangs a replacement ball %s, and still starts the rep over after its landing",
        async ([, values], { createTestWorld }) => {
            const made = openPractice(createTestWorld);
            await startHang(made);
            for (const [key, value] of Object.entries(values))
                await setTuning(made, key as "drillHangFromNet", value);
            //  A new radius makes the ball anew, as a lost ball is.
            await setTuning(made, "ballRadius", 1.5);
            made.step(2);
            const spot = readHangSpot(made.world);
            const { ball, flown } = readBall(made.world);
            expect(readTrait(ball, BallTrait)?.radius).toBe(1.5);
            expect(flown.isHeld).toBe(true);
            expect(flown.position.x).toBeCloseTo(spot.x, 6);
            expect(flown.position.y).toBeCloseTo(spot.y, 6);
            const resets = readDrillResets(made.world);
            touchAndLand(made);
            expect(readDrillResets(made.world)).toBe(resets + 1);
            expect(readTrait(made.car, TransformTrait)?.position.x).toBeCloseTo(
                spot.x - runUp,
                6,
            );
            expectFairHang(made);
        },
    );
});
