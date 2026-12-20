// @vitest-environment node
import {
    CommandStatus,
    definePlugin,
    defineSystem,
    Phase,
    readControlled,
    readFlight,
    readEvents,
    readGameSeconds,
    readTickRate,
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
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { findBall } from "../../src/ball/ball";
import { CarTrait, resetCar } from "../../src/car/car";
import { game } from "../../src/game";
import {
    PracticeRepResolvedEvent,
    readActivityStamp,
    readPracticeActivity,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import { readPackIndex, readPackShots } from "../../src/practice/drillShots";
import {
    DrillKind,
    DrillTrait,
    drills,
    readDrill,
    readDrillMachineFeed,
    resolveDrillRep,
    hangRunUp,
    isKickoffHeld,
    kickoffHoldSeconds,
} from "../../src/practice/drills";
import { room } from "../../src/room";
import { tuning } from "../../src/tuning/tuning";
import {
    startShot,
    writeDriverInput,
    writeFirstInput,
    writeLatePress,
} from "./firstInput";
import { tuningDefaults, type TuningKey } from "../../src/tuning/defaults";

//  A drill as a pack of shots, as Rocket League's training packs run: the
//  car stands at the shot's start on every attempt, the ball waits still
//  until the player's first input, a made shot moves on to the next and a
//  missed one plays the same again, each by itself after the result beat.

/** The game's world with a player who holds the creator's claim, stepped
 *  until the player's car stands. */
/** The terminal rep events' shot ids, in the order the room sends them. */
const sentShotIds: string[] = [];
const shotIdLog = definePlugin(() => ({
    name: "practice-shot-id-log",
    systems: [
        defineSystem({
            name: "logShotIds",
            phase: Phase.Rules,
            run: (step) => {
                for (const { record } of readEvents(
                    step,
                    PracticeRepResolvedEvent,
                ))
                    if (record.isTerminal) sentShotIds.push(record.shotId);
            },
        }),
    ],
}));

function openPractice(createTestWorld: CreateTestWorld) {
    sentShotIds.length = 0;
    const made = createTestWorld({
        plugins: [...game.plugins, shotIdLog()],
        room,
    });
    const player = addPlayer(made.world, { name: "Ada" });
    setCreatorClaim(made.world, player, true);
    made.step(3);
    const [car] = readControlled(made.world, player, CarTrait);
    if (!car) throw new Error("The player has no car.");
    return { ...made, car };
}

type Practice = ReturnType<typeof openPractice>;

async function startDrill(made: CreateTestWorldResult, drill: DrillKind) {
    const sent = sendCommand(made.world, drills.commands.startDrill, {
        ...readActivityStamp(made.world),
        drill,
    });
    made.step(2);
    expect((await sent).status).toBe(CommandStatus.Accepted);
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

function readShot(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    if (!held) throw new Error("No drill record.");
    return {
        drill: held.drill,
        index: readPackIndex(held.drill, held),
        repEpoch: held.repEpoch,
    };
}

function readCarAt(car: Entity) {
    const at = readTrait(car, TransformTrait)?.position;
    if (!at) throw new Error("A car with no pose.");
    return { x: at.x, z: at.z };
}

/** Moves the car off every spawn and out of the ball's way. */
function driveAway(made: Practice) {
    runAuthoritativeSystemForTest(made, (step) =>
        resetCar(step, made.car, { x: -25, z: 12, yaw: 0 }),
    );
}

/** The game second the room placed the shot under way. */
function readPlacedAt(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    if (!held) throw new Error("No drill record.");
    return held.fedAtSeconds;
}

/** Judges the rep under way as made, as a clean return would. */
function makeRep(made: Practice) {
    runAuthoritativeSystemForTest(made, (step) =>
        resolveDrillRep(step, {
            expectedEpoch: readPracticeActivity(step.world).repEpoch,
            outcome: RepOutcome.Clear,
            reason: RepReason.Landed,
        }),
    );
}

/** Steps until the attempt under way ends and the next one is placed:
 *  the ball lands, lies its result beat, and the room places the next. */
function playToNextAttempt(made: Practice) {
    const { repEpoch } = readShot(made.world);
    let landedAt: number | null = null;
    for (
        let tick = 0;
        tick < 900 && readShot(made.world).repEpoch === repEpoch;
        tick++
    ) {
        landedAt ??= readBall(made.world).landedAtSeconds;
        made.step();
    }
    expect(readShot(made.world).repEpoch).not.toBe(repEpoch);
    //  The attempt lay its whole result beat after its landing.
    if (landedAt === null) throw new Error("The attempt never landed.");
    expect(readGameSeconds(made.world) - landedAt).toBeGreaterThanOrEqual(
        tuningDefaults.drillResetAfterLanding,
    );
}

/** Steps the pack on to its next shot, as the leader's shot key does. */
async function stepShot(made: CreateTestWorldResult) {
    const sent = sendCommand(made.world, drills.commands.stepShot, {
        ...readActivityStamp(made.world),
        direction: "next",
        expectedEpoch: readPracticeActivity(made.world).repEpoch,
    });
    made.step(2);
    expect((await sent).status).toBe(CommandStatus.Accepted);
}

/** Writes one tuning key, as the tuning panel does. */
async function tune(made: Practice, key: TuningKey, value: number) {
    const sent = sendCommand(made.world, tuning.commands.setTuning, {
        key,
        value,
    });
    made.step(2);
    expect((await sent).status).toBe(CommandStatus.Accepted);
}

describe("a pack's shots", () => {
    it("lists each shot with its mirror as a shot of its own where the mirror moves it", () => {
        const names = (drill: DrillKind) =>
            readPackShots(drill).map(({ name, isMirrored }) =>
                isMirrored ? `${name} mirrored` : name,
            );
        expect(names(DrillKind.Dig)).toEqual([
            "Centre",
            "Wide",
            "Wide mirrored",
        ]);
        expect(names(DrillKind.Smash)).toEqual([
            "Still",
            "Centre",
            "Deep",
            "Wide",
            "Wide mirrored",
        ]);
        expect(names(DrillKind.Hang)).toEqual([
            "High",
            "Deep",
            "Wide",
            "Wide mirrored",
        ]);
        expect(names(DrillKind.WallRead)).toEqual([
            "Short bank",
            "Short bank mirrored",
            "Deep bank",
            "Deep bank mirrored",
        ]);
        expect(names(DrillKind.Serve)).toEqual([
            "Serve",
            "Serve",
            "Serve",
            "Serve",
        ]);
        //  Unique across every drill's pack, so no two shots share an id.
        const ids = Object.values(DrillKind).flatMap((drill) =>
            readPackShots(drill).map(({ id }) => id),
        );
        expect(new Set(ids).size).toBe(ids.length);
    });

    it("names each pack entry by its shot and side, so a shot added before it keeps its id", () => {
        expect(readPackShots(DrillKind.Smash).map(({ id }) => id)).toEqual([
            "smash:still:normal",
            "smash:centre:normal",
            "smash:deep:normal",
            "smash:wide:normal",
            "smash:wide:mirror",
        ]);
        expect(readPackShots(DrillKind.WallRead).map(({ id }) => id)).toEqual([
            "wall-read:short-bank:normal",
            "wall-read:short-bank:mirror",
            "wall-read:deep-bank:normal",
            "wall-read:deep-bank:mirror",
        ]);
    });

    it("sends the entry's id and the pace as the rep event's shot id", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        //  Still, Centre, Deep, Wide, then Wide mirrored: the key and the
        //  side.
        for (let press = 0; press < 4; press++) {
            const stepped = sendCommand(made.world, drills.commands.stepShot, {
                ...readActivityStamp(made.world),
                direction: "next",
                expectedEpoch: readPracticeActivity(made.world).repEpoch,
            });
            made.step(2);
            expect((await stepped).status).toBe(CommandStatus.Accepted);
        }
        makeRep(made);
        made.step(2);
        expect(sentShotIds).toEqual(["smash:wide:mirror:easy"]);
    });

    it("finds a shot's place in its pack, the unmoved mirror at its own shot", () => {
        expect(
            readPackIndex(DrillKind.WallRead, {
                shotIndex: 1,
                isMirrored: true,
            }),
        ).toBe(3);
        expect(
            readPackIndex(DrillKind.Dig, { shotIndex: 0, isMirrored: true }),
        ).toBe(0);
        expect(
            readPackIndex(DrillKind.Hang, { shotIndex: 7, isMirrored: false }),
        ).toBe(0);
    });
});

describe("the smash pack's still first shot", () => {
    it("hangs its ball still at the hanging ball's spot, the car a run-up behind, and waits for a touch, not an input", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        expect(readShot(made.world).index).toBe(0);
        const ball = readBall(made.world);
        expect(ball.isHeld).toBe(true);
        expect(ball.position.y).toBeCloseTo(tuningDefaults.drillHangHeight, 6);
        expect(Math.abs(ball.position.x)).toBeCloseTo(
            tuningDefaults.drillHangFromNet,
            6,
        );
        expect(ball.position.z).toBeCloseTo(0, 6);
        const car = readCarAt(made.car);
        expect(Math.abs(car.x) - Math.abs(ball.position.x)).toBeCloseTo(
            hangRunUp,
            4,
        );
        startShot(made, made.car);
        made.step(60);
        expect(readBall(made.world).isHeld).toBe(true);
        expect(readBall(made.world).position.toArray()).toEqual(
            ball.position.toArray(),
        );
    });
});

describe("an attempt", () => {
    for (const drill of [DrillKind.Smash, DrillKind.Dig, DrillKind.WallRead])
        it(`holds the ${drill} drill's ball still until the first input, then feeds it`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            await startDrill(made, drill);
            if (drill === DrillKind.Smash) await stepShot(made);
            const held = readBall(made.world);
            expect(held.isHeld).toBe(true);
            made.step(120);
            const waited = readBall(made.world);
            expect(waited.isHeld).toBe(true);
            expect(waited.position.toArray()).toEqual(held.position.toArray());
            const feed = readDrillMachineFeed(made.world);
            if (feed) expect(waited.position.x).toBeCloseTo(feed.position.x, 6);
            startShot(made, made.car);
            made.step();
            const fed = readBall(made.world);
            expect(fed.isHeld).toBe(false);
            expect(fed.velocity.length()).toBeGreaterThan(0);
        });

    it("holds a launched shot's car and ball at their start for the kickoff hold from placement with W held, then launches on the hold's end", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Dig);
        const placedAt = readPlacedAt(made.world);
        const ball = readBall(made.world).position.toArray();
        const car = readCarAt(made.car);
        const tick = 1 / readTickRate(made.world);
        while (isKickoffHeld(made.world)) {
            writeDriverInput(made, made.car, "throttle", 1);
            made.step();
            if (!isKickoffHeld(made.world)) break;
            expect(readBall(made.world).isHeld).toBe(true);
            expect(readBall(made.world).position.toArray()).toEqual(ball);
            expect(readCarAt(made.car).x).toBeCloseTo(car.x, 4);
            expect(readCarAt(made.car).z).toBeCloseTo(car.z, 4);
        }
        //  The hold ends on its own second, give or take the tick the
        //  clock's rounding of the placement moves it, and the held W
        //  launches the shot within the next tick.
        const heldFor = readGameSeconds(made.world) - placedAt;
        expect(heldFor).toBeGreaterThanOrEqual(kickoffHoldSeconds - 1e-9);
        expect(heldFor).toBeLessThan(kickoffHoldSeconds + 2 * tick);
        if (readBall(made.world).isHeld) {
            writeDriverInput(made, made.car, "throttle", 1);
            made.step();
        }
        expect(readBall(made.world).isHeld).toBe(false);
        for (let ticks = 0; ticks < 12; ticks++) {
            writeDriverInput(made, made.car, "throttle", 1);
            made.step();
        }
        expect(Math.abs(readCarAt(made.car).x - car.x)).toBeGreaterThan(0.01);
    });

    it("waits past the kickoff hold for the player's input: a tap let go within the hold launches nothing", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Dig);
        writeFirstInput(made, made.car);
        made.step(120);
        expect(isKickoffHeld(made.world)).toBe(false);
        expect(readBall(made.world).isHeld).toBe(true);
        writeFirstInput(made, made.car);
        made.step(2);
        expect(readBall(made.world).isHeld).toBe(false);
    });

    for (const { after, launches } of [
        { after: 0.1, launches: false },
        { after: 0.4, launches: true },
    ])
        it(`keeps the shot and car together on a late press ${after} s after kickoff`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            await startDrill(made, DrillKind.Dig);
            made.step(
                Math.round(
                    (kickoffHoldSeconds + after) * readTickRate(made.world),
                ),
            );
            expect(readBall(made.world).isHeld).toBe(true);
            writeLatePress(made, made.car);
            made.step(2);
            expect(readTrait(made.car, CarTrait)?.isGrounded).toBe(!launches);
            expect(readBall(made.world).isHeld).toBe(!launches);
        });

    for (const drill of [DrillKind.Dig, DrillKind.WallRead])
        it(`places the car at the ${drill} drill's start on every attempt`, async ({
            createTestWorld,
        }) => {
            const made = openPractice(createTestWorld);
            await startDrill(made, drill);
            const { spawnX, spawnZ } = readDrill(made.world);
            for (let attempt = 0; attempt < 2; attempt++) {
                startShot(made, made.car);
                made.step();
                driveAway(made);
                playToNextAttempt(made);
                expect(readCarAt(made.car).x).toBeCloseTo(spawnX, 4);
                expect(readCarAt(made.car).z).toBeCloseTo(spawnZ, 4);
                expect(readTrait(made.car, CarTrait)?.velocity.length()).toBe(
                    0,
                );
                expect(readBall(made.world).isHeld).toBe(true);
            }
        });
});

describe("a shot's placement", () => {
    it("places a waiting shot again when a tuning edit moves it, before any input", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Smash);
        //  Past the Still and Deep shots to the Wide one.
        for (let step = 0; step < 3; step++) {
            const stepped = sendCommand(made.world, drills.commands.stepShot, {
                ...readActivityStamp(made.world),
                direction: "next",
                expectedEpoch: readPracticeActivity(made.world).repEpoch,
            });
            made.step(2);
            expect((await stepped).status).toBe(CommandStatus.Accepted);
        }
        expect(readBall(made.world).position.z).toBeCloseTo(
            tuningDefaults.drillSmashWideZ,
            2,
        );
        await tune(made, "drillSmashWideZ", 4);
        const moved = readBall(made.world);
        expect(moved.isHeld).toBe(true);
        expect(moved.position.z).toBeCloseTo(4, 2);
        startShot(made, made.car);
        const fed = readBall(made.world);
        expect(fed.isHeld).toBe(false);
        expect(fed.velocity.y).toBeGreaterThan(0);
    });

    it("places the whole attempt, car and all, when a blocked feed becomes playable", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        //  The Easy lob, which the lowered launch sends into the net.
        await tune(made, "drillEasyLobHeight", 4.2);
        await tune(made, "drillEasyLobInterval", 1);
        await startDrill(made, DrillKind.Dig);
        expect(readDrill(made.world).lastFeedBlock).toBe("net");
        driveAway(made);
        await tune(
            made,
            "drillEasyLobHeight",
            tuningDefaults.drillEasyLobHeight,
        );
        made.step(61);
        const { spawnX, spawnZ } = readDrill(made.world);
        expect(readDrill(made.world).lastFeedBlock).toBeNull();
        expect(readCarAt(made.car).x).toBeCloseTo(spawnX, 4);
        expect(readCarAt(made.car).z).toBeCloseTo(spawnZ, 4);
        expect(readBall(made.world).isHeld).toBe(true);
    });
});

describe("the pack's progression", () => {
    //  Five attempts, each to its landing and its beat.
    it(
        "moves on after a made shot and plays a missed one again, by itself after the beat",
        {
            timeout: 20_000,
        },
        async ({ createTestWorld }) => {
            const made = openPractice(createTestWorld);
            await startDrill(made, DrillKind.Dig);
            expect(readShot(made.world).index).toBe(0);

            //  Missed: the drive lands untouched, and the same shot comes
            //  back.
            startShot(made, made.car);
            driveAway(made);
            playToNextAttempt(made);
            expect(readShot(made.world).index).toBe(0);
            expect(readBall(made.world).isHeld).toBe(true);

            //  Made, through every shot: each moves on, and the last wraps to
            //  the first, waiting still for the first input.
            const count = readPackShots(DrillKind.Dig).length;
            for (let made_ = 1; made_ <= count; made_++) {
                startShot(made, made.car);
                driveAway(made);
                makeRep(made);
                playToNextAttempt(made);
                expect(readShot(made.world).index).toBe(made_ % count);
                expect(readBall(made.world).isHeld).toBe(true);
            }
        },
    );

    it("replays the same shot on Reset, and starts the pack at its first shot on Start", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.WallRead);
        startShot(made, made.car);
        driveAway(made);
        makeRep(made);
        playToNextAttempt(made);
        expect(readShot(made.world).index).toBe(1);
        const reset = sendCommand(
            made.world,
            drills.commands.resetDrill,
            readActivityStamp(made.world),
        );
        made.step(2);
        expect((await reset).status).toBe(CommandStatus.Accepted);
        expect(readShot(made.world).index).toBe(1);
        expect(readBall(made.world).isHeld).toBe(true);
        await startDrill(made, DrillKind.WallRead);
        expect(readShot(made.world).index).toBe(0);
    });

    it("steps through the pack's shots, mirrors included, on the shot step", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        await startDrill(made, DrillKind.Dig);
        const seen: number[] = [];
        for (let press = 0; press < 3; press++) {
            const sent = sendCommand(made.world, drills.commands.stepShot, {
                ...readActivityStamp(made.world),
                direction: "next",
                expectedEpoch: readPracticeActivity(made.world).repEpoch,
            });
            made.step(2);
            expect((await sent).status).toBe(CommandStatus.Accepted);
            seen.push(readShot(made.world).index);
        }
        expect(seen).toEqual([1, 2, 0]);
    });
});
