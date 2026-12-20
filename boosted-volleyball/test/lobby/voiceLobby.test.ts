// @vitest-environment node
import {
    CommandStatus,
    PlayerTrait,
    readGameSeconds,
    readTrait,
    readVoiceRoutes,
    requirePlayerId,
    requireRoomId,
    sendCommand,
    setTrait,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test plays its room
import {
    createTestQueue,
    startTestRoom,
    type TestRoom,
    type TestPage,
} from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { readEntityCourt, sharedCourt } from "../../src/arena/courts";
import { game } from "../../src/game";
import { findLobby, lobbies } from "../../src/lobby/lobby";
import {
    findMatchRoom,
    MatchRoomPhase,
    MatchRoomTrait,
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import { readActivityStamp } from "../../src/practice/activity";
import { DrillKind, drills } from "../../src/practice/drills";
import { findMatchEntity, MatchPhase, MatchTrait } from "../../src/rules/match";
import { Side } from "../../src/rules/sides";
import { room, voiceChat } from "../../src/room";

//  Who hears whom in the lobby room, from the routing the room runs: the
//  party on every screen and every practice court, and each side of the
//  lobby's own private contest alone, on every tick a match record stands.

const rooms: TestRoom[] = [];
afterEach(async () => {
    for (const each of rooms.splice(0).reverse()) await each.close();
});

const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };

/** Each route the voice chat opens, as "speaker>listener" by name. */
function readHeard(world: World): string[] {
    const name = (player: PlayerEntity) =>
        readTrait(player, PlayerTrait)?.name ?? "?";
    return readVoiceRoutes(world, voiceChat)
        .map(({ speaker, listener }) => `${name(speaker)}>${name(listener)}`)
        .sort();
}

/** Every route among `names`, both ways. */
function everyPair(names: readonly string[]): string[] {
    return names
        .flatMap((speaker) =>
            names
                .filter((listener) => listener !== speaker)
                .map((listener) => `${speaker}>${listener}`),
        )
        .sort();
}

it("holds the voice chat in the game's room", () => {
    expect(room.voice).toBeDefined();
    expect(room.voice).toBe(voiceChat);
});

it("keeps the party heard across the menu and each friend's own practice court", async () => {
    const lobby = await startTestRoom({
        game,
        scene: () => null,
        seed: 1,
        kind: "lobby",
    });
    rooms.push(lobby);
    const pages: TestPage[] = [];
    for (const [index, name] of ["Ada", "Bo", "Cy"].entries())
        pages.push(await lobby.joinPage({ name, seed: index + 1, link }));
    await lobby.play(1);
    const [, bo, cy] = pages;
    expect(readHeard(lobby.world)).toEqual(everyPair(["Ada", "Bo", "Cy"]));

    for (const page of [bo, cy])
        expect(
            (
                await lobby.playUntil(
                    sendCommand(page.world, drills.commands.startDrill, {
                        ...readActivityStamp(page.world),
                        drill:
                            page === bo ? DrillKind.FreePlay : DrillKind.Smash,
                    }),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
    await lobby.play(0.3);
    const courts = [bo, cy].map((page) => readEntityCourt(page.player));
    expect(courts).not.toContain(sharedCourt);
    expect(new Set(courts).size).toBe(2);
    expect(readHeard(lobby.world)).toEqual(everyPair(["Ada", "Bo", "Cy"]));
}, 120_000);

it("splits the lobby's private contest by side on every tick, through a leave and a rematch, and joins the party again at End", async () => {
    const lobby = await startTestRoom({
        game,
        scene: () => null,
        queue: createTestQueue(),
        kind: "lobby",
        seed: 1,
        roomId: requireRoomId("private-Ada"),
        privateRoom: { leaderPlayerId: requirePlayerId("Ada") },
    });
    rooms.push(lobby);
    const names = ["Ada", "Bo", "Cy", "Dee"] as const;
    const pages: TestPage[] = [];
    for (const [index, name] of names.slice(0, 3).entries()) {
        pages.push(await lobby.joinPage({ name, seed: index + 1, link }));
        await lobby.play(0.2);
    }
    const [ada] = pages;
    const chosen: Record<string, Side> = {
        Ada: Side.Blue,
        Bo: Side.Blue,
        Cy: Side.Orange,
        Dee: Side.Orange,
    };

    //  Once a match record stands, a route between the two chosen sides
    //  is a leak, whatever the seats say on that tick.
    const leaks: string[] = [];
    const watch = () => {
        if (!findMatchRoom(lobby.world)) return;
        for (const route of readHeard(lobby.world)) {
            const [speaker, listener] = route.split(">");
            if (chosen[speaker] !== chosen[listener]) leaks.push(route);
        }
    };
    const playWatching = (until: () => boolean) =>
        lobby.playUntil(() => {
            watch();
            return until();
        });
    const send = async <Answer>(sent: PromiseLike<Answer>) => {
        let isAnswered = false;
        sent.then(
            () => (isAnswered = true),
            () => (isAnswered = true),
        );
        await playWatching(() => isAnswered);
        return sent;
    };
    const epoch = () =>
        findLobby(lobby.world)?.get(PrivateMatchTrait)?.contestEpoch ?? -1;
    const phase = () =>
        findMatchRoom(lobby.world)?.get(MatchRoomTrait)?.phase ?? null;
    const start = async () => {
        expect(
            await send(
                sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                    botSkill: PrivateBotSkill.Standard,
                    expectedEpoch: epoch(),
                }),
            ),
        ).toMatchObject({ status: CommandStatus.Accepted });
        await playWatching(() => phase() === MatchRoomPhase.Playing);
        await playWatching(() => readHeard(lobby.world).length > 0);
    };
    const finish = async () => {
        await lobby.runAuthoritativeSystem((step) => {
            const match = findMatchEntity(step.world);
            if (!match) throw new Error("No match.");
            setTrait(step, match, MatchTrait, {
                phase: MatchPhase.Over,
                phaseAtSeconds: readGameSeconds(step),
                winner: Side.Blue,
                orange: 8,
                blue: 9,
            });
        });
        await playWatching(
            () =>
                findMatchRoom(lobby.world)?.get(MatchRoomTrait)?.hasResult ===
                true,
        );
    };

    //  The setup: the party picks sides and still hears itself whole.
    expect(
        (
            await lobby.playUntil(
                sendCommand(
                    ada.world,
                    lobbies.commands.openPrivateMatchSetup,
                    {},
                ),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    expect(
        await lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.choosePrivateSide, {
                side: Side.Blue,
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    pages.push(await lobby.joinPage({ name: "Dee", seed: 4, link }));
    await lobby.play(0.3);
    const bo = pages[1];
    for (const [index, page] of pages.entries())
        expect(
            (
                await lobby.playUntil(
                    sendCommand(
                        page.world,
                        lobbies.commands.choosePrivateSide,
                        {
                            side: chosen[names[index]],
                        },
                    ),
                )
            ).status,
        ).toBe(CommandStatus.Accepted);
    expect(readHeard(lobby.world)).toEqual(everyPair(names));

    await start();
    expect(readHeard(lobby.world)).toEqual(
        [...everyPair(["Ada", "Bo"]), ...everyPair(["Cy", "Dee"])].sort(),
    );
    await finish();
    expect(readHeard(lobby.world)).toEqual(
        [...everyPair(["Ada", "Bo"]), ...everyPair(["Cy", "Dee"])].sort(),
    );

    //  Bo leaves the contest at the board: Bo is back with the lobby, where
    //  nobody else is yet, and Ada's side is Ada alone.
    expect(
        await send(sendCommand(bo.world, lobbies.commands.leaveMatch, {})),
    ).toMatchObject({ status: CommandStatus.Accepted });
    await playWatching(() => readHeard(lobby.world).length === 2);
    expect(readHeard(lobby.world)).toEqual(everyPair(["Cy", "Dee"]));

    //  The rematch deals the seats again: no tick lets a side hear the other.
    await start();
    expect(readHeard(lobby.world)).toEqual(everyPair(["Cy", "Dee"]));
    await finish();

    //  End takes the party back to the setup, where everyone hears everyone.
    expect(
        await send(
            sendCommand(ada.world, lobbies.commands.endPrivateMatch, {
                expectedEpoch: epoch(),
            }),
        ),
    ).toMatchObject({ status: CommandStatus.Accepted });
    await lobby.play(0.3);
    expect(findMatchRoom(lobby.world)).toBeUndefined();
    expect(readHeard(lobby.world)).toEqual(everyPair(names));
    expect(leaks).toEqual([]);
}, 480_000);
