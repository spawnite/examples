// @vitest-environment node
import {
    CommandStatus,
    readControlled,
    readFlight,
    readGameSeconds,
    readTrait,
    sendCommand,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    setCreatorClaim,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import {
    isBallClear,
    isInsideCourt,
    isInsideCourtVolume,
    readArenaNumbers,
} from "../../src/arena/dimensions";
import { arenas, readArena } from "../../src/arena/arena";
import { findBall } from "../../src/ball/ball";
import { CarTrait, readCarStance } from "../../src/car/car";
import { game } from "../../src/game";
import {
    readPracticeActivity,
    readActivityStamp,
} from "../../src/practice/activity";
import { readDrillShot, readShotCount } from "../../src/practice/drillShots";
import {
    DrillKind,
    DrillRefusal,
    leastRunUp,
    DrillTrait,
    drills,
    readDrill,
    readDrillMachineFeed,
    readHangSpot,
    readSmashSetFromNet,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { tuningDefaults, type TuningKey } from "../../src/tuning/defaults";
import { tuning } from "../../src/tuning/tuning";
import { startShot } from "./firstInput";
import { wallReadPlayValues } from "./practiceRoom";

//  The drills' authored shots: two to four fixed reps a drill, stepped by
//  the leader, with Mirror where a shot leaves the centre line. Each shot
//  feeds its own fitted rep, and one that cannot fit holds its ball with
//  the reason the page shows.

type Made = CreateTestWorldResult & { player: Entity; car: Entity };

/** The game's world with one player. */
function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: [...game.plugins], room });
    const player = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, player, true);
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("The player has no car.");
    return { made: { ...made, player, car } };
}

/** Sends `sent` and steps until it settles. */
async function settle<Result>(made: Made, sent: Promise<Result>) {
    made.step(2);
    return sent;
}

function startDrill(made: Made, drill: DrillKind) {
    return settle(
        made,
        sendCommand(made.world, drills.commands.startDrill, {
            ...readActivityStamp(made.world),
            drill,
        }),
    );
}

function stepShot(made: Made) {
    return settle(
        made,
        sendCommand(made.world, drills.commands.stepShot, {
            ...readActivityStamp(made.world),
            direction: "next",
            expectedEpoch: readPracticeActivity(made.world).repEpoch,
        }),
    );
}

async function tunePractice(
    made: Made,
    values: Partial<Record<TuningKey, number>>,
) {
    for (const [key, value] of Object.entries(values))
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: key as TuningKey,
                value,
            }),
        );
}

/** Applies the staged arena keys, as the creator's Rebuild arena does. */
async function rebuildArena(made: Made) {
    const rebuilt = await settle(
        made,
        sendCommand(made.world, arenas.commands.rebuildArena, {}),
    );
    expect(rebuilt.status).toBe(CommandStatus.Accepted);
}

/** The held ball stands at finite coordinates inside the court's walls. */
function expectHeldInCourt(world: World) {
    const { position, isHeld } = readBall(world);
    expect(isHeld).toBe(true);
    expect(
        [position.x, position.y, position.z].every((value) =>
            Number.isFinite(value),
        ),
    ).toBe(true);
    expect(
        isInsideCourtVolume(court, position, tuningDefaults.ballRadius),
    ).toBe(true);
}

function readCarAt(car: Entity) {
    const at = readTrait(car, TransformTrait)?.position;
    if (!at) throw new Error("A car with no pose.");
    return { x: at.x, z: at.z };
}

function readBall(world: World) {
    const ball = findBall(world);
    if (!ball) throw new Error("No ball.");
    const flown = readFlight(world, ball, {
        atSeconds: readGameSeconds(world),
    });
    if (!flown) throw new Error("A ball with no flight.");
    return flown;
}

/** Steps the wall read's ball to its landing: where it met the side wall,
 *  the first tick its sideways speed turned, and where it came down. */
function followBank(made: Made) {
    let sideways = readBall(made.world).velocity.z;
    let bank: { x: number; z: number } | null = null;
    for (let tick = 0; tick < 600; tick++) {
        made.step(1);
        const flown = readBall(made.world);
        //  The flight read is the engine's scratch, so keep its numbers.
        if (!bank && sideways * flown.velocity.z < 0)
            bank = { x: flown.position.x, z: flown.position.z };
        if (flown.landedAtSeconds !== null)
            return {
                bank,
                landing: { x: flown.position.x, z: flown.position.z },
            };
        sideways = flown.velocity.z;
    }
    throw new Error("The wall read's ball did not land.");
}

const court = readArenaNumbers(tuningDefaults);

const { footprintRadius } = readCarStance(tuningDefaults);

describe("the drills' shots", () => {
    it("authors two to four shots for each pack, and one for Free play", () => {
        expect(
            Object.values(DrillKind).map((drill) => [
                drill,
                readShotCount(drill),
            ]),
        ).toEqual([
            [DrillKind.FreePlay, 1],
            [DrillKind.Smash, 4],
            [DrillKind.Dig, 2],
            [DrillKind.WallRead, 2],
            [DrillKind.Serve, 4],
            [DrillKind.Hang, 3],
        ]);
        expect(
            [0, 1, 2].map((index) => readDrillShot(DrillKind.Hang, index).name),
        ).toEqual(["High", "Deep", "Wide"]);
        expect(
            [0, 1, 2, 3].map(
                (index) => readDrillShot(DrillKind.Smash, index).name,
            ),
        ).toEqual(["Still", "Centre", "Deep", "Wide"]);
    });

    it("opens the Hang on its high rep, then steps to its deep shot", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Hang);
        expect(
            made.world.queryFirst(DrillTrait)?.get(DrillTrait),
        ).toMatchObject({ shotIndex: 0 });
        expect(readHangSpot(made.world).y).toBeCloseTo(
            tuningDefaults.drillHangHighHeight,
            5,
        );
        expect(readBall(made.world).position.y).toBeCloseTo(
            tuningDefaults.drillHangHighHeight,
            2,
        );
        await stepShot(made);
        expect(readHangSpot(made.world).y).toBeCloseTo(
            tuningDefaults.drillHangDeepHeight,
            5,
        );
    });

    it("hangs each of the Hang's shots where its keys put it, the car its run-up behind on the centre line", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Hang);
        //  On the practice spawn's half, so x runs negative from the net:
        //  High, Deep, then Wide and Wide mirrored.
        const expected = [
            { x: -2.5, y: 7, z: 0 },
            { x: -14, y: 5, z: 0 },
            { x: -6, y: 5, z: 6 },
            { x: -6, y: 5, z: -6 },
        ];
        for (const [index, spot] of expected.entries()) {
            if (index > 0) await stepShot(made);
            const ball = readHangSpot(made.world);
            expect(ball.x).toBeCloseTo(spot.x, 5);
            expect(ball.y).toBeCloseTo(spot.y, 5);
            expect(ball.z).toBeCloseTo(spot.z, 5);
            expect(readCarAt(made.car).x).toBeCloseTo(spot.x - 10, 5);
            expect(readCarAt(made.car).z).toBeCloseTo(0, 5);
        }
    });

    it("moves the Deep's ball by its own slider, a write the room takes", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await tunePractice(made, {
            drillHangDeepFromNet: 12,
            drillHangDeepHeight: 4.5,
        });
        await startDrill(made, DrillKind.Hang);
        await stepShot(made);
        const deep = readHangSpot(made.world);
        expect(deep.x).toBeCloseTo(-12, 5);
        expect(deep.y).toBeCloseTo(4.5, 5);
    });

    it("refuses a shot step on a drill with one shot", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        expect(await stepShot(made)).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.BadOption,
        });
    });

    it("lands the Dig's wide shot to one side of the car's centre line, and Mirror to the other", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Dig);
        expect(readDrillMachineFeed(made.world)?.targetZ).toBeCloseTo(0, 5);
        expect(readCarAt(made.car).z).toBeCloseTo(0, 5);
        await stepShot(made);
        const wide = readDrillMachineFeed(made.world);
        expect(wide?.blockedBy).toBeNull();
        expect(wide?.targetZ).toBeCloseTo(tuningDefaults.drillDigWideZ, 5);
        expect(readCarAt(made.car).z).toBeCloseTo(0, 5);
        //  The pack's next shot is the wide shot's mirror.
        expect((await stepShot(made)).status).toBe(CommandStatus.Accepted);
        expect(readDrillMachineFeed(made.world)?.targetZ).toBeCloseTo(
            -tuningDefaults.drillDigWideZ,
            5,
        );
        expect(readCarAt(made.car).z).toBeCloseTo(0, 5);
    });

    it("sets the Smash's wide shot to one side of the centre line, and Mirror to the other", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        //  Past the still ball, to the centre set.
        await stepShot(made);
        expect(readBall(made.world).position.z).toBeCloseTo(0, 5);
        await stepShot(made);
        await stepShot(made);
        expect(readBall(made.world).position.z).toBeCloseTo(
            tuningDefaults.drillSmashWideZ,
            2,
        );
        await stepShot(made);
        expect(readBall(made.world).position.z).toBeCloseTo(
            -tuningDefaults.drillSmashWideZ,
            2,
        );
    });

    it.for([
        { court: "the default court", keys: {}, depth: 8 },
        {
            court: "the shortest court, its run-up kept",
            keys: { arenaLength: 32 },
            depth: null,
        },
        {
            court: "a depth asked behind the car, its run-up kept",
            keys: { drillSmashDeepFromNet: 20 },
            depth: null,
        },
    ])(
        "sets the Smash's deep shot farther from the net on the centre line, clear and ahead of the car, on $court",
        async ({ keys, depth }, { createTestWorld }) => {
            const { made } = openPractice(createTestWorld);
            await tunePractice(made, keys);
            await rebuildArena(made);
            const applied = readArena(made.world);
            if (!applied) throw new Error("No applied court.");
            expect(applied.length).toBe(
                keys.arenaLength ?? tuningDefaults.arenaLength,
            );
            await startDrill(made, DrillKind.Smash);
            //  Past the still ball, to the centre set.
            await stepShot(made);
            const centre = readBall(made.world).position.x;
            await stepShot(made);
            const deep = readBall(made.world);
            expect(deep.isHeld).toBe(true);
            expect(Math.abs(deep.position.x)).toBeGreaterThan(Math.abs(centre));
            expect(deep.position.z).toBeCloseTo(0, 5);
            expect(
                isBallClear(applied, deep.position, tuningDefaults.ballRadius),
            ).toBe(true);
            //  The car stands farther back on the same half, facing it,
            //  with at least the set's run-up to meet it.
            const car = readCarAt(made.car);
            expect(Math.sign(car.x)).toBe(Math.sign(deep.position.x));
            const runUp = Math.abs(car.x) - Math.abs(deep.position.x);
            //  The Drills panel's distance is the room's.
            expect(
                readSmashSetFromNet(made.world, readDrill(made.world).spawnX),
            ).toBeCloseTo(Math.abs(deep.position.x), 2);
            if (depth === null) expect(runUp).toBeCloseTo(leastRunUp, 2);
            else {
                expect(Math.abs(deep.position.x)).toBeCloseTo(depth, 2);
                expect(runUp).toBeGreaterThan(leastRunUp);
            }
        },
    );

    it.for([
        //  Its own distance from the net, or the High's where the short
        //  floor brings both in to its run-up.
        { court: "the default court", keys: {}, isOwnDistance: true },
        {
            court: "the shortest, narrowest court",
            keys: { arenaLength: 32, arenaWidth: 30 },
            isOwnDistance: false,
        },
    ])(
        "hangs the Hang's wide shot to one side of the car's centre line at its own height and distance, and Mirror to the other, on $court",
        async ({ keys, isOwnDistance }, { createTestWorld }) => {
            const { made } = openPractice(createTestWorld);
            await tunePractice(made, keys);
            await rebuildArena(made);
            expect(readArena(made.world)?.width).toBe(
                keys.arenaWidth ?? tuningDefaults.arenaWidth,
            );
            await startDrill(made, DrillKind.Hang);
            await stepShot(made);
            const deepX = readHangSpot(made.world).x;
            await stepShot(made);
            const wide = readHangSpot(made.world);
            expect(wide.z).toBeCloseTo(tuningDefaults.drillHangWideZ, 5);
            expect(wide.y).toBeCloseTo(tuningDefaults.drillHangWideHeight, 5);
            if (isOwnDistance)
                expect(wide.x).toBeCloseTo(
                    -tuningDefaults.drillHangWideFromNet,
                    5,
                );
            //  The short floor brings the far balls in to one run-up.
            else expect(wide.x).toBeCloseTo(deepX, 5);
            expect(readBall(made.world).position.z).toBeCloseTo(
                tuningDefaults.drillHangWideZ,
                2,
            );
            expect(readCarAt(made.car).z).toBeCloseTo(0, 5);
            await stepShot(made);
            expect(readHangSpot(made.world).z).toBeCloseTo(
                -tuningDefaults.drillHangWideZ,
                5,
            );
            expect(readCarAt(made.car).z).toBeCloseTo(0, 5);
        },
    );

    it("banks the Wall read off the side wall on the receiving half and lands it in court by the car's lane", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await startDrill(made, DrillKind.WallRead);
        const lane = tuningDefaults.drillWallReadLaneZ;
        expect(readCarAt(made.car)).toEqual({ x: -31, z: lane });
        expect(readDrillMachineFeed(made.world)?.blockedBy).toBeNull();
        startShot(made, made.car);
        const short = followBank(made);
        expect(short.bank?.x).toBeLessThan(0);
        expect(short.bank?.z).toBeGreaterThan(lane);
        expect(short.landing.x).toBeLessThan(0);
        expect(isInsideCourt(court, short.landing.x, short.landing.z, 0)).toBe(
            true,
        );
        expect(Math.abs(short.landing.z - lane)).toBeLessThan(4);
        expect(Math.abs(short.landing.x + 20)).toBeLessThan(4);

        //  The pack's next shot is the short bank's mirror, then the deep.
        await stepShot(made);
        expect(readCarAt(made.car)).toEqual({ x: -31, z: -lane });
        startShot(made, made.car);
        const mirrored = followBank(made);
        expect(mirrored.bank?.z).toBeLessThan(-lane);
        expect(mirrored.bank?.x).toBeLessThan(0);
        expect(mirrored.landing.z).toBeLessThan(0);

        await stepShot(made);
        startShot(made, made.car);
        const deep = followBank(made);
        expect(deep.bank?.x).toBeLessThan((short.bank?.x ?? 0) - 2);
        expect(deep.landing.x).toBeLessThan(0);
    }, 30_000);

    for (const [label, values] of [
        ["the defaults", {}],
        ["a played set of values", wallReadPlayValues],
    ] as const)
        it(`feeds every Wall read shot at ${label}, banking where its shot asks and coming down on the aim line in the car's lane`, async ({
            createTestWorld,
        }) => {
            const { made } = openPractice(createTestWorld);
            await tunePractice(made, values);
            await startDrill(made, DrillKind.WallRead);
            const lane = tuningDefaults.drillWallReadLaneZ;
            //  Short, short mirrored, deep, deep mirrored, then back to the
            //  short bank.
            const banks = [
                tuningDefaults.drillWallReadBankFromNet,
                tuningDefaults.drillWallReadBankFromNet,
                tuningDefaults.drillWallReadDeepBankFromNet,
                tuningDefaults.drillWallReadDeepBankFromNet,
                tuningDefaults.drillWallReadBankFromNet,
            ];
            for (const [index, bankFromNet] of banks.entries()) {
                if (index > 0) await stepShot(made);
                const side = index % 2 === 0 ? 1 : -1;
                expect(readCarAt(made.car)).toEqual({ x: -31, z: side * lane });
                expect(readDrillMachineFeed(made.world)?.blockedBy).toBeNull();
                startShot(made, made.car);
                const { bank, landing } = followBank(made);
                expect({ index, bank }).toMatchObject({
                    bank: {
                        x: expect.closeTo(-bankFromNet, 0),
                        z: expect.closeTo(
                            side *
                                (court.width / 2 - tuningDefaults.ballRadius),
                            0,
                        ),
                    },
                });
                expect({ index, landing }).toMatchObject({
                    landing: {
                        x: expect.closeTo(-20, 0),
                        z: expect.closeTo(side * lane, 0),
                    },
                });
            }
        }, 30_000);

    it("holds a shot that cannot fit at the launcher, with the reason the page shows", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await tunePractice(made, { drillWallReadDeepBankFromNet: 18 });
        await startDrill(made, DrillKind.WallRead);
        //  Past the short bank and its mirror to the deep bank.
        await stepShot(made);
        await stepShot(made);
        const feed = readDrillMachineFeed(made.world);
        expect(feed?.blockedBy).not.toBeNull();
        expect(
            made.world.queryFirst(DrillTrait)?.get(DrillTrait)?.lastFeedBlock,
        ).toBe(feed?.blockedBy);
        expect(readBall(made.world).isHeld).toBe(true);
        expect(
            isInsideCourt(court, -20, readCarAt(made.car).z, footprintRadius),
        ).toBe(true);
        expectHeldInCourt(made.world);
        const laneZ = readCarAt(made.car).z;
        expect(Math.abs(laneZ)).toBeGreaterThan(1);
        //  The deep bank's mirror, in the lane on the other side.
        expect((await stepShot(made)).status).toBe(CommandStatus.Accepted);
        expect(
            made.world.queryFirst(DrillTrait)?.get(DrillTrait),
        ).toMatchObject({ shotIndex: 1, isMirrored: true });
        expect(Math.sign(readCarAt(made.car).z)).toBe(-Math.sign(laneZ));
        const mirrored = readDrillMachineFeed(made.world);
        expect(mirrored).not.toBeNull();
        expect(mirrored?.blockedBy).not.toBeNull();
        expectHeldInCourt(made.world);
    });

    it("holds the Wall read's deep bank inside the court where its solved speed passes the speed cap, and still feeds the short bank", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        //  The short bank needs about 16.8 m/s at this bounce, the deep
        //  bank about 19.4.
        await tunePractice(made, { ballBounce: 0.45, ballSpeedCap: 18 });
        await startDrill(made, DrillKind.WallRead);
        expect(readDrillMachineFeed(made.world)?.blockedBy).toBeNull();
        await stepShot(made);
        await stepShot(made);
        expect(readDrillMachineFeed(made.world)?.blockedBy).toBe("speed-cap");
        expectHeldInCourt(made.world);
        await stepShot(made);
        expect(readDrillMachineFeed(made.world)?.blockedBy).toBe("speed-cap");
        expectHeldInCourt(made.world);
    });

    it("holds the Wall read's ball inside the court where the ball keeps no bounce", async ({
        createTestWorld,
    }) => {
        const { made } = openPractice(createTestWorld);
        await tunePractice(made, { ballBounce: 0 });
        await startDrill(made, DrillKind.WallRead);
        expect(readDrillMachineFeed(made.world)?.blockedBy).not.toBeNull();
        expectHeldInCourt(made.world);
    });
});
