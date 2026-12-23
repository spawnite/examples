// @vitest-environment node
import {
    CommandStatus,
    isRoomMovable,
    requirePlayerId,
    requireRoomId,
    sendCommand,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test plays its room
import {
    createTestQueue,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import { findLobby, lobbies } from "../../src/lobby/lobby";
import {
    findMatchRoom,
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import { MatchPhase, readMatch } from "../../src/rules/match";
import { advancePhase, playShortMatchPoint } from "./matchPoint";

//  A private match plays in the party's own lobby, whose room a platform
//  move could take at any time. The game holds the room while the match
//  counts down or plays, and lets it go however the match ends. Each
//  heartbeat of the room reports what `isRoomMovable` reads.

vi.setConfig({ testTimeout: 120_000 });

const { commands } = lobbies;
const rooms: TestRoom[] = [];
afterEach(async () => {
    for (const room of rooms.splice(0)) await room.close();
});

async function accept(room: TestRoom, sent: ReturnType<typeof sendCommand>) {
    expect((await room.playUntil(sent)).status).toBe(CommandStatus.Accepted);
}

const readEpoch = (room: TestRoom) =>
    findLobby(room.world)?.get(PrivateMatchTrait)?.contestEpoch ?? -1;

const start = (room: TestRoom, leader: TestPage) =>
    accept(
        room,
        sendCommand(leader.world, commands.startPrivateMatch, {
            botSkill: PrivateBotSkill.Rookie,
            expectedEpoch: readEpoch(room),
        }),
    );

/** Ada's lobby with Bo, in the private match Ada started, counting down. */
async function openPrivateMatch() {
    const room = await startTestRoom({
        game,
        scene: () => null,
        queue: createTestQueue(),
        kind: "lobby",
        roomId: requireRoomId("private-hold"),
        privateRoom: { leaderPlayerId: requirePlayerId("Ada") },
    });
    rooms.push(room);
    const ada = await room.joinPage({ name: "Ada" });
    const bo = await room.joinPage({ name: "Bo" });
    await room.play(0.5);
    await accept(
        room,
        sendCommand(ada.world, commands.openPrivateMatchSetup, {}),
    );
    await room.play(0.1);
    expect(isRoomMovable(room.world)).toBe(true);
    await start(room, ada);
    await untilHeld(room);
    return { room, ada, bo };
}

/** The room is held from the match's first countdown. */
async function untilHeld(room: TestRoom) {
    await room.playUntil(
        () => readMatch(room.world)?.phase === MatchPhase.Countdown,
    );
    await room.play(0.1);
    expect(isRoomMovable(room.world)).toBe(false);
}

it("holds the room through each phase of a private match, to its win, and through the rematch", async () => {
    const { room, ada } = await openPrivateMatch();
    const held = new Set<string>();
    const freed = new Set<string>();
    const stop = ada.onStep(() => {
        const phase = readMatch(room.world)?.phase;
        if (phase) (isRoomMovable(room.world) ? freed : held).add(phase);
    });
    await playShortMatchPoint(room);
    await room.playUntil(
        () => readMatch(room.world)?.phase === MatchPhase.Over,
        { maxSeconds: 30 },
    );
    await room.play(0.1);
    stop();
    expect([...held]).toEqual(
        expect.arrayContaining([
            MatchPhase.Countdown,
            MatchPhase.Playing,
            MatchPhase.Point,
        ]),
    );
    expect([...freed]).toEqual([MatchPhase.Over]);
    expect(isRoomMovable(room.world)).toBe(true);
    //  The results stand on the court, and a rematch holds the room again.
    expect(findMatchRoom(room.world)).toBeDefined();
    await start(room, ada);
    await untilHeld(room);
});

it.each([
    {
        ending: "the leader ends it into the setup",
        end: (room: TestRoom, { ada }: Record<"ada" | "bo", TestPage>) =>
            accept(
                room,
                sendCommand(ada.world, commands.endPrivateMatch, {
                    expectedEpoch: readEpoch(room),
                }),
            ),
    },
    {
        ending: "every player leaves the match",
        end: async (
            room: TestRoom,
            { ada, bo }: Record<"ada" | "bo", TestPage>,
        ) => {
            await accept(room, sendCommand(ada.world, commands.leaveMatch, {}));
            await room.play(0.2);
            expect(isRoomMovable(room.world)).toBe(false);
            await accept(room, sendCommand(bo.world, commands.leaveMatch, {}));
        },
    },
    {
        ending: "every player leaves the room",
        end: async (
            room: TestRoom,
            { ada, bo }: Record<"ada" | "bo", TestPage>,
        ) => {
            await ada.leave();
            await bo.leave();
        },
    },
])("lets the room go mid-rally where $ending", async ({ end }) => {
    const { room, ada, bo } = await openPrivateMatch();
    await room.playUntil(
        () => readMatch(room.world)?.isWaitingForPages === false,
    );
    await advancePhase(room, MatchPhase.Countdown);
    await room.play(0.1);
    expect(isRoomMovable(room.world)).toBe(false);
    await end(room, { ada, bo });
    await room.play(0.2);
    expect(findMatchRoom(room.world)).toBeUndefined();
    expect(isRoomMovable(room.world)).toBe(true);
});
