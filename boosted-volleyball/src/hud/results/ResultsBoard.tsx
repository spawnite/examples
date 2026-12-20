import {
    Button,
    ButtonVariant,
    useWorld,
    useWorldRead,
    Text,
    useMenu,
    useQuery,
    useTrait,
} from "@spawnite/engine";
import {
    createContext,
    useContext,
    useEffect,
    useLayoutEffect,
    useState,
    type CSSProperties,
    type ReactNode,
} from "react";
import {
    readGameSeconds,
    isPlayer,
    readPlayerId,
    type Entity,
} from "@spawnite/engine/core";
import { skipEnd } from "../../views/effects/endLineUp";
import { EndPressPhase, listenEndPress } from "./endPress";
import { PublicRankTrait } from "../../lobby/rank";
import { Side } from "../../rules/sides";
import {
    boardColumns,
    boardLeftShare,
    OwnVerdict,
    readOwnVerdict,
    readProfilePlayer,
    type BoardRow,
    type BoardTeam,
} from "../endBoard";
import { openProfile } from "../party/partyVerbs";
import { Toasts, useToasts } from "../home/Toasts";
import { readAppAnswer, type AppAnswerWords } from "../../lobby/invite";
import { cardWords } from "../../lobby/homeContent";
import { RankTier } from "../../lobby/rankDisplay";
import { DivisionSteps } from "../rank/DivisionSteps";
import { RankFillWords, RankNextWords } from "../rank/RankBarWords";
import { RankBadge, readTierStyle } from "../rank/RankBadge";
import { EmblemSize } from "../rank/emblemTier";
import { sideNames, teamClass } from "../teams";
import { SettingsButton } from "../kit/menu";
import { EndActions, type EndActionsProps } from "./EndActions";
import { useOwnNameRoom } from "./ownNameRoom";
import {
    RankCardKind,
    RankChangeSign,
    rankCardWords,
    readRankFrame,
    readRankReveal,
    type RankCard,
} from "./rankCard";
import { playPracticeCue } from "../../sound/courtSounds";
import { PracticeCue } from "../../sound/practiceCues";
import "./results.css";

/** The board's left edge, from its model, for its style sheet. */
const boardPlace: CSSProperties & Record<"--ss-board-left", number> = {
    "--ss-board-left": boardLeftShare,
};

export const boardWords = {
    victory: "Victory",
    defeat: "Defeat",
    winner: "Winner",
    wins: "wins",
    player: "Player",
    side: (side: Side, points: number) => `${sideNames[side]} · ${points}`,
    bot: "Bot",
    gone: "Left the match",
    mvp: "MVP",
    you: "You",
    /** A row's press, which opens the app's card on its player. */
    profile: (name: string) => `${name}, view profile`,
};

/** What the results' head reads: who won, and the page's own side, null
 *  for anyone who did not play. The score the board's team headings
 *  carry. */
export interface ResultFacts {
    winner: Side;
    mySide: Side | null;
    orange: number;
    blue: number;
}

/** The final margin stays on the same axis as the verdict. */
export function ResultScore({
    orange,
    blue,
}: Pick<ResultFacts, "orange" | "blue">) {
    return (
        <Text className="ss-res-score">
            <Text className={teamClass[Side.Orange]}>{orange}</Text>
            {" – "}
            <Text className={teamClass[Side.Blue]}>{blue}</Text>
        </Text>
    );
}

export function ResultHeadline({ winner, mySide, orange, blue }: ResultFacts) {
    const side = mySide ?? winner;
    const own = readOwnVerdict(mySide, winner);
    //  A spectator's headline names the winning side, as a winner's.
    const isWin = own !== OwnVerdict.Defeat;
    return (
        <Text as="div" className={`ss-res-verdict ${teamClass[side]}`}>
            <Text
                as="div"
                className={`ss-res-verdict-slab${isWin ? " is-win" : " is-loss"}`}
            >
                <Text className="ss-res-verdict-word">
                    {own === null
                        ? `${sideNames[winner]} ${boardWords.wins}`
                        : own === OwnVerdict.Victory
                          ? boardWords.victory
                          : boardWords.defeat}
                </Text>
            </Text>
            <ResultScore orange={orange} blue={blue} />
        </Text>
    );
}

const changeClass: Record<RankChangeSign, string> = {
    [RankChangeSign.Gain]: " is-up",
    [RankChangeSign.Loss]: " is-down",
    [RankChangeSign.None]: " is-level",
};

/** A rank change's signed amount, in the bar's own unit, named on the
 *  card; a change that rounds to nothing says so in words. */
function RankChange({ card }: { card: RankCard }) {
    if (card.change === null || card.changeSign === null) return null;
    return (
        <Text className={`ss-res-change${changeClass[card.changeSign]}`}>
            {card.changeSign === RankChangeSign.None
                ? rankCardWords.noChange
                : card.change}
            {card.changeSign !== RankChangeSign.None ? (
                <>
                    {" "}
                    <Text className="ss-res-change-unit">
                        {rankCardWords.divisionUnit}
                    </Text>
                </>
            ) : null}
        </Text>
    );
}

function RankBar({ card }: { card: RankCard }) {
    if (card.progress === null) return null;
    const progress = card.progress;
    const previous = card.previous;
    const percent = (value: number) => `${value * 100}%`;
    return (
        <Text as="div" className="ss-res-rank-progress">
            <Text as="div" className="ss-res-rank-words">
                {card.bar ? <RankFillWords words={card.bar} /> : null}
                <RankChange card={card} />
            </Text>
            <Text as="div" className="ss-res-rank-bar">
                {previous !== null && previous < progress ? (
                    <>
                        <Text
                            className="ss-res-rank-fill"
                            style={{ width: percent(previous) }}
                        >
                            {null}
                        </Text>
                        <Text
                            className="ss-res-rank-gain"
                            style={{
                                left: percent(previous),
                                width: percent(progress - previous),
                            }}
                        >
                            {null}
                        </Text>
                    </>
                ) : (
                    <Text
                        className="ss-res-rank-fill"
                        style={{ width: percent(progress) }}
                    >
                        {null}
                    </Text>
                )}
                {previous !== null && previous > progress ? (
                    <Text
                        className="ss-res-rank-lost"
                        style={{
                            left: percent(progress),
                            width: percent(previous - progress),
                        }}
                    >
                        {null}
                    </Text>
                ) : null}
                <Text
                    className="ss-res-rank-end"
                    style={{ left: percent(progress) }}
                >
                    {null}
                </Text>
            </Text>
            {card.bar ? <RankNextWords words={card.bar} /> : null}
        </Text>
    );
}

const OwnBadgeShown = createContext(true);

/** The scoreboard stays still while the card counts. Only the change
 *  in badge visibility reaches the rows. A late report keeps the plate
 *  and starts a new count. A loss keeps only the verdict's phrase. */
function RankReveal({
    card,
    isWin,
    children,
}: {
    card: RankCard;
    isWin: boolean;
    children: ReactNode;
}) {
    const world = useWorld();
    const [opened] = useState(() => readGameSeconds(world));
    const [result, setResult] = useState({ kind: card.kind, at: opened });
    if (result.kind !== card.kind)
        setResult({ kind: card.kind, at: readGameSeconds(world) });
    const { isCardShown, isBadgeShown, elapsed, isFinished } = useWorldRead(
        (w) => {
            const now = readGameSeconds(w);
            return readRankReveal(
                card.kind,
                Math.round(1000 * (now - opened)),
                Math.round(1000 * (now - result.at)),
            );
        },
    );
    const phase =
        card.kind === RankCardKind.Pending
            ? EndPressPhase.Pending
            : isFinished ||
                card.kind === RankCardKind.Failed ||
                card.kind === RankCardKind.Placement
              ? EndPressPhase.Settled
              : EndPressPhase.Counting;
    useLayoutEffect(
        () =>
            listenEndPress(
                false,
                () => ({
                    phase,
                    milliseconds: Math.round(
                        1000 * (readGameSeconds(world) - opened),
                    ),
                }),
                () => skipEnd(world),
            ),
        [world, opened, phase],
    );
    const isStep = card.kind === RankCardKind.Moved;
    const isFirst = card.kind === RankCardKind.Placed;
    const isGain =
        isWin &&
        (isFirst ||
            card.changeSign === RankChangeSign.Gain ||
            (isStep && !card.isDown));
    const isPromoted = isGain && isStep && isBadgeShown;
    const isCounted = isGain && isFinished;
    const isFilling = isGain && elapsed >= 0;
    useEffect(() => {
        if (isFilling) playPracticeCue(PracticeCue.RingCleared, 0);
    }, [isFilling]);
    useEffect(() => {
        if (isPromoted) playPracticeCue(PracticeCue.RingCleared, 7);
    }, [isPromoted]);
    useEffect(() => {
        if (isCounted && !isStep) playPracticeCue(PracticeCue.RingCleared, 4);
    }, [isCounted, isStep]);
    return (
        <OwnBadgeShown.Provider value={isBadgeShown}>
            {children}
            {isCardShown ? (
                <RankCardView
                    card={readRankFrame(card, elapsed)}
                    accent={`${isPromoted || isFirst ? " is-promoted" : ""}${isCounted ? " is-counted" : ""}`}
                />
            ) : null}
        </OwnBadgeShown.Provider>
    );
}

/** The detailed Ranked card under the board: the new emblem large, the
 *  rank's name with its step stamped beside it, the division's steps, and
 *  the bar with its words and the change in one unit. Placements show
 *  their five slots, the one just played marked won or lost. */
export function RankCardView({
    card,
    accent = "",
}: {
    card: RankCard;
    accent?: string;
}) {
    const to = card.to;
    const isMoved =
        card.kind === RankCardKind.Moved || card.kind === RankCardKind.Placed;
    const isTop = to?.badge.tier === RankTier.Champion;
    //  The first rank and reaching Champion carry more than a step: a
    //  larger emblem and a stamp of their own.
    const isMilestone =
        card.kind === RankCardKind.Placed ||
        (isTop && card.kind === RankCardKind.Moved && !card.isDown);
    const under = [
        card.from ? rankCardWords.from(card.from.label) : (card.detail ?? ""),
        //  "Champion reached" already says it is the top.
        isTop && !isMilestone ? rankCardWords.topTier : "",
    ]
        .filter(Boolean)
        .join(" · ");
    return (
        <Text
            as="div"
            className={`ss-res-rank${accent} is-${card.kind}${card.isDown ? " is-down" : ""}${isMilestone ? " is-milestone" : ""}`}
            style={to ? readTierStyle(to.badge.tier) : undefined}
        >
            <Text as="div" className="ss-res-rank-main">
                {card.kind === RankCardKind.Pending ? (
                    <Text className="ss-res-spinner">{null}</Text>
                ) : null}
                {to ? (
                    <RankBadge
                        key={to.label}
                        badge={to.badge}
                        size={EmblemSize.Large}
                        className="is-large"
                    />
                ) : null}
                <Text as="div" className="ss-res-rank-text">
                    <Text as="div" className="ss-res-rank-name">
                        <Text className="ss-res-rank-label">
                            {to ? to.label : card.line}
                        </Text>
                    </Text>
                    {/* The step's stamp under the name, beside where it
                        came from, so the name's row stays clear of the
                        division's numerals. */}
                    <Text as="div" className="ss-res-rank-line">
                        {isMoved ? (
                            <Text className="ss-res-stamp">{card.line}</Text>
                        ) : null}
                        {under}
                    </Text>
                </Text>
                {/* Beside the name, where the card already has the room,
                    so the card is no taller than with no bar. */}
                {to?.badge.division ? (
                    <DivisionSteps
                        division={to.badge.division}
                        className="ss-res-rank-steps"
                    />
                ) : null}
            </Text>
            {isTop ? null : <RankBar card={card} />}
            {card.pips ? (
                <Text as="div" className="ss-res-pips">
                    {Array.from({ length: card.pips.total }, (_, index) => {
                        const played = card.pips?.played ?? 0;
                        const isLast = index === played - 1;
                        const mark =
                            isLast && card.pips?.lastIsWin !== null
                                ? card.pips?.lastIsWin
                                    ? " is-won"
                                    : " is-lost"
                                : "";
                        return (
                            <Text
                                key={index}
                                className={`ss-res-pip${index < played ? " is-played" : ""}${mark}`}
                            >
                                {null}
                            </Text>
                        );
                    })}
                    <Text className="ss-res-pips-count">
                        {rankCardWords.placementCount(
                            card.pips.played,
                            card.pips.total,
                            card.pips.lastIsWin,
                        )}
                    </Text>
                </Text>
            ) : null}
        </Text>
    );
}

/** The match's most valuable player, named in words on a plain outline,
 *  so it never reads as the player's own row or as the gold action. */
function MvpTag() {
    return <Text className="ss-res-mvp">{boardWords.mvp}</Text>;
}

/** One player's public badge, read from the player's own entity. */
function RowBadge({ player }: { player: Entity | undefined }) {
    const badge = useTrait(player, PublicRankTrait) ?? null;
    return <RankBadge badge={badge} className="is-row" isNamed />;
}

/** What a refused row press says. A gamepad's press never reaches one. */
const profileAnswerWords: AppAnswerWords = {
    byPress: cardWords.byPress,
    failed: cardWords.profileFailed,
};

/** A pointer press leaves the focus where it was. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** Takes a row's press out of the focus: no stop for Tab or the pad, and
 *  a pointer press leaves the focus on the button the results gave it.
 *
 *  ponytail: the engine's Button takes no `tabIndex` and no pointer
 *  handler, so the element is set here. A pointer-only option on Button,
 *  or the app counting a pad's press, retires this. */
function keepOutOfFocus(element: HTMLButtonElement | null) {
    if (!element) return;
    element.tabIndex = -1;
    element.addEventListener("mousedown", keepFocus);
}

/** A press across a player's row that opens the app's card on them. It
 *  is the pointer's alone, so the results' focus walk and the pad never
 *  land on it: the app opens its card for a click or a tap and refuses a
 *  gamepad's press. */
function ProfilePress({
    name,
    onPress,
}: {
    name: string;
    onPress: () => void;
}) {
    return (
        <Button
            ref={keepOutOfFocus}
            variant={ButtonVariant.Plain}
            label={boardWords.profile(name)}
            className="ss-res-profile"
            onPress={onPress}
        >
            {null}
        </Button>
    );
}

/** `row`'s press, where it has a player to open. */
function readPressable(
    row: BoardRow,
    onPlayerPress: (playerId: string) => void,
) {
    const playerId = readProfilePlayer(row);
    return playerId === null ? null : (
        <ProfilePress name={row.name} onPress={() => onPlayerPress(playerId)} />
    );
}

/** The five-stat scoreboard at the right, the winners first. */
export function Scoreboard({
    teams,
    scores,
    renderBadge,
    onPlayerPress,
}: {
    teams: BoardTeam[];
    scores: Record<Side, number>;
    /** A row's badge in place of the public badge on the player's
     *  entity, such as the proof's fixtures' or none while a match plays. */
    renderBadge?: (playerId: string | null) => ReactNode;
    /** A press on another player's row, by `readProfilePlayer`. Without
     *  it no row takes a press, as while a match plays. */
    onPlayerPress?: (playerId: string) => void;
}) {
    const isOwnBadgeShown = useContext(OwnBadgeShown);
    const ranked = useQuery(PublicRankTrait);
    //  What the player's own row holds beside its name's room.
    const ownBoard = useOwnNameRoom(
        teams
            .flatMap((team) => team.rows)
            .filter((row) => row.isYou)
            .map((row) => `${row.name} ${row.isBest} ${row.isGone}`)
            .join(),
    );
    const findPlayer = (playerId: string | null) =>
        playerId === null
            ? undefined
            : ranked.find(
                  (entity) =>
                      isPlayer(entity) && readPlayerId(entity) === playerId,
              );
    return (
        <Text as="div" className={`ss-res-board ${ownBoard}`}>
            <Text as="div" className="ss-res-line is-heads">
                <Text className="ss-res-cell-name">{boardWords.player}</Text>
                {boardColumns.map(({ key, heading }) => (
                    <Text key={key} className="ss-res-cell">
                        {heading}
                    </Text>
                ))}
            </Text>
            {teams.map((team) => (
                <Text
                    as="div"
                    key={team.side}
                    className={`ss-res-team ${teamClass[team.side]}${team.isWinner ? " is-winner" : ""}`}
                >
                    <Text as="div" className="ss-res-line is-side">
                        <Text className="ss-res-swatch">{null}</Text>
                        <Text className="ss-res-side-name">
                            {boardWords.side(team.side, scores[team.side])}
                        </Text>
                    </Text>
                    {team.rows.map((row, index) => (
                        <Text
                            as="div"
                            key={row.id}
                            className={`ss-res-line is-player${row.isYou ? " is-you" : ""}${row.isGone ? " is-gone" : ""}`}
                            style={{ animationDelay: `${index * 60}ms` }}
                        >
                            <Text as="div" className="ss-res-cell-name">
                                <Text className="ss-res-badge-slot">
                                    {row.isGone ||
                                    row.isBot ||
                                    (row.isYou &&
                                        !isOwnBadgeShown) ? null : renderBadge ? (
                                        renderBadge(row.playerId)
                                    ) : (
                                        <RowBadge
                                            player={findPlayer(row.playerId)}
                                        />
                                    )}
                                </Text>
                                <Text className="ss-res-name">{row.name}</Text>
                                {row.isYou ? (
                                    <Text className="ss-res-tag is-you">
                                        {boardWords.you}
                                    </Text>
                                ) : null}
                                {row.isBest ? <MvpTag /> : null}
                                {row.isBot ? (
                                    <Text className="ss-res-tag">
                                        {boardWords.bot}
                                    </Text>
                                ) : null}
                                {row.isGone ? (
                                    <Text className="ss-res-tag is-gone">
                                        {boardWords.gone}
                                    </Text>
                                ) : null}
                            </Text>
                            {boardColumns.map(({ key }, at) => (
                                <Text key={key} className="ss-res-cell">
                                    {row.values[at]}
                                </Text>
                            ))}
                            {onPlayerPress
                                ? readPressable(row, onPlayerPress)
                                : null}
                        </Text>
                    ))}
                </Text>
            ))}
        </Text>
    );
}

/** The board beat whole, in the split layout: the verdict and score
 *  at the top, the winners' cars on the court at the
 *  left, the board and the detailed Ranked card at the right, Settings at
 *  the top right and the way out along the bottom, over the scene. The
 *  live page and the proof's fixtures both draw it. */
export function ResultsView({
    className,
    shade,
    headline,
    rankCard,
    teams,
    footer,
    renderBadge,
    isSettled = true,
}: {
    isSettled?: boolean;
    className: string;
    shade: ReactNode;
    headline: ResultFacts;
    rankCard: RankCard | null;
    teams: BoardTeam[];
    footer: EndActionsProps;
    renderBadge?: (playerId: string | null) => ReactNode;
}) {
    const toasts = useToasts();
    const scores: Record<Side, number> = {
        [Side.Orange]: headline.orange,
        [Side.Blue]: headline.blue,
    };
    const board = (
        <Scoreboard
            teams={teams}
            scores={scores}
            renderBadge={renderBadge}
            onPlayerPress={(playerId) =>
                void openProfile(playerId).then(
                    (answer) => {
                        //  Such as a player who left the room since the end.
                        const line = readAppAnswer(answer, profileAnswerWords);
                        if (line !== null) toasts.show(line);
                    },
                    () => toasts.show(profileAnswerWords.failed),
                )
            }
        />
    );
    return (
        <Text
            as="div"
            className={`ss-end ss-res ${className}${isSettled ? " is-settled" : ""}`}
        >
            {shade}
            <Text as="div" className="ss-res-head">
                <ResultHeadline {...headline} />
            </Text>
            <Text as="div" className="ss-res-right" style={boardPlace}>
                {rankCard && !isSettled ? (
                    <RankReveal
                        card={rankCard}
                        isWin={headline.mySide === headline.winner}
                    >
                        {board}
                    </RankReveal>
                ) : (
                    <>
                        {board}
                        {rankCard ? <RankCardView card={rankCard} /> : null}
                    </>
                )}
            </Text>
            <Text as="div" className="ss-res-settings ss-k">
                <SettingsButton
                    onPress={() => useMenu.getState().openSettings()}
                />
            </Text>
            <EndActions {...footer} />
            <Toasts toasts={toasts.list} />
        </Text>
    );
}
