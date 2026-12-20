// @vitest-environment node
import {
    findCommandResult,
    isTicketMatchFound,
    readControlled,
    readTickIndex,
    readTickets,
    setTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { it, runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import {
    readEntityCourt,
    runInCourt,
    sharedCourt,
} from "../../src/arena/courts";
import { BallTrait, findBall } from "../../src/ball/ball";
import { readTuning, tuning } from "../../src/tuning/tuning";
import { CarTrait, resetCar } from "../../src/car/car";
import {
    ActivityEndReason,
    CourseAction,
    CourseId,
    FlightCourseTrait,
    PracticePhase,
    findPracticeActivity,
} from "../../src/practice/activity";
import { leaveActivity } from "../../src/practice/activityRoom";
import { DrillRefusal, drills } from "../../src/practice/drills";
import { afterEach, expect, vi } from "vitest";
import {
    Court,
    Outcome,
    Transition,
    apart,
    arrange,
    arrangeFinish,
    fixtures,
    isServing,
    primeScene,
    readApart,
    readHandles,
    readKeptProgress,
    readRun,
    readStamps,
    runCase,
    scenes,
    sendAsLocal,
} from "./sameTickScenes";

//  The generated same-tick matrix: every command the game registers, and
//  the room's own transitions, each landing on the tick a referee records
//  an outcome on a court. Each command has a fixture that sends it, or a
//  reason it has none, so a new command fails here until it has one. The
//  hand table in sameTick.test.ts names each pair's outcome and reads it
//  on the pages too; this file proves the invariants hold for every
//  command, on the room:
//  - a course finish arranged on a tick is saved, whatever else lands;
//  - a rep whose ball lands on a tick resolves once;
//  - a fresh launch holds no hit of an older launch in the bots' tally;
//  - the other court is untouched by a command sent from this one.
//  A generation that ends unjudged throws in the development world the
//  test steps, so every case proves that too.
//  The command sweep across every scene runs in
//  sameTickMatrix.extended.test.ts; this file keeps the inventory, the
//  transitions and the rows a referee's order rests on.

// The lobby reads the hosted queue's tickets; a found match's case
// publishes one through the same reads the lobby makes.
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        isTicketMatchFound: vi.fn(core.isTicketMatchFound),
        readTickets: vi.fn(core.readTickets),
        //  A world with no room driver answers no queue: a search's case
        //  takes the request as sent.
        joinQueue: vi.fn(() => 1),
        leaveQueue: vi.fn(() => 1),
    };
});

//  A sweep makes a world for each of its cases, about a fifth of a second
//  each.
vi.setConfig({ testTimeout: 120_000 });

afterEach(() => {
    vi.mocked(isTicketMatchFound).mockRestore();
    vi.mocked(readTickets).mockRestore();
});

it("gives every command the game registers a fixture or a reason", () => {
    expect([...readHandles().keys()].sort()).toEqual(
        Object.keys(fixtures).sort(),
    );
});

it("names every outcome and transition no case runs, with why", () => {
    for (const key of Object.keys(apart)) {
        const [scene, transition] = key.split(" x ");
        const [outcome, court] = scene.split(" on the ");
        expect(Object.values(Outcome)).toContain(outcome);
        if (court)
            expect(Object.values(Court)).toContain(
                court.replace(/ court$/, ""),
            );
        expect(Object.values(Transition)).toContain(transition);
    }
});

it.for(
    scenes.flatMap((kind) =>
        Object.values(Transition)
            .filter((transition) => !readApart(kind, transition))
            .map(
                (transition) =>
                    [
                        `${kind.outcome} on the ${kind.court} court`,
                        transition,
                        kind,
                    ] as const,
            ),
    ),
)(
    "holds every invariant on the tick of a %s when a %s lands on it",
    async ([, transition, kind], { createTestWorld }) => {
        const controlScene = await primeScene(createTestWorld, kind);
        const control = await runCase(controlScene, { name: "nothing" });
        controlScene.made.world.destroy();
        const scene = await primeScene(createTestWorld, kind);
        const result = await runCase(scene, { name: transition, transition });
        expect(result.failures).toEqual([]);
        //  A transition of the owner's leaves the other court alone, but a
        //  match played in place, which takes the whole party.
        if (transition !== Transition.PlayInPlace)
            expect(result.other).toBe(control.other);
    },
);

it.for(
    scenes.filter(
        ({ outcome }) => outcome === Outcome.Serve || outcome === Outcome.Hit,
    ),
)(
    "keeps a $outcome struck on a drag change's tick, and builds the new drag on the next tick",
    async (kind, { createTestWorld }) => {
        const scene = await primeScene(createTestWorld, kind);
        const { made } = scene;
        const drag = readTuning(made.world).ballDrag;
        const changed = drag + 0.001;
        const readBuiltDrag = () =>
            runInCourt(
                made.world,
                sharedCourt,
                () => findBall(made.world)?.get(BallTrait)?.drag,
            );
        scene.hits.length = 0;
        runAuthoritativeSystemForTest(made, (step) => arrange(step, scene));
        const sent = sendAsLocal(scene, tuning.commands.setTuning, {
            key: "ballDrag",
            value: changed,
        });
        //  The hit's tick: the change is written, and the ball keeps the
        //  flight the hit named.
        made.step(1);
        expect(scene.hits.length).toBeGreaterThan(0);
        expect(readTuning(made.world).ballDrag).toBe(changed);
        expect(readBuiltDrag()).toBe(drag);
        expect(await sent).toMatchObject({ status: "accepted" });
        //  The next tick, with no hit, builds the new drag.
        const hits = scene.hits.length;
        made.step(1);
        expect(scene.hits.length).toBe(hits);
        expect(readBuiltDrag()).toBe(changed);
        if (kind.outcome === Outcome.Serve)
            expect(isServing(made.world)).toBe(false);
    },
);

it("saves a finish and starts the circuit again for a start of the same circuit on the finish's tick", async ({
    createTestWorld,
}) => {
    const scene = await primeScene(createTestWorld, scenes[0]);
    const { made, owner } = scene;
    const id = runAuthoritativeSystemForTest(made, (step) => {
        arrangeFinish(step, scene);
        return writeCommand(step, owner, {
            command: drills.commands.startFlightCourse,
            payload: {
                courseId: CourseId.BayFirstFlight,
                expectedActivityId: readStamps(made.world, owner)
                    .expectedActivityId,
            },
        });
    });
    made.step(1);
    expect(findCommandResult(made.world, owner, id)?.status).toBe("accepted");
    expect(readKeptProgress(owner)?.isCourseCleared).toBe(true);
    //  The circuit starts again at once, its clock waiting for input.
    expect(readRun(scene)).toMatchObject({
        phase: PracticePhase.Running,
        gateIndex: 0,
        startTick: null,
    });
});

it("refuses a Retry stamped before a sand restart on the same tick, and counts one retry", async ({
    createTestWorld,
}) => {
    const scene = await primeScene(createTestWorld, scenes[0]);
    const { made, owner } = scene;
    const id = runAuthoritativeSystemForTest(made, (step) =>
        runInCourt(step.world, readEntityCourt(owner), () => {
            const record = findPracticeActivity(step.world);
            if (!record?.has(FlightCourseTrait))
                throw new Error("No course runs.");
            setTrait(step, record, FlightCourseTrait, {
                phase: PracticePhase.Running,
                startTick: readTickIndex(step.tick) - 60,
                gateIndex: 0,
            });
            //  Down on the sand between the pads.
            const [car] = readControlled(step.world, owner, CarTrait);
            if (!car) throw new Error("The owner drives no car.");
            resetCar(step, car, { x: 12, z: 6, yaw: 0 });
            return writeCommand(step, owner, {
                command: drills.commands.courseAction,
                payload: {
                    action: CourseAction.Retry,
                    ...readStamps(step.world, owner),
                },
            });
        }),
    );
    made.step(1);
    expect(findCommandResult(made.world, owner, id)).toMatchObject({
        status: "refused",
        reason: DrillRefusal.StaleEpoch,
    });
    expect(readRun(scene)?.retries).toBe(1);
});

it("judges a run a Retry begins from the next tick, so a close on the Retry's own tick saves nothing for it", async ({
    createTestWorld,
}) => {
    const scene = await primeScene(createTestWorld, scenes[0]);
    const { made, owner } = scene;
    const id = runAuthoritativeSystemForTest(made, (step) =>
        writeCommand(step, owner, {
            command: drills.commands.courseAction,
            payload: {
                action: CourseAction.Retry,
                ...readStamps(step.world, owner),
            },
        }),
    );
    //  After the Retry on its tick, the new run looks finished and closes.
    runAuthoritativeSystemForTest(made, (step) => {
        expect(findCommandResult(step.world, owner, id)?.status).toBe(
            "accepted",
        );
        arrangeFinish(step, scene);
        runInCourt(step.world, readEntityCourt(owner), () => {
            const record = findPracticeActivity(step.world);
            if (!record) throw new Error("No course runs.");
            leaveActivity(step, { record, reason: ActivityEndReason.Exit });
        });
    });
    made.step(1);
    expect(readKeptProgress(owner)?.isCourseCleared ?? false).toBe(false);
});

it("saves a finish and starts the run again for a Retry on the finish's tick", async ({
    createTestWorld,
}) => {
    const scene = await primeScene(createTestWorld, scenes[0]);
    const { made, owner } = scene;
    const id = runAuthoritativeSystemForTest(made, (step) => {
        arrangeFinish(step, scene);
        return writeCommand(step, owner, {
            command: drills.commands.courseAction,
            payload: {
                action: CourseAction.Retry,
                ...readStamps(step.world, owner),
            },
        });
    });
    made.step(1);
    //  The referee judged the run before the Retry replaced it.
    expect(findCommandResult(made.world, owner, id)?.status).toBe("accepted");
    expect(readKeptProgress(owner)?.isCourseCleared).toBe(true);
    expect(readRun(scene)).toMatchObject({
        phase: PracticePhase.Running,
        gateIndex: 0,
        retries: 1,
    });
});
