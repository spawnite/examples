import {
    MatchMode,
    rankedQueueName,
    type MatchRoomRecord,
} from "./matchRoomRecord";
import { readPageLobbyView } from "./lobbyRecord";
import { readPrivateLeave } from "./privateLeave";
import {
    ConnectionState,
    ConnectionTrait,
    PlayerTrait,
    QueueJoinRefusal,
    readMatchAssembly,
    usePlayer,
    useQueryFirst,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    isPlayer,
    readControlled,
    readGameSeconds,
    readPlayerId,
    readTrait,
    sendCommand,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CarTrait } from "../car/car";
import { MatchResultTrait } from "../rules/result";
import {
    practiceSide,
    readColorSide,
    Side,
    SideTrait,
    TeamColorTrait,
} from "../rules/sides";
import { sideNames } from "../hud/teams";
import { modeWords } from "./homeContent";
import { useInvite } from "./invite";
import { useLobbyParty } from "./party";
import {
    isSearching,
    lobbies,
    LobbyTrait,
    LobbyView,
    SearchState,
} from "./lobby";
import { ArrivalTrait, MatchRoomPhase, MatchRoomTrait } from "./matchRoom";
import { RankTrait } from "./rank";
import {
    arrivalMarkSeconds,
    describeRating,
    describeSearchEnd,
    drillResetNoteSeconds,
    formatSearchTime,
    matchFoundSeconds,
    MenuAction,
    menuWords,
    rankedOfferSeconds,
    partySidePaints,
} from "./menuContent";
import { casualQueue } from "../room";
import { pressCancel } from "./searchIntent";
import { PracticeActivity, readPracticeActivity } from "../practice/activity";
import { sendCourtCommand } from "../practice/courtSender";
import {
    DrillKind,
    drills,
    readDrillKind,
    readDrillReset,
} from "../practice/drills";

//  The lobby menu's behaviour, apart from its look: what the menu shows in
//  each state and what each press sends. `hud/LobbyMenu.tsx` draws it.

/** What the screen over the court is. */
export enum MenuScreen {
    /** No menu: a match plays, or this room holds no lobby. */
    None = "none",
    /** The lobby's menu. */
    Menu = "menu",
    /** Practice, with Back. */
    Practice = "practice",
    /** The private match's setup, before its match. */
    PrivateSetup = "private-setup",
    /** In a match room before the match starts. */
    Assembling = "assembling",
    /** In a match room after the match, on the way home. */
    GoingHome = "going-home",
}

/** One of the party's four slots. */
export interface PartySlot {
    /** Null for an open slot. */
    name: string | null;
    paint: string;
    isLeader: boolean;
    isYou: boolean;
    /** Whether the player arrived a moment ago. */
    isArriving: boolean;
    /** Whether the player's connection dropped and the room holds the
     *  seat for a return: a search leaves the player out. */
    isAway: boolean;
}

/** Everything the menu's layout draws, and the one press it sends. */
export interface LobbyMenuModel {
    screen: MenuScreen;
    slots: readonly PartySlot[];
    isLeader: boolean;
    /** The leader's name, for "starts the match". */
    leaderName: string;
    /** The party's search: idle, or under way with its line for Play
     *  Casual's place, such as "Searching 0:12" or "Match found". */
    search: {
        isActive: boolean;
        canCancel: boolean;
        line: string | null;
        /** Whether the party searches Ranked, whose button the search
         *  then takes the place of. */
        isRanked: boolean;
        /** Whether a Ranked search runs past `rankedOfferSeconds`, so
         *  Quick Play tells the leader to cancel it for Quick Play. */
        offersCasual: boolean;
        /** Whether the search's ticket holds this player: one who came
         *  later, or was away at the press, waits for the next. */
        isMine: boolean;
    };
    isPartyFull: boolean;
    /** Whether the party is larger than either Play takes. */
    isPartyTooLarge: boolean;
    /** The name of a member whose seat waits for a reconnect, which holds
     *  either Play; null where everyone is here. */
    awayName: string | null;
    /** Whether the platform asked the party to wait before searching
     *  again. */
    isSearchWaiting: boolean;
    /** In a match room: whether the way home refused a player, who may
     *  try again. */
    isHomeRefused: boolean;
    /** A sentence on what went wrong last, or null. */
    notice: string | null;
    /** The last match's result as a line, or null before any. */
    lastMatch: string | null;
    /** The player's ranked badge or placement progress, such as "Gold III". */
    rating: string;
    /** Where the ranked match's rated result stands on the way home, such
     *  as how far it moved the player's rating, or null for a match that
     *  rates nobody. */
    ratingChange: string | null;
    /** The line under Leave match in the engine's menu, which says what
     *  leaving costs, or null where the player has no match to leave. */
    leaveMatch: string | null;
    /** The question Leave match asks first, `readLeaveAsk`, or null. */
    leaveAsk: string | null;
    /** Whether a queue service runs, which Ranked needs. */
    hasQueueService: boolean;
    /** Who left the last match early, as a line, or null for nobody. */
    leftEarly: string | null;
    /** In practice: the drill under way, and the name of another player
     *  whose press reset it in the last `drillResetNoteSeconds`, null
     *  otherwise, and the activity under way, a lesson or a flight course
     *  drawing its own screen; null off the practice court. */
    practice: {
        drill: DrillKind;
        resetByName: string | null;
        activity: PracticeActivity;
    } | null;
    press: (action: MenuAction) => void;
}

/** The party's slots: each person in the room, bots left out, in seat
 *  order, then the open slots up to four. */
export function readSlots(
    world: World,
    people: readonly PlayerEntity[],
    me: Entity | undefined,
    leader: Entity | null,
    arriving: ReadonlySet<string>,
): PartySlot[] {
    const slots: PartySlot[] = people.map((player) => ({
        name: readTrait(player, PlayerTrait)?.name ?? "",
        paint: partySidePaints[readCarSide(world, player)],
        isLeader: player === leader,
        isYou: player === me,
        isArriving: arriving.has(readPlayerId(player)),
        isAway:
            readTrait(player, ConnectionTrait)?.state === ConnectionState.Held,
    }));
    while (slots.length < casualQueue.maxGroupSize)
        slots.push({
            name: null,
            paint: partySidePaints[practiceSide],
            isLeader: false,
            isYou: false,
            isArriving: false,
            isAway: false,
        });
    return slots;
}

/** The side whose colour `player`'s car shows, as the car's view reads it. */
function readCarSide(world: World, player: PlayerEntity): Side {
    const car = readControlled(world, player, CarTrait)[0];
    return car
        ? readColorSide(
              readTrait(car, SideTrait),
              readTrait(car, TeamColorTrait),
          )
        : practiceSide;
}

/** Marks each person who joined since the party was last drawn, for
 *  `arrivalMarkSeconds` each: a friend arriving, or coming back, never
 *  the people already in when the page first drew the party, the first
 *  draw being the first that holds anyone. */
export function useArrivals(playerIds: readonly string[]): ReadonlySet<string> {
    const shownRef = useRef<ReadonlySet<string> | null>(null);
    //  When each mark goes, on the page's clock, by the person's id.
    const [marks, setMarks] = useState<ReadonlyMap<string, number>>(new Map());
    const ids = playerIds.join("\n");
    useEffect(() => {
        const now = new Set(ids === "" ? [] : ids.split("\n"));
        const shown = shownRef.current;
        shownRef.current = now;
        //  A page draws the party empty until the room's first word.
        if (shown === null || shown.size === 0) return;
        const fresh = [...now].filter((id) => !shown.has(id));
        if (fresh.length === 0) return;
        const endsAt = performance.now() + arrivalMarkSeconds * 1000;
        setMarks(
            (before) =>
                new Map([
                    ...before,
                    ...fresh.map((id): [string, number] => [id, endsAt]),
                ]),
        );
    }, [ids]);
    //  One timer for the next to go, from the marks alone, so an effect that
    //  runs again, as after an edit, still ends each on time.
    useEffect(() => {
        if (marks.size === 0) return;
        const timer = setTimeout(
            () => {
                const now = performance.now();
                setMarks(
                    (before) =>
                        new Map(
                            [...before].filter(([, endsAt]) => endsAt > now),
                        ),
                );
            },
            Math.min(...marks.values()) - performance.now(),
        );
        return () => clearTimeout(timer);
    }, [marks]);
    return useMemo(() => new Set(marks.keys()), [marks]);
}

/** The practice court's activity: open play, or a lesson or a course. */
function readActivityKind(world: World): PracticeActivity {
    return readPracticeActivity(world).activity;
}

/** The lobby menu's model for this page. */
export function useLobbyMenu(): LobbyMenuModel {
    const world = useWorld();
    const me = usePlayer();
    const party = useLobbyParty();
    const people = party?.members ?? [];
    const partySize = party?.memberIds.length ?? 0;
    const arriving = useArrivals(people.map((player) => readPlayerId(player)));
    const lobby = useTrait(useQueryFirst(LobbyTrait), LobbyTrait);
    const room = useTrait(useQueryFirst(MatchRoomTrait), MatchRoomTrait);
    const result = useTrait(useQueryFirst(MatchResultTrait), MatchResultTrait);
    const rank = useTrait(me, RankTrait);
    const invite = useInvite();
    const [notice, setNotice] = useState<string | null>(null);
    const leader = party?.leader ?? null;
    const isLeader = leader !== null && leader === me;

    const press = useCallback(
        (action: MenuAction) => {
            setNotice(null);
            //  The buttons a player may not press are off, so a refusal
            //  here only races a change the record already shows.
            switch (action) {
                case MenuAction.PlayCasual:
                    void sendCommand(world, lobbies.commands.playCasual, {});
                    return;
                case MenuAction.PlayRanked:
                    void sendCommand(world, lobbies.commands.playRanked, {});
                    return;
                case MenuAction.LeaveMatch:
                    void sendCommand(world, lobbies.commands.leaveMatch, {});
                    return;
                case MenuAction.Back:
                    void sendCommand(world, lobbies.commands.backToMenu, {});
                    return;
                case MenuAction.CancelSearch:
                    pressCancel();
                    void sendCommand(world, lobbies.commands.cancelSearch, {});
                    return;
                case MenuAction.GoHome:
                    void sendCommand(world, lobbies.commands.goHome, {});
                    return;
                case MenuAction.Invite:
                    void invite().then(setNotice);
                    return;
                case MenuAction.ResetDrill:
                    void sendCourtCommand(
                        world,
                        drills.commands.resetDrill,
                        {},
                    );
                    return;
            }
        },
        [world, invite],
    );

    const arrival = useTrait(me, ArrivalTrait);
    const leftPrivate = useIsPrivateLeaverOnMenu();
    const view = useWorldRead(readPageLobbyView);
    //  The room writes a match's mode once it starts, so a room still
    //  assembling knows Ranked by its queue.
    const isRankedQueue = useWorldRead(
        (read) => readMatchAssembly(read)?.queueName === rankedQueueName,
    );
    const isCancelled = useWorldRead(
        (read) => readMatchAssembly(read)?.cancelled != null,
    );
    const screen = readScreen({
        view: leftPrivate ? LobbyView.Menu : view,
        phase: room?.phase,
        isInPlace: room?.isInPlace ?? false,
        isLeaving: arrival?.isLeaving ?? false,
        hasHomeRequest: Boolean(arrival?.homeRequest),
    });
    const searchState = lobby?.search ?? SearchState.Idle;
    const roomSeconds = useWorldRead(readWholeRoomSeconds);
    const drill = useWorldRead(readDrillKind);
    const activity = useWorldRead(readActivityKind);
    const resetBy = useWorldRead(readDrillResetBy);
    const resetByName = useWorldRead(readDrillResetName);
    const resetAt = useWorldRead(readDrillResetAt);
    const elapsed = useSearchSeconds(
        searchState === SearchState.Searching,
        lobby?.searchSince ?? 0,
    );
    const myId = me && isPlayer(me) ? readPlayerId(me) : "";
    const isMine =
        myId !== "" && (lobby?.queuedFor ?? "").split("\n").includes(myId);
    const isJoiningMatch = useFoundBeat(
        isMine && searchState === SearchState.Found,
    );
    const isRanked = lobby?.queueName === "ranked";
    // A sign-in refusal belongs to the Play press on Home. It never
    // started a search that could follow the player into Practice.
    const searchEnd =
        searchState !== QueueJoinRefusal.SignInNeeded &&
        isSearchEnd(searchState)
            ? describeSearchEnd(
                  searchState,
                  isRanked ? "Play Ranked" : undefined,
              )
            : null;
    const homeRefusal = arrival?.homeRefusal ? menuWords.homeFailed : null;
    const lastMatch =
        result?.winner != null
            ? menuWords.lastMatch(
                  sideNames[result.winner],
                  result.orange,
                  result.blue,
                  result.isForfeit,
              )
            : null;
    return {
        screen,
        slots: readSlots(world, people, me, leader, arriving),
        isLeader,
        leaderName: leader ? (readTrait(leader, PlayerTrait)?.name ?? "") : "",
        search: {
            isActive: isSearching(searchState),
            canCancel:
                searchState !== SearchState.Cancelling &&
                searchState !== SearchState.Found,
            line: readSearchLine(searchState, elapsed, isJoiningMatch),
            isRanked,
            offersCasual:
                isRanked &&
                searchState === SearchState.Searching &&
                elapsed >= rankedOfferSeconds,
            isMine,
        },
        isPartyFull: partySize >= casualQueue.maxGroupSize,
        isPartyTooLarge: partySize > casualQueue.maxGroupSize,
        awayName:
            people
                .filter(
                    (player) =>
                        readTrait(player, ConnectionTrait)?.state ===
                        ConnectionState.Held,
                )
                .map(
                    (player) => readTrait(player, PlayerTrait)?.name ?? "",
                )[0] ??
            (partySize > people.length ? modeWords.someMember : null),
        isSearchWaiting: roomSeconds < (lobby?.searchAgainAt ?? 0),
        isHomeRefused: Boolean(arrival?.homeRefusal),
        notice: notice ?? searchEnd ?? homeRefusal,
        lastMatch,
        rating: menuWords.rating(rank?.isRatingAvailable ? rank : null),
        ratingChange: describeRating(
            room?.resultState ?? "",
            rank?.change ?? null,
        ),
        leaveMatch: readLeaveDetail({
            phase: room?.phase,
            isInPlace:
                (room?.isInPlace ?? false) && room?.mode !== MatchMode.Private,
            isLeader,
            isRanked: room?.mode === MatchMode.Ranked || isRankedQueue,
            isPrivate: room?.mode === MatchMode.Private,
            isCancelled,
            isLeaving: Boolean(leftPrivate || arrival?.isLeaving),
            hasResult: room?.hasResult ?? false,
            partySize,
        }),
        leaveAsk: readLeaveAsk(room, { isLeader, partySize }),
        hasQueueService: lobby?.hasQueueService ?? false,
        leftEarly:
            result && result.leftEarlyNames.length > 0
                ? menuWords.leftEarly(result.leftEarlyNames)
                : null,
        practice:
            screen === MenuScreen.Practice
                ? {
                      drill,
                      resetByName: readDrillResetNote({
                          resetBy,
                          myId,
                          resetAt,
                          now: roomSeconds,
                      })
                          ? resetByName
                          : null,
                      activity,
                  }
                : null,
        press,
    };
}

/** Whether `search` is the reason the last search ended, rather than a
 *  state of one. */
function isSearchEnd(search: string): boolean {
    return search !== SearchState.Idle && !isSearching(search);
}

/** Whether "Match found" has shown its beat: true `matchFoundSeconds`
 *  after `isFound` turns on, until it turns off. */
function useFoundBeat(isFound: boolean): boolean {
    const [isPast, setIsPast] = useState(false);
    useEffect(() => {
        if (!isFound) return;
        const timer = setTimeout(
            () => setIsPast(true),
            matchFoundSeconds * 1000,
        );
        //  A later find shows its own beat again.
        return () => {
            clearTimeout(timer);
            setIsPast(false);
        };
    }, [isFound]);
    return isFound && isPast;
}

/** The line in Quick Play's place while the party searches, or null: a
 *  found match reads "Match found", then "Joining match" once
 *  `isJoiningMatch` says its beat has shown. */
export function readSearchLine(
    search: string,
    seconds: number,
    isJoiningMatch = false,
): string | null {
    switch (search) {
        case SearchState.Joining:
            return menuWords.joining;
        case SearchState.Cancelling:
            return menuWords.cancelling;
        case SearchState.Searching:
            return menuWords.searching(formatSearchTime(seconds));
        case SearchState.Found:
            return isJoiningMatch ? menuWords.joiningMatch : menuWords.found;
        default:
            return null;
    }
}

/** Whole seconds the search has run, from its ticket's making on the
 *  room's clock, so a page that joins or reloads mid-search reads the
 *  same time. The span is floored, not each end of it. */
export function useSearchSeconds(isRunning: boolean, since: number): number {
    return useWorldRead((world) =>
        isRunning
            ? Math.max(0, Math.floor(readSteppedSeconds(world) - since))
            : 0,
    );
}

/** The id of the player whose press last reset the drill, "" for none. */
function readDrillResetBy(world: World): string {
    return readDrillReset(world)?.playerId ?? "";
}

/** The room second of that press, 0 before one. */
function readDrillResetAt(world: World): number {
    return readDrillReset(world)?.atSeconds ?? 0;
}

/** That player's name at the press, "" for none. */
function readDrillResetName(world: World): string {
    return readDrillReset(world)?.name ?? "";
}

/** The room's clock in whole seconds, at the step the page last ran:
 *  the stepped clock moves only with a step, so the read stays steady
 *  between frames. */
function readWholeRoomSeconds(world: World): number {
    return Math.floor(readSteppedSeconds(world));
}

/** The stepped clock in seconds, 0 before it runs. */
function readSteppedSeconds(world: World): number {
    const seconds = readGameSeconds(world);
    return Number.isFinite(seconds) ? seconds : 0;
}

/** Whether this page shows the lobby's menu over the court, where the
 *  practice's own screen stands aside. */
export function useIsMenuShown(): boolean {
    const view = useWorldRead(readPageLobbyView);
    const isLeaverOnMenu = useIsPrivateLeaverOnMenu();
    return (
        view === LobbyView.Menu ||
        view === LobbyView.PrivateSetup ||
        isLeaverOnMenu
    );
}

/** Whether this page's player left the private contest and so reads the
 *  lobby's menu. The party's leader who left reads the contest's results
 *  instead while the party waits for a choice. That way,
 *  the leader can start another match for the members who stayed. */
export function useIsPrivateLeaverOnMenu(): boolean {
    return usePrivateLeave().isOnMenu;
}

/** The same decision for the menu, the results and the court's sounds. */
export function usePrivateLeave() {
    return useWorldRead(readPrivateLeave);
}

/** Whether the practice panel names the player whose press reset the
 *  drill at `resetAt`: another player's, for `drillResetNoteSeconds`, so
 *  a member whose car moved sees why. */
export function readDrillResetNote({
    resetBy,
    myId,
    resetAt,
    now,
}: {
    resetBy: string;
    myId: string;
    resetAt: number;
    now: number;
}): boolean {
    return (
        resetBy !== "" &&
        resetBy !== myId &&
        now - resetAt < drillResetNoteSeconds
    );
}

interface ScreenOptions {
    view: LobbyView | undefined;
    phase: MatchRoomPhase | undefined;
    isInPlace: boolean;
    isLeaving: boolean;
    hasHomeRequest: boolean;
}

/** The screen for the lobby's view and the match room's phase. */
export function readScreen({
    view,
    phase,
    isInPlace,
    isLeaving,
    hasHomeRequest,
}: ScreenOptions): MenuScreen {
    if (phase !== undefined && !isInPlace) {
        if ((phase === MatchRoomPhase.Home && hasHomeRequest) || isLeaving)
            return MenuScreen.GoingHome;
        if (phase === MatchRoomPhase.Assembling) return MenuScreen.Assembling;
        return MenuScreen.None;
    }
    switch (view) {
        case LobbyView.Menu:
            return MenuScreen.Menu;
        case LobbyView.Practice:
            return MenuScreen.Practice;
        case LobbyView.PrivateSetup:
            return MenuScreen.PrivateSetup;
        default:
            return MenuScreen.None;
    }
}

/** The line under Leave match, which says what leaving costs: a bot in
 *  the seat in Casual, a loss in Ranked, the way back to the lobby in a
 *  private match, and the party's match on the lobby's own court, whose
 *  leave is the leader's. A queue match's room
 *  offers it while it assembles too. Null before the lobby's own match
 *  plays, once a result is written, and once the player left. */
export function readLeaveDetail({
    phase,
    isInPlace,
    isLeader,
    isRanked,
    isPrivate,
    isCancelled,
    isLeaving,
    hasResult,
    partySize,
}: {
    phase: MatchRoomPhase | undefined;
    isInPlace: boolean;
    isLeader: boolean;
    isRanked: boolean;
    isPrivate: boolean;
    /** Whether the platform cancelled the queue's match before it
     *  started, and so sends everyone back itself. */
    isCancelled: boolean;
    isLeaving: boolean;
    hasResult: boolean;
    /** The party's members, the player counted. */
    partySize: number;
}): string | null {
    const isOpen =
        phase === MatchRoomPhase.Playing ||
        (phase === MatchRoomPhase.Assembling && !isInPlace && !isCancelled);
    if (!isOpen || isLeaving || hasResult) return null;
    if (isPrivate) return menuWords.leavePrivate;
    if (isInPlace) {
        if (!isLeader) return null;
        return partySize > 1
            ? menuWords.leaveInPlace
            : menuWords.leaveInPlaceAlone;
    }
    if (!isRanked) return menuWords.leaveCasual;
    return phase === MatchRoomPhase.Assembling
        ? menuWords.leaveRankedAssembling
        : menuWords.leaveRanked;
}

/** Who asks to leave, for `readLeaveAsk`. */
export interface LeaveAskFacts {
    isLeader: boolean;
    /** The party's members, the player counted. */
    partySize: number;
}

/** The question Leave match asks once before it goes, in every match:
 *  a tap or a press on the menu's row never drops the player out of play
 *  with no question, as every comparable game asks. The lobby court's
 *  leader with a friend ends the match for the party, so is asked that.
 *  Null with no match. */
export function readLeaveAsk(
    room: Pick<MatchRoomRecord, "mode" | "isInPlace"> | undefined,
    { isLeader, partySize }: LeaveAskFacts,
): string | null {
    if (room === undefined) return null;
    const isPartyMatch = room.isInPlace && room.mode !== MatchMode.Private;
    return isPartyMatch && isLeader && partySize > 1
        ? menuWords.endMatchAsk
        : menuWords.leaveMatchAsk;
}
