import { readPlayerCourt, sharedCourt } from "../arena/courts";
import {
    ConnectionNotice,
    ConnectionState,
    ConnectionTrait,
    isPlayer,
    PlayerTrait,
    PrivateRoomInvitePermission,
    RoomStatus,
    type RoomState,
    type PlayerId,
    type PrivateRoom,
    useMenu,
    usePlayer,
    usePrivateRoom,
    usePrivateRoomMemberNames,
    useQueryFirst,
    useRoom,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    QueueJoinRefusal,
    readControlled,
    readPlayerId,
    readRoomSeconds,
    readTrait,
    sendCommand,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CarTrait } from "../car/car";
import { lessonSequence } from "../practice/activity";
import { sendCourtCommand } from "../practice/courtSender";
import { drills } from "../practice/drills";
import {
    Onboarding,
    practiceProgress,
    PracticeProgressTrait,
} from "../practice/progress";
import { modeWords, plateWords } from "./homeContent";
import {
    HomeMode,
    isFirstRunShown,
    isInviteHeld,
    LearnPress,
    readHomeColumn,
    readLearnPress,
    readSearchWaitSeconds,
    type HomeColumn,
    type HomeFacts,
    type HomeRank,
} from "./homeModes";
import { usePartySheets } from "../hud/party/partyVerbs";
import { useInvite } from "./invite";
import { noteMemberNames, readPartyRoster, RosterPlace } from "./partyRoster";
import { lobbies, LobbyTrait } from "./lobby";
import { readMemberCardState, type MemberCard } from "./memberCard";
import { useLobbyParty } from "./party";
import { readIsWaitingForNextSearch, readPlate, type Plate } from "./plates";
import { PublicRankTrait, RankTrait } from "./rank";
import {
    describeRank,
    describeRankBadge,
    placementsRequired,
    RankTier,
} from "./rankDisplay";
import { SearchState } from "./search";
import {
    clearSearchIntent,
    IntentStep,
    noteRoomCancel,
    pressCancel,
    readIntentStep,
    useSearchIntent,
} from "./searchIntent";
import {
    readSearchEndNotice,
    readSearchEndPlay,
    readSearchStrip,
    readTicketNames,
    type SearchEndFacts,
    type StripView,
} from "./searchStrip";
import { useArrivals, useSearchSeconds } from "./useLobbyMenu";
import { roomKinds } from "../room";

//  The home's behaviour, apart from its look: the lobby's replicated state
//  read into the facts `homeModes`, `searchStrip` and `plates` decide on,
//  and the one press each button sends. `hud/home/` draws it.

/** Where this page's link to the lobby's room stands. */
export enum HomeLink {
    /** No welcome yet: the first load. */
    Connecting = "connecting",
    Connected = "connected",
    /** The room handed the player off or the app closed this page. */
    Leaving = "leaving",
    /** The room went quiet or away, and the socket tries it again. */
    Lost = "lost",
}

/** A press on the home that is not a mode. */
export enum HomeAction {
    Invite = "invite",
    /** The Party button opens friends and invites. */
    Friends = "friends",
    /** The count opens the current party's roster. */
    Party = "party",
    CancelSearch = "cancel-search",
    /** The first-run prompt's primary: the lesson. */
    StartLesson = "start-lesson",
    /** The first-run prompt's secondary. */
    SkipFirstRun = "skip-first-run",
    Settings = "settings",
    Retry = "retry",
}

/** One member of the party, with the car the room parked for them. */
export interface HomeMember {
    id: string;
    /** The member's player entity, whose voice the card mutes and the
     *  plate marks; null where the page draws none, as in a still. */
    player: PlayerEntity | null;
    car: Entity | null;
    isPracticing?: boolean;
    /** In another room, such as a match still running: their spot stays
     *  taken with their name, and no car. */
    isAbsent?: boolean;
    isArriving: boolean;
    plate: Plate;
    /** What the member's card shows. */
    card: MemberCard;
    isYou: boolean;
}

/** Everything the home draws, and its presses. */
export interface HomeModel {
    facts: HomeFacts;
    link: HomeLink;
    column: HomeColumn;
    strip: StripView | null;
    members: readonly HomeMember[];
    /** The party strip's Invite slot, null where this player cannot
     *  invite now, such as in a full lobby. */
    invite: { isEnabled: boolean } | null;
    isFirstRunShown: boolean;
    learnPress: LearnPress;
    /** Why the last search ended, as a sentence, or null. */
    endNotice: string | null;
    /** Identifies the refused press even if the next press gets the same answer. */
    signInAttemptSeconds?: number;
    /** The Play `endNotice` asks the leader to press, which the focus
     *  takes once, or null. */
    endPlay: HomeMode | null;
    /** A sentence from the last press, such as a failed invite, or null. */
    notice: string | null;
    pressMode: (mode: HomeMode) => void;
    press: (action: HomeAction) => void;
}

/** Starts Learn to play at its first step, as the mode's button and the
 *  first-run prompt's Start both send it. */
export function startFirstLesson(world: World) {
    return sendCourtCommand(world, drills.commands.startLesson, {
        lessonId: lessonSequence[0],
    });
}

/** The room's status as the home reads it. */
export function readHomeLink({
    status,
    notice,
}: Pick<RoomState, "status" | "notice">): HomeLink {
    switch (status) {
        case RoomStatus.Joined:
            return HomeLink.Connected;
        case RoomStatus.Reconnecting:
        case RoomStatus.Rejoining:
            return HomeLink.Lost;
        case RoomStatus.Closed:
            // Either side can close first during a transfer. The page
            // closes quietly and the room sends Moved.
            return !notice || notice.kind === ConnectionNotice.Moved
                ? HomeLink.Leaving
                : HomeLink.Lost;
        default:
            return HomeLink.Connecting;
    }
}

/** Ranked's line's facts from the player's own rank. */
function readHomeRank(
    rank:
        | { isRatingAvailable: boolean; ordinal: number; matchesPlayed: number }
        | undefined,
): HomeRank {
    if (!rank?.isRatingAvailable) return { kind: "unavailable" };
    if (rank.matchesPlayed === 0) return { kind: "new" };
    if (rank.matchesPlayed < placementsRequired)
        return { kind: "placements", played: rank.matchesPlayed };
    return { kind: "placed", label: describeRank(rank) };
}

/** The party's members' cars and badges, as one value that changes when
 *  any of them does. */
function readMemberCars(world: World, members: readonly PlayerEntity[]) {
    return members.map((player) => ({
        car: readControlled(world, player, CarTrait)[0] ?? null,
        isPracticing: readPlayerCourt(player).court !== sharedCourt,
        name: readTrait(player, PlayerTrait)?.name ?? "",
        tier: readTrait(player, PublicRankTrait)?.tier,
        division: readTrait(player, PublicRankTrait)?.division ?? null,
        isAway:
            readTrait(player, ConnectionTrait)?.state === ConnectionState.Held,
        holdEndAtSeconds:
            readTrait(player, ConnectionTrait)?.holdEndAtSeconds ?? null,
    }));
}

/** The home's model for this page. */
/** Whether the player whose id is `player` may invite from the home: in a
 *  public room, and in a private lobby its leader as the platform holds
 *  it, or anyone inside while it lets everyone invite, as the platform
 *  checks at the send. */
export function mayInviteFromHome(
    privateRoom: PrivateRoom | null,
    player: PlayerId,
): boolean {
    return (
        privateRoom === null ||
        privateRoom.leaderPlayerId === player ||
        privateRoom.invitePermission === PrivateRoomInvitePermission.Members
    );
}

/** Whether the home offers the Invite plate: a place free in the lobby,
 *  a player who may invite (`mayInviteFromHome`), and no search under way,
 *  which a friend's arrival would end. */
export function isInviteOffered(facts: HomeFacts, mayInvite: boolean): boolean {
    return (
        facts.partySize < roomKinds.lobby.maxPlayers &&
        mayInvite &&
        !isInviteHeld(facts)
    );
}

/** A member in another room as the home shows them: their name and
 *  "Away" on a spot beside the parked cars, no car and no card. */
export function readAbsentMember(
    id: string,
    name: string,
    isLeader: boolean,
): HomeMember {
    return {
        id,
        player: null,
        car: null,
        isAbsent: true,
        isArriving: false,
        isYou: false,
        plate: {
            name,
            isLeader,
            line: plateWords.away,
            emblem: null,
            isMarked: false,
        },
        card: {
            name,
            tier: null,
            emblem: null,
            state: plateWords.away,
            isAway: false,
        },
    };
}

export function useHome(): HomeModel {
    const world = useWorld();
    const me = usePlayer();
    const party = useLobbyParty();
    const members = useMemo(() => party?.members ?? [], [party]);
    const partySize = party?.memberIds.length ?? 0;
    const leader = party?.leader ?? null;
    const isLeader = leader !== null && leader === me;
    const boundLeaderName = leader
        ? (readTrait(leader, PlayerTrait)?.name ?? "")
        : "";
    const lobby = useTrait(useQueryFirst(LobbyTrait), LobbyTrait);
    const rank = useTrait(me, RankTrait);
    const progress = useTrait(me, PracticeProgressTrait);
    const link = useRoom(readHomeLink);
    const invite = useInvite();
    const sheets = usePartySheets();
    const privateRoom = usePrivateRoom();
    //  The app's names for the party, away members' included.
    const appNames = usePrivateRoomMemberNames();
    const mayInvite =
        me !== undefined &&
        isPlayer(me) &&
        mayInviteFromHome(privateRoom, readPlayerId(me));
    const [notice, setNotice] = useState<string | null>(null);
    const [isFirstRunClosed, setIsFirstRunClosed] = useState(false);
    const memberIds = members.map((player) => readPlayerId(player));
    const myId = me !== undefined && isPlayer(me) ? readPlayerId(me) : "";
    const arriving = useArrivals(memberIds);
    const cars = useWorldRead(
        useCallback((read: World) => readMemberCars(read, members), [members]),
    );
    const searchAgainAt = lobby?.searchAgainAt ?? 0;
    const searchWaitSeconds = useWorldRead(
        useCallback(
            (read: World) =>
                readSearchWaitSeconds(searchAgainAt, readRoomSeconds(read)),
            [searchAgainAt],
        ),
    );
    //  Every member the party holds, those in another room included, so
    //  the spots, the count and the marks agree.
    const knownNames = noteMemberNames(
        memberIds.map((id, index) => [id, cars[index]?.name ?? ""] as const),
        appNames,
    );
    const roster = readPartyRoster({
        memberIds: party?.memberIds.length ? party.memberIds : memberIds,
        leaderId: party?.leaderId ?? null,
        bound: new Map(
            memberIds.map((id, index) => [
                id,
                {
                    name: cars[index]?.name ?? "",
                    isHeld: cars[index]?.isAway ?? false,
                    isPracticing: cars[index]?.isPracticing ?? false,
                },
            ]),
        ),
        knownNames,
    });
    const absent = roster.find((entry) => entry.place === RosterPlace.Absent);
    //  A leader in another room keeps the name this page saw for them.
    const leaderName =
        boundLeaderName ||
        (party?.leaderId ? (knownNames.get(party.leaderId) ?? "") : "");
    const isCancelPressed = useSearchIntent((state) => state.isCancelPressed);
    const search = lobby?.search ?? SearchState.Idle;
    const searchBeforeRef = useRef(search);
    useEffect(() => {
        if (
            readIntentStep(searchBeforeRef.current, search) === IntentStep.Clear
        )
            clearSearchIntent();
        searchBeforeRef.current = search;
    }, [search]);
    const elapsedSeconds = useSearchSeconds(
        search === SearchState.Searching,
        lobby?.searchSince ?? 0,
    );
    const queued = new Set((lobby?.queuedFor ?? "").split("\n"));
    const ticketNames = readTicketNames({
        memberIds,
        names: memberIds.map((_, index) => cars[index]?.name ?? ""),
        queued,
        myId,
    });
    const isLeaderQueued =
        party?.leaderId === null ||
        party?.leaderId === undefined ||
        queued.has(party.leaderId);
    const isSearchUnderWay =
        search === SearchState.Joining ||
        search === SearchState.Searching ||
        search === SearchState.Cancelling ||
        search === SearchState.Found;
    //  A member the search's ticket leaves out: a friend who came after
    //  the press.
    const newIndex = isSearchUnderWay
        ? memberIds.findIndex((id) => !queued.has(id))
        : -1;
    const awayIndex = cars.findIndex((car) => car.isAway);
    const awayHoldEnd = cars[awayIndex]?.holdEndAtSeconds ?? null;
    const awayHoldSeconds = useWorldRead(
        useCallback(
            (read: World) =>
                awayHoldEnd === null
                    ? 0
                    : readSearchWaitSeconds(awayHoldEnd, readRoomSeconds(read)),
            [awayHoldEnd],
        ),
    );
    const strip = readSearchStrip({
        search,
        queueName: lobby?.queueName ?? "",
        elapsedSeconds,
        isLeader,
        leaderName,
        partySize,
        newMemberName: newIndex >= 0 ? (cars[newIndex]?.name ?? "") : null,
        isCancelPressed,
        queuedNames: ticketNames,
        isQueued: queued.has(myId),
        isLeaderQueued,
    });
    const facts: HomeFacts = {
        partySize,
        isLeader,
        leaderName,
        isConnected: link === HomeLink.Connected,
        isLeaving: link === HomeLink.Leaving,
        hasQueueService: lobby?.hasQueueService ?? false,
        isSearching: isSearchUnderWay,
        isMatchFound: search === SearchState.Found,
        searchMode:
            lobby?.queueName === "ranked" ? HomeMode.Ranked : HomeMode.Casual,
        canCancelSearch: strip?.canCancel ?? false,
        awayName:
            awayIndex >= 0
                ? (cars[awayIndex]?.name ?? "")
                : absent !== undefined
                  ? (knownNames.get(absent.id) ?? modeWords.someMember)
                  : null,
        isAwayElsewhere: awayIndex < 0 && absent !== undefined,
        searchingNames:
            !isLeaderQueued && queued.has(myId) ? ticketNames : null,
        awayId: awayIndex >= 0 ? (memberIds[awayIndex] ?? null) : null,
        awayHoldSeconds,
        searchWaitSeconds,
        rankedBlockedSeconds: rank?.blockedSecondsLeft ?? 0,
        rank: readHomeRank(rank),
        onboarding: progress?.onboarding ?? Onboarding.None,
    };
    //  The room's cancel on a friend's arrival names the Play that searches
    //  together, kept for the home wherever the leader is when it ends.
    const roomCancelMode =
        strip !== null && !strip.canCancel ? strip.nextMode : null;
    useEffect(() => {
        if (roomCancelMode !== null) noteRoomCancel(roomCancelMode);
    }, [roomCancelMode]);

    const isRankedSearch = lobby?.queueName === "ranked";
    const searchEnd: SearchEndFacts = {
        partySize,
        isLeader,
        isCancelPressed,
        play: isRankedSearch ? modeWords.ranked : modeWords.casual,
        mode: isRankedSearch ? HomeMode.Ranked : HomeMode.Casual,
    };
    const boundIndex = new Map<string, number>(
        memberIds.map((id, index) => [id, index]),
    );
    const homeMembers: HomeMember[] = roster.map((entry) => {
        const index = boundIndex.get(entry.id);
        const player = index === undefined ? undefined : members[index];
        if (index === undefined || player === undefined)
            return readAbsentMember(entry.id, entry.name, entry.isLeader);
        const car = cars[index];
        const id = entry.id;
        // The page's own player arrives with the page, without a mark.
        const isArriving = player !== me && arriving.has(id);
        const badge = {
            tier: car?.tier ?? RankTier.Unavailable,
            division: car?.division ?? null,
        };
        const state = {
            isArriving,
            isWaitingForNextSearch: readIsWaitingForNextSearch({
                isSearchUnderWay,
                isQueued: queued.has(id),
                partySize,
            }),
            isAway: car?.isAway ?? false,
            isPracticing: car?.isPracticing ?? false,
        };
        return {
            id,
            player,
            card: {
                name: entry.name,
                tier: describeRankBadge(badge),
                emblem: badge.tier === RankTier.Unavailable ? null : badge.tier,
                state: readMemberCardState(state),
                isAway: state.isAway,
            },
            car: car?.car ?? null,
            isPracticing: car?.isPracticing ?? false,
            isArriving,
            isYou: player === me,
            plate: readPlate({
                name: entry.name,
                isYou: player === me,
                isLeader: entry.isLeader,
                badge,
                ...state,
            }),
        };
    });
    const pressMode = useCallback(
        (mode: HomeMode) => {
            setNotice(null);
            switch (mode) {
                case HomeMode.Casual:
                    void sendCommand(world, lobbies.commands.playCasual, {});
                    return;
                case HomeMode.Ranked:
                    void sendCommand(world, lobbies.commands.playRanked, {});
                    return;
                case HomeMode.Practice:
                    //  The home opens its Training page, whose pick sends
                    //  the room's commands.
                    return;
                case HomeMode.Private:
                    void sendCommand(
                        world,
                        lobbies.commands.openPrivateMatchSetup,
                        {},
                    );
                    return;
                case HomeMode.Learn:
                    //  The sheet is the view's own state; the lesson is the
                    //  room's.
                    void startFirstLesson(world);
                    return;
            }
        },
        [world],
    );
    const press = useCallback(
        (action: HomeAction) => {
            setNotice(null);
            switch (action) {
                case HomeAction.Invite:
                    void invite().then(setNotice);
                    return;
                case HomeAction.Friends:
                    void sheets.friends().then(setNotice);
                    return;
                case HomeAction.Party:
                    void sheets.party().then(setNotice);
                    return;
                case HomeAction.CancelSearch:
                    pressCancel();
                    void sendCommand(world, lobbies.commands.cancelSearch, {});
                    return;
                case HomeAction.StartLesson:
                    setIsFirstRunClosed(true);
                    void startFirstLesson(world);
                    return;
                case HomeAction.SkipFirstRun:
                    setIsFirstRunClosed(true);
                    void sendCommand(
                        world,
                        practiceProgress.commands.dismissOnboarding,
                        {},
                    );
                    return;
                case HomeAction.Settings:
                    useMenu.getState().openSettings();
                    return;
                case HomeAction.Retry:
                    //  ponytail: the engine gives a page no way to ask its
                    //  socket to try the room again now, so Retry reloads,
                    //  as the loading screen's own retry does.
                    window.location.reload();
                    return;
            }
        },
        [world, invite, sheets],
    );
    return {
        facts,
        link,
        column: readHomeColumn(facts),
        strip,
        members: homeMembers,
        invite: !isInviteOffered(facts, mayInvite)
            ? null
            : { isEnabled: link === HomeLink.Connected },
        isFirstRunShown: !isFirstRunClosed && isFirstRunShown(facts),
        learnPress: readLearnPress(facts),
        endNotice: readSearchEndNotice(search, searchEnd),
        signInAttemptSeconds:
            search === QueueJoinRefusal.SignInNeeded
                ? lobby?.searchSince
                : undefined,
        endPlay: readSearchEndPlay(search, searchEnd),
        notice,
        pressMode,
        press,
    };
}
