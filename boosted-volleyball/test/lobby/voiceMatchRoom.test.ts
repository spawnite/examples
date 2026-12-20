// @vitest-environment node
import {
    PlayerTrait,
    readGameSeconds,
    readMatch as readQueueMatch,
    readTrait,
    readVoiceRoutes,
    requirePlayerId,
    setTrait,
    type MatchRecord,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test plays its room
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import { findMatchRoom, MatchRoomPhase } from "../../src/lobby/matchRoom";
import { MatchRoomTrait } from "../../src/lobby/matchRoomRecord";
import { findMatchEntity, MatchPhase, MatchTrait } from "../../src/rules/match";
import { Side } from "../../src/rules/sides";
import { voiceChat } from "../../src/room";

//  Who hears whom in a match room the queue fills: nobody before the seats,
//  then each side alone, by the side the match seated each car on, through
//  the results. The engine's assembly is mocked as matchAssembly.test.ts
//  mocks it.
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readMatch: vi.fn(() => null),
}));

vi.setConfig({ testTimeout: 60_000 });

const link = { latencyMilliseconds: 0, jitterMilliseconds: 0 };
const rooms: TestRoom[] = [];

afterEach(async () => {
    for (const each of rooms.splice(0)) await each.close();
    vi.mocked(readQueueMatch).mockReset();
});

/** The two parties the queue matched: Ada with Bo, Cy with Dee. */
const parties = [
    ["Ada", "Bo"],
    ["Cy", "Dee"],
] as const;

/** A match of `queueName` the platform calls assembled with both parties,
 *  each a group of two, ranked's on its declared team. The branded ids
 *  are fixtures. */
function assembledMatch(queueName: "casual" | "ranked"): MatchRecord {
    const isRanked = queueName === "ranked";
    const playerIds = parties.flat().map(requirePlayerId);
    return {
        id: "voice-fixture" as MatchRecord["id"],
        queueName,
        assemblesAtSeconds: 0,
        assembled: {
            arrivedPlayerIds: playerIds,
            missingPlayerIds: [],
            leftPlayerIds: [],
            isComplete: true,
        },
        groups: parties.map((members, index) => {
            const team = isRanked ? (index === 0 ? "orange" : "blue") : null;
            return {
                ticketId:
                    `ticket-${index}` as MatchRecord["groups"][number]["ticketId"],
                pool: null,
                attributes: null,
                members: members.map((name) => ({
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
            ? ["orange", "blue"].map((name) => ({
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

function readName(player: PlayerEntity) {
    return readTrait(player, PlayerTrait)?.name ?? "?";
}

/** Each route the voice chat opens, as "speaker>listener" by name. */
function readHeard(world: World): string[] {
    return readVoiceRoutes(world, voiceChat)
        .map(
            ({ speaker, listener }) =>
                `${readName(speaker)}>${readName(listener)}`,
        )
        .sort();
}

it.each(["casual", "ranked"] as const)(
    "lets each side of a %s match hear itself alone, from the first join through the results",
    async (queueName) => {
        vi.mocked(readQueueMatch).mockReturnValue({
            ...assembledMatch(queueName),
            assembled: null,
        });
        const room = await startTestRoom({
            game,
            scene: () => null,
            kind: "match",
        });
        rooms.push(room);
        const partyOf = (name: string) =>
            parties.findIndex((members) =>
                members.some((member) => member === name),
            );
        //  A route across the two parties is a leak on any tick.
        const leaks: string[] = [];
        const watch = () => {
            for (const route of readHeard(room.world)) {
                const [speaker, listener] = route.split(">");
                if (partyOf(speaker) !== partyOf(listener)) leaks.push(route);
            }
        };

        const playWatching = (frames: number) => {
            let played = 0;
            return room.playUntil(() => {
                watch();
                return ++played > frames;
            });
        };
        for (const name of parties.flat()) {
            await room.joinPage({ name, link });
            await playWatching(12);
        }
        await playWatching(30);
        //  Before the seats, nobody hears anybody, a party included.
        expect(readHeard(room.world)).toEqual([]);

        vi.mocked(readQueueMatch).mockReturnValue(assembledMatch(queueName));
        await room.playUntil(() => {
            watch();
            return (
                findMatchRoom(room.world)?.get(MatchRoomTrait)?.phase ===
                MatchRoomPhase.Playing
            );
        });
        await playWatching(30);
        const heard = ["Ada>Bo", "Bo>Ada", "Cy>Dee", "Dee>Cy"];
        expect(readHeard(room.world)).toEqual(heard);

        if (queueName === "casual") {
            //  The results keep each side to itself.
            await room.runAuthoritativeSystem((step) => {
                const match = findMatchEntity(step.world);
                if (!match) throw new Error("No match.");
                setTrait(step, match, MatchTrait, {
                    phase: MatchPhase.Over,
                    phaseAtSeconds: readGameSeconds(step),
                    winner: Side.Orange,
                    orange: 9,
                    blue: 8,
                });
            });
            await room.playUntil(() => {
                watch();
                return (
                    findMatchRoom(room.world)?.get(MatchRoomTrait)
                        ?.hasResult === true
                );
            });
            await playWatching(60);
            expect(readHeard(room.world)).toEqual(heard);
        }
        expect(leaks).toEqual([]);
    },
);
