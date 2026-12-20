// @vitest-environment node
import {
    PrivateRoomInvitePermission,
    PrivateRoomJoinability,
    requirePlayerId,
} from "@spawnite/engine";
import { CommandStatus } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { game } from "../../src/game";
import type { HomeFacts } from "../../src/lobby/homeModes";
import {
    isInviteOffered,
    mayInviteFromHome,
    startFirstLesson,
} from "../../src/lobby/useHome";
import { Onboarding } from "../../src/practice/progress";
import {
    LessonId,
    LessonTrait,
    PracticePhase,
} from "../../src/practice/activity";

//  Learn to play from the home, before Practice is open: the mode's button
//  and the first-run prompt's Start both send the lesson's first step.

let room: TestRoom | undefined;

afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("starts Learn to play at Drive from the home", async () => {
    room = await startTestRoom({ game, scene: () => null, seed: 1 });
    const started = room;
    const ada = await started.joinPage({
        name: "Ada",
        seed: 1,
        link: { latencyMilliseconds: 0, jitterMilliseconds: 0 },
    });
    await started.play(1);
    const answer = await started.playUntil(startFirstLesson(ada.world));
    expect(answer.status).toBe(CommandStatus.Accepted);
    expect(
        started.world.queryFirst(LessonTrait)?.get(LessonTrait),
    ).toMatchObject({
        lessonId: LessonId.Drive,
        phase: PracticePhase.Running,
    });
}, 60_000);

it("offers Invite in a public room, to a private lobby's leader, and to everyone inside only under Members", () => {
    const ada = requirePlayerId("Ada");
    const bo = requirePlayerId("Bo");
    const lobby = (
        invitePermission: PrivateRoomInvitePermission,
        leaderPlayerId = ada,
    ) => ({
        leaderPlayerId,
        members: null,
        joinability: PrivateRoomJoinability.Friends,
        invitePermission,
    });

    expect(mayInviteFromHome(null, bo)).toBe(true);
    expect(
        mayInviteFromHome(lobby(PrivateRoomInvitePermission.Members), bo),
    ).toBe(true);
    expect(
        mayInviteFromHome(lobby(PrivateRoomInvitePermission.Leader), ada),
    ).toBe(true);
    expect(
        mayInviteFromHome(lobby(PrivateRoomInvitePermission.Leader), bo),
    ).toBe(false);
    //  The platform vouches for Bo, who leads while Ada is inside.
    expect(
        mayInviteFromHome(lobby(PrivateRoomInvitePermission.Leader, bo), bo),
    ).toBe(true);
    expect(
        mayInviteFromHome(lobby(PrivateRoomInvitePermission.Leader, bo), ada),
    ).toBe(false);
});

it("offers the Invite plate only to a player who may invite, with a place free and no search under way", () => {
    const ada = requirePlayerId("Ada");
    const bo = requirePlayerId("Bo");
    const leaderOnly = {
        leaderPlayerId: ada,
        members: null,
        joinability: PrivateRoomJoinability.Friends,
        invitePermission: PrivateRoomInvitePermission.Leader,
    };
    const facts = (change: Partial<HomeFacts> = {}): HomeFacts => ({
        partySize: 2,
        isLeader: false,
        leaderName: "Ada",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "new" },
        onboarding: Onboarding.Done,
        ...change,
    });

    //  Bo under Leader, during a search: both conditions close it.
    expect(
        isInviteOffered(
            facts({ isSearching: true }),
            mayInviteFromHome(leaderOnly, bo),
        ),
    ).toBe(false);
    //  Each alone closes it too.
    expect(isInviteOffered(facts(), mayInviteFromHome(leaderOnly, bo))).toBe(
        false,
    );
    expect(
        isInviteOffered(
            facts({ isSearching: true }),
            mayInviteFromHome(leaderOnly, ada),
        ),
    ).toBe(false);
    //  Neither: the opener idle in a lobby with a place free.
    expect(isInviteOffered(facts(), mayInviteFromHome(leaderOnly, ada))).toBe(
        true,
    );
    //  A full lobby offers none.
    expect(isInviteOffered(facts({ partySize: 4 }), true)).toBe(false);
});
