// @vitest-environment node
import {
    CommandStatus,
    FlightTrait,
    readFlight,
    readGameSeconds,
    readTeleportCount,
    readTrait,
    sendCommand,
    setTrait,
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
import { arenas, rebuildArena } from "../../src/arena/arena";
import { readArenaNumbers } from "../../src/arena/dimensions";
import { buildArenaSurface, measureShell } from "../../src/arena/surface";
import {
    BallPlacementsTrait,
    findBall,
    holdBall,
    launchBall,
    readBallHold,
} from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { PlaceBallRefusal } from "../../src/ball/refusals";
import { game } from "../../src/game";
import { DrillKind, drills, readHangSpot } from "../../src/practice/drills";
import { room } from "../../src/room";
import { readActivityStamp } from "../../src/practice/activity";
import { tuningDefaults } from "../../src/tuning/defaults";
import {
    findTuningEntity,
    readAppliedTuning,
    tuning,
    TuningTrait,
} from "../../src/tuning/tuning";
import { standDrillCourt } from "../practice/practiceRoom";

//  The creator's placeBall against the drill in play: a hold the drill
//  would move is refused, one it keeps stays on the free-play hold as the
//  arena stands, and a hold asked at the free-play hold follows its keys.

function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins, room });
    const player = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, player, true);
    made.step(3);
    return made;
}

/** Sends `command` and steps until it settles, a quarter second, so the
 *  next command clears the sender's rate. */
async function settle<Result>(
    { step }: CreateTestWorldResult,
    sent: Promise<Result>,
) {
    step(15);
    return sent;
}

/** Sends a placeBall: held at `at` with no velocity. */
function place(
    made: CreateTestWorldResult,
    at: { x: number; y: number; z: number },
    { velocity = { x: 0, y: 0, z: 0 }, atHold = false } = {},
) {
    return settle(
        made,
        sendCommand(made.world, balls.commands.placeBall, {
            ...at,
            vx: velocity.x,
            vy: velocity.y,
            vz: velocity.z,
            atHold,
        }),
    );
}

function readBallAt(world: World) {
    const ball = findBall(world);
    const flown =
        ball && readFlight(world, ball, { atSeconds: readGameSeconds(world) });
    if (!flown) throw new Error("No ball.");
    return { position: flown.position.clone(), isHeld: flown.isHeld };
}

const refused = {
    status: CommandStatus.Refused,
    reason: PlaceBallRefusal.DrillHolds,
};
const accepted = { status: CommandStatus.Accepted };

describe("placeBall", () => {
    it("refuses a hold off the free-play hold in free play, and keeps one a hair from it on the hold", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        expect(await place(made, { x: -10, y: 2, z: 1 })).toMatchObject(
            refused,
        );
        const hold = readBallHold(tuningDefaults);
        //  Inside the drill's millimetre, past the flight's stored
        //  precision: the hold snaps to the free-play hold.
        const near = { x: hold.x, y: hold.y + 0.00095, z: hold.z };
        expect(await place(made, near)).toMatchObject(accepted);
        made.step(10);
        const ball = readBallAt(made.world);
        expect(ball.isHeld).toBe(true);
        expect(ball.position.y).toBeCloseTo(hold.y, 9);
    });

    it("holds at the free-play hold as the arena stands when asked for the hold", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await settle(
            made,
            sendCommand(made.world, tuning.commands.setTuning, {
                key: "practiceSpawnX",
                value: -20,
            }),
        );
        await settle(
            made,
            sendCommand(made.world, arenas.commands.rebuildArena, {}),
        );
        const defaults = readBallHold(tuningDefaults);
        expect(await place(made, defaults)).toMatchObject(refused);
        expect(
            await place(made, { x: 0, y: 0, z: 0 }, { atHold: true }),
        ).toMatchObject(accepted);
        made.step(10);
        const ball = readBallAt(made.world);
        expect(ball.isHeld).toBe(true);
        const staged = readBallHold({ ...tuningDefaults, practiceSpawnX: -20 });
        expect(ball.position.x).toBeCloseTo(staged.x, 9);
        expect(ball.position.x).not.toBeCloseTo(defaults.x, 3);
        expect(ball.position.y).toBeCloseTo(staged.y, 9);
    });

    it("holds the ball clear of a curved court's walls after a rebuild that also grows it, and refuses a launch from inside a curve", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        //  On the flat court a 0.9 m ball held 1.4 m up at x = -37, 7 m
        //  ahead of a spawn at -44, clears the end wall; the 2.5 m curve
        //  and a 1.15 m ball reach it.
        for (const [key, value] of [
            ["practiceSpawnX", -44],
            ["curveRadius", 2.5],
            ["ballRadius", 1.15],
        ] as const)
            await settle(
                made,
                sendCommand(made.world, tuning.commands.setTuning, {
                    key,
                    value,
                }),
            );
        await settle(
            made,
            sendCommand(made.world, arenas.commands.rebuildArena, {}),
        );
        made.step(10);
        const applied = readAppliedTuning(made.world);
        const surface = buildArenaSurface(readArenaNumbers(applied));
        const clearance = () =>
            measureShell(surface, readBallAt(made.world).position).clearance;
        expect(readBallAt(made.world).isHeld).toBe(true);
        expect(clearance()).toBeGreaterThanOrEqual(1.15);
        expect(
            await place(made, { x: 0, y: 0, z: 0 }, { atHold: true }),
        ).toMatchObject(accepted);
        made.step(10);
        expect(clearance()).toBeGreaterThanOrEqual(1.15);
        expect(
            await place(
                made,
                { x: -37, y: 1.4, z: 0 },
                { velocity: { x: 1, y: 0, z: 0 } },
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: PlaceBallRefusal.OutsideCourt,
        });
        //  Inside the net wall, which the shell leaves out: refused.
        expect(
            await place(
                made,
                { x: 0, y: 2, z: 0 },
                { velocity: { x: -1, y: 0, z: 0 } },
            ),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: PlaceBallRefusal.OutsideCourt,
        });
        //  Resting on the sand and lifting off it: kept.
        expect(
            await place(
                made,
                { x: -10, y: 1.15, z: 0 },
                { velocity: { x: 0, y: 6, z: 0 } },
            ),
        ).toMatchObject(accepted);
    });

    for (const curveRadius of [2.5, 0])
        it(`grows the ball and rebuilds the court in one tick at a ${curveRadius} m curve, sending the ball to its hold as the flat court always did${curveRadius > 0 ? ", clear of the curves" : ""}`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            //  Away from its hold, up in the air.
            expect(
                await place(
                    made,
                    { x: -10, y: 2, z: 0 },
                    { velocity: { x: 0, y: 3, z: 0 } },
                ),
            ).toMatchObject(accepted);
            expect(readBallAt(made.world).position.x).toBeGreaterThan(-12);
            runAuthoritativeSystemForTest(made, (step) => {
                const record = findTuningEntity(step.world);
                const now = record?.get(TuningTrait);
                if (!record || !now) throw new Error("No tuning record.");
                setTrait(step, record, TuningTrait, {
                    ...now,
                    //  The hold 7 m ahead of it, at -31.
                    practiceSpawnX: -38,
                    curveRadius,
                    ballRadius: 1.15,
                });
                rebuildArena(step);
            });
            made.step(10);
            const ball = readBallAt(made.world);
            expect(ball.isHeld).toBe(true);
            expect(ball.position.x).toBeLessThan(-25);
            //  The flat court keeps its hold as the keys give it.
            if (curveRadius === 0) return;
            const numbers = readArenaNumbers(readAppliedTuning(made.world));
            expect(
                measureShell(buildArenaSurface(numbers), ball.position)
                    .clearance,
            ).toBeGreaterThanOrEqual(1.15);
        });

    it("keeps a hold in the smash drill at its still ball, refuses one off it, and still launches a ball", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        expect(
            await settle(
                made,
                sendCommand(made.world, drills.commands.startDrill, {
                    ...readActivityStamp(made.world),
                    drill: DrillKind.Smash,
                }),
            ),
        ).toMatchObject(accepted);
        const hold = readBallHold(tuningDefaults);
        expect(await place(made, hold)).toMatchObject(refused);
        //  The pack opens on a ball hanging still, whose spot is the
        //  drill's own hold.
        expect(
            await place(made, { x: 0, y: 0, z: 0 }, { atHold: true }),
        ).toMatchObject(accepted);
        made.step(10);
        const still = readHangSpot(made.world);
        const held = readBallAt(made.world);
        expect(held.isHeld).toBe(true);
        expect(held.position.x).toBeCloseTo(still.x, 9);
        expect(held.position.y).toBeCloseTo(still.y, 9);
        expect(held.position.z).toBeCloseTo(still.z, 9);
        expect(
            await place(
                made,
                { x: -3, y: 2, z: 0 },
                { velocity: { x: 0, y: 6, z: 0 } },
            ),
        ).toMatchObject(accepted);
        expect(readBallAt(made.world).isHeld).toBe(false);
    });
});

//  A page's camera cuts as its draw reaches each placement, so every path
//  that puts the ball somewhere else notes the time, and a ball that stops,
//  leaves or is held again where it stands notes none.
describe("a ball put somewhere", () => {
    const readPlacements = (world: World) => {
        const ball = findBall(world);
        if (!ball) throw new Error("No ball.");
        return readTrait(ball, BallPlacementsTrait)?.atSeconds ?? [];
    };
    /** The engine's own count, by which no page glides the ball there. */
    const countTeleports = (world: World) => {
        const ball = findBall(world);
        return ball ? readTeleportCount(ball) : 0;
    };
    const readFlightStart = (world: World) => {
        const ball = findBall(world);
        return ball && readTrait(ball, FlightTrait)?.atSeconds;
    };
    const start = (made: CreateTestWorldResult, drill: DrillKind) =>
        settle(
            made,
            sendCommand(made.world, drills.commands.startDrill, {
                ...readActivityStamp(made.world),
                drill,
            }),
        );
    const at = { x: -10, y: 4, z: 1 };
    const up = { x: 0, y: 3, z: 0 };

    const puts: {
        name: string;
        put: (made: CreateTestWorldResult) => Promise<unknown>;
    }[] = [
        {
            name: "a creator's launch",
            put: (made) => place(made, at, { velocity: up }),
        },
        {
            name: "a creator's hold",
            put: (made) => place(made, at, { atHold: true }),
        },
        {
            name: "the smash drill's feed",
            put: (made) => start(made, DrillKind.Smash),
        },
        {
            name: "the serve drill's hold",
            put: (made) => start(made, DrillKind.Serve),
        },
    ];
    for (const { name, put } of puts)
        it(`notes its flight's own time in ${name}`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            runAuthoritativeSystemForTest(made, (step) => {
                launchBall(step, {
                    position: { x: -5, y: 6, z: 2 },
                    velocity: up,
                });
            });
            made.step(2);
            const before = readPlacements(made.world).length;
            const teleports = countTeleports(made.world);
            await put(made);
            const placements = readPlacements(made.world);
            expect(placements).toHaveLength(before + 1);
            expect(countTeleports(made.world)).toBe(teleports + 1);
            expect(placements.at(-1)).toBe(readFlightStart(made.world));
        });

    it("notes one along the ball's own way", async ({ createTestWorld }) => {
        const made = openPractice(createTestWorld);
        const along = { x: 6, y: 3, z: 0 };
        await place(made, at, { velocity: along });
        made.step(6);
        const before = readPlacements(made.world).length;
        const { position } = readBallAt(made.world);
        await place(
            made,
            { x: position.x + 0.6, y: position.y + 0.2, z: position.z },
            { velocity: along },
        );
        expect(readPlacements(made.world)).toHaveLength(before + 1);
    });

    it("notes a landed ball that goes back to its hold", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await place(made, at, { velocity: up });
        const before = countTeleports(made.world);
        const [placedAt] = readPlacements(made.world).slice(-1);
        made.step(60 * 12);
        expect(readBallAt(made.world).isHeld).toBe(true);
        expect(countTeleports(made.world)).toBe(before + 1);
        expect(readPlacements(made.world).at(-1)).toBeGreaterThan(placedAt);
    }, 40_000);

    it("notes none as it stops, leaves or is held again where it stands", ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const before = readPlacements(made.world);
        const teleports = countTeleports(made.world);
        const { position } = readBallAt(made.world);
        runAuthoritativeSystemForTest(made, (step) => {
            holdBall(step, position);
            launchBall(step, { position, velocity: up });
            holdBall(step, position);
        });
        expect(readPlacements(made.world)).toEqual(before);
        expect(countTeleports(made.world)).toBe(teleports);
    });

    //  The dig drill's machine, blocked by the net, tries again each second
    //  from the same hold.
    it("notes none in a blocked feed's retry, and one where its hold moved", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const tune = (
            key: "drillEasyLobHeight" | "drillEasyLobInterval",
            value: number,
        ) =>
            settle(
                made,
                sendCommand(made.world, tuning.commands.setTuning, {
                    key,
                    value,
                }),
            );
        // A 1 m net lets the Easy lob through. Both holds need a blocked feed.
        runAuthoritativeSystemForTest(made, standDrillCourt);
        await tune("drillEasyLobHeight", 4.2);
        await tune("drillEasyLobInterval", 1);
        await start(made, DrillKind.Dig);
        const startedAt = readFlightStart(made.world);
        const before = readPlacements(made.world);
        made.step(130);
        expect(readBallAt(made.world).isHeld).toBe(true);
        expect(readFlightStart(made.world)).toBeGreaterThan(startedAt ?? 0);
        expect(readPlacements(made.world)).toEqual(before);
        await tune("drillEasyLobHeight", 4.1);
        made.step(70);
        expect(readPlacements(made.world).at(-1)).toBeGreaterThan(
            before.at(-1) ?? Infinity,
        );
    });

    it("keeps each tick's placement for a second, and one a tick", ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        made.step(90);
        for (let x = -12; x < -4; x++) {
            runAuthoritativeSystemForTest(made, (step) => {
                holdBall(step, { x, y: 4, z: 0 });
                launchBall(step, { position: { x, y: 5, z: 0 }, velocity: up });
            });
            made.step(1);
        }
        const placements = readPlacements(made.world);
        expect(placements).toHaveLength(8);
        expect(new Set(placements).size).toBe(8);
        made.step(61);
        runAuthoritativeSystemForTest(made, (step) => {
            holdBall(step, { x: 3, y: 4, z: 0 });
        });
        expect(readPlacements(made.world)).toEqual([
            readFlightStart(made.world),
        ]);
    });
});
