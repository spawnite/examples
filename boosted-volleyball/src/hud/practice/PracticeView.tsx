import {
    Button,
    ButtonVariant,
    InputType,
    Text,
    usePreferredInput,
} from "@spawnite/engine";
import { useState, type ReactNode } from "react";
import type { MachineFeedLimit } from "../../bots/machine";
import { drillWords, menuWords } from "../../lobby/menuContent";
import { DrillKind, drills } from "../../practice/drills";
import { drillShots, readPackShots } from "../../practice/drillShots";
import { useHudClass } from "../hudClass";
import { useCornerRowStyle } from "../home/useCornerRowEnd";
import { InputGlyph } from "../kit/glyphs";
import {
    isLaunchedOnInput,
    RepResult,
    type PackScore,
    type PracticeShown,
} from "./packRun";
import { practiceWords } from "./practiceWords";
import { CardPick } from "./CardPick";
import { TakenInput } from "./TakenInput";
import { isLastPack, readNextPack } from "./trainingTiles";
import "./practice.css";

//  Practice's screens over the court, as the kit draws them. In free play
//  the court is clean: the meters, and the keys' row that fades. In a pack
//  the pack's plate stands at the top centre, one size through every
//  state. While the shot's ball waits for the player, the launch cue and
//  the make rule hang under the plate and the shot's step under the keys,
//  and all three leave as the ball flies. The result callout takes the
//  place under the plate for the rep's beat, and the reset and the menu's
//  key stay on a quiet row at the top left, as Rocket League keeps its
//  reset prompt through a drill. The pack's end plate is the one card over
//  the court that takes the input: the Training page is the lobby's, and
//  its key takes the party's leader back to it. Nothing stands in the
//  middle of the screen during play, and the bottom stays the car's.

/** What practice's screens show, and what their presses do. */
export interface PracticeViewProps {
    shown: PracticeShown;
    /** Whether this player leads the drill: the party's leader on the
     *  shared court, and anyone on a court of their own. They alone pick,
     *  step and reset. */
    isLeader: boolean;
    leaderName: string | null;
    /** Another player who just reset the drill, null otherwise. */
    resetByName: string | null;
    /** The lobby's notice, such as why a search ended. */
    notice: string | null;
    /** Why the last pick did not start, null once one starts. */
    pickNotice?: string | null;
    /** What held the machine's last feed, or null where it flew. */
    feedBlock?: MachineFeedLimit | null;
    /** Changes whenever free play's keys should show again: a new drill. */
    hintsKey: string;
    /** Whether the pack's shot waits for the player, its ball held still. */
    isBallWaiting?: boolean;
    /** Whether the court's ball is held still, waiting or not. */
    isBallHeld?: boolean;
    /** Whether free play's keys fade after a few seconds: on in play, off
     *  for a still. */
    isHintFading?: boolean;
    /** Returns to Training from a court this player controls. */
    onTraining: (() => void) | null;
    /** Leaves that court for Home. */
    onLeave?: (() => void) | null;
    onCancelSearch: (() => void) | null;
    onAgain: () => void;
    onNextPack: () => void;
}

/** The notices, in order: each needs the player's eye. */
export function readPracticeNotices({
    notice,
    pickNotice = null,
    resetByName,
    feedBlock = null,
}: Pick<
    PracticeViewProps,
    "notice" | "pickNotice" | "resetByName" | "feedBlock"
>): string[] {
    return [
        pickNotice,
        notice,
        resetByName ? menuWords.drillResetBy(resetByName) : null,
        feedBlock ? practiceWords.feedBlocked : null,
    ].filter((line) => line !== null);
}

export function PracticeView(props: PracticeViewProps) {
    const hudClass = useHudClass();
    const cornerStyle = useCornerRowStyle();
    const isTouch = usePreferredInput() === InputType.Touch;
    const { shown } = props;
    const notices = readPracticeNotices(props);
    const end = shown.kind === "pack" ? shown.end : null;
    const isFading = !isTouch && (props.isHintFading ?? true);
    const isWaiting = (props.isBallWaiting ?? false) && !end;
    return (
        <Text
            as="div"
            className={`${hudClass} ss-practice-frame`}
            style={cornerStyle}
        >
            {/*  The end plate names the pack and holds its pips: the plate
                 and its lines leave under it. */}
            {shown.kind === "pack" && !end ? (
                <PackPlate
                    drill={shown.drill}
                    made={shown.made}
                    missed={shown.missed}
                    shot={end ? null : shown.shot}
                    result={end ? null : shown.result}
                    isRetry={shown.isRetry}
                    isWaiting={isWaiting}
                />
            ) : null}
            {end ? null : (
                <Text
                    as="div"
                    className={`ss-practice-left${shown.kind === "pack" ? " is-pack" : ""}`}
                >
                    <Hints
                        key={props.hintsKey}
                        isPack={shown.kind === "pack"}
                        canStepShot={
                            shown.kind === "pack" && shown.made.length > 1
                        }
                        //  A blocked feed's held ball waits for no one, and
                        //  the step is how the leader tries another shot.
                        isStepShown={
                            isWaiting ||
                            (props.feedBlock != null &&
                                (props.isBallHeld ?? false))
                        }
                        isLeader={props.isLeader}
                        isTouch={isTouch}
                        isFading={isFading}
                        onTraining={props.onTraining}
                    />
                    <Notices notices={notices} />
                </Text>
            )}
            {end ? (
                <Text as="div" className="ss-practice-scrim" aria-hidden>
                    {null}
                </Text>
            ) : null}
            {end && shown.kind === "pack" ? (
                <PackEnd
                    drill={shown.drill}
                    made={shown.made}
                    missed={shown.missed}
                    notices={notices}
                    score={end}
                    isLeader={props.isLeader}
                    leaderName={props.leaderName}
                    isTouch={isTouch}
                    onAgain={props.onAgain}
                    onNextPack={props.onNextPack}
                    onCancelSearch={props.onCancelSearch}
                    onTraining={props.onTraining}
                    onLeave={props.onLeave ?? null}
                />
            ) : null}
        </Text>
    );
}

/** The pack's plate: its name, a pip a shot, filled mint once the shot
 *  is made first try and coral where a miss came, the one under way
 *  outlined in gold, and the shot's number. Its width is fixed, so no pack
 *  and no state moves it. While the shot's ball waits for the player, a
 *  deck under it says how the ball launches and what counts as made; the
 *  rep's result takes its place during the beat. A done pack has no shot
 *  under way and counts its last, though the room already waits on its
 *  first. */
function PackPlate({
    drill,
    made,
    missed,
    shot,
    result,
    isRetry,
    isWaiting,
}: {
    drill: DrillKind;
    made: readonly boolean[];
    missed: readonly boolean[];
    shot: number | null;
    result: RepResult | null;
    /** Whether the shot under way comes again after a miss. */
    isRetry: boolean;
    isWaiting: boolean;
}) {
    const length = made.length;
    const counted = shot ?? length - 1;
    const goal =
        drill === DrillKind.FreePlay ? null : practiceWords.packGoal[drill];
    const move = readShotCue(drill, counted);
    return (
        <Text as="div" className="ss-practice-top">
            <Text
                as="div"
                className="ss-plate ss-notch ss-current-bottom ss-pack-plate"
            >
                <Text className="ss-pack-name">{drillWords[drill].label}</Text>
                <Text className="ss-pack-pips">
                    {made.map((isMade, index) => (
                        <Text
                            key={index}
                            className={readPip(
                                isMade,
                                index === shot,
                                missed[index] ?? false,
                            )}
                        >
                            {null}
                        </Text>
                    ))}
                </Text>
                <Text
                    className="ss-pack-count"
                    aria-label={practiceWords.shotOf(counted + 1, length)}
                >
                    <Text className="ss-pack-count-word">
                        {practiceWords.shot}
                    </Text>{" "}
                    <Text className="ss-pack-now">{counted + 1}</Text>
                    {` / ${length}`}
                </Text>
            </Text>
            {goal !== null ? (
                //  Hidden, not gone, so the deck never moves as it comes.
                <Text
                    as="div"
                    className={`ss-pack-deck ss-plate ss-notch${isWaiting && !result ? "" : " is-hidden"}`}
                >
                    {move !== null ? (
                        <Text as="div" className="ss-pack-cue">
                            {isRetry ? practiceWords.againWith(move) : move}
                        </Text>
                    ) : isLaunchedOnInput(drill) || isRetry ? (
                        <Text as="div" className="ss-pack-cue">
                            {isLaunchedOnInput(drill)
                                ? isRetry
                                    ? practiceWords.retryCue
                                    : practiceWords.launchCue
                                : practiceWords.retry}
                        </Text>
                    ) : null}
                    <Text as="div" className="ss-pack-goal">
                        {goal}
                    </Text>
                </Text>
            ) : null}
            {result ? <Callout result={result} /> : null}
        </Text>
    );
}

/** The move the pack's entry at `packIndex` asks for, or null where its
 *  drill names none. */
function readShotCue(drill: DrillKind, packIndex: number) {
    if (drill === DrillKind.FreePlay) return null;
    const entry = readPackShots(drill)[packIndex];
    const shot = entry ? drillShots[drill][entry.shotIndex] : undefined;
    return (shot && practiceWords.shotCues[drill]?.[shot.key]) ?? null;
}

function readPip(isMade: boolean, isNow: boolean, isMissed: boolean) {
    return `ss-pack-pip${isMade ? " is-made" : ""}${isMissed ? " is-missed" : ""}${isNow ? " is-now" : ""}`;
}

/** The rep's result for its beat: a mint slab with a tick for a made
 *  shot, a slab in the fault's red with a cross for a miss, one shape for
 *  both. It hangs under the plate and moves nothing. */
function Callout({ result }: { result: RepResult }) {
    const isMade = result === RepResult.Made;
    return (
        <Text as="div" className="ss-practice-callout">
            <Text
                as="div"
                className={`ss-slab ${isMade ? "is-mint" : "is-miss"}`}
            >
                <Text>
                    {isMade ? <Tick /> : <Cross />}
                    {isMade ? practiceWords.made : practiceWords.missed}
                </Text>
            </Text>
        </Text>
    );
}

function Tick() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden className="ss-result-tick">
            <path
                d="M3 13 9.5 19.5 21 5"
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
            />
        </svg>
    );
}

function Cross() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden className="ss-result-tick">
            <path
                d="M5 5 19 19M19 5 5 19"
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
            />
        </svg>
    );
}

/** One row of the hint plate: a glyph and its word. */
function HintRow({ glyph, children }: { glyph: ReactNode; children: string }) {
    return (
        <Text as="div" className="ss-hint">
            {glyph}
            <Text className="ss-practice-word">{children}</Text>
        </Text>
    );
}

/** The keys at the top left, the reset for the leader and the Training
 *  page's key for the party's leader on one row. In free play the row fades a few seconds after
 *  it shows, as Rocket League's training hints can. In a pack it stays,
 *  quiet, as Rocket League keeps its reset prompt through a drill, and
 *  the shot's step in a pack of more than one shot shows under it while
 *  the ball waits, or while a blocked feed holds it. On a touch screen the menu's press stays, since it has
 *  no key. */
function Hints({
    isPack,
    canStepShot,
    isStepShown,
    isLeader,
    isTouch,
    isFading,
    onTraining,
}: {
    isPack: boolean;
    canStepShot: boolean;
    isStepShown: boolean;
    isLeader: boolean;
    isTouch: boolean;
    isFading: boolean;
    onTraining: (() => void) | null;
}) {
    const hasKeys = isLeader && !isTouch;
    return (
        <>
            {hasKeys || onTraining ? (
                <Text
                    as="div"
                    className={`ss-plate ss-notch ss-practice-keys${!isPack && isFading ? " is-fading" : ""}`}
                >
                    {hasKeys ? (
                        <HintRow
                            glyph={
                                <InputGlyph input={drills.actions.resetDrill} />
                            }
                        >
                            {practiceWords.reset}
                        </HintRow>
                    ) : null}
                    {onTraining ? (
                        <Button
                            variant={ButtonVariant.Plain}
                            className="ss-hint ss-practice-press"
                            onPress={onTraining}
                        >
                            {isTouch ? null : (
                                <InputGlyph input={drills.actions.lessonMenu} />
                            )}
                            <Text className="ss-practice-word">
                                {practiceWords.trainingMenuRow}
                            </Text>
                        </Button>
                    ) : null}
                </Text>
            ) : null}
            {isPack && hasKeys && canStepShot ? (
                //  Hidden, not gone, so the notices under it never move.
                <Text
                    as="div"
                    className={`ss-plate ss-notch ss-practice-keys ss-practice-step${isStepShown ? "" : " is-hidden"}`}
                >
                    <HintRow
                        glyph={
                            <InputGlyph
                                input={[
                                    { input: drills.actions.previousDrill },
                                    { input: drills.actions.nextDrill },
                                ]}
                                separator=""
                            />
                        }
                    >
                        {practiceWords.shot}
                    </HintRow>
                </Text>
            ) : null}
        </>
    );
}

/** The notices under the hints, which never fade: each asks for the
 *  player's eye. */
function Notices({ notices }: { notices: readonly string[] }) {
    if (notices.length === 0) return null;
    return (
        <Text as="div" className="ss-plate ss-notch ss-practice-notices">
            {notices.map((line) => (
                <Text key={line} className="ss-practice-notice">
                    {line}
                </Text>
            ))}
        </Text>
    );
}

/** The pack's end: the pack's name over Pack done, how many shots went in
 *  first try over its pips, then Again, the next pack by name, the
 *  Training page and the way home, as Rocket League's end of training
 *  offers the pack again, another pack, the menu or the exit. The presses are a list, and one line
 *  at the foot says how to move and pick. Cancel search joins them while
 *  the leader's search runs, and a pick the room did not take says why
 *  under them. A member reads it, and a line names the leader who picks. */
function PackEnd({
    drill,
    made,
    missed,
    notices,
    score,
    isLeader,
    leaderName,
    isTouch,
    onAgain,
    onNextPack,
    onCancelSearch,
    onTraining,
    onLeave,
}: {
    drill: DrillKind;
    made: readonly boolean[];
    missed: readonly boolean[];
    notices: readonly string[];
    score: PackScore;
    isLeader: boolean;
    leaderName: string | null;
    isTouch: boolean;
    onAgain: () => void;
    onNextPack: () => void;
    onCancelSearch: (() => void) | null;
    onTraining: (() => void) | null;
    onLeave: (() => void) | null;
}) {
    const [lead, setLead] = useState<HTMLElement | null>(null);
    const [menu, setMenu] = useState<HTMLElement | null>(null);
    const next = readNextPack(drill);
    const nextName = drillWords[next].label;
    //  A member's plate offers nothing while no search may be cancelled,
    //  so it names no keys.
    const hasPress =
        isLeader ||
        onCancelSearch !== null ||
        onTraining !== null ||
        onLeave !== null;
    const row = (
        word: string,
        onPress: () => void,
        ref?: (element: HTMLElement | null) => void,
    ) => (
        <Button
            variant={ButtonVariant.Plain}
            className="ss-practice-row ss-notch ss-pack-end-row"
            onPress={onPress}
            ref={ref}
        >
            <Text className="ss-practice-word">{word}</Text>
        </Button>
    );
    return (
        <Text as="div" className="ss-practice-card ss-notch ss-pack-end">
            <TakenInput
                lead={lead ?? menu}
                onMenuKey={onTraining ?? undefined}
                onResetKey={isLeader ? onAgain : undefined}
                isCancelKept={onCancelSearch !== null}
            />
            {/*  A short screen scrolls the plate over its foot, which
                 stays in view. */}
            <Text as="div" className="ss-card-scroll">
                <Text as="h2" className="ss-pack-end-title">
                    {drillWords[drill].label}
                </Text>
                <Text className="ss-pack-end-done">
                    {practiceWords.packDone}
                </Text>
                <Text as="div" className="ss-pack-end-score">
                    <Text className="ss-label ss-pack-end-label">
                        <Text className="ss-pack-pip is-made" aria-hidden>
                            {null}
                        </Text>
                        {practiceWords.firstTry}
                    </Text>
                    <Text className="ss-pack-end-digits">
                        {score.firstTry}
                        <Text className="ss-pack-end-of">{` / ${score.length}`}</Text>
                    </Text>
                </Text>
                <Text as="div" className="ss-pack-end-pips" aria-hidden>
                    {made.map((isMade, index) => (
                        <Text
                            key={index}
                            className={readPip(
                                isMade,
                                false,
                                missed[index] ?? false,
                            )}
                        >
                            {null}
                        </Text>
                    ))}
                </Text>
                <Text as="div" className="ss-pack-end-rows">
                    {isLeader ? (
                        <>
                            {row(practiceWords.again, onAgain, setLead)}
                            {row(
                                isLastPack(drill)
                                    ? practiceWords.firstPackTo(nextName)
                                    : practiceWords.nextPackTo(nextName),
                                onNextPack,
                            )}
                        </>
                    ) : null}
                    {onTraining
                        ? row(
                              practiceWords.trainingMenuRow,
                              onTraining,
                              setMenu,
                          )
                        : null}
                    {onLeave ? row(practiceWords.leave, onLeave) : null}
                    {onCancelSearch
                        ? row(menuWords.cancelSearch, onCancelSearch)
                        : null}
                </Text>
                {!isLeader && leaderName ? (
                    <Text className="ss-pack-end-leader">
                        {practiceWords.leaderPicks(leaderName)}
                    </Text>
                ) : null}
                {/*  The line stays when empty, so a notice never grows the
                     plate under the player's press. */}
                <Text
                    as="div"
                    className="ss-practice-notice ss-pack-end-status"
                >
                    {notices[0] ?? null}
                </Text>
            </Text>
            {isTouch || !hasPress ? null : (
                <CardPick
                    className="ss-pack-end-foot"
                    word={practiceWords.select}
                    move={
                        isLeader || onCancelSearch !== null ? "list" : undefined
                    }
                />
            )}
        </Text>
    );
}
