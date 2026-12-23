import {
    addOrSetTrait,
    ArrivalWay,
    addTrait,
    destroy,
    removeTrait,
    TransformTrait,
    readPendingControlled,
    readScheduledMove,
    ConnectionState,
    ConnectionTrait,
    createQuery,
    readFlight,
    defineCommand,
    defineEvent,
    integer,
    oneOf,
    definePlugin,
    defineSystem,
    defineTrait,
    emitEvent,
    entity,
    EventReplication,
    findParty,
    isInputIgnored,
    isPlayer,
    isQueueServiceConfigured,
    isTicketMatchFound,
    isRoomKind,
    joinQueue,
    kick,
    KickCause,
    leaveQueue,
    MatchFoundEvent,
    Phase,
    PlayerTrait,
    QueueJoinedEvent,
    QueueJoinRefusal,
    QueueLeftEvent,
    Reach,
    readArrival,
    readCommands,
    readControlled,
    readEach,
    readEvents,
    readPartyMemberIds,
    readPlayerId,
    readPlayerName,
    readPrivateRoom,
    readRoomSeconds,
    readTickets,
    readTrait,
    ReturnCause,
    Role,
    setIgnoreInput,
    setTrait,
    spawn,
    TicketEndedEvent,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type TicketId,
    type World,
} from "@spawnite/engine/core";
import {
    readEntityCourt,
    runInCourt,
    runOnSharedCourt,
    sharedCourt,
} from "../arena/courts";
import { matches } from "@spawnite/engine/matches";
import { Euler, Quaternion } from "three";
import { BallTrait, findBall, holdBall, readBallHold } from "../ball/ball";
import { CarTrait, facingBlueYaw, resetCar } from "../car/car";
import { casualQueue, rankedQueue, roomKinds } from "../room";
import {
    cancellingForPartyChange,
    decideLobbySearch,
    idleSearchPublication,
    idleOwnedSearch,
    isCancellable,
    isSearching,
    SearchState,
    type ReturnedClaim,
} from "./search";
import { isHeldForEnd } from "../rules/celebration";
import type { Tuning } from "../tuning/defaults";
import { preparePrivateTuning, readAppliedTuning } from "../tuning/tuning";
import {
    findLobby,
    LobbyTrait,
    LobbyView,
    isLobbyLeader,
    isLobbyMember,
} from "./lobbyRecord";
import { readLeaderMark } from "./partyLeader";
import { readLobbyParty } from "./party";
import {
    PrivateMatchRefusal,
    PrivateMatchTrait,
    PrivateBotSkill,
    MatchMode,
    writePrivateMatch,
    isOutOfPrivateContest,
    readPrivateMatch,
} from "./matchRoomRecord";
import { clearBots } from "../bots/botDrivers";
import { findMatchEntity, MatchTrait, MatchPhase } from "../rules/match";
import {
    findPracticeActivity,
    LessonTrait,
    readPracticeActivity,
    PracticeActivity,
    ActivityEndReason,
} from "../practice/activity";
import {
    advanceActivityId,
    advanceRepEpoch,
    endActiveAttempt,
    endPracticeCourts,
    setPracticeActivity,
} from "../practice/activityRoom";
import { drills } from "../practice/drills";
import { isMatchActive } from "../rules/matchState";
import { Side, SideTrait, TeamColorTrait } from "../rules/sides";
import {
    readColorAfterSetup,
    readSetupPaint,
    SetupPaintTrait,
} from "./setupPaint";
import { PublicRankTrait, RankTrait, showRanks } from "./rank";
import {
    closePrivateInPlace,
    PrivateClose,
    rematchPrivateInPlace,
    findMatchRoom,
    setRejoinedResultsDeadline,
    leaveMatch,
    leaveResult,
    isLeaveOpen,
    MatchRoomPhase,
    MatchRoomTrait,
    holdPrivateMatchRoom,
    openMatchInPlace,
    markLessonSetup,
    readMatchRoomAnswers,
    seatArrival,
    sendHomeAgain,
    stepMatchRoom,
} from "./matchRoom";

export { isSearching, SearchState } from "./search";
export { findLobby, LobbyTrait, LobbyView } from "./lobbyRecord";

//  The lobby: each party's own room, a menu over the practice court. Play
//  opens the player's own lobby, a private room, and its link and invites
//  bring the party in, so the party is everyone in the lobby's room. Its
//  leader presses Quick Play, Play Ranked, Practice and Back for the
//  party, as Rocket League's party leader does. Either Play queues the
//  party on its queue; the platform
//  matches it into a fresh match room and moves it there, and the match
//  room sends it back here at the end.

/** Why the room refused a lobby command. */
export enum LobbyRefusal {
    /** Only the party's leader starts a search or practice for the party. */
    NotLeader = "not-leader",
    /** Ranked needs a queue service to rate its match, and a room alone,
     *  as under `spawnite dev`, has none. */
    NeedsPlatform = "needs-platform",
    /** The party is searching or playing, so the command waits. */
    Busy = "busy",
    /** No search runs to cancel. */
    NotSearching = "not-searching",
    /** The queue takes a party of at most its `maxGroupSize`. */
    PartyTooLarge = "party-too-large",
    /** Only a player the match room sends home may ask again. */
    NotGoingHome = "not-going-home",
    /** The platform asked the party to wait before searching again. */
    TooSoon = "too-soon",
    /** A member's seat is held for a reconnect, and the search would
     *  queue the party without them. */
    MemberAway = "member-away",
    /** No match plays here for the player to leave, or the player already
     *  left it. */
    NotPlaying = "not-playing",
    /** No match's result shows for the player to leave, or the player
     *  already left it. */
    NotOnResult = "not-on-result",
    /** A leader cannot remove themselves. */
    IsSelf = "is-self",
    /** Remove names a player outside the party. */
    NotPartyMember = "not-party-member",
}

/** The lobby's search and command intent, as read by the room alone. */
export const LobbySearchTrait = defineTrait(
    "courtLobbySearch",
    idleOwnedSearch,
    { reach: Reach.Authority },
);

/** Published tickets and claims of both rooms, kept beside the lobby's intent. */
const LobbySearchPublicationTrait = defineTrait(
    "courtLobbySearchPublication",
    idleSearchPublication,
    { reach: Reach.Authority },
);

/** On each person in a lobby, for the room alone: whether a match
 *  found took the player, until the platform moves the player there. */
export const MemberTrait = defineTrait(
    "courtLobbyMember",
    { isMoving: false },
    { reach: Reach.Authority },
);

const members = createQuery(MemberTrait, ConnectionTrait);
const LobbyMemberSeatedEvent = defineEvent(
    "courtLobbyMemberSeated",
    undefined,
    {
        replication: EventReplication.AuthorityOnly,
    },
);

/** Metres between two parked cars' centres, side by side. */
export const menuCarSpacing = 3;

/** Where the `index`th of `count` parked cars stands behind the menu: side
 *  by side across the court at the practice spawn, facing the net. */
export function readMenuSpot(
    tuning: Pick<Tuning, "practiceSpawnX" | "practiceSpawnZ">,
    index: number,
    count: number,
) {
    return {
        x: tuning.practiceSpawnX,
        z: tuning.practiceSpawnZ + (index - (count - 1) / 2) * menuCarSpacing,
        yaw: facingBlueYaw,
    };
}

/** Seats a side holds in the private match's setup. */
export const privateSideSeats = 2;

/** Each seat of Orange's pair in the private match's setup, mirrored for
 *  Blue: metres from the net, and across the court toward the sideline
 *  the setup's shot looks from. Near the net, so a side-on shot holds both
 *  pairs large, and staggered, the front seat nearer the net and the
 *  shot, as the setup's wireframe draws each pair. Estimates for the look
 *  check. */
const privateSeats = [
    { fromNet: 1.8, across: 1.5 },
    { fromNet: 4.6, across: -1.5 },
] as const;

/** Where `side`'s car in `seat` waits in the private match's setup,
 *  turned from the net toward the sideline camera. Ghosts use the
 *  same pose, so taking an open seat leaves its silhouette in place. */
export function readPrivateSeatSpot(side: Side, seat: number) {
    const { fromNet, across } = privateSeats[seat] ?? privateSeats[0];
    const isOrange = side === Side.Orange;
    return {
        x: isOrange ? -fromNet : fromNet,
        z: across,
        yaw: (isOrange ? -1 : 1) * Math.PI * 0.69,
    };
}

/** The setup's seat a car stands on. */
export interface StandingSeat {
    side: Side;
    seat: number;
}

/** Each member's seat in the private setup, by id: a member keeps the
 *  seat of its side its car already stands on, so a switch or an arrival
 *  moves that car alone, and the rest take their side's free seats from
 *  the front in `order`, the party's join order. A member with no side has
 *  no seat. */
export function readPrivateSeats(
    order: readonly string[],
    sides: Readonly<Record<string, Side>>,
    standing: ReadonlyMap<string, StandingSeat> = new Map(),
    out = new Map<string, number>(),
): Map<string, number> {
    out.clear();
    takenSeats[Side.Orange].clear();
    takenSeats[Side.Blue].clear();
    for (const id of order) {
        const side = Object.hasOwn(sides, id) ? sides[id] : undefined;
        const at = standing.get(id);
        if (!side || at?.side !== side || takenSeats[side].has(at.seat))
            continue;
        out.set(id, at.seat);
        takenSeats[side].add(at.seat);
    }
    for (const id of order) {
        const side = Object.hasOwn(sides, id) ? sides[id] : undefined;
        if (!side || out.has(id)) continue;
        for (let seat = 0; seat < privateSideSeats; seat++)
            if (!takenSeats[side].has(seat)) {
                out.set(id, seat);
                takenSeats[side].add(seat);
                break;
            }
    }
    return out;
}

//  Scratch for the setup's seats, written in place each step.
const takenSeats = { [Side.Orange]: new Set<number>(), [Side.Blue]: new Set() };

/** Metres the ball stands clear over the net's top in the private
 *  setup. */
const setupBallClear = 0.5;

/** Where the ball waits in the private setup: still, over the net's
 *  centre, between the two sides. */
export function readSetupBallSpot(
    tuning: Pick<Tuning, "netHeight" | "ballRadius">,
) {
    return {
        x: 0,
        y: tuning.netHeight + tuning.ballRadius + setupBallClear,
        z: 0,
    };
}

/** What the room does with the ball as the lobby shows `view`. */
export enum SetupBallMove {
    /** Holds it still over the net's centre. */
    HoldOverNet = "hold-over-net",
    /** Takes it from over the net back to its Free play spot. */
    ReturnToFreePlay = "return-to-free-play",
}

/** The ball's move in `view`: the setup holds it over the net unless it
 *  already waits there, and the menu takes back a ball the setup holds
 *  there, never one in play that passes the spot. */
export function readSetupBallMove({
    view,
    isHeld,
    isAtSetup,
}: {
    view: LobbyView;
    isHeld: boolean;
    isAtSetup: boolean;
}): SetupBallMove | null {
    const isWaiting = isHeld && isAtSetup;
    if (view === LobbyView.PrivateSetup)
        return isWaiting ? null : SetupBallMove.HoldOverNet;
    if (view === LobbyView.Menu && isWaiting)
        return SetupBallMove.ReturnToFreePlay;
    return null;
}

/** Holds the ball over the net's centre in the private setup, and on its
 *  Free play spot again under the menu. */
function holdSetupBall(step: AuthoritativeStep, view: LobbyView) {
    if (view !== LobbyView.PrivateSetup && view !== LobbyView.Menu) return;
    const ball = findBall(step.world);
    const flown = ball ? readFlight(step, ball) : null;
    if (!flown) return;
    const tuning = readAppliedTuning(step.world);
    const setup = readSetupBallSpot(tuning);
    const at = flown.position;
    const move = readSetupBallMove({
        view,
        isHeld: flown.isHeld,
        isAtSetup:
            Math.hypot(at.x - setup.x, at.y - setup.y, at.z - setup.z) <
            seatRoom,
    });
    if (move === SetupBallMove.HoldOverNet) holdBall(step, setup);
    else if (move === SetupBallMove.ReturnToFreePlay)
        holdBall(step, readBallHold(tuning));
}

/** Metres from a seat a parked car may stand and count as on it. */
const seatRoom = 0.25;

/** Radians a parked car may turn from its seat's facing and count as on
 *  it. */
const seatTurn = 0.2;

/** A car's place and turn, as its transform holds them. */
export interface SeatPose {
    position: { x: number; z: number };
    rotation: { x: number; y: number; z: number; w: number };
}

//  Each side's seats, read once.
const seatSides = [Side.Orange, Side.Blue] as const;
const seatSpots = {
    [Side.Orange]: [0, 1].map((seat) => readPrivateSeatSpot(Side.Orange, seat)),
    [Side.Blue]: [0, 1].map((seat) => readPrivateSeatSpot(Side.Blue, seat)),
};

//  Scratch for a car's heading.
const turn = new Quaternion();
const heading = new Euler();

/** The setup's seat a car at `pose` stands on, in its parked pose, or null
 *  for none. */
export function readStandingSeat(pose: SeatPose): StandingSeat | null {
    const { position, rotation } = pose;
    turn.set(rotation.x, rotation.y, rotation.z, rotation.w);
    const yaw = heading.setFromQuaternion(turn, "YXZ").y;
    for (const side of seatSides)
        for (let seat = 0; seat < privateSideSeats; seat++) {
            const spot = seatSpots[side][seat] ?? readPrivateSeatSpot(side, 0);
            const off = Math.atan2(
                Math.sin(yaw - spot.yaw),
                Math.cos(yaw - spot.yaw),
            );
            if (
                Math.hypot(position.x - spot.x, position.z - spot.z) <
                    seatRoom &&
                Math.abs(off) < seatTurn
            )
                return { side, seat };
        }
    return null;
}

/** Parks each member's car on its seat of its chosen side in the private
 *  setup, a member whose seat waits for a reconnect included, moving only
 *  a car off its seat. */
function parkPrivateSeats(
    step: AuthoritativeStep,
    members: readonly PlayerEntity[],
) {
    const sides = readPrivateMatch(step.world)?.sideByPlayerId ?? {};
    seatCars.clear();
    seatStanding.clear();
    seatOrder.length = 0;
    for (const player of members) {
        const id = readPlayerId(player);
        seatOrder.push(id);
        const [car] = readControlled(step.world, player, CarTrait);
        if (!car) continue;
        seatCars.set(id, car);
        const pose = readTrait(car, TransformTrait);
        const seat = pose ? readStandingSeat(pose) : null;
        if (seat) seatStanding.set(id, seat);
    }
    readPrivateSeats(seatOrder, sides, seatStanding, seatsNow);
    for (const [id, seat] of seatsNow) {
        const car = seatCars.get(id);
        const side = sides[id];
        const at = seatStanding.get(id);
        if (car && side && (at?.side !== side || at.seat !== seat))
            resetCar(step, car, readPrivateSeatSpot(side, seat));
    }
}

//  Scratch for the parking, written in place each step.
const seatCars = new Map<string, Entity>();
const seatStanding = new Map<string, StandingSeat>();
const seatOrder: string[] = [];
const seatsNow = new Map<string, number>();

const setupPaintedCars = createQuery(CarTrait, SetupPaintTrait);

/** Colours each of `members`' cars for its chosen side in the private
 *  setup, as a car outside a match's seat shows a side, and marks what it
 *  wrote so the setup gives the car's own colour back when it closes. */
function paintPrivateSides(
    step: AuthoritativeStep,
    members: readonly PlayerEntity[],
) {
    const sides = readPrivateMatch(step.world)?.sideByPlayerId ?? {};
    for (const player of members) {
        const id = readPlayerId(player);
        const side = Object.hasOwn(sides, id) ? sides[id] : undefined;
        for (const car of readControlled(step.world, player, CarTrait)) {
            if (!side) {
                clearSetupPaint(step, car);
                continue;
            }
            const mark = readSetupPaint(
                readTrait(car, TeamColorTrait)?.side,
                side,
                readTrait(car, SetupPaintTrait),
            );
            if (!mark) continue;
            addOrSetTrait(step, car, SetupPaintTrait, mark);
            addOrSetTrait(step, car, TeamColorTrait, { side });
        }
    }
}

/** Gives `car` the colour it showed before the setup painted it, and
 *  takes the setup's mark off. */
function clearSetupPaint(step: AuthoritativeStep, car: Entity) {
    const mark = readTrait(car, SetupPaintTrait);
    if (!mark) return;
    const color = readColorAfterSetup(
        readTrait(car, TeamColorTrait)?.side,
        mark,
    );
    removeTrait(step, car, SetupPaintTrait);
    if (color) addOrSetTrait(step, car, TeamColorTrait, { side: color });
    else if (car.has(TeamColorTrait)) removeTrait(step, car, TeamColorTrait);
}

/** Gives back each car's own colour once the setup closes, so the match
 *  seats the cars as it always has. */
function clearPrivateSides(step: AuthoritativeStep) {
    readEach(step.world, setupPaintedCars, (_, car) =>
        clearSetupPaint(step, car),
    );
}

//  Scratch, rebuilt each step.
const people: PlayerEntity[] = [];
/** The whole party, held members included, in join order: the menu's
 *  line, which the home frames whole. */
const partyLine: PlayerEntity[] = [];
/** The party's size for Casual's cap, a member the rejoin hold keeps
 *  counted, as the menu's slots count it. */
let partySize = 0;

/** Reads the plugin's party into its connected roster for the court and
 *  queue, retaining the whole membership count for the queue's guards.
 *  Returns the whole party, held members included, for the setup's seats. */
function readParty(step: AuthoritativeStep) {
    people.length = 0;
    const party = readLobbyParty(step.world);
    partySize = party.memberIds.length;
    partyLine.length = 0;
    partyLine.push(...party.members);
    for (const player of party.members)
        if (
            readTrait(player, ConnectionTrait)?.state ===
            ConnectionState.Connected
        )
            people.push(player);
    return party;
}

/** The lobby's people among `ids`, a member the rejoin hold keeps
 *  included: the players a ticket holds, whom a leave names. */
export function readQueuedPlayers(world: World, ids: ReadonlySet<string>) {
    const queued: PlayerEntity[] = [];
    readEach(world, members, (_, player) => {
        if (isPlayer(player) && ids.has(readPlayerId(player)))
            queued.push(player);
    });
    return queued;
}

/** Which lobby members still have a seat, connected or held. */
function readLobbyMembers(world: World): PlayerEntity[] {
    const seated: PlayerEntity[] = [];
    readEach(world, members, (_, player) => {
        if (isPlayer(player)) seated.push(player);
    });
    return seated;
}

/** The connected party's ids in join order: the roster a search plays. */
function readPartyKey(): string {
    return people.map((player) => readPlayerId(player)).join("\n");
}

/** The whole party's ids in join order, held members included, as the
 *  menu last parked them. */
function readParkedKey(): string {
    return partyLine.map((player) => readPlayerId(player)).join("\n");
}

/** Parks each of the party's cars on its menu spot, at rest, a member the
 *  rejoin hold keeps included, since the home frames every car. */
function parkCars(step: AuthoritativeStep, lobby: Entity) {
    const tuning = readAppliedTuning(step.world);
    setTrait(step, lobby, LobbyTrait, { parkedFor: readParkedKey() });
    partyLine.forEach((player, index) => {
        //  A member on a practice court of their own keeps driving it.
        if (readEntityCourt(player) !== sharedCourt) return;
        for (const car of readControlled(step.world, player, CarTrait))
            resetCar(step, car, readMenuSpot(tuning, index, partyLine.length));
    });
}

/** Holds each member's input at rest under the menu, and lets it go in
 *  practice and in the lobby's own match, writing only where it changes. */
function holdInputs(step: AuthoritativeStep, view: LobbyView) {
    const isPrivate =
        findMatchRoom(step.world)?.get(MatchRoomTrait)?.mode ===
        MatchMode.Private;
    for (const player of people) {
        //  The match's end holds the players on the lobby's own court too.
        //  A member on a practice court of their own is under no menu, and
        //  reads the match of that court.
        const court = readEntityCourt(player);
        const isHeld =
            (court === sharedCourt && view === LobbyView.Menu) ||
            view === LobbyView.PrivateSetup ||
            isOutOfPrivateContest(step.world, player) ||
            (isPrivate &&
                !readControlled(step.world, player, CarTrait).some((car) =>
                    car.has(SideTrait),
                )) ||
            runInCourt(step.world, court, () =>
                isHeldForEnd(step.world, player),
            );
        if (isInputIgnored(player) !== isHeld)
            setIgnoreInput(step, player, isHeld);
    }
}

/** The refusals of either Play, which share one path. Only Ranked needs
 *  a queue service. */
const searchRefusals = [
    LobbyRefusal.NotLeader,
    LobbyRefusal.NeedsPlatform,
    LobbyRefusal.Busy,
    LobbyRefusal.PartyTooLarge,
    LobbyRefusal.TooSoon,
    LobbyRefusal.MemberAway,
] as const;

/** Why a Play was refused. */
type SearchRefusal = (typeof searchRefusals)[number];

/** The queues the party searches, by the name a ticket gives its queue. */
const searchQueues = { casual: casualQueue, ranked: rankedQueue } as const;

/** Starts the party's search on `queueName`'s queue, or answers why it
 *  may not: the leader's check is the caller's. */
function startSearch(
    step: AuthoritativeStep,
    lobby: Entity,
    queueName: keyof typeof searchQueues,
    hasWaitingMember: boolean,
): SearchRefusal | null {
    const record = lobby.get(LobbyTrait);
    const queue = searchQueues[queueName];
    //  Read again at each press, so two presses of one step queue once.
    if (
        !record ||
        isSearching(record.search) ||
        record.view === LobbyView.Match ||
        record.view === LobbyView.PrivateSetup
    )
        return LobbyRefusal.Busy;
    if (queue === rankedQueue && !isQueueServiceConfigured(step))
        return LobbyRefusal.NeedsPlatform;
    if (readRoomSeconds(step.world) < record.searchAgainAt)
        return LobbyRefusal.TooSoon;
    if (partySize > queue.maxGroupSize) return LobbyRefusal.PartyTooLarge;
    if (partySize > people.length) return LobbyRefusal.MemberAway;
    if (hasWaitingMember) {
        setTrait(step, lobby, LobbyTrait, {
            search: QueueJoinRefusal.AlreadyQueued,
        });
        setTrait(step, lobby, LobbySearchTrait, {
            search: QueueJoinRefusal.AlreadyQueued,
        });
        return LobbyRefusal.Busy;
    }
    const { leader } = record;
    const request = joinQueue(step, people, queue, {
        attributes: {
            leader:
                leader && isPlayer(leader)
                    ? readLeaderMark(readPlayerId(leader))
                    : 0,
        },
    });
    //  The search's clock runs from the press until the list shows the
    //  ticket's own age.
    const started = {
        search: SearchState.Joining,
        searchSince: readRoomSeconds(step.world),
        queuedFor: readPartyKey(),
        queueName,
    };
    setTrait(step, lobby, LobbyTrait, started);
    //  The tickets proven ended, and a match that is over, stay known,
    //  since a lagging list can still show them.
    setTrait(step, lobby, LobbySearchTrait, {
        ...idleOwnedSearch,
        ...started,
        joinRequest: request,
        released: lobby.get(LobbySearchTrait)?.released ?? "",
    });
    return null;
}

/** Records the party's cancel, or answers false where no search is left
 *  to stop: one already cancelling, or a match found. */
function stopSearch(
    step: AuthoritativeStep,
    lobby: Entity,
    isPartyChanged = false,
): boolean {
    const searched = lobby.get(LobbySearchTrait);
    if (
        !searched ||
        !isCancellable(searched) ||
        lobby.get(LobbySearchPublicationTrait)?.hasOwnedFound
    )
        return false;
    if (lobby.get(LobbyTrait)?.search !== SearchState.Found)
        setTrait(step, lobby, LobbyTrait, { search: SearchState.Cancelling });
    setTrait(step, lobby, LobbySearchTrait, {
        search: isPartyChanged
            ? cancellingForPartyChange
            : SearchState.Cancelling,
    });
    return true;
}

/** Answers the lobby's commands, the leader's alone. */
function readLobbyCommands(
    step: AuthoritativeStep,
    lobby: Entity,
    hasWaitingMember: boolean,
) {
    const record = lobby.get(LobbyTrait);
    if (!record) return;
    const isLeader = (player: PlayerEntity) =>
        isLobbyLeader(step.world, player);
    //  Each Play command and the queue it searches.
    const searchPresses = [
        ["casual", lobbies.commands.playCasual],
        ["ranked", lobbies.commands.playRanked],
    ] as const;
    for (const [queueName, press] of searchPresses)
        for (const command of readCommands(step, press)) {
            const refusal = isLeader(command.player)
                ? startSearch(step, lobby, queueName, hasWaitingMember)
                : LobbyRefusal.NotLeader;
            if (refusal) command.refuse(refusal);
            else command.accept();
        }
    for (const command of readCommands(step, lobbies.commands.cancelSearch))
        if (!isLeader(command.player)) command.refuse(LobbyRefusal.NotLeader);
        //  A cancel under way, or a match found, cancels nothing more.
        else if (!stopSearch(step, lobby))
            command.refuse(LobbyRefusal.NotSearching);
        else command.accept();
    //  Practice and Back stay open while the party searches, as Rocket
    //  League's search follows the party into free play.
    for (const command of readCommands(step, lobbies.commands.practice)) {
        if (!isLeader(command.player)) command.refuse(LobbyRefusal.NotLeader);
        else if (
            record.view === LobbyView.Match ||
            record.view === LobbyView.PrivateSetup
        )
            command.refuse(LobbyRefusal.Busy);
        else {
            setTrait(step, lobby, LobbyTrait, { view: LobbyView.Practice });
            command.accept();
        }
    }
    for (const command of readCommands(step, lobbies.commands.backToMenu)) {
        const board = findPrivateBoard(step.world);
        if (!isLeader(command.player)) command.refuse(LobbyRefusal.NotLeader);
        else if (record.view === LobbyView.Match && board) {
            //  The leader's Leave on a private match's board takes the
            //  party home, as the setup's Leave does.
            closePrivateInPlace(step, board);
            command.accept();
        } else if (record.view === LobbyView.Match)
            command.refuse(LobbyRefusal.Busy);
        else {
            showMenu(step, lobby);
            command.accept();
        }
    }
}

/** Puts the party on the menu, its cars parked. */
function showMenu(step: AuthoritativeStep, lobby: Entity) {
    //  The shared court's attempt ends, judged, before the menu parks its
    //  cars, and the shared ball holds at rest so it cannot push parked cars
    //  off their stage spots or flash a prior flight on re-entry.
    runInCourt(step.world, sharedCourt, () => {
        // A delayed pack retry can arrive after Leave. Open drills keep
        // their activity on exit, so retire the old stamp explicitly.
        const activity = findPracticeActivity(step.world);
        if (
            activity &&
            lobby.get(LobbyTrait)?.view === LobbyView.Practice &&
            readPracticeActivity(step.world).activity === PracticeActivity.Open
        )
            advanceActivityId(step, activity);
        endActiveAttempt(step, ActivityEndReason.Exit);
        const ball = holdBall(
            step,
            readBallHold(readAppliedTuning(step.world)),
        );
        if (ball) setTrait(step, ball, BallTrait, { returnsToHold: true });
    });
    setTrait(step, lobby, LobbyTrait, { view: LobbyView.Menu });
    parkCars(step, lobby);
}

/** The sentence a removed player reads, naming the leader who removed
 *  them: the room's kick carries it to the player's page. */
export const partyWords = {
    removed: (leader: string) => `${leader} removed you from the party.`,
};

/** The leader a sentence names: the player's name, or the id where the
 *  player has none yet. */
function readLeaderName(player: PlayerEntity): string {
    return readPlayerName(player) || readPlayerId(player);
}

/** Whether the party's roster is not the leader's to change now: a found
 *  match or a scheduled move takes the party, or a match the queue made
 *  plays on the court. */
function isPartyHeld(step: AuthoritativeStep, lobby: Entity): boolean {
    if (
        lobby.get(LobbySearchPublicationTrait)?.hasOwnedFound ||
        lobby.get(LobbyTrait)?.search === SearchState.Found ||
        readScheduledMove(step.world) ||
        isMovingHere(step.world)
    )
        return true;
    const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
    return room !== undefined && room.mode !== MatchMode.Private;
}

/** Answers Remove, the leader's alone. The removed player is kicked from
 *  the lobby with the leader's sentence and lands in their own lobby, as a
 *  kick with no destination does in a private room. It bans nobody. A
 *  ticket that names the player ends as the kick settles, since the
 *  platform ends a ticket whose member leaves the room, `group-changed`. */
function answerPartyCommands(step: AuthoritativeStep) {
    const lobby = findLobby(step.world);
    if (!lobby) return;
    const privateRoom = readPrivateRoom(step.world);
    for (const command of readCommands(
        step,
        lobbies.commands.removePartyMember,
    )) {
        const target = command.payload.player;
        if (!isLobbyLeader(step.world, command.player))
            command.refuse(LobbyRefusal.NotLeader);
        else if (target === command.player) command.refuse(LobbyRefusal.IsSelf);
        else if (
            !isPlayer(target) ||
            findParty(step.world, target) !==
                findParty(step.world, command.player)
        )
            command.refuse(LobbyRefusal.NotPartyMember);
        else if (isPartyHeld(step, lobby)) command.refuse(LobbyRefusal.Busy);
        else {
            //  A lobby no player opened, as under `spawnite dev`, is no
            //  private room to remove the player from: a plain kick.
            kick(step, target, {
                message: partyWords.removed(readLeaderName(command.player)),
                ...(privateRoom !== null && { cause: KickCause.Removed }),
            });
            command.accept();
        }
    }
}

/** Applies the moving roster from the room's search decision. */
function markMoving(step: AuthoritativeStep, ids: ReadonlySet<string>) {
    readEach(step.world, members, ([member], player) => {
        if (!isPlayer(player)) return;
        const isMoving = ids.has(readPlayerId(player));
        if (member.isMoving !== isMoving)
            setTrait(step, player, MemberTrait, { isMoving });
    });
}

/** Whether a match is moving a player who still has a lobby seat. */
function isMovingHere(world: World): boolean {
    let isHere = false;
    readEach(world, members, ([member], player) => {
        if (isPlayer(player) && member.isMoving) isHere = true;
    });
    return isHere;
}

/** Reconciles the queue's word, then applies the room's decision. */
function readSearch(
    step: AuthoritativeStep,
    lobby: Entity,
    seated: readonly PlayerEntity[],
) {
    const shown = lobby.get(LobbyTrait);
    const owned = lobby.get(LobbySearchTrait);
    const publication = lobby.get(LobbySearchPublicationTrait);
    if (!shown || !owned || !publication) return false;
    const returnedTicketIds: TicketId[] = [];
    const returnedClaims: ReturnedClaim[] = [];
    for (const player of seated) {
        const arrival = readArrival(step, player);
        if (arrival?.by !== ArrivalWay.Return || arrival.ticketId === null)
            continue;
        if (arrival.returnCause === ReturnCause.Returned)
            returnedTicketIds.push(arrival.ticketId);
        else if (arrival.matchId !== null)
            returnedClaims.push({
                ticketId: arrival.ticketId,
                matchId: arrival.matchId,
            });
    }
    const decided = decideLobbySearch(
        { owned, publication },
        {
            nowSeconds: readRoomSeconds(step.world),
            isQueueless: !isQueueServiceConfigured(step),
            partyKey: readPartyKey(),
            memberIds: seated.map(readPlayerId),
            returnedTicketIds,
            returnedClaims,
            joins: readEvents(step, QueueJoinedEvent).map(({ record }) => ({
                request: record.request,
                reason: record.reason,
                ticketId: record.ticketId,
                retryAfterSeconds: record.retryAfterSeconds,
            })),
            leaves: readEvents(step, QueueLeftEvent).map(({ record }) => ({
                request: record.request,
                target: record.target
                    ? {
                          outcome: record.target.outcome,
                          claimCount: record.target.claimCount,
                      }
                    : null,
            })),
            founds: readEvents(step, MatchFoundEvent).map(({ record }) => ({
                ticketId: record.ticketId,
                matchId: record.matchId,
                claimCount: record.claimCount,
                queueName: record.queueName,
                playerIds: [...record.playerIds, ...record.waitingPlayerIds],
                isForeign: record.waitingPlayerIds.length > 0,
            })),
            ends: readEvents(step, TicketEndedEvent).map(({ record }) => ({
                ticketId: record.ticketId,
                reason: record.reason,
            })),
            tickets: readTickets(step)
                .filter((ticket) => ticket.queueName in searchQueues)
                .map((ticket) => ({
                    ...ticket,
                    isMatched: isTicketMatchFound(step, ticket),
                    waitingIds: ticket.waitingPlayerIds,
                })),
        },
    );
    if (decided.leave) {
        const { playerIds, target } = decided.leave;
        const players = readQueuedPlayers(step.world, new Set(playerIds));
        decided.owned.leaveRequest =
            "ticketId" in target
                ? leaveQueue(step, players, {
                      ticketId: target.ticketId as TicketId,
                  })
                : leaveQueue(step, players, target);
    }
    if (decided.playHere) {
        //  A match the lobby plays on its own court needs its whole party
        //  there, with no found match published first.
        endPracticeCourts(step, ActivityEndReason.MatchFound);
        //  The shared court's attempt ends, judged, before the view moves
        //  to the match.
        runInCourt(step.world, sharedCourt, () =>
            endActiveAttempt(step, ActivityEndReason.MatchFound),
        );
        setTrait(step, lobby, LobbyTrait, { view: LobbyView.Match });
        openMatchInPlace(step, { party: people });
    }
    markMoving(step, new Set(decided.movingIds));
    //  Write only changed authority records and the single lobby view.
    if (
        (Object.keys(decided.owned) as (keyof typeof owned)[]).some(
            (key) => decided.owned[key] !== owned[key],
        )
    )
        setTrait(step, lobby, LobbySearchTrait, decided.owned);
    if (
        (Object.keys(decided.publication) as (keyof typeof publication)[]).some(
            (key) => decided.publication[key] !== publication[key],
        )
    )
        setTrait(step, lobby, LobbySearchPublicationTrait, decided.publication);
    const searchAgainAt = decided.searchAgainAt ?? shown.searchAgainAt;
    const { search, queueName, queuedFor, searchSince } = decided.shown;
    if (
        search !== shown.search ||
        queueName !== shown.queueName ||
        queuedFor !== shown.queuedFor ||
        searchSince !== shown.searchSince ||
        searchAgainAt !== shown.searchAgainAt
    )
        setTrait(step, lobby, LobbyTrait, { ...decided.shown, searchAgainAt });
    return decided.hasWaitingMember;
}

/** The lobby's room system: stands the record, keeps the party's leader,
 *  answers the commands and the queue, and holds the cars under the
 *  menu. */
function stepLobby(step: AuthoritativeStep) {
    if (!isRoomKind(step.world, roomKinds.lobby)) return;
    const lobby =
        findLobby(step.world) ??
        spawn(step, {
            traits: [
                LobbyTrait,
                LobbySearchTrait,
                LobbySearchPublicationTrait,
                PrivateMatchTrait,
            ],
        });
    const party = readParty(step);
    const leader = party.leader;
    const seated = readLobbyMembers(step.world);
    if (
        seated.length === 0 &&
        lobby.get(LobbyTrait)?.view === LobbyView.Practice
    )
        setTrait(step, lobby, LobbyTrait, {
            view: LobbyView.Menu,
            parkedFor: "",
        });
    const hasWaitingMember = readSearch(step, lobby, seated);
    const arrivals = readEvents(step, LobbyMemberSeatedEvent);
    //  The search names its own player even if the lead has since passed.
    const searcher = lobby.get(LobbySearchTrait)?.queuedFor ?? "";
    if (arrivals.length > 0 && searcher !== "" && !searcher.includes("\n")) {
        const newFriends = people.filter(
            (player) =>
                readPlayerId(player) !== searcher &&
                arrivals.some(({ entity }) => entity === player),
        );
        // Held seats count toward the party that was already here.
        if (newFriends.length > 0 && partySize - newFriends.length === 1)
            stopSearch(step, lobby, true);
    }
    const record = lobby.get(LobbyTrait);
    if (record && record.leader !== leader)
        setTrait(step, lobby, LobbyTrait, { leader });
    //  For the menu, which cannot read the room's queue service.
    const hasQueueService = isQueueServiceConfigured(step);
    if (record && record.hasQueueService !== hasQueueService)
        setTrait(step, lobby, LobbyTrait, { hasQueueService });
    //  The lobby's own match closed its record as it ended: the menu
    //  parks the cars again where the match left them.
    if (record?.view === LobbyView.Match && !findMatchRoom(step.world))
        setTrait(step, lobby, LobbyTrait, {
            view: LobbyView.Menu,
            parkedFor: "",
        });
    readLobbyCommands(step, lobby, hasWaitingMember);
    const after = lobby.get(LobbyTrait);
    const view = after?.view ?? LobbyView.Menu;
    if (view === LobbyView.Menu && after?.parkedFor !== readParkedKey())
        parkCars(step, lobby);
    if (view === LobbyView.PrivateSetup) {
        parkPrivateSeats(step, party.members);
        paintPrivateSides(step, party.members);
    } else clearPrivateSides(step);
    holdSetupBall(step, view);
    holdInputs(step, view);
}

/** Answers each Leave match: the player's own in a match room, the
 *  leader's for the party on the lobby's own court. */
function answerLeaveMatch(step: AuthoritativeStep) {
    const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
    for (const command of readCommands(step, lobbies.commands.leaveMatch))
        if (!room || (room.mode !== MatchMode.Private && !isLeaveOpen(room)))
            command.refuse(LobbyRefusal.NotPlaying);
        else if (
            room.isInPlace &&
            room.mode !== MatchMode.Private &&
            !isLobbyLeader(step.world, command.player)
        )
            command.refuse(LobbyRefusal.NotLeader);
        else if (!leaveMatch(step, command.player))
            command.refuse(LobbyRefusal.NotPlaying);
        else command.accept();
}

/** Answers each Back to lobby from a match's result: the player's own in
 *  a match room, the leader's for the party on the lobby's own court. */
function answerLeaveResult(step: AuthoritativeStep) {
    const room = findMatchRoom(step.world)?.get(MatchRoomTrait);
    for (const command of readCommands(step, lobbies.commands.leaveResult))
        if (
            room?.isInPlace &&
            room.mode !== MatchMode.Private &&
            !isLobbyLeader(step.world, command.player)
        )
            command.refuse(LobbyRefusal.NotLeader);
        else if (!leaveResult(step, command.player))
            command.refuse(LobbyRefusal.NotOnResult);
        else command.accept();
}

/** Retain choices for current members and put newcomers on the smaller side. */
function readPrivateSides(
    ids: readonly string[],
    previous: Readonly<Record<string, Side>> = {},
) {
    const sides: Record<string, Side> = Object.create(null);
    const count = { [Side.Orange]: 0, [Side.Blue]: 0 };
    for (const id of ids) {
        const side = Object.hasOwn(previous, id) ? previous[id] : undefined;
        if (side && count[side] < 2) {
            sides[id] = side;
            count[side]++;
        }
    }
    for (const id of ids) {
        if (Object.hasOwn(sides, id)) continue;
        const side =
            count[Side.Blue] < count[Side.Orange] ? Side.Blue : Side.Orange;
        if (count[side] >= 2) break;
        sides[id] = side;
        count[side]++;
    }
    return sides;
}

function readPrivateBusy(
    step: AuthoritativeStep,
    lobby: Entity,
): PrivateMatchRefusal | null {
    const party = readLobbyParty(step.world);
    if (
        isSearching(lobby.get(LobbyTrait)?.search ?? SearchState.Idle) ||
        readTickets(step).length
    )
        return PrivateMatchRefusal.Searching;
    if (readScheduledMove(step.world) || isMovingHere(step.world))
        return PrivateMatchRefusal.Busy;
    if (
        party.memberIds.length !== party.members.length ||
        party.members.some(
            (player) =>
                readTrait(player, ConnectionTrait)?.state !==
                ConnectionState.Connected,
        )
    )
        return PrivateMatchRefusal.MemberAway;
    return null;
}

/** The match room of a private match whose board shows, the match over
 *  on the lobby's own court, or null. */
function findPrivateBoard(world: World): Entity | null {
    const room = findMatchRoom(world);
    const record = room?.get(MatchRoomTrait);
    return room &&
        record?.mode === MatchMode.Private &&
        record.isInPlace &&
        findMatchEntity(world)?.get(MatchTrait)?.phase === MatchPhase.Over
        ? room
        : null;
}

/** The lobby court is a single contest, with a generation on each start and end. */
function answerPrivateCommands(step: AuthoritativeStep) {
    const commands = lobbies.commands;
    const lobby = findLobby(step.world);
    for (const command of readCommands(step, [
        commands.openPrivateMatchSetup,
        commands.choosePrivateSide,
        commands.choosePrivateBotSkill,
        commands.startPrivateMatch,
        commands.endPrivateMatch,
    ])) {
        const kept = lobby?.get(PrivateMatchTrait);
        if (!lobby || !kept || !isLobbyMember(step.world, command.player)) {
            command.refuse(PrivateMatchRefusal.NotMember);
            continue;
        }
        const view = lobby.get(LobbyTrait)?.view;
        const party = readLobbyParty(step.world);
        const room = findMatchRoom(step.world);
        const mode = room?.get(MatchRoomTrait)?.mode;
        if (
            command.key !== "choosePrivateSide" &&
            !isLobbyLeader(step.world, command.player)
        ) {
            command.refuse(PrivateMatchRefusal.NotLeader);
            continue;
        }
        if (command.key === "openPrivateMatchSetup") {
            const busy = readPrivateBusy(step, lobby);
            if (busy) {
                command.refuse(busy);
                continue;
            }
            if (
                room ||
                isMatchActive(step.world) ||
                (view !== LobbyView.Menu && view !== LobbyView.Practice)
            ) {
                command.refuse(PrivateMatchRefusal.Busy);
                continue;
            }
            const fromLesson =
                party.memberIds.length === 1 &&
                runInCourt(step.world, readEntityCourt(command.player), () => {
                    const lesson = findPracticeActivity(step.world)?.get(
                        LessonTrait,
                    );
                    return (
                        readPracticeActivity(step.world).activity ===
                            PracticeActivity.Lesson &&
                        lesson?.endsAtTick != null
                    );
                });
            markLessonSetup(step.world, fromLesson ? command.player : null);
            //  The private match takes the whole party to the setup, out of
            //  each member's own practice court, as a party leader's private
            //  match pulls the party in.
            endPracticeCourts(step, ActivityEndReason.PrivateMatch);
            endActiveAttempt(step, ActivityEndReason.Exit);
            clearBots(step);
            writePrivateMatch(step, {
                record: lobby,
                change: { sideByPlayerId: readPrivateSides(party.memberIds) },
            });
            setTrait(step, lobby, LobbyTrait, {
                view: LobbyView.PrivateSetup,
                parkedFor: "",
            });
            command.accept();
        } else if (command.key === "choosePrivateBotSkill") {
            if (view !== LobbyView.PrivateSetup) {
                command.refuse(PrivateMatchRefusal.NotSetup);
                continue;
            }
            writePrivateMatch(step, {
                record: lobby,
                change: { botSkill: command.payload.botSkill },
            });
            command.accept();
        } else if (command.key === "choosePrivateSide") {
            if (view !== LobbyView.PrivateSetup) {
                command.refuse(PrivateMatchRefusal.NotSetup);
                continue;
            }
            const sides = readPrivateSides(
                party.memberIds,
                kept.sideByPlayerId,
            );
            const id = readPlayerId(command.player);
            const { side } = command.payload;
            if (
                Object.entries(sides).filter(
                    ([other, chosen]) => other !== id && chosen === side,
                ).length >= 2
            ) {
                command.refuse(PrivateMatchRefusal.SideFull);
                continue;
            }
            sides[id] = side;
            writePrivateMatch(step, {
                record: lobby,
                change: { sideByPlayerId: sides },
            });
            command.accept();
        } else {
            if (command.payload.expectedEpoch !== kept.contestEpoch) {
                command.refuse(PrivateMatchRefusal.StaleEpoch);
                continue;
            }
            if (command.key === "endPrivateMatch") {
                if (!room || mode !== MatchMode.Private) {
                    command.refuse(PrivateMatchRefusal.NoContest);
                    continue;
                }
                //  The board's Back to lobby: the party is back in the
                //  setup with its sides and bot skill.
                closePrivateInPlace(step, room, PrivateClose.Setup);
                command.accept();
                continue;
            }
            const busy = readPrivateBusy(step, lobby);
            if (busy) {
                command.refuse(busy);
                continue;
            }
            const rematch =
                mode === MatchMode.Private &&
                findMatchEntity(step.world)?.get(MatchTrait)?.phase ===
                    MatchPhase.Over;
            if (
                !rematch &&
                (view !== LobbyView.PrivateSetup ||
                    room ||
                    isMatchActive(step.world))
            ) {
                command.refuse(PrivateMatchRefusal.NotSetup);
                continue;
            }
            const { botSkill } = command.payload;
            // A leader who left can still rematch for those who stayed.
            // Their roster eligibility follows the same rule as every member.
            const eligible = party.members.filter(
                (player) => !kept.leftPlayerIds.includes(readPlayerId(player)),
            );
            if (!eligible.length || !preparePrivateTuning(step)) {
                command.refuse(PrivateMatchRefusal.Busy);
                continue;
            }
            const sides = readPrivateSides(
                eligible.map(readPlayerId),
                kept.sideByPlayerId,
            );
            writePrivateMatch(step, {
                record: lobby,
                change: {
                    sideByPlayerId: sides,
                    botSkill,
                    contestEpoch: kept.contestEpoch + 1,
                },
            });
            const activity = findPracticeActivity(step.world);
            if (activity) {
                //  The practice attempt ends, judged, before the match's.
                advanceRepEpoch(step, activity);
                setPracticeActivity(step, activity, {
                    activity: PracticeActivity.PrivateMatch,
                    endReason: ActivityEndReason.None,
                });
            }
            if (rematch) rematchPrivateInPlace(step, eligible);
            else
                openMatchInPlace(step, {
                    party: eligible,
                    mode: MatchMode.Private,
                });
            setTrait(step, lobby, LobbyTrait, { view: LobbyView.Match });
            command.accept();
        }
    }
    if (
        lobby &&
        (lobby.get(LobbyTrait)?.view === LobbyView.PrivateSetup ||
            (findMatchRoom(step.world)?.get(MatchRoomTrait)?.mode ===
                MatchMode.Private &&
                findMatchRoom(step.world)?.get(MatchRoomTrait)?.phase ===
                    MatchRoomPhase.Assembling))
    ) {
        const sides = readPrivateMatch(step.world)?.sideByPlayerId ?? {};
        const current = readPrivateSides(
            readLobbyParty(step.world).memberIds.filter(
                (id) =>
                    !readPrivateMatch(step.world)?.leftPlayerIds.includes(id),
            ),
            sides,
        );
        if (
            Object.keys(sides).length !== Object.keys(current).length ||
            Object.entries(current).some(([id, side]) => sides[id] !== side)
        )
            writePrivateMatch(step, {
                record: lobby,
                change: { sideByPlayerId: current },
            });
    }
}

const privateRefusals = Object.values(PrivateMatchRefusal);

/** The lobby and the match room's trip: the party, the menu's commands,
 *  the queue, the match room's roster and result, and the way home. */
export const lobbies = definePlugin(() => ({
    name: "lobbies",
    commands: {
        openPrivateMatchSetup: defineCommand({}, { refusals: privateRefusals }),
        choosePrivateSide: defineCommand(
            { side: oneOf(Side) },
            { refusals: privateRefusals },
        ),
        /** The leader's bot skill for the setup's empty seats, which
         *  every page shows; Start carries its own and wins. */
        choosePrivateBotSkill: defineCommand(
            { botSkill: oneOf(PrivateBotSkill) },
            { refusals: privateRefusals },
        ),
        startPrivateMatch: defineCommand(
            {
                botSkill: oneOf(PrivateBotSkill),
                expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER),
            },
            { refusals: privateRefusals },
        ),
        /** Closes a private match's board into the setup, its sides and
         *  bot skill kept: the leader's Back to lobby. */
        endPrivateMatch: defineCommand(
            { expectedEpoch: integer(0, Number.MAX_SAFE_INTEGER) },
            { refusals: privateRefusals },
        ),
        /** Queues the party for a 2v2 match, the game's cars in its empty
         *  seats: the leader's alone, for a party of up to two. */
        playCasual: defineCommand({}, { refusals: searchRefusals }),
        /** Ends the party's search: the leader's alone. */
        cancelSearch: defineCommand(
            {},
            { refusals: [LobbyRefusal.NotLeader, LobbyRefusal.NotSearching] },
        ),
        /** Queues the party for a rated 2v2 match of four players: the
         *  leader's alone, for a party of up to two, where a queue
         *  service runs. */
        playRanked: defineCommand({}, { refusals: searchRefusals }),
        /** Puts the party's cars on the court behind the menu, in free
         *  practice with the drills: the leader's alone. */
        practice: defineCommand(
            {},
            { refusals: [LobbyRefusal.NotLeader, LobbyRefusal.Busy] },
        ),
        /** Returns the party to the menu, its cars parked, from the
         *  practice, the private setup or a private match's board: the
         *  leader's alone. */
        backToMenu: defineCommand(
            {},
            { refusals: [LobbyRefusal.NotLeader, LobbyRefusal.Busy] },
        ),
        /** Asks the way home again for the player who presses it, after
         *  the platform refused it at the match's end. */
        goHome: defineCommand({}, { refusals: [LobbyRefusal.NotGoingHome] }),
        /** Takes the player who presses it out of a match that plays and
         *  home to the lobby; on the lobby's own court, the leader's
         *  alone, it ends the match for the party. */
        leaveMatch: defineCommand(
            {},
            { refusals: [LobbyRefusal.NotLeader, LobbyRefusal.NotPlaying] },
        ),
        /** Ends the result on the lobby's own court, the leader's alone. */
        leaveResult: defineCommand(
            {},
            { refusals: [LobbyRefusal.NotLeader, LobbyRefusal.NotOnResult] },
        ),
        /** Removes `player` from the lobby with the leader's sentence, to
         *  their own lobby, with no ban. Only the leader can remove a
         *  member. A ticket naming the member ends as the kick settles. */
        removePartyMember: defineCommand(
            { player: entity() },
            {
                refusals: [
                    LobbyRefusal.NotLeader,
                    LobbyRefusal.IsSelf,
                    LobbyRefusal.NotPartyMember,
                    LobbyRefusal.Busy,
                ],
            },
        ),
    },
    systems: [
        defineSystem({
            name: "lobby",
            phase: Phase.Rules,
            //  A validated setup or a found match beats a practice entry in
            //  the same tick.
            before: [drills.systems.drills],
            answers: [
                "playCasual",
                "cancelSearch",
                "playRanked",
                "practice",
                "backToMenu",
            ],
            run: runOnSharedCourt(stepLobby),
        }),
        defineSystem({
            name: "privateMatchCommands",
            phase: Phase.Rules,
            //  A validated setup or a found match beats a practice entry in
            //  the same tick.
            before: [drills.systems.drills],
            answers: [
                "openPrivateMatchSetup",
                "choosePrivateSide",
                "choosePrivateBotSkill",
                "startPrivateMatch",
                "endPrivateMatch",
            ],
            run: runOnSharedCourt(answerPrivateCommands),
        }),
        defineSystem({
            name: "partyCommands",
            phase: Phase.Rules,
            answers: ["removePartyMember"],
            run: runOnSharedCourt(answerPartyCommands),
        }),
        defineSystem({
            name: "ranks",
            phase: Phase.Rules,
            run: runOnSharedCourt(showRanks),
        }),
        defineSystem({
            name: "matchRoomAnswers",
            phase: Phase.Rules,
            run: runOnSharedCourt(readMatchRoomAnswers),
        }),
        defineSystem({
            name: "matchRoom",
            phase: Phase.Rules,
            after: [matches.systems.advance],
            run: runOnSharedCourt(stepMatchRoom),
        }),
        defineSystem({
            name: "privateMatchHold",
            phase: Phase.Rules,
            run: runOnSharedCourt(holdPrivateMatchRoom),
        }),
        defineSystem({
            name: "leaveMatch",
            phase: Phase.Rules,
            answers: ["leaveMatch"],
            run: runOnSharedCourt(answerLeaveMatch),
        }),
        defineSystem({
            name: "leaveResult",
            phase: Phase.Rules,
            answers: ["leaveResult"],
            run: runOnSharedCourt(answerLeaveResult),
        }),
        defineSystem({
            name: "goHome",
            phase: Phase.Rules,
            answers: ["goHome"],
            run: (step: AuthoritativeStep) => {
                for (const command of readCommands(
                    step,
                    lobbies.commands.goHome,
                ))
                    if (sendHomeAgain(step, command.player)) command.accept();
                    else command.refuse(LobbyRefusal.NotGoingHome);
            },
        }),
    ],
    onPlayerReady: ({ step, player }) => {
        if (readTrait(player, PlayerTrait)?.role === Role.Bot) return;
        addTrait(step, player, RankTrait);
        addTrait(step, player, PublicRankTrait);
        if (isRoomKind(step.world, roomKinds.lobby)) {
            addTrait(step, player, MemberTrait);
            const party = findParty(step.world, player);
            // A platform list can name a friend before their seat arrives.
            // In a local party an existing id means a replacement page.
            if (
                party === null ||
                readPrivateRoom(step.world)?.members != null ||
                !readPartyMemberIds(step.world, party).includes(
                    readPlayerId(player),
                )
            )
                emitEvent(step, LobbyMemberSeatedEvent, { entity: player });
            const view = findLobby(step.world)?.get(LobbyTrait)?.view;
            if (
                view === undefined ||
                view === LobbyView.Menu ||
                view === LobbyView.PrivateSetup
            )
                setIgnoreInput(step, player, true);
            else if (
                findMatchRoom(step.world)?.get(MatchRoomTrait)?.mode ===
                MatchMode.Private
            ) {
                seatArrival(step, player);
                if (isOutOfPrivateContest(step.world, player)) {
                    for (const car of readPendingControlled(step, player))
                        destroy(step, car);
                    setIgnoreInput(step, player, true);
                }
            }
        } else if (isRoomKind(step.world, roomKinds.match))
            seatArrival(step, player);
    },
    onPlayerReconnect: ({ step, player }) =>
        setRejoinedResultsDeadline(step, player),
}));
