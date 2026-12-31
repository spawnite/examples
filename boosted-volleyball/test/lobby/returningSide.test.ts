// @vitest-environment node
import {
    CommandStatus,
    findController,
    isPlayer,
    readControlled,
    readMatch as readQueueMatch,
    readPlayerId,
    requirePlayerId,
    requireRoomId,
    sendCommand,
    setTrait,
    type MatchRecord,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test plays its room
import {
    createTestQueue,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { findBall, RallyPhase, RallyTrait } from "../../src/ball/ball";
import { BotTrait } from "../../src/bots/botDrivers";
import { CarTrait } from "../../src/car/car";
import { game } from "../../src/game";
import { findLobby, lobbies } from "../../src/lobby/lobby";
import {
    findMatchRoom,
    MatchRoomPhase,
    MatchRoomTrait,
    PrivateBotSkill,
    PrivateMatchTrait,
} from "../../src/lobby/matchRoomRecord";
import { findMatchEntity, MatchPhase, readMatch } from "../../src/rules/match";
import { readSeatedCars } from "../../src/rules/rally";
import { PointReason } from "../../src/rules/referee";
import { Side, SideTrait } from "../../src/rules/sides";
import {
    countStats,
    MatchStatsTrait,
    readRowPlayer,
    readStatsId,
} from "../../src/rules/stats";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";
import { advancePhase } from "./matchPoint";

//  A player who comes back to a match after the room let them go plays for
//  their own side again, though a bot took their seat meanwhile. The
//  engine's assembly is mocked as matchAssembly.test.ts mocks it.
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readMatch: vi.fn(() => null),
}));

vi.setConfig({ testTimeout: 120_000 });

const { Orange, Blue } = Side;
const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };
const rooms: TestRoom[] = [];
afterEach(async () => {
    for (const room of rooms.splice(0)) await room.close();
    vi.mocked(readQueueMatch).mockReset();
});

/** A match the platform calls assembled with `parties`, each a group,
 *  ranked's on its declared team. The branded ids are fixtures. */
function assembledMatch(
    queueName: string,
    parties: readonly (readonly string[])[],
): MatchRecord {
    const isRanked = queueName === "ranked";
    return {
        id: "return-fixture" as MatchRecord["id"],
        queueName,
        assemblesAtSeconds: 0,
        assembled: {
            arrivedPlayerIds: parties.flat().map(requirePlayerId),
            missingPlayerIds: [],
            leftPlayerIds: [],
            isComplete: true,
        },
        groups: parties.map((names, index) => {
            const team = isRanked ? [Orange, Blue][index] : null;
            return {
                ticketId:
                    `ticket-${index}` as MatchRecord["groups"][number]["ticketId"],
                pool: null,
                attributes: null,
                members: names.map((name) => ({
                    playerId: requirePlayerId(name),
                    origin: null,
                    team,
                    declaredTeam: team,
                    role: null,
                    isBackfill: false,
                })),
            };
        }),
        teams: isRanked
            ? [Orange, Blue].map((name) => ({
                  name,
                  declaredTeam: name,
                  number: 1,
                  minPlayers: 2,
                  maxPlayers: 2,
              }))
            : null,
        cancelled: null,
    };
}

/** A match room that plays `parties`' match, with each page by name. */
async function openMatch(
    queueName: string,
    parties: readonly (readonly string[])[],
) {
    const match = assembledMatch(queueName, parties);
    vi.mocked(readQueueMatch).mockReturnValue({ ...match, assembled: null });
    const room = await startTestRoom({
        game,
        scene: () => null,
        kind: "match",
    });
    rooms.push(room);
    const pages = new Map<string, TestPage>();
    for (const name of parties.flat())
        pages.set(name, await room.joinPage({ name, link }));
    await room.play(0.25);
    vi.mocked(readQueueMatch).mockReturnValue(match);
    await untilPlaying(room);
    return { room, pages };
}

async function untilPlaying(room: TestRoom) {
    await room.playUntil(
        () =>
            findMatchRoom(room.world)?.get(MatchRoomTrait)?.phase ===
                MatchRoomPhase.Playing &&
            readMatch(room.world)?.isWaitingForPages === false,
    );
    await room.play(0.2);
}

/** Who drives each side's cars: a player's id, "bot", or "idle". */
function readSides(room: TestRoom): Record<Side, string[]> {
    const sides: Record<Side, string[]> = { [Orange]: [], [Blue]: [] };
    for (const { car, side } of readSeatedCars(room.world)) {
        const driver = findController(room.world, car);
        sides[side].push(
            !driver || !isPlayer(driver)
                ? "idle"
                : driver.has(BotTrait)
                  ? "bot"
                  : readPlayerId(driver),
        );
    }
    sides[Orange].sort();
    sides[Blue].sort();
    return sides;
}

const isBotIn = (room: TestRoom) =>
    !Object.values(readSides(room)).flat().includes("idle") &&
    readSeatedCars(room.world).length === 4;

/** `names` leave and bots take their seats, before the serve. */
async function leaveToBots(
    { room, pages }: Awaited<ReturnType<typeof openMatch>>,
    names: readonly string[],
) {
    for (const name of names) await pages.get(name)?.leave();
    await room.playUntil(() => isBotIn(room));
    for (const name of names)
        expect(Object.values(readSides(room)).flat()).not.toContain(name);
}

const readSeat = (room: TestRoom, page: TestPage) =>
    readControlled(room.world, page.player, CarTrait)[0]?.get(SideTrait);

/** `names` join again at once, and take their seats. */
async function comeBack(room: TestRoom, names: readonly string[]) {
    const pages: TestPage[] = [];
    for (const name of names) pages.push(await room.joinPage({ name, link }));
    await room.playUntil(() => pages.every((page) => readSeat(room, page)), {
        maxSeconds: 60,
    });
    await room.playUntil(() => isBotIn(room));
}

it.each([
    {
        what: "one of two friends against two bots",
        parties: [["Ada", "Bo"]],
        gone: ["Ada"],
        back: [["Ada"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["bot", "bot"] },
    },
    {
        what: "one of two friends against one person and a bot",
        parties: [["Ada", "Bo"], ["Cy"]],
        gone: ["Ada"],
        back: [["Ada"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["Cy", "bot"] },
    },
    {
        what: "the one person against two friends",
        parties: [["Ada", "Bo"], ["Cy"]],
        gone: ["Cy"],
        back: [["Cy"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["Cy", "bot"] },
    },
    {
        what: "both of two friends against one person, in order",
        parties: [["Ada", "Bo"], ["Cy"]],
        gone: ["Ada", "Bo"],
        back: [["Ada"], ["Bo"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["Cy", "bot"] },
    },
    {
        what: "both of two friends against one person, in the other order",
        parties: [["Ada", "Bo"], ["Cy"]],
        gone: ["Ada", "Bo"],
        back: [["Bo"], ["Ada"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["Cy", "bot"] },
    },
    {
        what: "both of two friends at one serve",
        parties: [["Ada", "Bo"], ["Cy"]],
        gone: ["Ada", "Bo"],
        back: [["Ada", "Bo"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["Cy", "bot"] },
    },
    {
        what: "one of each side at one serve",
        parties: [
            ["Ada", "Bo"],
            ["Cy", "Dee"],
        ],
        gone: ["Ada", "Cy"],
        back: [["Cy", "Ada"]],
        sides: { [Orange]: ["Ada", "Bo"], [Blue]: ["Cy", "Dee"] },
    },
])("seats $what on their own side", async ({ parties, gone, back, sides }) => {
    const match = await openMatch("casual", parties);
    await leaveToBots(match, gone);
    for (const names of back) await comeBack(match.room, names);
    expect(readSides(match.room)).toEqual(sides);
});

it("seats a return on their own side at the serve where the other side has a seat to fill too", async () => {
    const match = await openMatch("casual", [
        ["Ada", "Bo"],
        ["Cy", "Dee"],
    ]);
    const { room, pages } = match;
    await leaveToBots(match, ["Ada"]);
    await room.playUntil(
        () => readMatch(room.world)?.phase === MatchPhase.Countdown,
    );
    await advancePhase(room, MatchPhase.Countdown);
    //  Cy's seat stays empty until the point ends, and Ada waits for it.
    await advancePhase(room, MatchPhase.Playing);
    await pages.get("Cy")?.leave();
    await comeBack(room, ["Ada"]);
    expect(readSides(room)).toEqual({
        [Orange]: ["Ada", "Bo"],
        [Blue]: ["Dee", "bot"],
    });
});

it("seats a newcomer on the side with fewer people, and a return whose side is full beside them", async () => {
    const match = await openMatch("casual", [
        ["Ada", "Bo"],
        ["Cy", "Dee"],
    ]);
    const { room } = match;
    await leaveToBots(match, ["Ada"]);
    //  Eve has no row, so the one bot's seat, on Orange.
    await comeBack(room, ["Eve"]);
    expect(readSides(room)[Orange]).toEqual(["Bo", "Eve"]);
    await leaveToBots(match, ["Cy"]);
    await comeBack(room, ["Ada"]);
    expect(readSides(room)).toEqual({
        [Orange]: ["Bo", "Eve"],
        [Blue]: ["Ada", "Dee"],
    });
});

it("seats nobody again in a ranked match, whose sides play on short", async () => {
    const { room, pages } = await openMatch("ranked", [
        ["Ada", "Bo"],
        ["Cy", "Dee"],
    ]);
    await pages.get("Ada")?.leave();
    await room.play(1);
    const ada = await room.joinPage({ name: "Ada", link });
    await room.play(2);
    expect(readSeat(room, ada)).toBeUndefined();
    expect(readSides(room)).toEqual({
        [Orange]: ["Bo"],
        [Blue]: ["Cy", "Dee"],
    });
});

it("seats a private match's return on the side they chose", async () => {
    const room = await startTestRoom({
        game,
        scene: () => null,
        queue: createTestQueue(),
        kind: "lobby",
        roomId: requireRoomId("private-return"),
        privateRoom: { leaderPlayerId: requirePlayerId("Ada") },
    });
    rooms.push(room);
    const pages = new Map<string, TestPage>();
    for (const name of ["Ada", "Bo"])
        pages.set(name, await room.joinPage({ name, link }));
    await room.play(0.5);
    const accept = async (sent: ReturnType<typeof sendCommand>) =>
        expect((await room.playUntil(sent)).status).toBe(
            CommandStatus.Accepted,
        );
    const { commands } = lobbies;
    const [ada, bo] = [...pages.values()];
    await accept(sendCommand(ada.world, commands.openPrivateMatchSetup, {}));
    for (const { world } of [ada, bo])
        await accept(
            sendCommand(world, commands.choosePrivateSide, { side: Blue }),
        );
    await accept(
        sendCommand(ada.world, commands.startPrivateMatch, {
            botSkill: PrivateBotSkill.Rookie,
            expectedEpoch:
                findLobby(room.world)?.get(PrivateMatchTrait)?.contestEpoch ??
                -1,
        }),
    );
    await untilPlaying(room);
    await leaveToBots({ room, pages }, ["Bo"]);
    await comeBack(room, ["Bo"]);
    expect(readSides(room)).toEqual({
        [Orange]: ["bot", "bot"],
        [Blue]: ["Ada", "Bo"],
    });
});

it("gives a player whose hold ended their side and their own scoreboard row back", async () => {
    const { room, pages } = await openMatch("casual", [["Ada", "Bo"]]);
    const ada = pages.get("Ada");
    const match = findMatchEntity(room.world);
    if (!ada || !match) throw new Error("No match.");
    const scorePoint = (page: TestPage) =>
        room.runAuthoritativeSystem((step) => {
            const [car] = readControlled(step.world, page.player, CarTrait);
            const id = readStatsId(step.world, car);
            const side = car.get(SideTrait)?.side;
            if (!id || !side) throw new Error("No seat.");
            countStats(step, match, {
                kind: "touch",
                id,
                side,
                isBlock: false,
                isSet: false,
                isHeavy: false,
                isFault: false,
            });
            countStats(step, match, {
                kind: "point",
                side,
                reason: PointReason.BallDown,
            });
        });
    // The match must outlast the 30-second hold, even in a first-to-one copy.
    await room.runAuthoritativeSystem((step) => {
        const tuning = findTuningEntity(step.world);
        if (!tuning) throw new Error("No tuning.");
        setTrait(step, tuning, TuningTrait, { pointsToWin: 7, pointsCap: 9 });
    });
    await scorePoint(ada);
    await ada.drop();
    //  Past the room's 30 s hold, then until a bot drives Ada's seat.
    await room.play(30.5);
    expect(ada.player.isAlive()).toBe(false);
    // A bot takes the vacant seat at the next serve. With a small ball
    // the bots can keep the rally going long after the hold expires.
    if (
        !isBotIn(room) &&
        findBall(room.world)?.get(RallyTrait)?.phase === RallyPhase.Rally
    )
        await advancePhase(room, MatchPhase.Playing);
    await room.playUntil(() => isBotIn(room), { maxSeconds: 60 });
    expect(readSides(room)).toEqual({
        [Orange]: ["Bo", "bot"],
        [Blue]: ["bot", "bot"],
    });
    const back = await room.joinPage({ name: "Ada", link });
    // A return during a rally waits for the next serve. End the rally
    // with a real point so the test doesn't depend on when the bots miss.
    const isSeated = () => readSeat(room, back) !== undefined;
    await room.playUntil(
        () =>
            isSeated() ||
            findBall(room.world)?.get(RallyTrait)?.phase === RallyPhase.Rally,
    );
    if (!isSeated()) {
        await advancePhase(room, MatchPhase.Playing);
        await advancePhase(room, MatchPhase.Point);
    }
    await room.playUntil(isSeated);
    expect(readSeat(room, back)?.side).toBe(Orange);
    await room.play(0.2);
    await scorePoint(back);
    const stats = match.get(MatchStatsTrait);
    const rows = (stats?.ids ?? []).flatMap((id, at) =>
        readRowPlayer(id) === "Ada"
            ? [{ side: stats?.sides[at], points: stats?.points[at] }]
            : [],
    );
    expect(rows).toEqual([{ side: Orange, points: 2 }]);
});
