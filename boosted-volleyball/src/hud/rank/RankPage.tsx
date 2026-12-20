import {
    Bar,
    Text,
    usePlayer,
    useQueryFirst,
    useTrait,
} from "@spawnite/engine";
import { isPlayer, readPlayerId } from "@spawnite/engine/core";
import { useLiveReducedMotion } from "@spawnite/ui";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
} from "react";
import { LobbyTrait } from "../../lobby/lobby";
import { RankTrait } from "../../lobby/rank";
import { useFocusMemory, useHoldParkedSelect } from "../results/focusMemory";
import { MainButton, MainState } from "../kit/menu";
import { GlyphPress, glyphPads } from "../results/KeyGlyph";
import { RankChangeSign, rankCardWords } from "../results/rankCard";
import { DivisionSteps } from "./DivisionSteps";
import { readTierStyle } from "./RankBadge";
import { RankMark, type EmblemName } from "./emblemTier";
import { describeRankBar, RankFillWords, RankNextWords } from "./RankBarWords";
import { RankEmblem } from "./RankEmblem";
import {
    RankActionKind,
    RankStanding,
    rankWords,
    readRankPage,
    type RankChange,
    type RankPageView,
    type RankPlay,
} from "./rankPageModel";
import { readKeptChange, readShownChange } from "./settledChange";
import { RankTier } from "../../lobby/rankDisplay";
import "./rankPage.css";

//  The Rank destination, inside the lobby's frame under its rail: the
//  ladder as a wall of seven columns, Bronze to Champion, each tinted in
//  its tier's paint. The player's tier opens wide with its emblem, its
//  name, its divisions and the bar to the next one, and the other tiers
//  stand beside it as the ladder's context. Play Ranked stands at the
//  lower left, beside the car on its stage. The wall starts under the
//  search strip's band.

/** Play Ranked as the home's mode column offers it, with its press. */
export interface RankPlayAction extends RankPlay {
    press: () => void;
}

export interface RankViewProps {
    view: RankPageView;
    onPlay: () => void;
}

/** The last match's change, labelled for a reader that cannot see the
 *  bar's stripe: the eye reads it by its colour and its place, as on the
 *  results' card. */
function LastMatch({ change }: { change: RankChange }) {
    return (
        <Text className={`ss-rank-change is-${change.sign}`}>
            <Text className="ss-rank-change-label sr-only">{change.label}</Text>{" "}
            {change.text}
            {change.sign === RankChangeSign.None ? null : (
                <>
                    {" "}
                    <Text className="ss-rank-change-unit">
                        {rankCardWords.divisionUnit}
                    </Text>
                </>
            )}
        </Text>
    );
}

/** The player's rank as the page tells it: the bar with its words and
 *  the last match's change, or the placements, and the line under them. */
function RankDetail({ view }: Pick<RankViewProps, "view">) {
    const { change, progress, bar, pips } = view;
    return (
        <Text as="div" className="ss-rank-detail">
            {bar && progress !== null ? (
                <>
                    {/* As the results' card lays its bar out: the fill and
                        the change above, a tick at the fill's end, the next
                        division under the bar's end. */}
                    <Text as="div" className="ss-rank-words">
                        <RankFillWords words={bar} />
                        {change ? <LastMatch change={change} /> : null}
                    </Text>
                    <Text as="div" className="ss-rank-meter">
                        <Bar
                            label={describeRankBar(bar)}
                            value={progress}
                            maximum={1}
                            className="ss-rank-bar"
                            classNames={{ fill: "ss-rank-fill" }}
                        />
                        {change && change.previous !== null ? (
                            <Text
                                className={`ss-rank-span is-${change.sign}`}
                                style={readSpanStyle(progress, change.previous)}
                            >
                                {null}
                            </Text>
                        ) : null}
                        <Text
                            className="ss-rank-end"
                            style={{ left: `${progress * 100}%` }}
                        >
                            {null}
                        </Text>
                    </Text>
                    <RankNextWords words={bar} />
                </>
            ) : null}
            {pips ? (
                <>
                    <Text className="ss-rank-sub">{view.line ?? ""}</Text>
                    <Text as="div" className="ss-rank-pips">
                        {/* Every match still to play is drawn alike. */}
                        {Array.from({ length: pips.total }, (_, index) => (
                            <Text
                                key={index}
                                className={`ss-rank-pip${index < pips.played ? " is-played" : ""}`}
                            >
                                {null}
                            </Text>
                        ))}
                    </Text>
                </>
            ) : null}
            {bar === null &&
            pips === null &&
            view.title !== null &&
            view.line !== null ? (
                <Text className="ss-rank-sub">{view.line}</Text>
            ) : null}
            {view.standing === RankStanding.Unread ? <RankSkeleton /> : null}
            {view.explanation !== null ? (
                <Text className="ss-rank-explain">{view.explanation}</Text>
            ) : null}
            {view.note !== null ? (
                <Text className="ss-rank-note">{view.note}</Text>
            ) : null}
        </Text>
    );
}

/** While the rank loads: the bar and the five slots it will fill, drawn
 *  blank, so the card holds its shape. */
function RankSkeleton() {
    return (
        <Text as="div" className="ss-rank-skeleton">
            <Text className="ss-rank-skeleton-bar">{null}</Text>
            <Text className="ss-rank-skeleton-line">{null}</Text>
        </Text>
    );
}

/** The paint behind `emblem`: the tier's, and the clouded sun's for the
 *  page's own marks. */
function readEmblemStyle(emblem: EmblemName) {
    return readTierStyle(
        emblem === RankMark.Offline ? RankTier.Unavailable : emblem,
    );
}

/** The held column's title size in the frame's units: as large as the
 *  column's width lets its longest name, such as "Platinum III", fit,
 *  with room at its sides. The title face runs about 0.88 of its size a
 *  letter at its widest, spaces included. */
function readTitleStyle(
    title: string,
): CSSProperties & Record<"--title-size", string> {
    const width = 300;
    const size = Math.min(58, Math.floor(width / (0.88 * title.length)));
    return { "--title-size": String(size) };
}

/** The wall of seven tiers, the player's own open wide on it. */
function RankWall({ view }: Pick<RankViewProps, "view">) {
    return (
        <Text as="ol" className="ss-wall">
            {view.wall.map((column) => (
                <Text
                    as="li"
                    key={column.tier}
                    className={`ss-wall-col is-${column.tier}${column.isHeld ? " is-held" : ""}`}
                    style={
                        column.tier === RankTier.Gold ||
                        column.tier === RankTier.Champion
                            ? undefined
                            : readTierStyle(column.tier)
                    }
                >
                    {column.isHeld ? (
                        <>
                            <Text className="ss-wall-you">
                                {rankWords.marker}
                            </Text>
                            <RankEmblem
                                tier={column.tier}
                                className="ss-rank-hero-emblem"
                            />
                            {view.reveal !== null ? (
                                <Text className="ss-rank-reveal">
                                    {view.reveal}
                                </Text>
                            ) : null}
                            <Text
                                className="ss-rank-tier"
                                style={readTitleStyle(
                                    view.title ?? column.name,
                                )}
                            >
                                {view.title ?? column.name}
                            </Text>
                            {view.badge.division !== null ? (
                                <DivisionSteps
                                    division={view.badge.division}
                                    className="ss-wall-steps"
                                />
                            ) : null}
                            <RankDetail view={view} />
                        </>
                    ) : (
                        <>
                            <Text as="div" className="ss-wall-slot">
                                <RankEmblem
                                    tier={column.tier}
                                    className="ss-wall-emblem"
                                />
                            </Text>
                            {/* No divisions under a closed tier: nothing
                                here measures the way to the top. */}
                            <Text className="ss-wall-name">{column.name}</Text>
                        </>
                    )}
                </Text>
            ))}
        </Text>
    );
}

/** The page for one `view`, apart from the world, for its stills. */
export function RankView({ view, onPlay }: RankViewProps) {
    //  A pad's first press lands on the one action the page has.
    const isPlayOpen = view.action.isEnabled;
    //  Closed while it holds the focus, as when a search starts, Play
    //  Ranked keeps its ring.
    const { refFor, focused } = useFocusMemory<"play">();
    //  The player's own search gives the focus to the strip's Cancel, so
    //  only a closed Play Ranked or the leader's search parks it here, and
    //  the kit draws a closed button that holds the focus.
    const isParked =
        !isPlayOpen &&
        focused === "play" &&
        view.action.kind !== RankActionKind.Searching;
    //  A second Select while it waits closed lands nowhere, rather than on
    //  the panel's first control.
    useHoldParkedSelect(isParked, glyphPads[GlyphPress.Select]);
    //  This page's own button, where a proof draws a second page.
    const playRef = useRef<HTMLButtonElement | null>(null);
    const rememberPlay = refFor("play");
    const holdPlay = useCallback(
        (element: HTMLButtonElement | null) => {
            playRef.current = element;
            rememberPlay(element);
        },
        [rememberPlay],
    );
    //  A search started from this button: it gives up the focus, and the
    //  home hands it to the strip's Cancel above in the same commit, as on
    //  Home.
    const kindRef = useRef(view.action.kind);
    useEffect(() => {
        const wasPlay = kindRef.current === RankActionKind.Play;
        kindRef.current = view.action.kind;
        const button = playRef.current;
        if (
            wasPlay &&
            view.action.kind === RankActionKind.Searching &&
            button !== null &&
            document.activeElement === button
        )
            button.blur();
    }, [view.action.kind]);
    //  Only Play Ranked takes a free focus: while a search runs, the
    //  strip's Cancel above holds it, as on Home.
    const isPlayTaking = isPlayOpen && view.action.kind === RankActionKind.Play;
    useEffect(() => {
        if (!isPlayTaking) return;
        const button = playRef.current;
        const active = document.activeElement;
        if (button && (!active || active === document.body))
            button.focus({ preventScroll: true });
    }, [isPlayTaking]);
    //  The game's Reduced motion setting stills the page, as the match
    //  screen's panels are stilled, beside the system's own preference.
    const isStill = useLiveReducedMotion();
    const isOffline = view.emblem === RankMark.Offline;
    const play = (
        <Text as="div" className="ss-rank-play">
            <PlayRanked
                action={view.action}
                onPlay={onPlay}
                buttonRef={holdPlay}
            />
            {view.action.clock ? (
                <Text className="sr-only">{rankWords.blockClock}</Text>
            ) : null}
        </Text>
    );
    const isHeld = view.wall.some((column) => column.isHeld);
    return (
        <Text
            as="div"
            className={`ss-rank${isStill ? " ss-still" : ""}`}
            aria-label={rankWords.title}
        >
            <RankWall view={view} />
            {/* With no tier held, the player's standing stands above Play
                Ranked: its title, then the emblem with the count or the
                line beside it, narrow enough to keep clear of the car. */}
            {isHeld ? null : (
                <Text
                    as="div"
                    className={`ss-rank-hero is-${view.standing}${isOffline ? " is-offline" : ""}`}
                    style={
                        view.emblem ? readEmblemStyle(view.emblem) : undefined
                    }
                >
                    <Text className="ss-rank-tier">{view.title ?? ""}</Text>
                    <Text as="div" className="ss-rank-hero-row">
                        {view.emblem ? (
                            <RankEmblem
                                tier={view.emblem}
                                className="ss-rank-hero-emblem"
                            />
                        ) : (
                            <Text className="ss-rank-loading-crest">
                                {null}
                            </Text>
                        )}
                        <RankDetail view={view} />
                    </Text>
                    {isOffline ? play : null}
                </Text>
            )}
            {isOffline ? null : play}
        </Text>
    );
}

/** Play Ranked as the kit's main button: open, closed with its reason
 *  on the kit's plate above it and a block's clock inside, or the search
 *  or the load under way. */
function PlayRanked({
    action,
    onPlay,
    buttonRef,
}: {
    action: RankPageView["action"];
    onPlay: () => void;
    buttonRef: (element: HTMLButtonElement | null) => void;
}) {
    const face = {
        label: action.label,
        onPress: onPlay,
        ref: buttonRef,
        clock: action.clock ?? undefined,
    };
    if (action.isEnabled) return <MainButton {...face} />;
    //  A member's view of the leader's search says who leads it, so it
    //  reads as closed with its reason. The player's own search and a load
    //  read as under way, with no lock and no plate.
    if (action.kind === RankActionKind.Play || action.reason !== null)
        return (
            <MainButton
                {...face}
                state={MainState.Locked}
                //  Empty where the page's own words already say why, as
                //  the unavailable card does: the kit then draws no plate.
                reason={action.reason ?? ""}
            />
        );
    return <MainButton {...face} state={MainState.Busy} />;
}

/** The last match's span on the bar, between where it stood before and
 *  the fill's end now: a gain ends at the fill's end, a loss starts
 *  there. */
function readSpanStyle(
    progress: number,
    previous: number,
): CSSProperties & Record<"--from" | "--to", string> {
    return {
        "--from": String(Math.min(previous, progress)),
        "--to": String(Math.max(previous, progress)),
    };
}

/** The Rank page's view for this page's player. `play` is Play Ranked as
 *  the home's column decides it, which no hook of the page reads. The
 *  page and its hint bar read this one view, so the bar offers Select
 *  only where the button opens. */
export function useRankPageView(play: RankPlay): RankPageView {
    const me = usePlayer();
    const rank = useTrait(me, RankTrait) ?? null;
    const playerId = me && isPlayer(me) ? readPlayerId(me) : null;
    //  Read once on the page's first render: the match's end wrote it
    //  before this page loaded.
    const [kept] = useState(readKeptChange);
    const lobby = useTrait(useQueryFirst(LobbyTrait), LobbyTrait);
    return readRankPage({
        rank: rank && {
            ...rank,
            change: readShownChange(rank, playerId, kept),
        },
        hasQueueService: lobby?.hasQueueService ?? null,
        play,
    });
}
