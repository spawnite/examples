// @vitest-environment node
import {
    CommandStatus,
    readPlayerId,
    readPlayers,
    readTickets,
    requirePlayerId,
    requireRoomId,
    sendCommand,
    type Entity,
    type KickOptions,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the party's room test uses the room's hosted queue fixture
import {
    createTestQueue,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import {
    findLobby,
    LobbyRefusal,
    LobbyTrait,
    LobbyView,
    lobbies,
    SearchState,
} from "../../src/lobby/lobby";
import {
    findMatchRoom,
    MatchRoomPhase,
    MatchRoomTrait,
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import { readLobbyParty } from "../../src/lobby/party";

//  Each kick the lobby sent, read as it sent it, since a kicked player is
//  gone once the step ends: the player, the message, and the destination
//  and cause where it named them. Each is passed on to the real call.
type SentKick<Message = KickOptions["message"]> = [
    player: string,
    message: Message,
    ...string[],
];
const sent = vi.hoisted(() => ({ kicks: [] as SentKick[] }));
vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        kick: (...args: Parameters<typeof core.kick>) => {
            const [, player, { message, to, cause }] = args;
            const seen: SentKick = [
                core.isPlayer(player) ? core.readPlayerId(player) : "",
                message,
            ];
            if (to !== undefined) seen.push(`to ${to}`);
            if (cause !== undefined) seen.push(`cause ${cause}`);
            sent.kicks.push(seen);
            core.kick(...args);
        },
    };
});

vi.setConfig({ testTimeout: 60_000 });

const rooms: TestRoom[] = [];
const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };

afterEach(async () => {
    for (const room of rooms.splice(0).reverse()) await room.close();
    sent.kicks.length = 0;
});

/** Ada's own lobby, with Ada and then each other name seated. */
function openParty(...others: string[]) {
    return seatParty(true, others);
}

/** A lobby with Ada and then each of `others` seated: Ada's own where
 *  `isOpened`, or one no player opened, as under `spawnite dev`. */
async function seatParty(isOpened: boolean, others: readonly string[]) {
    const lobby = await startTestRoom({
        game,
        scene: () => null,
        queue: createTestQueue(),
        kind: "lobby",
        seed: 1,
        roomId: requireRoomId("private-Ada"),
        ...(isOpened && {
            privateRoom: { leaderPlayerId: requirePlayerId("Ada") },
        }),
    });
    rooms.push(lobby);
    const ada = await lobby.joinPage({ name: "Ada", link, seed: 1 });
    await lobby.play(0.2);
    const pages = [ada];
    for (const [index, name] of others.entries()) {
        pages.push(await lobby.joinPage({ name, link, seed: index + 2 }));
        await lobby.play(0.2);
    }
    return { lobby, pages };
}

/** `name`'s player as `page`'s own world holds it, which a command names. */
function seen(page: TestPage, name: string): Entity {
    const player = readPlayers(page.world).find(
        (each) => readPlayerId(each) === name,
    );
    if (!player) throw new Error(`${name} is not on the page.`);
    return player;
}

function remove(page: TestPage, name: string) {
    return sendCommand(page.world, lobbies.commands.removePartyMember, {
        player: seen(page, name),
    });
}

/** Each kick Remove sent, as `sent` reads it. A closing match's kicks of
 *  its bots are left out. */
function readKicks() {
    return sent.kicks.filter((kick): kick is SentKick<string> => {
        const [, message] = kick;
        return typeof message === "string" && message.endsWith("the party.");
    });
}

function readSeatedIds(lobby: TestRoom): string[] {
    return readPlayers(lobby.world)
        .map((player): string => readPlayerId(player))
        .sort();
}

it("refuses a member's Remove, whoever it names, sending nobody home", async () => {
    const { lobby, pages } = await openParty("Bo", "Cy");
    const [, bo] = pages;

    expect(await lobby.playUntil(remove(bo, "Cy"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: LobbyRefusal.NotLeader,
    });
    for (const name of ["Bo", "Ada"]) {
        // Past the room's limit on one player's commands a second.
        await lobby.play(1);
        expect(await lobby.playUntil(remove(bo, name))).toMatchObject({
            status: CommandStatus.Refused,
            reason: LobbyRefusal.NotLeader,
        });
    }
    await lobby.play(0.5);

    expect(readKicks()).toEqual([]);
    expect(readSeatedIds(lobby)).toEqual(["Ada", "Bo", "Cy"]);
});

it("lets the new leader remove the first leader after they return", async () => {
    const { lobby, pages } = await openParty("Bo");
    const [ada, bo] = pages;
    await ada.leave();
    await lobby.play(0.25);
    await lobby.joinPage({ name: "Ada", link });
    await lobby.play(0.5);
    expect(readLobbyParty(lobby.world).leader).toBe(bo.player);
    expect(await lobby.playUntil(remove(bo, "Ada"))).toMatchObject({
        status: CommandStatus.Accepted,
    });
    await lobby.playUntil(() => !readSeatedIds(lobby).includes("Ada"));
    expect(sent.kicks).toEqual([
        ["Ada", "Bo removed you from the party.", "cause removed"],
    ]);
});

it("refuses self-removal and keeps the lead while the leader's seat is held", async () => {
    const { lobby, pages } = await openParty("Bo");
    const [ada, bo] = pages;
    expect(await lobby.playUntil(remove(ada, "Ada"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: LobbyRefusal.IsSelf,
    });
    await ada.drop();
    await lobby.play(1);
    expect(readLobbyParty(lobby.world).leader).toBe(
        readPlayers(lobby.world).find((each) => readPlayerId(each) === "Ada"),
    );
    expect(await lobby.playUntil(remove(bo, "Ada"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: LobbyRefusal.NotLeader,
    });
    expect(readKicks()).toEqual([]);
    expect(readSeatedIds(lobby)).toEqual(["Ada", "Bo"]);
});

it("removes a member from the lobby once with the leader's sentence and no ban, and the party and its setup go on without them", async () => {
    const { lobby, pages } = await openParty("Bo", "Cy");
    const [ada, bo] = pages;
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

    // Two presses in one step: the room keeps the step's first kick.
    const first = remove(ada, "Cy");
    const second = remove(ada, "Cy");
    expect((await lobby.playUntil(first)).status).toBe(CommandStatus.Accepted);
    expect((await lobby.playUntil(second)).status).toBe(CommandStatus.Accepted);
    await lobby.playUntil(() => !readSeatedIds(lobby).includes("Cy"));
    await lobby.play(0.5);

    //  No destination: a kick in a private room lands the player in their
    //  own lobby.
    expect(new Set(readKicks().map((each) => each.join(", ")))).toEqual(
        new Set(["Cy, Ada removed you from the party., cause removed"]),
    );
    expect(readLobbyParty(lobby.world).memberIds).toEqual(["Ada", "Bo"]);
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(
        LobbyView.PrivateSetup,
    );
    expect(
        Object.keys(
            findLobby(lobby.world)?.get(PrivateMatchTrait)?.sideByPlayerId ??
                {},
        ).sort(),
    ).toEqual(["Ada", "Bo"]);
    // Bo, still a member, is still refused the leader's controls.
    expect(await lobby.playUntil(remove(bo, "Ada"))).toMatchObject({
        status: CommandStatus.Refused,
        reason: LobbyRefusal.NotLeader,
    });

    // No ban: Cy comes back by the lobby's link and is seated again.
    await lobby.joinPage({ name: "Cy", link, seed: 9 });
    await lobby.playUntil(() => readSeatedIds(lobby).includes("Cy"));
    expect(readSeatedIds(lobby)).toEqual(["Ada", "Bo", "Cy"]);
});

it("removes a member whose seat is held after a drop, ending the hold, and a fresh join seats them again", async () => {
    const { lobby, pages } = await openParty("Bo", "Cy");
    const [ada, , cy] = pages;
    // Cy's connection drops: the seat is held, and Cy is still a member.
    await cy.drop();
    await lobby.play(1);
    expect(readSeatedIds(lobby)).toEqual(["Ada", "Bo", "Cy"]);
    expect(readLobbyParty(lobby.world).memberIds).toContain("Cy");

    expect((await lobby.playUntil(remove(ada, "Cy"))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(() => !readSeatedIds(lobby).includes("Cy"));
    await lobby.play(0.5);
    expect(readKicks()).toEqual([
        ["Cy", "Ada removed you from the party.", "cause removed"],
    ]);
    expect(readLobbyParty(lobby.world).memberIds).toEqual(["Ada", "Bo"]);

    await lobby.joinPage({ name: "Cy", link, seed: 11 });
    await lobby.playUntil(() => readSeatedIds(lobby).includes("Cy"));
    expect(readLobbyParty(lobby.world).memberIds).toContain("Cy");
});

it("sends a plain kick in a lobby no player opened, which is no private room to remove from", async () => {
    const { lobby, pages } = await seatParty(false, ["Bo"]);
    const [ada] = pages;
    expect((await lobby.playUntil(remove(ada, "Bo"))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(() => !readSeatedIds(lobby).includes("Bo"));

    expect(readKicks()).toEqual([["Bo", "Ada removed you from the party."]]);
    expect(readSeatedIds(lobby)).toEqual(["Ada"]);
});

it("ends a running search with the leader's Remove, the platform ending the ticket as the member leaves", async () => {
    const { lobby, pages } = await openParty("Bo");
    const [ada] = pages;
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.playCasual, {}),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    await lobby.playUntil(
        () =>
            findLobby(lobby.world)?.get(LobbyTrait)?.search ===
            SearchState.Searching,
    );
    const [ticket] = await lobby.runAuthoritativeSystem(readTickets);
    if (!ticket) throw new Error("The queue showed no ticket.");

    const answer = await lobby.playUntil(remove(ada, "Bo"));
    expect(answer.status).toBe(CommandStatus.Accepted);
    await lobby.playUntil(() => !readSeatedIds(lobby).includes("Bo"));
    await lobby.play(1);
    expect(await lobby.runAuthoritativeSystem(readTickets)).toEqual([]);

    expect(readKicks()).toEqual([
        ["Bo", "Ada removed you from the party.", "cause removed"],
    ]);
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.search).toBe(
        "group-changed",
    );
    expect(readSeatedIds(lobby)).toEqual(["Ada"]);
});

it("removes a member from a running private match, which plays on", async () => {
    const { lobby, pages } = await openParty("Bo", "Cy");
    const [ada] = pages;
    for (const command of [
        sendCommand(ada.world, lobbies.commands.openPrivateMatchSetup, {}),
    ])
        expect((await lobby.playUntil(command)).status).toBe(
            CommandStatus.Accepted,
        );
    expect(
        (
            await lobby.playUntil(
                sendCommand(ada.world, lobbies.commands.startPrivateMatch, {
                    botSkill: PrivateBotSkill.Standard,
                    expectedEpoch:
                        findLobby(lobby.world)?.get(PrivateMatchTrait)
                            ?.contestEpoch ?? -1,
                }),
            )
        ).status,
    ).toBe(CommandStatus.Accepted);
    const phase = () => findMatchRoom(lobby.world)?.get(MatchRoomTrait)?.phase;
    await lobby.playUntil(() => phase() === MatchRoomPhase.Playing);

    // A bot plays the fourth seat, and is no member of the party.
    const findBot = () =>
        readPlayers(ada.world).find(
            (each) => !["Ada", "Bo", "Cy"].includes(readPlayerId(each)),
        );
    await lobby.playUntil(() => findBot() !== undefined);
    const bot = findBot();
    if (!bot) throw new Error("No bot plays the match.");
    expect(
        await lobby.playUntil(
            sendCommand(ada.world, lobbies.commands.removePartyMember, {
                player: bot,
            }),
        ),
    ).toMatchObject({
        status: CommandStatus.Refused,
        reason: LobbyRefusal.NotPartyMember,
    });
    expect((await lobby.playUntil(remove(ada, "Cy"))).status).toBe(
        CommandStatus.Accepted,
    );
    await lobby.playUntil(() => !readSeatedIds(lobby).includes("Cy"));
    await lobby.play(1);
    expect(phase()).toBe(MatchRoomPhase.Playing);
    expect(findLobby(lobby.world)?.get(LobbyTrait)?.view).toBe(LobbyView.Match);
    expect(readKicks()).toEqual([
        ["Cy", "Ada removed you from the party.", "cause removed"],
    ]);
    expect(readLobbyParty(lobby.world).memberIds).toEqual(["Ada", "Bo"]);
});
