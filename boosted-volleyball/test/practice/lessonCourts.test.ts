// @vitest-environment node
import {
    readControlled,
    setTrait,
    writeCommand,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { expect } from "vitest";
import {
    CourtSwitch,
    readEntityCourt,
    runInCourt,
    setCourtSwitch,
    sharedCourt,
} from "../../src/arena/courts";
import { game } from "../../src/game";
import {
    findPracticeActivity,
    LessonId,
    LessonTrait,
    PracticeActivity,
    PracticePhase,
    readPracticeActivity,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import { room } from "../../src/room";
import { CarTrait } from "../../src/car/car";
import { findCourtBall } from "../../src/ball/ball";
import { balls } from "../../src/ball/balls";
import { readBots, removeBot } from "../../src/bots/botDrivers";
import { driveRings } from "../../src/practice/lessonPose";
import { placeCar } from "../ball/hitRoom";
import { placeMoving, readBallAt } from "./lessonWorld";
import { practiceAtOnce } from "./practiceRoom";

//  A lesson on a court of a player's own: the result's beat and the
//  lesson's next step are each court's alone.

/** A lobby whose Ada and Bo stand on the shared court with the lessons'
 *  switch on, so a lesson from there opens a court of the sender's own. */
function openLessonCourts(
    createTestWorld: CreateTestWorld,
    { isRallyOn }: { isRallyOn: boolean },
) {
    const made = createTestWorld({
        plugins: [...game.plugins, practiceAtOnce()],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    const bo = addPlayer(made.world, { name: "Bo" });
    runAuthoritativeSystemForTest(made, (step) => {
        setCourtSwitch(step, { which: CourtSwitch.Lesson, isOn: true });
        setCourtSwitch(step, { which: CourtSwitch.Rally, isOn: isRallyOn });
    });
    made.step(3);
    return { made, ada, bo };
}

/** Starts `lessonId` for `player` from where the player stands, and steps
 *  past its answer. */
function startLesson(
    made: CreateTestWorldResult,
    { player, lessonId }: { player: Entity; lessonId: LessonId },
) {
    runAuthoritativeSystemForTest(made, (step) => {
        const expectedActivityId = runInCourt(
            step.world,
            readEntityCourt(player),
            () => readPracticeActivity(step.world).activityId,
        );
        writeCommand(step, player, {
            command: drills.commands.startLesson,
            payload: { expectedActivityId, lessonId },
        });
    });
    made.step(3);
}

/** The lesson `player`'s court runs, or null when it runs none. */
function readCourtLesson(world: World, player: Entity) {
    return runInCourt(world, readEntityCourt(player), () =>
        readPracticeActivity(world).activity === PracticeActivity.Lesson
            ? (findPracticeActivity(world)?.get(LessonTrait) ?? null)
            : null,
    );
}

/** Shows the rep on `player`'s court as ended in `outcome`. */
function showResult(
    made: CreateTestWorldResult,
    { player, outcome }: { player: Entity; outcome: RepOutcome },
) {
    runAuthoritativeSystemForTest(made, (step) =>
        runInCourt(step.world, readEntityCourt(player), () => {
            const record = findPracticeActivity(step.world);
            if (!record) throw new Error("No lesson runs.");
            setTrait(step, record, LessonTrait, {
                phase: PracticePhase.Result,
                outcome,
            });
        }),
    );
}

/** Ticks until `player`'s court shows no result, at most `limit`. */
function countResultTicks(
    made: CreateTestWorldResult,
    player: Entity,
    limit: number,
) {
    let ticks = 0;
    while (
        ticks < limit &&
        readCourtLesson(made.world, player)?.phase === PracticePhase.Result
    ) {
        made.step(1);
        ticks++;
    }
    return ticks;
}

it(
    "moves each court's lesson on after its own result's beat",
    {
        timeout: 20_000,
    },
    ({ createTestWorld }) => {
        const { made, ada, bo } = openLessonCourts(createTestWorld, {
            isRallyOn: false,
        });
        startLesson(made, { player: ada, lessonId: LessonId.Drive });
        startLesson(made, { player: bo, lessonId: LessonId.Drive });
        const adaCourt = readEntityCourt(ada);
        const boCourt = readEntityCourt(bo);
        expect(new Set([adaCourt, boCourt, sharedCourt]).size).toBe(3);
        //  Ada's result shows 31 ticks before Bo's: the 30 stepped, and the
        //  tick that writes Bo's.
        showResult(made, { player: ada, outcome: RepOutcome.Miss });
        made.step(30);
        showResult(made, { player: bo, outcome: RepOutcome.Miss });
        //  A miss's second.
        const beatTicks = 60;
        const limit = beatTicks + 120;
        const adaLeft = countResultTicks(made, ada, limit);
        const boLeft = countResultTicks(made, bo, limit);
        //  Each result shows for its whole beat from its own tick, so Bo's
        //  moves on the 31 ticks after Ada's that it began after.
        expect(31 + adaLeft).toBeGreaterThanOrEqual(beatTicks);
        expect(boLeft).toBe(31);
        expect(readCourtLesson(made.world, ada)).toMatchObject({
            lessonId: LessonId.Drive,
            phase: PracticePhase.Running,
            attempt: 2,
        });
        expect(readCourtLesson(made.world, bo)).toMatchObject({
            lessonId: LessonId.Drive,
            phase: PracticePhase.Running,
            attempt: 2,
        });
    },
);

it(
    "judges each player's private lesson on its own court",
    {
        timeout: 20_000,
    },
    ({ createTestWorld }) => {
        const { made, ada, bo } = openLessonCourts(createTestWorld, {
            isRallyOn: false,
        });
        startLesson(made, { player: ada, lessonId: LessonId.Drive });
        startLesson(made, { player: bo, lessonId: LessonId.Boost });
        expect(readEntityCourt(ada)).not.toBe(readEntityCourt(bo));
        const [car] = readControlled(made.world, ada, CarTrait);
        if (!car) throw new Error("Ada has no car.");
        const [ring] = driveRings;
        placeMoving(made, car, {
            at: new Vector3(ring.x, 0.6, ring.z),
            velocity: new Vector3(8, 0, 0),
        });
        made.step(2);
        //  Bo's lesson began after Ada's, and Ada's ring still counts.
        expect(readCourtLesson(made.world, ada)).toMatchObject({
            lessonId: LessonId.Drive,
            beat: 1,
        });
    },
);

it(
    "clears the set as it goes up where the bots' switch keeps Kai off, and places the smash once the ball is down",
    { timeout: 20_000 },
    ({ createTestWorld }) => {
        const { made, ada } = openLessonCourts(createTestWorld, {
            isRallyOn: false,
        });
        startLesson(made, { player: ada, lessonId: LessonId.Set });
        const court = readEntityCourt(ada);
        expect(court).not.toBe(sharedCourt);
        made.step(30);
        const read = <Value>(fn: () => Value) =>
            runInCourt(made.world, readEntityCourt(ada), fn);
        expect(read(() => readBots(made.world))).toEqual([]);
        const [car] = readControlled(made.world, ada, CarTrait);
        if (!car) throw new Error("Ada has no car.");
        const { position } = read(() => readBallAt(made.world));
        runAuthoritativeSystemForTest(made, (step) =>
            runInCourt(step.world, court, () =>
                placeCar(car, new Vector3(position.x, 0.2, position.z))(step),
            ),
        );
        made.step(4);
        runAuthoritativeSystemForTest(made, (step) => {
            const ball = findCourtBall(step.world, court);
            if (!ball) throw new Error("No ball.");
            writeCommand(step, ada, {
                command: balls.commands.set,
                payload: { ball },
                entity: car,
            });
        });
        made.step(3);
        expect(readCourtLesson(made.world, ada)).toMatchObject({
            lessonId: LessonId.Set,
            outcome: RepOutcome.Clear,
            reason: RepReason.Set,
        });
        let lastHeight = Infinity;
        for (
            let tick = 0;
            tick < 1200 &&
            readCourtLesson(made.world, ada)?.lessonId === LessonId.Set;
            tick++
        ) {
            lastHeight = read(() => readBallAt(made.world)).position.y;
            made.step(1);
        }
        expect(readCourtLesson(made.world, ada)).toMatchObject({
            lessonId: LessonId.Smash,
            phase: PracticePhase.Running,
        });
        expect(lastHeight).toBeLessThan(3);
    },
);

it("gives each player their own Kai when both pick Set from Home", ({
    createTestWorld,
}) => {
    const made = createTestWorld({
        plugins: [...game.plugins],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    const bo = addPlayer(made.world, { name: "Bo" });
    made.step(3);
    startLesson(made, { player: ada, lessonId: LessonId.Set });
    startLesson(made, { player: bo, lessonId: LessonId.Set });
    made.step(30);
    for (const player of [ada, bo]) {
        const court = readEntityCourt(player);
        expect(court).not.toBe(sharedCourt);
        const partners = runInCourt(made.world, court, () =>
            readBots(made.world),
        );
        expect(partners).toHaveLength(1);
        const [kai] = partners;
        if (!kai) throw new Error("No partner.");
        const cars = readControlled(made.world, kai.bot, CarTrait);
        expect(cars.map(readEntityCourt)).toEqual([court]);
    }
    expect(
        runInCourt(made.world, sharedCourt, () => readBots(made.world)),
    ).toHaveLength(0);
});

/** A lobby where Ada alone picks Set from Home, which opens her own
 *  court with Kai on it. Answers the court and its reader. */
function startSetFromHome(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        plugins: [...game.plugins],
        room,
        kind: "lobby",
    });
    const ada = addPlayer(made.world, { name: "Ada" });
    made.step(3);
    startLesson(made, { player: ada, lessonId: LessonId.Set });
    const court = readEntityCourt(ada);
    made.step(30);
    const read = <Value>(fn: () => Value) => runInCourt(made.world, court, fn);
    return { made, ada, court, read };
}

it("keeps a player's own court and lesson when its bot leaves", ({
    createTestWorld,
}) => {
    const { made, ada, court, read } = startSetFromHome(createTestWorld);
    expect(court).not.toBe(sharedCourt);
    const [kai] = read(() => readBots(made.world));
    if (!kai) throw new Error("No partner.");
    runAuthoritativeSystemForTest(made, (step) =>
        runInCourt(step.world, court, () => removeBot(step, kai.bot)),
    );
    made.step(3);
    expect(readEntityCourt(ada)).toBe(court);
    expect(readCourtLesson(made.world, ada)).toMatchObject({
        lessonId: LessonId.Set,
        phase: PracticePhase.Running,
    });
});

it(
    "moves on from Kai's smash to the smash step on the player's own court",
    { timeout: 30_000 },
    ({ createTestWorld }) => {
        const { made, ada, court, read } = startSetFromHome(createTestWorld);
        expect(court).not.toBe(sharedCourt);
        expect(read(() => readBots(made.world))).toHaveLength(1);
        const [car] = readControlled(made.world, ada, CarTrait);
        if (!car) throw new Error("Ada has no car.");
        const { position } = read(() => readBallAt(made.world));
        runAuthoritativeSystemForTest(made, (step) =>
            runInCourt(step.world, court, () =>
                placeCar(car, new Vector3(position.x, 0.2, position.z))(step),
            ),
        );
        made.step(4);
        runAuthoritativeSystemForTest(made, (step) => {
            const ball = findCourtBall(step.world, court);
            if (!ball) throw new Error("No ball.");
            writeCommand(step, ada, {
                command: balls.commands.set,
                payload: { ball },
                entity: car,
            });
        });
        made.step(3);
        //  The set went up to Kai, whose part comes next.
        expect(readCourtLesson(made.world, ada)).toMatchObject({
            lessonId: LessonId.Set,
            phase: PracticePhase.Running,
            beat: 1,
        });
        for (
            let tick = 0;
            tick < 1800 &&
            readCourtLesson(made.world, ada)?.lessonId === LessonId.Set;
            tick++
        )
            made.step(1);
        //  Kai has gone home by now, which must not close Ada's court.
        made.step(10);
        expect(readCourtLesson(made.world, ada)).toMatchObject({
            lessonId: LessonId.Smash,
            phase: PracticePhase.Running,
        });
        expect(readEntityCourt(ada)).toBe(court);
        expect(read(() => readBots(made.world))).toEqual([]);
    },
);
