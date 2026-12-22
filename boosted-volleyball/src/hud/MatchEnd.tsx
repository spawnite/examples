import {
    MatchMode,
    PrivateMatchTrait,
    type PrivateMatchRecord,
} from "../lobby/matchRoomRecord";
import {
    Hud,
    PlayerTrait,
    takeInput,
    isMotionReduced,
    useSettings,
    Text,
    useControlled,
    useFreeCursor,
    useQueryFirst,
    usePlayer,
    useTrait,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    isPlayer,
    readGameSeconds,
    readLocalPlayer,
    readPlayerId,
    readSecondsUntil,
    readUnixSeconds,
    sendCommand,
    CommandStatus,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    MatchReturnState,
    MatchSearchState,
    useMatchResultsActions,
} from "@spawnite/engine/matches";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { lobbies, LobbyTrait } from "../lobby/lobby";
import { ArrivalTrait, MatchRoomTrait } from "../lobby/matchRoom";
import { useLobbyParty } from "../lobby/party";
import { PartyReturn } from "../lobby/partyLeader";
import { useIsPartyMember } from "../lobby/partyRole";
import { PartyAskKind, usePartyAsk } from "./party/partyAsk";
import { useIsLinked } from "./party/useIsLinked";
import { RankTrait } from "../lobby/rank";
import {
    isTutorialContest,
    noteTutorialRematch,
} from "../lobby/tutorialContest";
import { usePrivateLeave } from "../lobby/useLobbyMenu";
import { privateWords } from "../lobby/homeContent";
import { EndBeat, isOnWinningSide, readEndSeconds } from "../rules/celebration";
import { findMatchEntity, MatchPhase, MatchTrait } from "../rules/match";
import { MatchResultTrait } from "../rules/result";
import { readOtherSide, SideTrait, Side } from "../rules/sides";
import { CarTrait } from "../car/car";
import { MatchStatsTrait, readBestPlayer } from "../rules/stats";
import { readAppliedTuning } from "../tuning/tuning";
import {
    OwnVerdict,
    readEndBoard,
    readOwnVerdict,
    readVerdictSide,
} from "./endBoard";
import { EndPressPhase, listenEndPress } from "./results/endPress";
import {
    isEndSkipped,
    skipEnd,
    readShownEndBeat,
} from "../views/effects/endLineUp";
import { useHudClass } from "./hudClass";
import { sideNames } from "./teams";
import {
    EndButton,
    endWords,
    PrivateEndRole,
    type EndAction,
    type EndSearchAction,
    type EndPress,
    type PrivateEndFacts,
} from "./endFooter";
import {
    answerPrivateCommand,
    readAwayLine,
    readPartyAway,
    readPrivatePress,
    type PrivateSent,
} from "./results/privatePress";
import { readRankCard } from "./results/rankCard";
import { keepSettledChange } from "./rank/settledChange";
import { ResultHeadline, ResultsView } from "./results/ResultsBoard";
import type { EndActionsProps } from "./results/EndActions";

const words = {
    left: (side: Side) => `${sideNames[side].toUpperCase()} LEFT`,
};

/** The modes' names as the results and the search say them. */
const modeNames: Record<MatchMode, string> = {
    [MatchMode.Casual]: "Quick Play",
    [MatchMode.Ranked]: "Ranked",
    [MatchMode.Private]: "Custom match",
};

/** What the private match's results read of its record. */
type PrivateEndRecord = Readonly<
    Pick<PrivateMatchRecord, "botSkill" | "contestEpoch">
> & { readonly leftPlayerIds: readonly string[] };

/** The private match's results: the leader's Play again, Back to setup,
 *  which keep the sides and the bots' skill, and Leave, which asks once
 *  with a friend in the lobby, and a member's own Leave and Leave party,
 *  which asks once. The lesson's first match and its rematches leave out
 *  the way back to a setup the player never saw. */
function usePrivateEnd({
    record,
    me,
    isLeader,
    leaderName,
    hasFriends,
}: {
    record: PrivateEndRecord | undefined;
    me: Entity | null;
    isLeader: boolean;
    leaderName: string;
    /** Whether another member is in the lobby, whom the leader's Leave
     *  takes home too. */
    hasFriends: boolean;
}): PrivateEndFacts | null {
    const world = useWorld();
    const [sent, setSent] = useState<PrivateSent | null>(null);
    const [isAsking, setIsAsking] = useState(false);
    const isMember = useIsPartyMember();
    const openAsk = usePartyAsk((ask) => ask.openAsk);
    const openPartyAsk = () => openAsk({ kind: PartyAskKind.LeaveParty });
    const isLinked = useIsLinked();
    const away = useWorldRead(readPartyAway);
    const epoch = record?.contestEpoch ?? null;
    //  One command at a time, held until the contest moves on or the room
    //  answers no, which opens the buttons again with the refusal's line.
    const command = (
        key: EndButton,
        isAllowed: boolean,
        send: (
            kept: PrivateEndRecord,
        ) => Promise<{ status: CommandStatus; reason?: string }>,
    ): EndPress => {
        const press = readPrivatePress({
            sent,
            epoch,
            key,
            isAllowed,
            away,
        });
        return {
            ...press,
            press: () => {
                if (!press.isEnabled || !record) return;
                const next = { epoch: record.contestEpoch, key, answer: null };
                setSent(next);
                void send(record).then((result) =>
                    setSent((now) => answerPrivateCommand(now, next, result)),
                );
            },
        };
    };
    //  The room starts no match while a member's seat waits for them.
    const canStart = isLeader && !away.isAway;
    const rematch = command(EndButton.Rematch, canStart, async (kept) => {
        const result = await sendCommand(
            world,
            lobbies.commands.startPrivateMatch,
            { botSkill: kept.botSkill, expectedEpoch: kept.contestEpoch },
        );
        if (result.status === CommandStatus.Accepted)
            noteTutorialRematch(world, kept.contestEpoch);
        return result;
    });
    const backToLobby = command(EndButton.BackToLobby, isLeader, (kept) =>
        sendCommand(world, lobbies.commands.endPrivateMatch, {
            expectedEpoch: kept.contestEpoch,
        }),
    );
    //  The leader's Leave ends the private match for the party, as the
    //  setup's does; a member's takes the member out of it.
    const leave = command(EndButton.Leave, true, () =>
        isLeader
            ? sendCommand(world, lobbies.commands.backToMenu, {})
            : sendCommand(world, lobbies.commands.leaveResult, {}),
    );
    if (!record) return null;
    const hasLeft =
        me !== null &&
        isPlayer(me) &&
        record.leftPlayerIds.includes(readPlayerId(me));
    return {
        role: isLeader
            ? hasLeft
                ? PrivateEndRole.LeaderWhoLeft
                : PrivateEndRole.Leader
            : PrivateEndRole.Member,
        leaderName,
        rematch: isLeader
            ? { ...rematch, reason: readAwayLine(away) ?? rematch.reason }
            : rematch,
        backToLobby: isTutorialContest(world, record.contestEpoch)
            ? null
            : backToLobby,
        leave:
            isLeader && hasFriends
                ? { ...leave, press: () => setIsAsking(leave.isEnabled) }
                : leave,
        //  A member's way to their own lobby, which leaves the game's room
        //  and so needs no answer from it. It opens the page's one Leave
        //  party ask, which the lobby's menu draws, and so hides with the
        //  ask while the page's link is lost.
        leaveParty:
            !isLeader && isMember && isLinked
                ? {
                      isPending: false,
                      isEnabled: true,
                      reason: null,
                      press: openPartyAsk,
                  }
                : null,
        leaveAsk:
            isLeader && hasFriends
                ? {
                      isOpen: isAsking,
                      title: privateWords.leaveAsk,
                      leaveLabel: privateWords.endMatch,
                      detail: privateWords.leaveDetail,
                      onLeave: () => {
                          setIsAsking(false);
                          leave.press();
                      },
                      onStay: () => setIsAsking(false),
                  }
                : null,
    };
}

/** Queue results use the plugin's actions. On the lobby's own court
 *  only its leader can end the result and take the party back, so a
 *  member gets no Back to lobby: the footer names who takes them. */
function useEndActions(
    isInPlace: boolean,
    canLeave: boolean,
): {
    playAgain: EndSearchAction | null;
    backToLobby: EndAction<MatchReturnState> | null;
} {
    const world = useWorld();
    const [isPending, setIsPending] = useState(false);
    const results = useMatchResultsActions();
    if (!isInPlace) {
        const { playAgain, backToLobby } = results;
        const isLive =
            playAgain !== null &&
            (playAgain.isPending ||
                playAgain.state === MatchSearchState.Searching ||
                playAgain.state === MatchSearchState.Found);
        return {
            playAgain: playAgain && {
                ...playAgain,
                //  The top status says what a live search is doing; only
                //  why a press did not act shows under the buttons.
                reason:
                    isLive && playAgain.reason === null
                        ? null
                        : playAgain.statusText || null,
                press: () => {
                    if (playAgain.state === MatchSearchState.Searching)
                        playAgain.cancel();
                    else playAgain.start();
                },
            },
            backToLobby: backToLobby && {
                ...backToLobby,
                reason: backToLobby.statusText || null,
                press: () => backToLobby.press(),
            },
        };
    }
    if (!canLeave) return { playAgain: null, backToLobby: null };
    return {
        playAgain: null,
        backToLobby: {
            state: MatchReturnState.Idle,
            isPending,
            isEnabled: true,
            reason: null,
            press: () => {
                setIsPending(true);
                void sendCommand(world, lobbies.commands.leaveResult, {}).then(
                    () => setIsPending(false),
                );
            },
        },
    };
}

/** Seconds this page has seen the search running, counted on the page.
 *  ponytail: the results' hook exposes no ticket clock, so a page that
 *  reloads mid-search starts again at 0:00; a `searchSince` on the
 *  matches plugin's search state lifts it. */
function useSearchSeconds(isSearching: boolean): number {
    const now = useWorldRead((world) =>
        isSearching ? Math.floor(readUnixSeconds(world)) : 0,
    );
    const [since, setSince] = useState<number | null>(null);
    if (isSearching && since === null) setSince(now);
    if (!isSearching && since !== null) setSince(null);
    return since === null ? 0 : Math.max(0, now - since);
}

/** The scoreboard's beat takes the player's input and frees the cursor,
 *  so the keys, a gamepad and the mouse reach its buttons. */
function TakesInput({ children }: { children: ReactNode }) {
    useEffect(() => takeInput(), []);
    useFreeCursor();
    return children;
}

/** Keep the input guard on the match clock even when the camera is waiting. */
function useSkipLineUp(isActive: boolean, verdictAtSeconds: number) {
    const world = useWorld();
    useLayoutEffect(() => {
        if (!isActive) return;
        const player = readLocalPlayer(world);
        const isWinner = player != null && isOnWinningSide(world, player);
        return listenEndPress(
            isWinner,
            () => ({
                phase: EndPressPhase.LineUp,
                milliseconds: readVerdictMilliseconds(world, verdictAtSeconds),
            }),
            () => skipEnd(world),
        );
    }, [isActive, world, verdictAtSeconds]);
}

function readVerdictMilliseconds(world: World, at: number) {
    return Math.round((readGameSeconds(world) - at) * 1000);
}

/** The beat this page shows, as one world read. */
function readShownBeat(world: World): EndBeat {
    return readShownEndBeat(world).beat;
}

/** Whole seconds shown on the board, counted from the streamed room time. */
function readResultsSeconds(world: World): number {
    const match = findMatchEntity(world);
    const record = match?.get(MatchTrait);
    if (!match || !record?.winner) return 0;
    const arrival = readLocalPlayer(world)?.get(ArrivalTrait);
    const deadline = Math.max(
        record.phaseAtSeconds + readEndSeconds(readAppliedTuning(world)),
        arrival?.resultsReturnAtSeconds ?? 0,
    );
    return Math.ceil(readSecondsUntil(match, MatchTrait, deadline));
}

/** The beat this page shows and the seconds left on the board. */
export function useEndBeat() {
    const beat = useWorldRead(readShownBeat);
    const secondsLeft = useWorldRead(readResultsSeconds);
    return { beat, secondsLeft };
}

/** Whether the match is over, so its end takes the screen. */
export function useIsMatchOver(): boolean {
    const record = useTrait(useQueryFirst(MatchTrait), MatchTrait);
    return record?.phase === MatchPhase.Over;
}

/** Hides the play's own HUD, such as the gauges and the set prompt,
 *  while the match is over. */
export function OffAtMatchEnd({ children }: { children: ReactNode }) {
    return useIsMatchOver() ? null : children;
}

/** The results' way out on this page, from the world: the queue's
 *  actions, the lobby court's leader rule, the private match's roles,
 *  the search's clock and the time left. */
export function useResultsFooter(): EndActionsProps {
    const match = useQueryFirst(MatchTrait);
    const stats = useTrait(match, MatchStatsTrait);
    const room = useTrait(useQueryFirst(MatchRoomTrait), MatchRoomTrait);
    const lobby = useTrait(useQueryFirst(LobbyTrait), LobbyTrait);
    const me = usePlayer() ?? null;
    const [ownCar] = useControlled(CarTrait);
    const carSide = useTrait(ownCar, SideTrait)?.side ?? null;
    const privateMatch = useTrait(
        useQueryFirst(PrivateMatchTrait),
        PrivateMatchTrait,
    );
    const { secondsLeft } = useEndBeat();
    const isLobbyCourt = room?.isInPlace === true;
    const isPrivate = room?.mode === MatchMode.Private;
    const isLeader = me !== null && lobby?.leader === me;
    const canLeave = isPrivate || !isLobbyCourt || isLeader;
    const actions = useEndActions(isLobbyCourt, canLeave);
    const leaderName =
        useTrait(lobby?.leader ?? undefined, PlayerTrait)?.name ?? "";
    const party = useLobbyParty();
    const privateEnd = usePrivateEnd({
        record: isPrivate ? privateMatch : undefined,
        me,
        isLeader,
        leaderName,
        hasFriends: (party?.memberIds.length ?? 0) > 1,
    });
    const searchSeconds = useSearchSeconds(
        actions.playAgain?.state === MatchSearchState.Searching,
    );
    const localId = me && isPlayer(me) ? readPlayerId(me) : null;
    const arrival = useTrait(me ?? undefined, ArrivalTrait);
    return {
        ...actions,
        isInPlace: room?.isInPlace,
        secondsLeft: isPrivate ? null : secondsLeft,
        side: readVerdictSide(carSide, stats ?? null, localId),
        privateMatch: privateEnd,
        modeName: room ? modeNames[room.mode] : "",
        searchSeconds,
        takenBackBy: isLobbyCourt && !canLeave ? leaderName : null,
        partyReturn: arrival?.partyReturn,
        partyLeaderName: arrival?.partyLeaderName,
    };
}

/** Whether this page draws the match's end: a beat showing, a winner, and
 *  the player not on the way home. A player who left the private contest
 *  reads the lobby's menu, but its leader, who keeps the results and their
 *  Play again and Back to setup: the lobby menu's `usePrivateLeave`
 *  decides, so one screen takes the input. */
export function useIsEndShown(): boolean {
    const record = useTrait(useQueryFirst(MatchTrait), MatchTrait);
    const me = usePlayer() ?? null;
    const arrival = useTrait(me ?? undefined, ArrivalTrait);
    const leave = usePrivateLeave();
    const { beat } = useEndBeat();
    return (
        Boolean(record?.winner) &&
        beat !== EndBeat.None &&
        !arrival?.homeRequest &&
        (leave.hasLeft ? !leave.isOnMenu : !arrival?.isLeaving)
    );
}

/** The result over the winners, then the board and the way out. */
export function MatchEnd() {
    const match = useQueryFirst(MatchTrait);
    const record = useTrait(match, MatchTrait);
    const stats = useTrait(match, MatchStatsTrait);
    const result = useTrait(useQueryFirst(MatchResultTrait), MatchResultTrait);
    const room = useTrait(useQueryFirst(MatchRoomTrait), MatchRoomTrait);
    const me = usePlayer() ?? null;
    const privateMatch = useTrait(
        useQueryFirst(PrivateMatchTrait),
        PrivateMatchTrait,
    );
    const rank = useTrait(me ?? undefined, RankTrait);
    //  The lobby's room starts the rank with no change, so the Rank page
    //  reads the change this room settled from the tab's keep.
    const keeperId = me && isPlayer(me) ? readPlayerId(me) : null;
    useEffect(() => {
        if (rank && keeperId !== null) keepSettledChange(rank, keeperId);
    }, [rank, keeperId]);
    const hudClass = useHudClass();
    const isShown = useIsEndShown();
    const { beat } = useEndBeat();
    const footer = useResultsFooter();
    const isSkipped = useWorldRead(isEndSkipped);
    const isReduced = useSettings(isMotionReduced);
    useSkipLineUp(
        isShown && beat !== EndBeat.Board,
        record?.phaseAtSeconds ?? 0,
    );
    const isPrivate = room?.mode === MatchMode.Private;
    if (!isShown || !record?.winner) return null;
    const localId = me && isPlayer(me) ? readPlayerId(me) : null;
    const shownStats = stats ?? null;
    const mySide = footer.side;
    const own = readOwnVerdict(mySide, record.winner);
    if (beat === EndBeat.Verdict) return null;
    if (beat === EndBeat.Celebration)
        return (
            <Hud>
                <Text
                    as="div"
                    className={`ss-end ss-res is-verdict ${hudClass}`}
                >
                    <Text as="div" className="ss-res-head">
                        <ResultHeadline
                            winner={record.winner}
                            mySide={mySide}
                            orange={record.orange}
                            blue={record.blue}
                        />
                        {record.isForfeit && (
                            <Text className="ss-verdict-note">
                                {words.left(readOtherSide(record.winner))}
                            </Text>
                        )}
                        {footer.partyReturn === PartyReturn.TakenAlong && (
                            <Text className="ss-res-countdown">
                                {endWords.takenAlong(
                                    footer.partyLeaderName ?? "",
                                )}
                            </Text>
                        )}
                    </Text>
                </Text>
            </Hud>
        );
    const goneIds = [
        ...(result?.leftEarlyIds ?? []),
        ...(isPrivate ? (privateMatch?.leftPlayerIds ?? []) : []),
    ];
    const teams = shownStats
        ? readEndBoard({
              stats: shownStats,
              winner: record.winner,
              localId,
              bestId: readBestPlayer(shownStats, record.winner),
              goneIds,
          })
        : [];
    const rankCard = readRankCard({
        isRanked: room?.mode === MatchMode.Ranked,
        resultState: room?.resultState ?? "",
        rank: rank ?? null,
        isWin: own === null ? null : own === OwnVerdict.Victory,
    });
    return (
        <Hud>
            <TakesInput>
                <ResultsView
                    className={hudClass}
                    shade={
                        <Text as="div" className="ss-shade is-board">
                            {null}
                        </Text>
                    }
                    headline={{
                        winner: record.winner,
                        mySide,
                        orange: record.orange,
                        blue: record.blue,
                    }}
                    isSettled={isSkipped || isReduced}
                    rankCard={rankCard}
                    teams={teams}
                    footer={footer}
                />
            </TakesInput>
        </Hud>
    );
}
