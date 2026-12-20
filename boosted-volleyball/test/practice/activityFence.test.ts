// @vitest-environment node
import { CommandStatus, sendCommand, setTrait } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setCreatorClaim,
    type CreateTestWorld,
    type CreateTestWorldResult,
} from "@spawnite/engine/testing";
import { afterEach, describe, expect, vi } from "vitest";
import { game } from "../../src/game";
import {
    LessonAction,
    LessonId,
    findPracticeActivity,
    PracticeActivity,
    PracticeActivityTrait,
    readActivityStamp,
    readPracticeActivity,
} from "../../src/practice/activity";
import {
    DrillKind,
    DrillRefusal,
    drills,
    readCourtRefusal,
} from "../../src/practice/drills";
import { advanceRepEpoch, judgeAttempt } from "../../src/practice/activityRoom";
import { rallies } from "../../src/rules/rallies";
import { room } from "../../src/room";
import { startPracticeRoom } from "./practiceRoom";

//  The stale-command fence: the practice activity's identity rises when
//  its kind changes, and a command stamped with an earlier one is refused.

vi.setConfig({ testTimeout: 30_000 });

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
    await close?.();
    close = undefined;
});

/** The game's world with one player, stepped until the car stands. */
function openPractice(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins, room });
    addPlayer(made.world, { name: "Ada" });
    made.step(3);
    return made;
}

/** Starts the serve lesson and steps until it settles. */
async function startDriveLesson(made: CreateTestWorldResult) {
    const sent = sendCommand(made.world, drills.commands.startLesson, {
        ...readActivityStamp(made.world),
        lessonId: LessonId.Drive,
    });
    made.step(2);
    expect((await sent).status).toBe(CommandStatus.Accepted);
}

describe("the activity's identity", () => {
    it("rises when a lesson starts and when it ends, and refuses a command stamped before either", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const before = readActivityStamp(made.world);
        await startDriveLesson(made);
        const lesson = readPracticeActivity(made.world);
        expect(lesson.activity).toBe(PracticeActivity.Lesson);
        expect(lesson.activityId).toBeGreaterThan(before.expectedActivityId);
        const stale = sendCommand(
            made.world,
            drills.commands.resetDrill,
            before,
        );
        made.step(2);
        expect(await stale).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
        const exit = sendCommand(made.world, drills.commands.lessonAction, {
            ...readActivityStamp(made.world),
            action: LessonAction.Exit,
            expectedEpoch: lesson.repEpoch,
        });
        made.step(2);
        expect((await exit).status).toBe(CommandStatus.Accepted);
        const open = readPracticeActivity(made.world);
        expect(open.activity).toBe(PracticeActivity.Open);
        expect(open.activityId).toBeGreaterThan(lesson.activityId);
        const late = sendCommand(made.world, drills.commands.freePlay, {
            expectedActivityId: lesson.activityId,
        });
        made.step(2);
        expect(await late).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
    });

    it("keeps its value across picker steps, so presses sent before one step all land", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const stamp = readActivityStamp(made.world);
        const sent = Array.from({ length: 3 }, () =>
            sendCommand(made.world, drills.commands.nextDrill, stamp),
        );
        sent.push(sendCommand(made.world, drills.commands.resetDrill, stamp));
        made.step(2);
        for (const result of await Promise.all(sent))
            expect(result.status).toBe(CommandStatus.Accepted);
        expect(readActivityStamp(made.world)).toEqual(stamp);
    });

    it("applies a reset sent before a lesson's start and refuses one sent after it, in one step", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const stamp = readActivityStamp(made.world);
        const first = sendCommand(
            made.world,
            drills.commands.resetDrill,
            stamp,
        );
        const start = sendCommand(made.world, drills.commands.startLesson, {
            ...readActivityStamp(made.world),
            lessonId: LessonId.Drive,
        });
        const second = sendCommand(
            made.world,
            drills.commands.resetDrill,
            stamp,
        );
        made.step(2);
        expect((await first).status).toBe(CommandStatus.Accepted);
        expect((await start).status).toBe(CommandStatus.Accepted);
        expect(await second).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
    });

    it("refuses a leave from a player with no private court", async ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        const sent = sendCommand(
            made.world,
            drills.commands.leavePrivateCourt,
            readActivityStamp(made.world),
        );
        made.step(2);
        expect(await sent).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.NoPrivateCourt,
        });
    });

    it("rises when a friend's arrival ends a solo drill, so a reset sent for the drill is refused", async () => {
        const lobby = await startPracticeRoom({
            game,
            scene: () => null,
            seed: 1,
        });
        close = () => lobby.close();
        const join = (name: string, seed: number) =>
            lobby.joinPage({
                name,
                seed,
                link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
            });
        const ada = await join("Ada", 1);
        await lobby.play(1);
        const start = sendCommand(ada.world, drills.commands.startDrill, {
            ...readActivityStamp(ada.world),
            drill: DrillKind.Serve,
        });
        await lobby.play(0.3);
        expect((await start).status).toBe(CommandStatus.Accepted);
        const drill = readActivityStamp(ada.world);
        await join("Bo", 2);
        await lobby.play(0.5);
        expect(readPracticeActivity(lobby.world).endReason).toBe(
            "party-changed",
        );
        const stale = sendCommand(ada.world, drills.commands.resetDrill, drill);
        await lobby.play(0.3);
        expect(await stale).toMatchObject({
            status: CommandStatus.Refused,
            reason: DrillRefusal.StaleActivity,
        });
        const fresh = sendCommand(
            ada.world,
            drills.commands.freePlay,
            readActivityStamp(ada.world),
        );
        await lobby.play(0.3);
        expect((await fresh).status).toBe(CommandStatus.Accepted);
    }, 60_000);

    it("refuses a stale press stale while a match owns the court, the rep epoch first, and a current one in-match", async ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins: game.plugins, room });
        const ada = addPlayer(made.world, { name: "Ada" });
        setCreatorClaim(made.world, ada, true);
        made.step(3);
        const { activityId, repEpoch } = readPracticeActivity(made.world);
        const started = sendCommand(
            made.world,
            rallies.commands.startMatch,
            {},
        );
        made.step(2);
        expect((await started).status).toBe(CommandStatus.Accepted);
        const current = readActivityStamp(made.world);
        const sent = [
            sendCommand(made.world, drills.commands.resetDrill, {
                expectedActivityId: activityId + 1,
            }),
            sendCommand(made.world, drills.commands.resetOwnCar, {
                expectedActivityId: activityId + 1,
                expectedEpoch: repEpoch + 99,
            }),
            sendCommand(made.world, drills.commands.resetDrill, current),
            sendCommand(made.world, drills.commands.leavePrivateCourt, current),
        ];
        made.step(2);
        expect(await Promise.all(sent)).toMatchObject([
            { reason: DrillRefusal.StaleActivity },
            { reason: DrillRefusal.StaleEpoch },
            { reason: DrillRefusal.InMatch },
            { reason: DrillRefusal.NoPrivateCourt },
        ]);
    });

    //  One decision for every path that answers a court command: the
    //  court's own checks, a match owning the court, and no record yet.
    const stamps = { activityId: 4, repEpoch: 9 };
    it.each([
        [
            "a current reset",
            "resetDrill",
            { expectedActivityId: 4 },
            stamps,
            null,
        ],
        [
            "a reset for an earlier activity",
            "resetDrill",
            { expectedActivityId: 3 },
            stamps,
            DrillRefusal.StaleActivity,
        ],
        [
            "a reset for an earlier rep and activity",
            "resetOwnCar",
            { expectedActivityId: 3, expectedEpoch: 8 },
            stamps,
            DrillRefusal.StaleEpoch,
        ],
        [
            "a current leave",
            "leavePrivateCourt",
            { expectedActivityId: 4 },
            stamps,
            DrillRefusal.NoPrivateCourt,
        ],
        [
            "a leave for an earlier activity",
            "leavePrivateCourt",
            { expectedActivityId: 3 },
            stamps,
            DrillRefusal.StaleActivity,
        ],
        [
            "a leave with no record to read",
            "leavePrivateCourt",
            { expectedActivityId: 3 },
            null,
            DrillRefusal.NoPrivateCourt,
        ],
        [
            "a reset with no record to read",
            "resetDrill",
            { expectedActivityId: 3 },
            null,
            null,
        ],
    ] as const)("answers %s", (_name, key, payload, given, refusal) => {
        expect(
            readCourtRefusal({ key, payload }, { stamps: given, court: 0 }),
        ).toBe(refusal);
    });

    it("lets a current leave from a private court through, and refuses a stale one", () => {
        const leave = { key: "leavePrivateCourt", payload: {} } as const;
        expect(
            readCourtRefusal(
                { ...leave, payload: { expectedActivityId: 4 } },
                { stamps, court: 2 },
            ),
        ).toBeNull();
        expect(
            readCourtRefusal(
                { ...leave, payload: { expectedActivityId: 3 } },
                { stamps, court: 2 },
            ),
        ).toBe(DrillRefusal.StaleActivity);
    });
});

describe("the attempt's one end", () => {
    //  Each way to raise the epoch past `advanceRepEpoch`, with the
    //  activity's identity kept or changed beside it.
    it.for([
        ["the epoch alone", 0, false],
        ["the epoch and the activity's identity together", 1, false],
        ["the next epoch written just after an advance", 0, true],
    ] as const)(
        "refuses %s raised past advanceRepEpoch in a development world",
        ([, identityRise, isAfterAdvance], { createTestWorld }) => {
            const made = openPractice(createTestWorld);
            expect(() =>
                runAuthoritativeSystemForTest(made, (step) => {
                    const record = findPracticeActivity(step.world);
                    if (!record) throw new Error("No practice.");
                    //  An owned advance installs the epoch the next write
                    //  must not pass, before the new attempt's first judge.
                    if (isAfterAdvance) advanceRepEpoch(step, record);
                    else judgeAttempt(step, record);
                    const activity = record.get(PracticeActivityTrait);
                    if (!activity) throw new Error("No practice.");
                    setTrait(step, record, PracticeActivityTrait, {
                        activityId: activity.activityId + identityRise,
                        repEpoch: activity.repEpoch + 1,
                    });
                    judgeAttempt(step, record);
                }),
            ).toThrow(/without advanceRepEpoch/);
        },
    );

    it("lets advanceRepEpoch end an attempt and judge the next from its own tick on", ({
        createTestWorld,
    }) => {
        const made = openPractice(createTestWorld);
        runAuthoritativeSystemForTest(made, (step) => {
            const record = findPracticeActivity(step.world);
            if (!record) throw new Error("No practice.");
            judgeAttempt(step, record);
            advanceRepEpoch(step, record);
            judgeAttempt(step, record);
        });
        made.step(1);
    });
});
