import {
    Hud,
    takeInput,
    Text,
    useFreeCursor,
    useWorldRead,
} from "@spawnite/engine";
import { readUnixSeconds } from "@spawnite/engine/core";
import { MatchReturnState, MatchSearchState } from "@spawnite/engine/matches";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
    useProofState,
    type MatchProofState,
    type PracticeProofState,
    type TrainingProofState,
} from "./proofState";
import { modeWords } from "../../lobby/homeContent";
import { rankedOfferSeconds } from "../../lobby/menuContent";
import {
    HomeMode,
    readHomeColumn,
    readLearnPress,
    type HomeFacts,
} from "../../lobby/homeModes";
import { RailTab } from "../../lobby/homeRail";
import { SearchState } from "../../lobby/search";
import { readSearchStrip } from "../../lobby/searchStrip";
import { HomeLink, type HomeModel } from "../../lobby/useHome";
import { Onboarding } from "../../practice/progress";
import { rankedAbandonStatus } from "../../lobby/rankedAbandon";
import {
    readRankBadge,
    RankTier,
    type RankBadge as Badge,
} from "../../lobby/rankDisplay";
import { ReportState } from "../../rules/result";
import { Side } from "../../rules/sides";
import type { MatchStats } from "../../rules/stats";
import {
    PrivateEndRole,
    type EndAction,
    type EndSearchAction,
    type EndPress,
    type PrivateEndFacts,
} from "../endFooter";
import { readEndBoard } from "../endBoard";
import { RankBadge } from "../rank/RankBadge";
import { HomeScreen } from "../home/HomeScreen";
import type { RailScreens } from "../home/railScreens";
import { RankView } from "../rank/RankPage";
import { RankScreenFrame, readRankPlay } from "../rank/RankScreen";
import { readRankPage, type RankFacts } from "../rank/rankPageModel";
import { readRankCard, type RankCardRank } from "../results/rankCard";
import { ResultsView } from "../results/ResultsBoard";
import { KitProof } from "./KitProof";
import { MenuKitItemsProof, MenuKitProof } from "./MenuKitProof";
import { MatchProof } from "./MatchProof";
import { PracticeSearch } from "../LobbyMenu";
import { PracticeProof } from "./PracticeProof";
import { TrainingProof } from "./TrainingProof";
import "./proof.css";

//  The proof route for the Rank page and the results, development only:
//  one state from fixtures over the live court, named by `?proof=<state>`
//  or by a playtest action, so a still or a recording reaches every state
//  with no queue service. The Rank states draw the live home on its Rank
//  destination, and the home states show the live strip during a
//  search and when a match is found. `proofState.ts` lists the states.

const noop = () => undefined;

/** A fixture action. */
function act<State extends string>(
    state: State,
    rest: Partial<EndAction<State>> = {},
): EndAction<State> {
    return {
        state,
        isPending: false,
        isEnabled: true,
        reason: null,
        press: noop,
        ...rest,
    };
}

/** Play again in `state`, with no cancel on its way unless `rest` says. */
function search(
    state: MatchSearchState,
    rest: Partial<EndSearchAction> = {},
): EndSearchAction {
    return { ...act(state), isCancelling: false, ...rest };
}

function press(rest: Partial<EndPress> = {}): EndPress {
    return {
        isPending: false,
        isEnabled: true,
        reason: null,
        press: noop,
        ...rest,
    };
}

// The Rank page's fixtures.

const placed: RankFacts = {
    isRatingAvailable: true,
    ordinal: 15.28,
    matchesPlayed: 23,
    blockedSecondsLeft: 0,
    blockedStatus: null,
    //  The last match: a win worth 18% of a division.
    change: 0.36,
};

/** A Rank state's fixture: the player's rank, the queue service, and a
 *  reason that closes Play Ranked beside the column's own. */
interface RankProofFacts {
    rank: RankFacts | null;
    hasQueueService?: boolean;
    reason?: string;
}

const rankStates: Record<string, RankProofFacts> = {
    "rank-placed": { rank: placed },
    "rank-bronze": { rank: { ...placed, ordinal: 3.28 } },
    "rank-silver": { rank: { ...placed, ordinal: 9.28 } },
    // The last fraction of Gold III before Platinum I.
    "rank-promotion-pending": { rank: { ...placed, ordinal: 17.98 } },
    "rank-platinum": { rank: { ...placed, ordinal: 21.28 } },
    "rank-diamond": { rank: { ...placed, ordinal: 27.28 } },
    "rank-ace": { rank: { ...placed, ordinal: 33.28 } },
    "rank-unread": { rank: null },
    "rank-unavailable": { rank: { ...placed, isRatingAvailable: false } },
    "rank-no-queue": {
        rank: { ...placed, isRatingAvailable: false },
        hasQueueService: false,
        reason: modeWords.rankedNeedsQueue,
    },
    //  The queue offline with a rank the page still holds on the wall.
    "rank-no-queue-placed": {
        rank: placed,
        hasQueueService: false,
        reason: modeWords.rankedNeedsQueue,
    },
    "rank-first-zero": { rank: { ...placed, ordinal: 0, matchesPlayed: 0 } },
    "rank-placement-1": { rank: { ...placed, ordinal: 3, matchesPlayed: 1 } },
    "rank-placement-2": { rank: { ...placed, ordinal: 6, matchesPlayed: 2 } },
    "rank-placements": { rank: { ...placed, ordinal: 9, matchesPlayed: 3 } },
    "rank-placement-4": { rank: { ...placed, ordinal: 11, matchesPlayed: 4 } },
    //  The fifth result reveals the first rank, with no change beside it.
    "rank-fifth": {
        rank: { ...placed, ordinal: 13, matchesPlayed: 5, change: 2.1 },
    },
    //  The last match: a loss of a quarter of a division.
    "rank-placed-loss": { rank: { ...placed, change: -0.5 } },
    "rank-champion": { rank: { ...placed, ordinal: 41, matchesPlayed: 80 } },
    "rank-cooldown": {
        rank: {
            ...placed,
            blockedSecondsLeft: 161,
            blockedStatus: rankedAbandonStatus,
        },
    },
    //  The column closes Play Ranked itself while the search runs.
    "rank-searching": { rank: placed },
};

/** The home's model for a Rank state: Jamie leading alone, connected,
 *  the lesson done, searching Ranked in `rank-searching` long enough for
 *  the strip's slow line, its tallest state. */
function readRankProofHome(state: string, facts: RankProofFacts): HomeModel {
    const isSearching = state === "rank-searching";
    const homeFacts: HomeFacts = {
        partySize: 1,
        isLeader: true,
        leaderName: "Jamie",
        isConnected: true,
        hasQueueService: facts.hasQueueService ?? true,
        isSearching,
        canCancelSearch: isSearching,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: facts.rank?.blockedSecondsLeft ?? 0,
        rank: { kind: "placed", label: "Gold II" },
        onboarding: Onboarding.Done,
    };
    return {
        facts: homeFacts,
        link: HomeLink.Connected,
        column: readHomeColumn(homeFacts),
        strip: isSearching
            ? readSearchStrip({
                  search: SearchState.Searching,
                  queueName: "ranked",
                  elapsedSeconds: rankedOfferSeconds,
                  isLeader: true,
                  leaderName: "Jamie",
                  partySize: 1,
                  newMemberName: null,
                  isCancelPressed: false,
                  queuedNames: ["Jamie"],
                  isQueued: true,
                  isLeaderQueued: true,
              })
            : null,
        members: [],
        invite: null,
        isFirstRunShown: false,
        learnPress: readLearnPress(homeFacts),
        endNotice: null,
        endPlay: null,
        notice: null,
        pressMode: noop,
        press: noop,
    };
}

/** The live home on its Rank destination, the page drawn from the state's
 *  fixture where the live one reads the player's rank. The destination is
 *  the proof's own, so the live home keeps the one it showed. */
function RankProof({ state }: { state: string }) {
    //  One screen for the state, so the page keeps its focus as the home
    //  draws again.
    const proof = useMemo(() => readRankProof(state), [state]);
    if (!proof) return null;
    return (
        <HomeScreen
            home={proof.home}
            screens={proof.screens}
            tab={RailTab.Rank}
        />
    );
}

/** The same Casual queue on either side of finding a match, which a
 *  dev room can join in a single step; or, split, a pair's search seen by
 *  the third player it leaves in the lobby. */
function readSearchProofHome(isFound: boolean, isSplit = false): HomeModel {
    const searching = readRankProofHome("rank-searching", { rank: placed });
    const facts: HomeFacts = {
        ...searching.facts,
        searchMode: HomeMode.Casual,
        isMatchFound: isFound,
        canCancelSearch: !isFound,
    };
    return {
        ...searching,
        facts,
        column: readHomeColumn(facts),
        strip: readSearchStrip({
            search: isFound ? SearchState.Found : SearchState.Searching,
            queueName: "casual",
            elapsedSeconds: 12,
            isLeader: !isSplit,
            leaderName: "Jamie",
            partySize: isSplit ? 3 : 1,
            newMemberName: null,
            isCancelPressed: false,
            queuedNames: isSplit ? ["Jamie", "Alex"] : ["Jamie"],
            isQueued: !isSplit,
            isLeaderQueued: true,
        }),
    };
}

/** Home with its queue strip. */
function HomeSearchProof({
    isFound,
    isSplit = false,
}: {
    isFound: boolean;
    isSplit?: boolean;
}) {
    const home = useMemo(
        () => readSearchProofHome(isFound, isSplit),
        [isFound, isSplit],
    );
    return <HomeScreen home={home} tab={RailTab.Home} />;
}

/** A Rank state's home, and the fixture screen it draws for Rank. */
interface RankProofHome {
    home: HomeModel;
    screens: RailScreens;
}

/** A Rank state's home, or null for a state with no fixture. */
function readRankProof(state: string): RankProofHome | null {
    const facts = rankStates[state];
    if (!facts) return null;
    const home = readRankProofHome(state, facts);
    const screens: RailScreens = {
        [RailTab.Rank]: ({ onBack }) => {
            const play = readRankPlay(home);
            const view = readRankPage({
                rank: facts.rank,
                hasQueueService: facts.hasQueueService ?? true,
                play: {
                    isEnabled: play.isEnabled && facts.reason === undefined,
                    reason: facts.reason ?? play.reason,
                    isOverCap: play.isOverCap,
                    search: play.search,
                },
            });
            return (
                <RankScreenFrame
                    home={home}
                    onBack={onBack}
                    onPlay={noop}
                    canPlay={view.action.isEnabled}
                >
                    <RankView view={view} onPlay={noop} />
                </RankScreenFrame>
            );
        },
    };
    return { home, screens };
}

// The results' fixtures.

const stats: MatchStats = {
    ids: ["jamie", "alex", "marlow", "bot-1"],
    names: ["Jamie", "Alex", "Marlow", "Bot"],
    sides: [Side.Orange, Side.Orange, Side.Blue, Side.Blue],
    isBots: [false, false, false, true],
    points: [4, 3, 3, 2],
    aces: [1, 0, 1, 0],
    smashes: [2, 1, 1, 0],
    blocks: [1, 2, 0, 1],
    sets: [3, 5, 2, 3],
};

/** Ranked seats no bot: its fourth seat is a player. */
const rankedStats: MatchStats = {
    ...stats,
    ids: ["jamie", "alex", "marlow", "rowan"],
    names: ["Jamie", "Alex", "Marlow", "Rowan"],
    isBots: [false, false, false, false],
};

const badges: Record<string, Badge> = {
    jamie: { tier: RankTier.Gold, division: 2 },
    alex: { tier: RankTier.Silver, division: 1 },
    marlow: { tier: RankTier.Platinum, division: 3 },
    rowan: { tier: RankTier.Gold, division: 1 },
};

const rated = (rank: Partial<RankCardRank>): RankCardRank => ({
    isRatingAvailable: true,
    ordinal: 16.4,
    matchesPlayed: 24,
    change: 1.6,
    ...rank,
});

interface ResultsFixture {
    mode: "Quick Play" | "Ranked" | "Custom match";
    side?: Side;
    secondsLeft?: number | null;
    playAgain?: EndSearchAction | null;
    backToLobby?: EndAction<MatchReturnState> | null;
    privateRole?: PrivateEndRole;
    /** A match on the lobby's own court, which its leader ends. */
    isInPlace?: boolean;
    resultState?: ReportState;
    rank?: RankCardRank | null;
    gone?: string[];
    searchSeconds?: number;
    /** Row badges that differ from `badges`, such as a player still
     *  placing. */
    rowBadges?: Record<string, Badge>;
}

const queue = {
    playAgain: search(MatchSearchState.NotSearching),
    backToLobby: act(MatchReturnState.Idle),
    secondsLeft: 24,
};

const resultStates: Record<string, ResultsFixture> = {
    "results-casual": { mode: "Quick Play", ...queue },
    "results-defeat": { mode: "Quick Play", ...queue, side: Side.Blue },
    "results-lobby-court": {
        mode: "Quick Play",
        side: Side.Blue,
        isInPlace: true,
        playAgain: null,
        backToLobby: act(MatchReturnState.Idle),
        secondsLeft: 21,
    },
    "results-searching": {
        mode: "Quick Play",
        ...queue,
        playAgain: search(MatchSearchState.Searching),
        searchSeconds: 8,
    },
    "results-cancelling": {
        mode: "Quick Play",
        ...queue,
        playAgain: search(MatchSearchState.Searching, {
            isPending: true,
            isCancelling: true,
        }),
        searchSeconds: 31,
    },
    "results-starting": {
        mode: "Quick Play",
        ...queue,
        playAgain: search(MatchSearchState.Searching, { isPending: true }),
        searchSeconds: 0,
    },
    "results-found": {
        mode: "Quick Play",
        ...queue,
        playAgain: search(MatchSearchState.Found, { isEnabled: false }),
        backToLobby: act(MatchReturnState.Idle, { isEnabled: false }),
    },
    "results-cancelled": {
        mode: "Quick Play",
        ...queue,
        playAgain: search(MatchSearchState.Cancelled, {
            reason: "Search cancelled.",
        }),
        secondsLeft: 11,
    },
    "results-heading-home": { mode: "Quick Play", ...queue, secondsLeft: 0 },
    "results-return-refused": {
        mode: "Quick Play",
        ...queue,
        secondsLeft: 0,
        backToLobby: act(MatchReturnState.Refused, {
            reason: "Couldn't return to the lobby.",
        }),
    },
    "results-ranked-up": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Settled,
        rank: rated({}),
    },
    //  The countdown at zero, its note in the rail beside the card.
    "results-ranked-up-leaving": {
        mode: "Ranked",
        ...queue,
        secondsLeft: 0,
        resultState: ReportState.Settled,
        rank: rated({}),
    },
    "results-ranked-down": {
        mode: "Ranked",
        ...queue,
        side: Side.Blue,
        resultState: ReportState.Settled,
        rank: rated({ ordinal: 11.5, change: -1 }),
    },
    "results-ranked-loss": {
        mode: "Ranked",
        ...queue,
        side: Side.Blue,
        resultState: ReportState.Settled,
        rank: rated({ ordinal: 15, change: -0.5 }),
    },
    "results-ranked-unchanged": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Settled,
        rank: rated({ ordinal: 15.4, change: 0.6 }),
    },
    "results-ranked-pending": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Pending,
        rank: rated({}),
        gone: ["marlow"],
    },
    "results-ranked-failed": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Failed,
        rank: rated({}),
    },
    "results-ranked-placement": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Settled,
        rank: rated({ ordinal: 9, matchesPlayed: 3, change: 2.1 }),
        rowBadges: { jamie: { tier: RankTier.Unranked, division: null } },
    },
    "results-ranked-fifth": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Settled,
        rank: rated({ ordinal: 13, matchesPlayed: 5, change: 1.2 }),
    },
    "results-ranked-champion": {
        mode: "Ranked",
        ...queue,
        resultState: ReportState.Settled,
        rank: rated({ ordinal: 37, matchesPlayed: 90, change: 1.5 }),
    },
    "results-private-leader": {
        mode: "Custom match",
        privateRole: PrivateEndRole.Leader,
        secondsLeft: null,
    },
    "results-private-member": {
        mode: "Custom match",
        privateRole: PrivateEndRole.Member,
        side: Side.Blue,
        secondsLeft: null,
    },
    "results-private-leader-left": {
        mode: "Custom match",
        privateRole: PrivateEndRole.LeaderWhoLeft,
        secondsLeft: null,
        gone: ["jamie"],
    },
};

/** The search across the results' deadline, played out: the countdown
 *  runs, Play again starts a search at 2 s, the deadline passes with the
 *  search live and Cancel kept, then the search is cancelled at 12 s and
 *  the timed return takes over. */
function useDeadlineScript(isOn: boolean): ResultsFixture | null {
    const now = useWorldRead((world) =>
        isOn ? Math.floor(readUnixSeconds(world) * 10) / 10 : 0,
    );
    const [start, setStart] = useState<number | null>(null);
    if (isOn && start === null) setStart(now);
    if (!isOn && start !== null) setStart(null);
    const seconds = start === null ? 0 : now - start;
    if (!isOn) return null;
    const left = Math.ceil(6 - seconds);
    const state =
        seconds < 2
            ? MatchSearchState.NotSearching
            : seconds < 12
              ? MatchSearchState.Searching
              : MatchSearchState.Cancelled;
    return {
        mode: "Quick Play",
        backToLobby: act(MatchReturnState.Idle),
        secondsLeft: left,
        playAgain: search(state, {
            reason:
                state === MatchSearchState.Cancelled
                    ? "Search cancelled."
                    : null,
        }),
        searchSeconds: Math.max(0, seconds - 2),
    };
}

/** The state a proof shows for its first second before its own, so a
 *  press's state reads the focus the press left: the ring a closed button
 *  keeps while its start or its cancel is on the way. */
const leadIns: Partial<Record<string, string>> = {
    "results-starting": "results-casual",
    "results-cancelling": "results-searching",
};

/** The fixture's name to show now: the lead-in for its first second. */
function useLeadIn(state: string): string {
    const lead = leadIns[state];
    const now = useWorldRead((world) =>
        lead ? Math.floor(readUnixSeconds(world) * 10) / 10 : 0,
    );
    const [start, setStart] = useState<number | null>(null);
    if (lead && start === null) setStart(now);
    return lead && start !== null && now - start < 1 ? lead : state;
}

function ResultsProof({ state }: { state: string }) {
    const scripted = useDeadlineScript(state === "results-deadline");
    const shown = useLeadIn(state);
    const fixture = scripted ?? resultStates[shown];
    if (!fixture) return null;
    const side = fixture.side ?? Side.Orange;
    const privateMatch: PrivateEndFacts | null = fixture.privateRole
        ? {
              role: fixture.privateRole,
              leaderName: "Jamie",
              rematch: press(),
              backToLobby: press(),
              leave: press(),
              //  A member in a party, as every custom match's member is.
              leaveParty:
                  fixture.privateRole === PrivateEndRole.Member
                      ? press()
                      : null,
              leaveAsk: null,
          }
        : null;
    const localId = side === Side.Orange ? "jamie" : "marlow";
    //  The local player's own row shows the rank the card settles on, as
    //  the room writes the badge and the rank from one rating read.
    const localBadge =
        fixture.mode === "Ranked" && fixture.rank
            ? readRankBadge(fixture.rank)
            : null;
    const teams = readEndBoard({
        stats: fixture.mode === "Ranked" ? rankedStats : stats,
        winner: Side.Orange,
        localId,
        bestId: "jamie",
        goneIds: fixture.gone ?? [],
    });
    return (
        <ResultsView
            className="ss-hud"
            shade={
                <Text as="div" className="ss-shade is-board">
                    {null}
                </Text>
            }
            headline={{
                winner: Side.Orange,
                mySide: side,
                orange: 7,
                blue: 5,
            }}
            rankCard={readRankCard({
                isRanked: fixture.mode === "Ranked",
                resultState: fixture.resultState ?? ReportState.None,
                rank: fixture.rank ?? null,
                isWin: side === Side.Orange,
            })}
            teams={teams}
            footer={{
                isInPlace: privateMatch ? true : (fixture.isInPlace ?? false),
                secondsLeft: fixture.secondsLeft ?? null,
                playAgain: fixture.playAgain ?? null,
                backToLobby: fixture.backToLobby ?? null,
                privateMatch,
                side,
                modeName: fixture.mode,
                searchSeconds: fixture.searchSeconds ?? 0,
            }}
            renderBadge={(playerId) => (
                <RankBadge
                    badge={
                        playerId
                            ? (fixture.rowBadges?.[playerId] ??
                              (playerId === localId ? localBadge : null) ??
                              badges[playerId] ??
                              null)
                            : null
                    }
                    className="is-row"
                    isNamed
                />
            )}
        />
    );
}

/** Takes the input and frees the cursor while a proof shows. */
function TakesInput({ children }: { children: ReactNode }) {
    useEffect(() => takeInput(), []);
    useFreeCursor();
    return children;
}

export default function ScreenProof() {
    const state = useProofState();
    //  The live home draws `home-party-away` itself, `useProofHome`.
    if (state === null || state === "home-party-away") return null;
    //  The match HUD places its marks from the camera each frame, so it
    //  mounts in the scene's tree and opens its own HUD layer.
    if (state.startsWith("match-"))
        return <MatchProof key={state} state={state as MatchProofState} />;
    //  Practice's menu takes the input itself, and only while it is open.
    if (state === "open-play-searching")
        return (
            <>
                <PracticeProof state="practice-free" />
                <Hud>
                    <Text as="div" className="ss-proof">
                        <PracticeSearch home={readSearchProofHome(false)} />
                    </Text>
                </Hud>
            </>
        );
    if (state.startsWith("practice-"))
        return (
            <PracticeProof key={state} state={state as PracticeProofState} />
        );
    return (
        <Hud>
            <TakesInput>
                {/* A new state opens fresh, as a player meets it: focus
                    starts where that screen puts it. */}
                <Text as="div" className="ss-proof" key={state}>
                    {state === "kit-sheet" ? (
                        <KitProof />
                    ) : state === "menu-kit" ? (
                        <MenuKitProof />
                    ) : state === "menu-kit-items" ? (
                        <MenuKitItemsProof />
                    ) : state === "home-found" ||
                      state === "home-searching" ||
                      state === "home-search-left-out" ? (
                        <HomeSearchProof
                            isFound={state === "home-found"}
                            isSplit={state === "home-search-left-out"}
                        />
                    ) : state.startsWith("rank-") ? (
                        <RankProof state={state} />
                    ) : state.startsWith("training-") ? (
                        <TrainingProof state={state as TrainingProofState} />
                    ) : (
                        <ResultsProof state={state} />
                    )}
                </Text>
            </TakesInput>
        </Hud>
    );
}
