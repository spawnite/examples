import {
    defineRoom,
    defineVoiceChat,
    isRoomKind,
    voiceChannel,
    type QueueSettings,
} from "@spawnite/engine/core";
import { readVoiceGroup } from "./lobby/voice";

/** Seconds a casual search waits for a full room of players before it
 *  starts with the players it has, the game filling the empty seats. */
export const casualWaitSeconds = 20;

/** The game's kinds of room: each party's own lobby, which holds the
 *  practice court behind its menu, and the 2v2 match only the queue
 *  fills. A teleport or a queue names a kind by its object. The match
 *  kind is unlisted because only the queue fills it, so the servers list
 *  has nothing of it to offer. */
export const roomKinds = {
    lobby: { maxPlayers: 4, noun: "lobby" },
    match: { maxPlayers: 4, noun: "match", listed: false },
} as const;

/** What every ticket says beside its players: the leader's number, as
 *  `readLeaderMark` gives it, so the match room knows whose Back to lobby
 *  takes the party. No queue matches on it. */
const partyTicket = { leader: "number" } as const;

/** The casual 2v2 queue. No teams: a team holds at least one player, so
 *  a lone player could never start against bots. A group is one side at
 *  most, two players: the match room seats each group on one side
 *  through `readRoster` and fills the empty seats with the game's own
 *  cars. `joinQueue` takes this record itself, which the room declares
 *  below. */
export const casualQueue = {
    kind: "match",
    label: "Casual",
    minPlayers: 1,
    maxGroupSize: 2,
    attributes: partyTicket,
    waitForFullSeconds: casualWaitSeconds,
} satisfies QueueSettings;

/** The ranked 2v2 queue: four signed-in players on two teams of two,
 *  `orange` and `blue` as the court's sides, which the platform balances
 *  by its `ranked` rating and each result moves. A team short at the
 *  start cancels the match and the platform searches again. A player who
 *  leaves mid-match leaves the side short and takes a loss. */
export const rankedQueue = {
    kind: "match",
    label: "Ranked",
    minPlayers: 4,
    maxGroupSize: 2,
    attributes: partyTicket,
    guests: false,
    skill: { rating: "ranked" },
    teams: { orange: { maxPlayers: 2 }, blue: { maxPlayers: 2 } },
    teamReach: "everyone",
} satisfies QueueSettings;

/** One talk key follows the player from lobby chat to team chat. */
export const voiceChat = defineVoiceChat({
    channels: {
        voice: voiceChannel({
            groupBy: (world, player) =>
                readVoiceGroup(world, player, {
                    isMatchRoom: isRoomKind(world, roomKinds.match),
                }),
        }),
    },
});

/** The game's rooms. Play opens the player's own lobby, a private room
 *  whose link and invites bring the party in, and its Quick Play and Play
 *  Ranked queue the party. */
export const room = defineRoom({
    //  At 36 m/s the ball moves 0.6 m a tick, and the car's predicted
    //  motion is tested at 60, so the room never lowers its rate.
    tickRate: 60,
    minTickRate: 60,
    maxPlayers: 4,
    kinds: roomKinds,
    ratings: { ranked: {} },
    queues: { casual: casualQueue, ranked: rankedQueue },
    play: { own: "lobby" },
    voice: voiceChat,
});
