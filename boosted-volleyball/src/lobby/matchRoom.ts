import {
    addOrSetTrait,
    addTrait,
    ConnectionState,
    ConnectionTrait,
    createQuery,
    defineTrait,
    destroy,
    findPendingController,
    isPlayer,
    isRoomKind,
    MatchResultEvent,
    MatchResultRefusal,
    PlayersReturnedEvent,
    PlayerTrait,
    Reach,
    readEach,
    readEvents,
    readGameSeconds,
    readMatch,
    readPendingControlled,
    readPlayerId,
    readRoomId,
    readControlled,
    readSecondsUntil,
    readTrait,
    removeTrait,
    reportMatchResult,
    requirePlayerId,
    ReturnRefusal,
    returnPlayers,
    Role,
    setRoomMovable,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type Entity,
    type JoinStep,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    MatchReturnState,
    readMatchResultsState,
    returnMatchPlayer,
} from "@spawnite/engine/matches";
import { BotRole } from "../bots/roles";
import { addBot, BotTrait, readBots, removeBot } from "../bots/botDrivers";
import { findBall } from "../ball/ball";
import { CarTrait, spawnCar, facingBlueYaw, takeWheel } from "../car/car";
import { findMatchEntity, MatchPhase, MatchTrait } from "../rules/match";
import {
    endMatch,
    findReturningSide,
    isBeforeServe,
    readSeatedCars,
    startMatch,
} from "../rules/rally";
import {
    decideReportAnswer,
    findLeftEarly,
    MatchResultTrait,
    readRankedStandings,
    readRatedLeavers,
    ReportState,
    type ResultPlayer,
} from "../rules/result";
import {
    readBotRole,
    readBotSeats,
    readLeavingBots,
    readRoster,
    readQueueSeats,
    readTeamRoster,
    seatsPerSide,
    type QueueLineup,
    type RosterSeat,
} from "../rules/roster";
import { readEndSeconds } from "../rules/celebration";
import {
    readAppliedTuning,
    isPrivateTuningReady,
    restorePrivateTuning,
} from "../tuning/tuning";
import { findFreeCarSpot } from "../arena/arena";
import { sharedCourt } from "../arena/courts";
import { findLobby, LobbyTrait, LobbyView } from "./lobbyRecord";
import { readLobbyParty } from "./party";
import { findPartyLeader, PartyReturn } from "./partyLeader";
import {
    findPracticeActivity,
    PracticeActivity,
    ActivityEndReason,
} from "../practice/activity";
import { advanceRepEpoch, setPracticeActivity } from "../practice/activityRoom";
import { Side, SideTrait } from "../rules/sides";
import { roomKinds } from "../room";
import {
    findMatchRoom,
    MatchRoomPhase,
    MatchRoomTrait,
    newMatchRoom,
    PendingRankedReportTrait,
    type MatchRoomRecord,
    PrivateMatchTrait,
    PrivateBotSkill,
    MatchMode,
    findPrivateMatch,
    isPrivateMatch,
    readPrivateMatch,
    writePrivateMatch,
    isOutOfPrivateContest,
    rankedQueueName,
} from "./matchRoomRecord";
import {
    blockRankedAbandon,
    blockRankedAssemblyLeave,
    blockRankedLeavers,
    readBlockedRankedLeavers,
} from "./rankedAbandon";

export { findMatchRoom, MatchRoomPhase, MatchRoomTrait };

//  The queue moves each matched group here. When the engine releases
//  assembly, the room seats each group on one side. It fills vacant
//  casual seats with bots, plays the match, writes its result and sends
//  everyone back where they came from.
//  Where no platform runs a queue, the lobby plays the same match on its
//  own court, and the party stays.

/** The player's arrival record for the room and their own page. It
 *  stores the party's ticket ID, or "" for a match in the lobby. It also
 *  tracks direct returns, including when an `already-moving` answer can
 *  be retried and which refusal to show beside Try again. If the player
 *  pressed Leave match, their car leaves its seat at once and the
 *  match counts them as gone. */
export const ArrivalTrait = defineTrait(
    "courtArrival",
    {
        party: "",
        isSentHome: false,
        homeAtSeconds: 0,
        homeTries: 0,
        homeRefusal: "",
        pendingRefusal: "",
        /** The request id of the player's last ask, whose answer alone
         *  counts. */
        homeRequest: 0,
        /** The earliest timed results return after reconnecting. */
        resultsReturnAtSeconds: 0,
        isLeaving: false,
        /** Whether the player's party queued under this player. */
        isPartyLeader: false,
        /** The leader's last return the room has answered for the party. */
        partyRequest: 0,
        partyReturn: PartyReturn.None,
        /** Who takes a member along, "" for nobody. */
        partyLeaderName: "",
    },
    { reach: Reach.Owner },
);

/** A new arrival's record for `party`. */
function newArrival(party: string, isPartyLeader = false) {
    return {
        party,
        isPartyLeader,
        partyRequest: 0,
        partyReturn: PartyReturn.None,
        partyLeaderName: "",
        isSentHome: false,
        homeAtSeconds: 0,
        homeTries: 0,
        homeRefusal: "",
        pendingRefusal: "",
        homeRequest: 0,
        resultsReturnAtSeconds: 0,
        isLeaving: false,
    };
}

const arrivals = createQuery(ArrivalTrait, ConnectionTrait);

/** Writes `change` over the room's record, a factory trait whose record
 *  `setTrait` takes whole. */
function writeRoom(
    step: AuthoritativeStep,
    room: Entity,
    change: Partial<MatchRoomRecord>,
) {
    const record = room.get(MatchRoomTrait);
    if (!record) return;
    setTrait(step, room, MatchRoomTrait, {
        ...record,
        startedIds: [...record.startedIds],
        startedNames: [...record.startedNames],
        ...change,
    });
}

/** The party `playerId` came with: the ticket of the match's group that
 *  holds the player, or "" where no group does. */
export function findParty(
    groups: readonly {
        ticketId: string;
        members: readonly { playerId: string }[];
    }[],
    playerId: string,
): string {
    for (const group of groups)
        if (group.members.some((member) => member.playerId === playerId))
            return group.ticketId;
    return "";
}

/** Marks `player`, who arrived in a match room, with the party the
 *  player came with. Call it from `onPlayerReady`. */
export function seatArrival(step: JoinStep, player: PlayerEntity) {
    const groups = readMatch(step)?.groups ?? [];
    const playerId = readPlayerId(player);
    const party = findParty(groups, playerId);
    const group = groups.find(({ ticketId }) => ticketId === party);
    addTrait(
        step,
        player,
        ArrivalTrait,
        newArrival(
            party,
            group !== undefined && findPartyLeader(group) === playerId,
        ),
    );
}

interface InPlaceMatchOptions {
    party: readonly PlayerEntity[];
    mode?: MatchMode;
}

/** Opens the match on this lobby's own court for `party`, one party that
 *  has all arrived, where no platform runs a queue. */
export function openMatchInPlace(
    step: AuthoritativeStep,
    { party, mode = MatchMode.Casual }: InPlaceMatchOptions,
) {
    if (findMatchRoom(step.world)) return;
    spawn(step, {
        traits: [
            [MatchRoomTrait, { ...newMatchRoom(), isInPlace: true, mode }],
        ],
    });
    for (const player of party)
        addOrSetTrait(step, player, ArrivalTrait, newArrival(""));
}

/** The arrivals and their parties, including seats held for reconnect. */
function readArrivals(world: World) {
    const present: {
        player: PlayerEntity;
        party: string;
        isLeaving: boolean;
    }[] = [];
    readEach(world, arrivals, ([arrival], player) => {
        if (!isPlayer(player)) return;
        present.push({
            player,
            party: arrival.party,
            isLeaving: arrival.isLeaving,
        });
    });
    return present;
}

/** The team the match put `playerId` on, by its declared name, or null
 *  for none, as in a queue with no teams. */
export function findTeam(
    groups: readonly {
        members: readonly { playerId: string; declaredTeam: string | null }[];
    }[],
    playerId: string,
): string | null {
    for (const group of groups)
        for (const member of group.members)
            if (member.playerId === playerId) return member.declaredTeam;
    return null;
}

/** Each arrival's id and name, as the result names a player. */
function readResultPlayer(player: PlayerEntity): ResultPlayer {
    return {
        id: readPlayerId(player),
        name: readTrait(player, PlayerTrait)?.name ?? "",
    };
}

const privateSkillByTier: Readonly<Record<PrivateBotSkill, number>> = {
    [PrivateBotSkill.Rookie]: 0.25,
    [PrivateBotSkill.Standard]: 0.5,
    [PrivateBotSkill.Pro]: 1,
};

/** The driver uses numeric skill. The private roster keeps a named tier. */
function readPrivateBotDriverSkill(tier: PrivateBotSkill | undefined) {
    return tier === undefined ? undefined : privateSkillByTier[tier];
}

// Only the first assembly after the tutorial gets a stronger partner.
// Every new setup replaces the mark, even if the previous one was abandoned.
const tutorialPlayers = new WeakMap<World, PlayerEntity>();
export function markLessonSetup(world: World, player: PlayerEntity | null) {
    if (player) tutorialPlayers.set(world, player);
    else tutorialPlayers.delete(world);
}

/** A queue match waits for the engine's assembly. The lobby plays on
 *  its own court without a queue. Both wait for pages at the first serve. */
function assemble(step: AuthoritativeStep, room: Entity, isInPlace: boolean) {
    const match = readMatch(step);
    if (!isInPlace && !match?.assembled) return;
    //  The platform counts a held player as arrived: the player's car
    //  takes the party's side.
    const privateMatch =
        room.get(MatchRoomTrait)?.mode === MatchMode.Private
            ? readPrivateMatch(step.world)
            : undefined;
    if (privateMatch && !isPrivateTuningReady(step)) return;
    const present = readArrivals(step.world).filter(
        ({ player, isLeaving }) =>
            !isLeaving && !isOutOfPrivateContest(step.world, player),
    );
    if (present.length === 0) return;
    //  A queue's match seats its players as the parked lineup did, in the
    //  queue's order, so the order in which pages load swaps no spots.
    //  With teams each player sits on the side its rating balanced, and
    //  without each party sits on one side.
    const roster = privateMatch
        ? readTeamRoster(
              present.map(({ player }) => ({
                  player,
                  team:
                      privateMatch.sideByPlayerId[readPlayerId(player)] ?? null,
              })),
          )
        : match
          ? readPresentQueueSeats(match, present)
          : readRoster(present);
    //  A bot in each seat left, in seat order with the seat's role. Ranked
    //  rates players alone, so a side short of one plays on short.
    const isRanked = !privateMatch && match?.queueName === rankedQueueName;
    const hasLessonPartner =
        privateMatch?.botSkill === PrivateBotSkill.Rookie &&
        present.length === 1 &&
        present[0].player === tutorialPlayers.get(step.world);
    const seated: RosterSeat<Entity>[] = [...roster];
    if (!isRanked)
        for (const { side, seat, role } of readBotSeats(roster)) {
            const bot = addBot(step, {
                role,
                sign: readSideSign(side),
                skill:
                    hasLessonPartner && role === BotRole.Partner
                        ? readAppliedTuning(step.world).botPartnerSkill
                        : readPrivateBotDriverSkill(privateMatch?.botSkill),
            });
            if (bot) seated.push({ player: bot, side, seat });
        }
    if (!startMatch(step, { roster: seated, fillsEmptySeats: !isRanked })) {
        sendBotsHome(step);
        return;
    }
    tutorialPlayers.delete(step.world);
    const started = roster.map(({ player }) => readResultPlayer(player));
    writeRoom(step, room, {
        phase: MatchRoomPhase.Playing,
        mode: privateMatch
            ? MatchMode.Private
            : isRanked
              ? MatchMode.Ranked
              : MatchMode.Casual,
        startedIds: started.map((each) => each.id),
        startedNames: started.map((each) => each.name),
    });
}

/** The queue's seats for the players `present`, as `readQueueSeats`
 *  gives them by id. */
function readPresentQueueSeats(
    match: QueueLineup,
    present: readonly { player: PlayerEntity }[],
): RosterSeat<PlayerEntity>[] {
    const byId = new Map<string, PlayerEntity>(
        present.map(({ player }) => [readPlayerId(player), player]),
    );
    return readQueueSeats(match, [...byId.keys()]).flatMap(
        ({ player, side, seat }) => {
            const entity = byId.get(player);
            return entity ? [{ player: entity, side, seat }] : [];
        },
    );
}

/** Freezes the standings at the winning point, including the rated
 *  leavers, so a fresh report cannot rate later departures as leavers. */
function readReportStandings(
    step: AuthoritativeStep,
    winner: Side,
    leaverIds: readonly string[],
) {
    const groups = readMatch(step)?.groups ?? [];
    return readRankedStandings(
        winner,
        leaverIds.map((id) => ({
            id: requirePlayerId(id),
            team: findTeam(groups, id),
        })),
    );
}

/** Writes the match's result once, at its winning point: the winner, the
 *  score, whether the other side forfeited, and who of the players it
 *  started with is gone, a seat the rejoin hold keeps counted as
 *  present. A ranked match also sends its rated result. */
function writeResult(
    step: AuthoritativeStep,
    room: Entity,
    ended: { winner: Side; orange: number; blue: number; isForfeit: boolean },
) {
    const record = room.get(MatchRoomTrait);
    if (!record || record.hasResult) return;
    writeRoom(step, room, { hasResult: true });
    //  A player who pressed Leave match is gone, though the move home may
    //  not have taken the player yet.
    const present = readArrivals(step.world).filter(
        (arrival) => !arrival.isLeaving,
    );
    const here = new Set(present.map(({ player }) => readPlayerId(player)));
    if (record.mode === MatchMode.Ranked)
        for (const id of readBlockedRankedLeavers(room)) here.delete(id);
    const started = record.startedIds.map((id, index) => ({
        id,
        name: record.startedNames[index] ?? "",
    }));
    const gone = findLeftEarly(started, here);
    //  Ranked rates the four the platform counts: a player gone takes the
    //  loss.
    const match = readMatch(step);
    if (
        record.mode === MatchMode.Ranked &&
        match?.queueName === rankedQueueName
    ) {
        const leaverIds = match.assembled
            ? readRatedLeavers(match.assembled, here)
            : gone.map(({ id }) => id);
        const standings = readReportStandings(step, ended.winner, leaverIds);
        blockRankedLeavers(
            step,
            room,
            standings.flatMap((standing) =>
                (standing.apart ?? []).flatMap((part) => part.playerIds),
            ),
        );
        addTrait(step, room, PendingRankedReportTrait, {
            standings: structuredClone(standings),
        });
        writeRoom(step, room, {
            resultRequest: reportMatchResult(step, { standings }),
            resultState: ReportState.Pending,
        });
    }
    const result = {
        ...ended,
        leftEarlyIds: gone.map((each) => each.id),
        leftEarlyNames: gone.map((each) => each.name),
    };
    const holder = step.world.queryFirst(MatchResultTrait);
    if (holder) setTrait(step, holder, MatchResultTrait, result);
    else spawn(step, { traits: [[MatchResultTrait, result]] });
}

/** The room service retries each request and fences ways out behind it.
 *  As the engine's Match does, send one fresh request with the frozen
 *  standings after an unavailable answer, unless the match was cancelled. */
function readReportAnswers(step: AuthoritativeStep, room: Entity) {
    for (const { record: answer } of readEvents(step, MatchResultEvent)) {
        const record = room.get(MatchRoomTrait);
        if (
            !record ||
            record.resultState !== ReportState.Pending ||
            answer.request !== record.resultRequest
        )
            continue;
        const pending = room.get(PendingRankedReportTrait);
        if (pending) {
            if (
                answer.reason === MatchResultRefusal.Unavailable &&
                readMatch(step)?.cancelled == null
            ) {
                const request = reportMatchResult(step, {
                    standings: structuredClone(pending.standings),
                });
                removeTrait(step, room, PendingRankedReportTrait);
                writeRoom(step, room, { resultRequest: request });
                continue;
            }
            removeTrait(step, room, PendingRankedReportTrait);
        }
        writeRoom(step, room, { resultState: decideReportAnswer(answer) });
    }
}

/** A side's half as the bots read it: -1 for orange, 1 for blue. */
function readSideSign(side: Side): -1 | 1 {
    return side === Side.Orange ? -1 : 1;
}

/** Sends every bot home, as the match ends. */
function sendBotsHome(step: AuthoritativeStep) {
    for (const { bot } of readBots(step.world)) removeBot(step, bot);
}

const people = createQuery(PlayerTrait);

/** Keeps a bot in every seat no person holds while the match plays,
 *  before each point's serve is struck, so a point is played out with the
 *  cars it began with. A person who joined waits for a seat: where none is
 *  free, the bot `readLeavingBots` picks leaves for the person, and the
 *  match's filler takes its seat for the person to take over. An idle
 *  filler with no person waiting takes a bot. Each bot then plays its
 *  seat's role for the side as it stands. */
function keepBotSeats(step: AuthoritativeStep) {
    const match = findMatchEntity(step.world)?.get(MatchTrait);
    const ball = findBall(step.world);
    if (!match || !ball || !isBeforeServe(match, ball)) return;
    const seated = readSeatedCars(step.world);
    const peopleOn: Record<Side, number> = {
        [Side.Orange]: 0,
        [Side.Blue]: 0,
    };
    const botSeats: { bot: Entity; side: Side; seat: number }[] = [];
    for (const { car, side, seat, isFiller } of seated) {
        const driver = findPendingController(step, car);
        if (driver?.has(BotTrait)) botSeats.push({ bot: driver, side, seat });
        else if (!isFiller && driver) peopleOn[side]++;
    }
    //  The side each person waiting played on, null for a newcomer.
    const waiting: (Side | null)[] = [];
    readEach(step.world, people, ([player], entity) => {
        if (
            player.role === Role.Bot ||
            isOutOfPrivateContest(step.world, entity)
        )
            return;
        const cars = readControlled(step.world, entity, CarTrait);
        if (cars.length > 0 && !cars.some((car) => car.has(SideTrait)))
            waiting.push(findReturningSide(step.world, entity));
    });
    //  A filler a person took this step has its driver staged.
    const idle = seated.filter(
        (each) => each.isFiller && !findPendingController(step, each.car),
    );
    if (waiting.length > 0) {
        const readOpen = (side: Side) =>
            seatsPerSide -
            seated.filter((each) => each.side === side && !idle.includes(each))
                .length;
        const leaving = readLeavingBots({
            bots: readBots(step.world).flatMap(
                ({ bot }) => botSeats.find((each) => each.bot === bot) ?? [],
            ),
            waiting,
            open: {
                [Side.Orange]: readOpen(Side.Orange),
                [Side.Blue]: readOpen(Side.Blue),
            },
            peopleOn,
        });
        for (const bot of leaving) removeBot(step, bot);
        if (leaving.length > 0) return;
    }
    for (const { bot, side, seat } of botSeats) {
        const role = readBotRole(seat, peopleOn[side] > 0);
        if (bot.get(BotTrait)?.role !== role)
            setTrait(step, bot, BotTrait, { role });
    }
    if (waiting.length > 0) return;
    for (const { car, side, seat } of idle) {
        const bot = addBot(step, {
            role: readBotRole(seat, peopleOn[side] > 0),
            sign: readSideSign(side),
            skill:
                findMatchRoom(step.world)?.get(MatchRoomTrait)?.mode ===
                MatchMode.Private
                    ? readPrivateBotDriverSkill(
                          readPrivateMatch(step.world)?.botSkill,
                      )
                    : undefined,
        });
        if (!bot) return;
        //  The bot drives the seat's car, not the one its join gave it.
        for (const own of readPendingControlled(step, bot)) destroy(step, own);
        setTrait(step, car, SideTrait, { isFiller: false });
        takeWheel(step, bot, car);
    }
}

/** Holds the lobby's room from a platform move while a private match counts
 *  down or plays on its court, since a move would cut it, and lets it go
 *  at the result or however else the match ends. A queue's match needs no
 *  call: the platform holds its room. */
export function holdPrivateMatchRoom(step: AuthoritativeStep) {
    //  Null where no room runs the world, which has nothing to hold.
    if (readRoomId(step.world) === null) return;
    const phase = findMatchEntity(step.world)?.get(MatchTrait)?.phase;
    setRoomMovable(
        step,
        !isPrivateMatch(step.world) ||
            phase === undefined ||
            phase === MatchPhase.Off ||
            phase === MatchPhase.Over,
    );
}

/** Ends the lobby's own match: the record and the arrivals go, and the
 *  lobby's step finds no match and shows its menu. */
function closeInPlace(step: AuthoritativeStep, room: Entity) {
    sendBotsHome(step);
    readEach(step.world, arrivals, (_, player) =>
        removeTrait(step, player, ArrivalTrait),
    );
    destroy(step, room);
}

/** Whether the queue match has ended and the player can still choose
 *  a results action. Early leavers and players sent directly home do not
 *  read results. */
export function isCourtResultOpen(world: World, player: PlayerEntity): boolean {
    const room = findMatchRoom(world)?.get(MatchRoomTrait);
    const arrival = player.get(ArrivalTrait);
    const match = findMatchEntity(world)?.get(MatchTrait);
    return Boolean(
        room &&
        !room.isInPlace &&
        room.hasResult &&
        arrival &&
        !arrival.isLeaving &&
        arrival.homeRequest === 0 &&
        match?.phase === MatchPhase.Over,
    );
}

/** A player back at the results gets their own time to read them. A
 *  return already requested still belongs to the platform. */
export function setRejoinedResultsDeadline(
    step: AuthoritativeStep,
    player: PlayerEntity,
) {
    if (
        !isCourtResultOpen(step.world, player) ||
        readMatchResultsState(player).backToLobby.state !==
            MatchReturnState.Idle
    )
        return;
    setTrait(step, player, ArrivalTrait, {
        resultsReturnAtSeconds:
            readGameSeconds(step) + readAppliedTuning(step.world).resultSeconds,
    });
}

/** Runs each party's way back from the results. A leader's own press of
 *  Back to lobby returns every member still here, each through the same
 *  return as a press of the member's own, and once: a member it cannot
 *  take keeps the results. A member away is left to the return the room
 *  gives a player who comes back. */
function stepPartyReturns(step: AuthoritativeStep) {
    readEach(step.world, arrivals, ([arrival, connection], leader) => {
        if (!isPlayer(leader)) return;
        const { party, partyRequest } = arrival;
        if (arrival.partyReturn === PartyReturn.TakenAlong) {
            if (!isReturning(leader)) setPartyReturn(step, leader);
            return;
        }
        if (!arrival.isPartyLeader || !isCourtResultOpen(step.world, leader))
            return;
        if (connection.state !== ConnectionState.Connected) return;
        if (!isReturning(leader)) {
            setPartyReturn(
                step,
                leader,
                hasPartyHere(step.world, leader, party)
                    ? PartyReturn.Offered
                    : PartyReturn.None,
            );
            return;
        }
        //  A return already on its way answers its own request again.
        const own = returnMatchPlayer(step, leader);
        if (own.refusal !== null || own.request === partyRequest) return;
        setTrait(step, leader, ArrivalTrait, { partyRequest: own.request });
        if (!hasPartyHere(step.world, leader, party)) return;
        setPartyReturn(step, leader, PartyReturn.Taking);
        const name = readTrait(leader, PlayerTrait)?.name ?? "";
        readEach(step.world, arrivals, (_, member) => {
            if (
                !isPlayer(member) ||
                !isPartyMemberHere(step.world, member, { leader, party }) ||
                isReturning(member)
            )
                return;
            if (returnMatchPlayer(step, member).refusal === null)
                setPartyReturn(step, member, PartyReturn.TakenAlong, name);
        });
    });
}

function isReturning(player: PlayerEntity) {
    return (
        readMatchResultsState(player).backToLobby.state ===
        MatchReturnState.Returning
    );
}

/** Whether `member` is another player of the leader's party, connected and
 *  still at the results. */
function isPartyMemberHere(
    world: World,
    member: PlayerEntity,
    { leader, party }: { leader: PlayerEntity; party: string },
) {
    return (
        member !== leader &&
        member.get(ArrivalTrait)?.party === party &&
        readTrait(member, ConnectionTrait)?.state ===
            ConnectionState.Connected &&
        isCourtResultOpen(world, member)
    );
}

function hasPartyHere(world: World, leader: PlayerEntity, party: string) {
    let isHere = false;
    readEach(world, arrivals, (_, member) => {
        if (
            isPlayer(member) &&
            isPartyMemberHere(world, member, { leader, party })
        )
            isHere = true;
    });
    return isHere;
}

/** Writes what `player`'s results say about the party, on a change. */
function setPartyReturn(
    step: AuthoritativeStep,
    player: PlayerEntity,
    partyReturn = PartyReturn.None,
    partyLeaderName = "",
) {
    if (player.get(ArrivalTrait)?.partyReturn === partyReturn) return;
    setTrait(step, player, ArrivalTrait, { partyReturn, partyLeaderName });
}

const directReturns: PlayerEntity[] = [];

/** Returns arrivals outside the platform's results flow: early leavers
 *  and players in a contest ended without results. */
function sendHome(step: AuthoritativeStep, { leaversOnly = false } = {}) {
    const now = readGameSeconds(step);
    directReturns.length = 0;
    //  An unanswered return may still have moved the player: the refusal
    //  shows only to a player still here once the wait has passed.
    readEach(step.world, arrivals, ([arrival, connection], player) => {
        if (!isPlayer(player) || connection.state !== ConnectionState.Connected)
            return;
        if (leaversOnly && !arrival.isLeaving) return;
        if (arrival.homeAtSeconds > now) return;
        if (arrival.pendingRefusal !== "")
            setTrait(step, player, ArrivalTrait, {
                homeRefusal: arrival.pendingRefusal,
                pendingRefusal: "",
            });
        if (!arrival.isSentHome) directReturns.push(player);
    });
    if (directReturns.length === 0) return;
    const request = returnPlayers(step, directReturns);
    for (const player of directReturns)
        setTrait(step, player, ArrivalTrait, {
            isSentHome: true,
            homeRequest: request,
        });
    directReturns.length = 0;
}

/** The match's room system: stands the record, starts the match once it
 *  assembled, writes the result at the winning point, and at the match's
 *  end sends everyone back, or closes the lobby's own match. */
export function stepMatchRoom(step: AuthoritativeStep) {
    let room = findMatchRoom(step.world);
    if (!room && isRoomKind(step.world, roomKinds.match))
        room = spawn(step, { traits: [MatchRoomTrait] });
    if (!room) return;
    const record = room.get(MatchRoomTrait);
    if (!record) return;
    if (record.mode === MatchMode.Private) {
        const party = readLobbyParty(step.world);
        if (
            !party.members.some(
                (player) => !isOutOfPrivateContest(step.world, player),
            )
        ) {
            closePrivateInPlace(step, room);
            return;
        }
        if (record.phase === MatchRoomPhase.Playing)
            rememberPrivateSides(step, party.members);
    }
    if (record.phase === MatchRoomPhase.Assembling) {
        //  A leaver's refused way home is asked again before the match.
        if (!record.isInPlace) sendHome(step, { leaversOnly: true });
        assemble(step, room, record.isInPlace);
        return;
    }
    if (record.phase === MatchRoomPhase.Home) {
        sendExpiredPlayersHome(step);
        return;
    }
    keepBotSeats(step);
    if (!record.isInPlace) sendHome(step, { leaversOnly: true });
    const match = findMatchEntity(step.world)?.get(MatchTrait);
    if (match?.winner)
        writeResult(step, room, {
            winner: match.winner,
            orange: match.orange,
            blue: match.blue,
            isForfeit: match.isForfeit,
        });
    //  A match ends after its result, or with no winner where the
    //  creator's End match stopped it.
    const isDeadline =
        match?.phase === MatchPhase.Over &&
        !record.isInPlace &&
        readSecondsUntil(
            step,
            match.phaseAtSeconds +
                readEndSeconds(readAppliedTuning(step.world)),
        ) === 0;
    if (match?.phase !== MatchPhase.Off && !isDeadline) {
        if (!record.isInPlace) stepPartyReturns(step);
        return;
    }
    if (record.isInPlace) {
        if (record.mode === MatchMode.Private) closePrivateInPlace(step, room);
        else closeInPlace(step, room);
        return;
    }
    writeRoom(step, room, { phase: MatchRoomPhase.Home });
    sendExpiredPlayersHome(step);
}

/** The platform owns the results actions even after the timer expires.
 *  Keep the board open for a pending or refused return and a held arrival
 *  who can reconnect. Early leavers and an aborted contest have no results. */
function sendExpiredPlayersHome(step: AuthoritativeStep) {
    const match = findMatchEntity(step.world)?.get(MatchTrait);
    if (match?.phase !== MatchPhase.Over) {
        sendHome(step);
        sendBotsHome(step);
        return;
    }
    sendHome(step, { leaversOnly: true });
    let hasResultsPlayer = false;
    readEach(step.world, arrivals, ([arrival, connection], player) => {
        if (!isPlayer(player) || !isCourtResultOpen(step.world, player)) return;
        hasResultsPlayer = true;
        if (connection.state !== ConnectionState.Connected) return;
        if (readSecondsUntil(step, arrival.resultsReturnAtSeconds) > 0) return;
        if (!readMatchResultsState(player).isIdle) return;
        const timed = returnMatchPlayer(step, player);
        //  The timer returns its player alone: only a press takes a party.
        if (arrival.isPartyLeader && timed.refusal === null)
            setTrait(step, player, ArrivalTrait, {
                partyRequest: timed.request,
            });
    });
    stepPartyReturns(step);
    if (hasResultsPlayer) return;
    endMatch(step, { closeQueueResults: true });
    sendBotsHome(step);
}

/** Sends `player` home again on the player's own press of Try again,
 *  once the way home refused the player and no ask waits; false where
 *  none is owed. */
export function sendHomeAgain(step: AuthoritativeStep, player: PlayerEntity) {
    const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
    const arrival = player.get(ArrivalTrait);
    if (room?.phase !== MatchRoomPhase.Home && !arrival?.isLeaving)
        return false;
    if (!arrival || arrival.homeRefusal === "") return false;
    setTrait(step, player, ArrivalTrait, {
        ...arrival,
        homeRefusal: "",
        homeRequest: returnPlayers(step, [player]),
    });
    return true;
}

/** Takes `player` out of the private contest, or out of a public match
 *  before its result: home to the lobby, the car out of its seat at once, so Casual's
 *  seat takes a bot at the next point and a Ranked side plays on short,
 *  the player a leaver in the result. A queue match's room that still
 *  assembles takes the same leave: the assembly counts the player gone,
 *  Casual seats a bot there, and Ranked books its block. On the lobby's
 *  own court the match ends for the party, the leader's check being the
 *  caller's. False where no match plays or the player already left. */
export function leaveMatch(
    step: AuthoritativeStep,
    player: PlayerEntity,
): boolean {
    const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
    if (room?.mode === MatchMode.Private)
        return leavePrivatePlayer(step, player);
    //  Once the result is written, the match is over, and the way home
    //  waits for its rating.
    if (!room || !isLeaveOpen(room)) return false;
    //  A match the platform cancelled sends everyone back itself, and no
    //  player chose to leave it.
    if (
        room.phase === MatchRoomPhase.Assembling &&
        readMatch(step)?.cancelled != null
    )
        return false;
    if (room.isInPlace) return endMatch(step);
    const arrival = player.get(ArrivalTrait);
    if (!arrival || arrival.isLeaving) return false;
    if (room.phase === MatchRoomPhase.Assembling)
        blockRankedAssemblyLeave(step, player);
    else blockRankedAbandon(step, player);
    for (const car of readControlled(step.world, player, CarTrait))
        destroy(step, car);
    setTrait(step, player, ArrivalTrait, {
        ...arrival,
        isLeaving: true,
        isSentHome: true,
        homeRequest: returnPlayers(step, [player]),
    });
    return true;
}

/** Whether a public match takes Leave match now: while it plays, before
 *  its result, and while a queue match's room assembles. */
export function isLeaveOpen(
    room: Pick<MatchRoomRecord, "phase" | "isInPlace" | "hasResult">,
): boolean {
    if (room.hasResult) return false;
    return (
        room.phase === MatchRoomPhase.Playing ||
        (room.phase === MatchRoomPhase.Assembling && !room.isInPlace)
    );
}

/** Leaves the sender's private contest or ends the lobby's Casual result.
 *  Queue matches use the matches plugin's Back to lobby action. */
export function leaveResult(
    step: AuthoritativeStep,
    player: PlayerEntity,
): boolean {
    const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
    if (room?.mode === MatchMode.Private)
        return leavePrivatePlayer(step, player);
    const match = findMatchEntity(step.world)?.get(MatchTrait);
    return (
        room?.isInPlace === true &&
        room.phase === MatchRoomPhase.Playing &&
        room.hasResult &&
        match?.phase === MatchPhase.Over &&
        endMatch(step)
    );
}

/** How many times to retry a direct return that found a move under way. */
const homeRetries = 2;

/** Seconds an `unavailable` return, or a move under way, waits for the
 *  player to leave before the room acts again: past the platform's 15 s
 *  heartbeat that would show a move it made. */
const homeUnansweredSeconds = 30;

/** Apply the refusal to the player whose request it answers. If another
 *  move is under way, wait for it and retry if the player is still here.
 *  Wait before showing an unavailable answer in case the player moves.
 *  Show Try again for a settled refusal or once the retries run out. */
function refuseHome(
    step: AuthoritativeStep,
    request: number,
    playerId: string,
    reason: string,
) {
    const now = readGameSeconds(step);
    readEach(step.world, arrivals, ([arrival, connection], player) => {
        if (!isPlayer(player) || readPlayerId(player) !== playerId) return;
        if (arrival.homeRequest !== request) return;
        const isHere = connection.state === ConnectionState.Connected;
        //  Another move owns the seat, and the player leaves with it; one
        //  that never comes is asked again.
        const isMoving = reason === ReturnRefusal.AlreadyMoving;
        if (isMoving && isHere && arrival.homeTries < homeRetries)
            setTrait(step, player, ArrivalTrait, {
                ...arrival,
                isSentHome: false,
                homeAtSeconds: now + homeUnansweredSeconds,
                homeTries: arrival.homeTries + 1,
            });
        else if (reason === ReturnRefusal.Unavailable || isMoving)
            setTrait(step, player, ArrivalTrait, {
                ...arrival,
                homeAtSeconds: now + homeUnansweredSeconds,
                pendingRefusal: reason,
            });
        else
            setTrait(step, player, ArrivalTrait, {
                ...arrival,
                homeRefusal: reason,
            });
    });
}

/** Answers the rated result's report, and each player the way home
 *  refused, on that player alone. */
export function readMatchRoomAnswers(step: AuthoritativeStep) {
    const room = findMatchRoom(step.world);
    if (!room) return;
    readReportAnswers(step, room);
    for (const { record: answer } of readEvents(step, PlayersReturnedEvent))
        for (const { playerId, reason } of answer.refused)
            refuseHome(step, answer.request, playerId, reason);
}

/** Leave and Back each take their sender out of the private contest.
 *  A rematch can change the referee phase while the command is in flight. */
function leavePrivatePlayer(
    step: AuthoritativeStep,
    player: PlayerEntity,
): boolean {
    const record = findPrivateMatch(step.world);
    const kept = record?.get(PrivateMatchTrait);
    const arrival = player.get(ArrivalTrait);
    if (
        !record ||
        !kept ||
        !arrival ||
        arrival.isLeaving ||
        isOutOfPrivateContest(step.world, player) ||
        !readLobbyParty(step.world).members.includes(player)
    )
        return false;
    writePrivateMatch(step, {
        record,
        change: {
            leftPlayerIds: [...kept.leftPlayerIds, readPlayerId(player)],
        },
    });
    for (const car of readControlled(step.world, player, CarTrait))
        destroy(step, car);
    setTrait(step, player, ArrivalTrait, { ...arrival, isLeaving: true });
    return true;
}

/** Keep each human's actual side for the leader's next rematch. */
function rememberPrivateSides(
    step: AuthoritativeStep,
    members: readonly PlayerEntity[],
) {
    const record = findPrivateMatch(step.world);
    const kept = record?.get(PrivateMatchTrait);
    if (!record || !kept) return;
    let sides: Record<string, Side> | undefined;
    for (const player of members) {
        const side = readControlled(step.world, player, CarTrait)[0]?.get(
            SideTrait,
        )?.side;
        const id = readPlayerId(player);
        if (side && kept.sideByPlayerId[id] !== side) {
            sides ??= { ...kept.sideByPlayerId };
            sides[id] = side;
        }
    }
    if (sides)
        writePrivateMatch(step, { record, change: { sideByPlayerId: sides } });
}

/** Begin a new private game in the same contest room. */
export function rematchPrivateInPlace(
    step: AuthoritativeStep,
    party: readonly PlayerEntity[],
) {
    const room = findMatchRoom(step.world);
    if (!room) return;
    endMatch(step);
    sendBotsHome(step);
    readEach(step.world, arrivals, (_, player) =>
        removeTrait(step, player, ArrivalTrait),
    );
    setTrait(step, room, MatchRoomTrait, {
        ...newMatchRoom(),
        mode: MatchMode.Private,
        isInPlace: true,
    });
    for (const player of party)
        addOrSetTrait(step, player, ArrivalTrait, newArrival(""));
}

/** Where a closed private contest takes the party. */
export enum PrivateClose {
    /** The home, the setup's sides and bot skill cleared: the leader's
     *  Leave, the last human's departure, or a match ended with no
     *  winner. */
    Home = "home",
    /** The private setup with its sides and bot skill kept, every member
     *  back on a seat: the board's Back to lobby. */
    Setup = "setup",
}

/** Ends the private contest on the lobby's own court and takes the party
 *  to `to`. */
export function closePrivateInPlace(
    step: AuthoritativeStep,
    room: Entity,
    to: PrivateClose = PrivateClose.Home,
) {
    endMatch(step);
    closeInPlace(step, room);
    restorePrivateTuning(step);
    const record = findPrivateMatch(step.world);
    const kept = record?.get(PrivateMatchTrait);
    const isToSetup = to === PrivateClose.Setup;
    if (record && kept)
        writePrivateMatch(step, {
            record,
            change: {
                contestEpoch: kept.contestEpoch + 1,
                leftPlayerIds: [],
                ...(isToSetup
                    ? {}
                    : {
                          sideByPlayerId: {},
                          botSkill: PrivateBotSkill.Standard,
                      }),
            },
        });
    const activity = findPracticeActivity(step.world);
    if (activity) {
        advanceRepEpoch(step, activity);
        setPracticeActivity(step, activity, {
            activity: PracticeActivity.Open,
            endReason: ActivityEndReason.Exit,
        });
    }
    const lobby = findLobby(step.world);
    if (lobby)
        setTrait(step, lobby, LobbyTrait, {
            view: isToSetup ? LobbyView.PrivateSetup : LobbyView.Menu,
            parkedFor: "",
        });
    const tuning = readAppliedTuning(step.world);
    for (const player of readLobbyParty(step.world).members) {
        if (readPendingControlled(step, player).length > 0) continue;
        const spot = findFreeCarSpot(step.world, {
            x: tuning.practiceSpawnX,
            z: tuning.practiceSpawnZ,
        });
        takeWheel(
            step,
            player,
            spawnCar(
                step,
                { ...spot, yaw: facingBlueYaw, court: sharedCourt },
                tuning,
            ),
        );
    }
}
