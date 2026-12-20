import { BoostStep } from "../night/boost";
import {
    Align,
    AudioBusName,
    Bar,
    BarSize,
    DayCycleTrack,
    formatHudLength,
    Gap,
    Hud,
    Icon,
    InputKind,
    isMotionReduced,
    Modal,
    ModalVariant,
    Panel,
    playSound,
    readBoundKeys,
    Row,
    Slot,
    Stack,
    takeInput,
    Text,
    useAction,
    useCharacter,
    useLoading,
    useMenu,
    useQuery,
    useSettings,
    useTrait,
    useWorld,
    useWorldRead,
    type DayCycleCountdown,
    type DayCycleSegment,
} from "@spawnite/engine";
import { playType, PlayType } from "./type";
import {
    SealedRosterTrait,
    isDefender,
    isRunning,
    isSiegeEndStage,
    readSealedAccounts,
    readWaveOpensAt,
    SiegeLoss,
    SiegeStage,
    SiegeTrait,
    type NightBites,
    type SiegeRecord,
    type SiegeEndStage,
} from "../night/siege";
import { EmberCarryTrait } from "../night/embers";
import { emberDrop } from "../night/table";
import { readBellOffer } from "../night/bellOffer";
import { findNightPay, readLeftLevel } from "../night/pay";
import { NightOutcome, NightRole } from "../night/record";
import { formatClock } from "./clock";
import { playNightWarning } from "./nightWarnings";
import { LessonLine } from "./LessonLine";
import { useResultReopen } from "./resultReopen";
import { useMapScreen } from "../map/MapScreen";
import {
    useCallback,
    useEffect,
    useEffectEvent,
    useReducer,
    useRef,
    useState,
} from "react";
import { characters } from "@spawnite/engine/characters";
import {
    createQuery,
    DownedTrait,
    findCharacter,
    measureLength,
    readEach,
    readGameSeconds,
    readLocalPlayer,
    readPlayerId,
    readSecondsUntil,
    readUnixSeconds,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { isPineSiege, PineEnd, PineEventTrait } from "../pine/eventTrait";
import {
    isLastRound,
    pineJoinLine,
    readPineGapFact,
    readPineWaveFact,
} from "../pine/lines";
import { PineStagePips } from "../pine/PineStagePips";
import { PineReceiptTrait, type PineReceipt } from "../pine/receipt";
import { openLadder } from "./LadderScreen";
import { BoardFight, BoardRankingTrait, PineBoardTrait } from "../board/traits";
import { isInPineFight } from "../pine/reach";
import { tierCues } from "../landmarks/payCues";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { readLocalHomeLevel } from "../group/view";
import { LanternTrait, readLanternLight } from "../lantern/lantern";
import { useLanternPanel } from "../lantern/LanternPanel";
import { lanterns } from "../lantern/lanterns.plugin";
import { readGroupRestLeft } from "../night/rest";
import {
    daySeconds,
    duskSeconds,
    NightPhase,
    type NightClock,
    nightPhases,
    readNightClock,
} from "../night/clock";
import {
    takeAwardCue,
    composeResultCard,
    lateCardSeconds,
    readPineSettlement,
    type PinePay,
    ResultTone,
    useResultCardShowing,
    type NightEnd,
    type ResultCard as ResultCardRecord,
    type ResultFacts,
} from "./resultCard";
import { keepWaitingResults } from "./waitingResults";
import {
    EndFate,
    readCardState,
    readPineDefender,
    type EndFacts,
} from "./cardState";
import {
    AwaySetupTag,
    readyLine,
    AwayWaitLine,
    AwayWaitNews,
    OfferLine,
    useAwayStrip,
    type AwayStripState,
} from "./AwayStrip";
import { ResultCardView } from "./ResultCardView";
import { ResultPlateView } from "./ResultPlateView";
import { night } from "../night/night.plugin";
import {
    composePinePlate,
    composeResultPlate,
    readOpenedGives,
    type PinePlateFacts,
    type PineTally,
} from "./resultPlate";
import {
    BeatKind,
    countLandedBeats,
    findLandedBeat,
    listPlateBeats,
    listSoundedBeats,
    readPlateShape,
    type PlateBeat,
} from "./plateBeats";
import { readBeatSounds } from "./plateSounds";
import {
    copyNightResult,
    NightResultTrait,
    type NightResultRecord,
} from "../night/result";
import {
    countBites,
    CreatureMarks,
    BellLine,
    LevelTag,
    isNightLeadShown,
    isWaveClearedShown,
    type BellState,
    isSettling,
    NightLead,
    NightStrip,
    readStripLeft,
    WaveCleared,
} from "./NightStrip";
import { isNightCardLead } from "./nightCardState";
import { NewsRank, TopNews, TopPlace, TopRow } from "./topSlots";
import {
    OpenCardFlag,
    OpenCardKind,
    useCardOpen,
    useOpenCards,
} from "./openCard";
import { isEarlyNight, readPickedCall } from "../night/ringing";
import { readStartState, readWindowFacts } from "../lantern/windowState";
import { DepthTag } from "../deep/DepthTag";

//  The day's line at the top centre, under the compass, as Arc Raiders
//  stands its round timer under its own: the phase and the time to the
//  danger, "Dusk · Nightfall in 00:48", then through the night "Night ·
//  Dawn in 05:20". By day the sun's mark stands for the word, which the
//  sky already says. It names the event rather than the next phase, since
//  players read a bare clock as a mission timer (Epic's Fortnite study).
//  The engine's strip of the cycle stays off, its default: under the
//  compass it reads as a second scale to learn, and its marks need
//  explaining while the line alone answers the question. A fought night
//  takes the line over with what a newcomer acts on, its flame and its
//  wave, and its end shows its defenders one card until they continue
//  past it. A lost night's resting bell keeps its count on the line
//  after the card.
//  Until the player's group holds its first night, the line names the
//  phase alone: the world's night brings no creature to a home, so its
//  count would read as a second night beside the one the tracker says
//  they start. Its dusk tolls no warning either, since it warns of
//  nothing that reaches them, in the siege's own sounds.

/** Each phase's word and mark on the line. */
const segments: Readonly<Record<NightPhase, DayCycleSegment>> = {
    [NightPhase.Dawn]: { label: "Dawn", icon: "sunrise" },
    [NightPhase.Day]: { label: "Day", icon: "sun" },
    [NightPhase.Dusk]: { label: "Dusk", icon: "sunset" },
    [NightPhase.Night]: { label: "Night", icon: "moon" },
};

/** Whether the line counts down to the world's nightfall for the page's
 *  player: not until their group has held a first night, which raises
 *  its home to level 2, so a newcomer's one night is the one the tracker
 *  says they start. A page with no player shows it. */
function isWorldCountShown(world: World) {
    if (!readLocalPlayer(world)) return true;
    const level = readLocalGroup(world)?.get(GroupTrait)?.level ?? 1;
    return level >= 2;
}

/** Seconds before the nightfall in which the time's mark grows. */
const nearNightfallSeconds = 60;

/** Whole seconds from `clock` to the turn the line counts to: the
 *  nightfall from the dawn, the day and the dusk, and the dawn through the
 *  night, as the track's own countdown counts. */
function readSecondsToTurn(clock: NightClock) {
    const left = clock.phaseSecondsLeft;
    const after =
        clock.phase === NightPhase.Dawn
            ? daySeconds + duskSeconds
            : clock.phase === NightPhase.Day
              ? duskSeconds
              : 0;
    return Math.ceil(left + after);
}

/** The day's line by the game's own hand: the phase's mark and the time
 *  left to the next turn, small and on no plate, growing for the last
 *  minute before the nightfall. A small "left" follows the figures, since
 *  bare figures beside the sun read as the time of day. For a newcomer, whose line keeps no
 *  count, the mark alone. The words stand in its label.
 *  ponytail: the engine's track draws every phase's word on a plate; a
 *  quiet look of its own would take the line back into it. */
function PhaseLine({ phase }: { phase: NightPhase }) {
    const isCountShown = useWorldRead(isWorldCountShown);
    const secondsLeft = useWorldRead((world) => {
        const clock = readNightClock(world);
        return isCountShown && clock ? readSecondsToTurn(clock) : null;
    });
    const { label, icon } = segments[phase];
    const isToDawn = phase === NightPhase.Night;
    const turn = isToDawn ? countdown.endLabel : countdown.startLabel;
    const isNear =
        secondsLeft !== null &&
        !isToDawn &&
        secondsLeft <= nearNightfallSeconds;
    return (
        <Row
            gap={Gap.None}
            {...(secondsLeft === null
                ? { role: "status", "aria-label": `The day's phase: ${label}` }
                : {
                      role: "timer",
                      "aria-live": "off" as const,
                      "aria-label": `${turn} in ${formatClock(secondsLeft)}`,
                  })}
            className={
                isNear
                    ? "ll-top-tag ll-time ll-time-near"
                    : "ll-top-tag ll-time"
            }
        >
            {icon && <Icon name={icon} className="ll-time-mark text-current" />}
            {secondsLeft !== null && (
                <>
                    <Text aria-hidden className="hud-number">
                        {formatClock(secondsLeft)}
                    </Text>
                    <Text aria-hidden className="ll-time-left">
                        left
                    </Text>
                </>
            )}
        </Row>
    );
}

/** The shades come with the night and go at the dawn. */
const countdown: DayCycleCountdown<NightPhase> = {
    startPhase: NightPhase.Night,
    endPhase: NightPhase.Dawn,
    startLabel: "Nightfall",
    endLabel: "Dawn",
};

/** The siege's stages a player fights in, which the line counts waves
 *  for; the rest are its outcomes. */
const foughtStages: readonly SiegeStage[] = [
    SiegeStage.Ready,
    SiegeStage.Wave,
    SiegeStage.Gap,
];

const siegeRecords = createQuery(SiegeTrait);
const lanternRecords = createQuery(LanternTrait);

/** Whether `siege`, holding `record`, has ended: a home night past its
 *  fought stages, the Pine's event once it names its end. */
function isNightEnded(siege: Entity, record: { stage: SiegeStage }) {
    const end = siege.get(PineEventTrait)?.end;
    return end === undefined
        ? !foughtStages.includes(record.stage)
        : end !== "";
}

/** A night's end as the page first saw it: the end, the Unix second it
 *  ended at, or the page saw it at where its record keeps no stamp, and
 *  the facts its card reads that the settlement or the room's removal may
 *  take away. */
interface SeenEnd {
    end: NightEnd;
    facts: Pick<
        ResultFacts,
        | "isOwn"
        | "isFixture"
        | "pot"
        | "isRising"
        | "isStaked"
        | "isHelper"
        | "level"
        | "find"
        | "stake"
        | "back"
        | "boost"
        | "lostTo"
        | "wave"
        | "waves"
        | "bites"
        | "isOwnNight"
        | "isSolo"
    >;
    /** Its lantern's group, whose level a held rise raises. */
    group: Entity | null;
    lantern: Entity | null;
    /** When its bell rang it, which tells a later night at its lantern. */
    rungAtSeconds: number;
    /** When it ended, which orders the cards that wait. */
    endedAtSeconds: number;
    /** The level it left its lantern at, from what the room paid the page's
     *  player, or its group's level once this page saw it settled where the
     *  room paid none; a later night's rise leaves it as it was. */
    settledLevel: number | null;
    /** The night itself, whose settlement the card waits on. */
    siege: Entity;
    /** Its result once settled, kept so the plate stays as the room
     *  takes the night away; null before, and for the Pine's. */
    result: NightResultRecord | null;
    /** The Pine's pay to this page's player, kept from the first time its
     *  settlement reached the page, so a later fight's leaves it; its
     *  waiting line follows its own receipt. */
    pinePay: PinePay;
    /** The Pine's board for this end, kept from the step its settlement
     *  paid the page's player, so a later fight's leaves it. */
    pineBoard: PineBoard | null;
    /** What the page counted of the Pine's fight as it ended, which its
     *  plate totals; null for a home night. */
    pineTally: PineTally | null;
}

type PineBoard = NonNullable<ResultFacts["pineBoard"]>;

/** Whose lantern a night was at, as the page saw it while the night ran,
 *  since a lantern that goes takes its group with it. */
interface NightHome {
    group: Entity | null;
    isOwn: boolean;
    isFixture: boolean;
}

/** Whose lantern `siege` stands at, for the page's player in `local`, or
 *  undefined while the page holds no lantern or group for it. */
function readNightHome(
    siege: Entity,
    local: Entity | null,
): NightHome | undefined {
    const lantern = siege.get(SiegeTrait)?.lantern?.get(LanternTrait);
    const group = lantern?.group;
    if (!lantern || !group?.has(GroupTrait)) return undefined;
    return { group, isOwn: group === local, isFixture: lantern.planter === "" };
}

/** The page's own part of `siege`'s settled night, as the room sent it, or
 *  undefined before it did, off the night's list, or at the Pine. */
function readOwnPay(world: World, siege: Entity) {
    const roster = siege.get(SiegeTrait)?.sealedRoster?.get(SealedRosterTrait);
    return roster?.night
        ? findNightPay(readLocalPlayer(world), roster.night)
        : undefined;
}

/** The level `siege`'s night left its lantern at: read from what the room
 *  paid the page's player, which no later night moves, so a page that first
 *  sees it settled after a later rise still reads its own; else `group`'s
 *  level once it settled, or null before. */
function readSettledLevel(
    world: World,
    siege: Entity,
    record: Pick<SiegeRecord, "level" | "isSettled">,
    group: Entity | null,
) {
    const pay = readOwnPay(world, siege);
    if (pay && pay.outcome !== NightOutcome.Running)
        return readLeftLevel(pay, record.level);
    return record.isSettled ? readGroupLevel(group) : null;
}

/** The facts of `siege`'s card as it ends: what the night paid from the
 *  room, and its lantern's owner from `home` where the lantern went. */
function readEndFacts(
    world: World,
    siege: Entity,
    home: NightHome | undefined,
): SeenEnd["facts"] {
    const record = siege.get(SiegeTrait);
    const pay = readOwnPay(world, siege);
    const nightHome = readNightHome(siege, readLocalGroup(world)) ?? home;
    //  The stake rows are the player's own puts and what the room gave the
    //  player back. Copied, since the page's read keeps no record of the
    //  store's.
    const stake = { ...pay?.stake };
    return {
        isOwn: nightHome?.isOwn ?? false,
        isFixture: nightHome?.isFixture ?? false,
        pot: pay?.pot ?? 0,
        isRising: pay?.isRise ?? false,
        isStaked: Object.keys(stake).length > 0,
        isHelper: pay?.role === NightRole.Helper,
        level: record?.level ?? 0,
        find: { ...pay?.find },
        stake,
        back: { ...pay?.stakeBack },
        boost: record?.boost ?? BoostStep.None,
        lostTo: record?.lostTo ?? SiegeLoss.None,
        wave: record?.wave ?? 0,
        waves: record?.waves ?? 0,
        bites: copyBites(record?.bites ?? {}),
        isOwnNight: isOwnNightOf(
            siege,
            readLocalGroup(world),
            readLocalAccount(world),
        ),
        //  The downs rule's own count: a solo gets its one get-up.
        isSolo: readSealedAccounts(siege).length === 1,
    };
}

/** `bites` copied out of the world's record, each kind's entry too. */
const copyBites = (bites: Readonly<NightBites>): NightBites =>
    Object.fromEntries(
        Object.entries(bites).map(([kind, each]) => [kind, { ...each }]),
    );

/** The Pine's event's end on `siege`, null for a home night, or
 *  undefined for an end the game does not know, which shows no card. */
function readPineEnd(siege: Entity): PineEnd | null | undefined {
    const end = siege.get(PineEventTrait)?.end;
    if (end === undefined) return null;
    return Object.values(PineEnd).find((each) => each === end);
}

/** The level of `group`, or null with none. */
const readGroupLevel = (group: Entity | null) =>
    group?.get(GroupTrait)?.level ?? null;

/** Whether a later night stands at `ended`'s lantern: one running, or one
 *  rung after it, which a page back from a resync may first see ended. */
function isRungAgain(
    world: World,
    ended: Pick<SeenEnd, "siege" | "lantern" | "rungAtSeconds">,
) {
    if (!ended.lantern) return false;
    let isLater = false;
    readEach(world, siegeRecords, ([record], siege) => {
        if (siege === ended.siege || record.lantern !== ended.lantern) return;
        if (isRunning(siege) || record.rungAtSeconds > ended.rungAtSeconds)
            isLater = true;
    });
    return isLater;
}

/** Whether a window other than the result card is open. */
const isAnyWindowOpen = (state: {
    open: Readonly<Record<string, OpenCardKind>>;
}) => Object.keys(state.open).some((name) => name !== resultCardName);

/** The ended night whose card stands, until the player continues past
 *  it, or null, with the way to continue, as `readCardState` in
 *  `src/hud/cardState.ts` decides from what this gathers. A card the player
 *  has seen stays. With no night of the player's own running, the track's
 *  night's card opens, else the newest night the player defended. It
 *  yields while a place is offered to the player's home, `isOffered`, whose
 *  start the lantern's window holds. A page
 *  that never saw the night fought shows its card only within
 *  `lateCardSeconds` of its end, timed from its record's stamp, or from
 *  the first frame this page saw it where a restart left none. */
function useNightResult(
    shown: Entity | null,
    isOffered: boolean,
): {
    ended: SeenEnd;
    pinePay: PinePay;
    pineBoard: PineBoard | null;
    isShown: boolean;
    /** Whether the player reopened it, which shows it whole at once. */
    isReopened: boolean;
    dismiss: () => void;
} | null {
    const endsRef = useRef(new Map<Entity, SeenEnd>());
    //  The nights this page saw fought.
    const foughtRef = useRef(new Set<Entity>());
    const dismissedRef = useRef(new Set<Entity>());
    const firstSeenRef = useRef(new Map<Entity, number>());
    const homesRef = useRef(new Map<Entity, NightHome>());
    const seenRef = useRef<Entity | null>(null);
    const lastHeldRef = useRef<Entity | null>(null);
    //  The held night the player last reopened.
    const reopenedRef = useRef<Entity | null>(null);
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    const isWindowOpen = useOpenCards(isAnyWindowOpen);
    const isMenuOpen = useMenu((state) => state.open);
    const isCovered = useLoading((state) => state.covered);
    const character = useCharacter();
    const result = useWorldRead((world) => {
        const ends = endsRef.current;
        const fought = foughtRef.current;
        const dismissed = dismissedRef.current;
        const firstSeen = firstSeenRef.current;
        const homes = homesRef.current;
        const group = readLocalGroup(world);
        let isOwnNightRunning = false;
        const now = readUnixSeconds(world);
        const facts: EndFacts<Entity>[] = [];
        readEach(world, siegeRecords, ([record], siege) => {
            //  A night of the player's own runs: one it defends, or its
            //  group's through the bell's lead, as the roster seals at the
            //  first wave and the group's members are on none before it.
            if (
                !isOwnNightRunning &&
                isRunning(siege) &&
                (isNightDefender(world, siege) ||
                    (record.stage === SiegeStage.Ready &&
                        isGroupNight(siege, group)))
            )
                isOwnNightRunning = true;
            if (!isNightEnded(siege, record)) {
                ends.delete(siege);
                dismissed.delete(siege);
                firstSeen.delete(siege);
                fought.add(siege);
                const home = readNightHome(siege, group);
                if (home) homes.set(siege, home);
                return;
            }
            const seen = ends.get(siege);
            if (seen) {
                //  A new end for each change, so the read draws it: the
                //  answer that held the old one compares the same.
                const settledLevel =
                    seen.settledLevel ??
                    readSettledLevel(world, siege, record, seen.group);
                const result = seen.result ?? readKeptResult(record);
                if (
                    settledLevel !== seen.settledLevel ||
                    result !== seen.result
                )
                    ends.set(siege, { ...seen, settledLevel, result });
                return;
            }
            if (dismissed.has(siege)) return;
            const pineEnd = readPineEnd(siege);
            if (pineEnd === undefined) return;
            if (pineEnd === null && !isSiegeEndStage(record.stage)) return;
            //  Late by when the page first saw it ended, so a roster or a
            //  player that arrives after that keeps a timely card.
            if (!firstSeen.has(siege)) firstSeen.set(siege, now);
            const seenAt = firstSeen.get(siege) ?? now;
            const atSeconds =
                record.endedAtSeconds < 0 ? seenAt : record.endedAtSeconds;
            facts.push({
                night: siege,
                endedAtSeconds: atSeconds,
                fate: EndFate.Undecided,
                isDefender: readNightDefender(world, siege),
                isLate:
                    !fought.has(siege) && seenAt - atSeconds >= lateCardSeconds,
                isRungAgain: isRungAgain(world, {
                    siege,
                    lantern: record.lantern ?? null,
                    rungAtSeconds: record.rungAtSeconds,
                }),
            });
        });
        //  A waiting card outlives its record, since a defender's result
        //  is never lost.
        for (const each of ends.values())
            if (!dismissed.has(each.siege))
                facts.push({
                    night: each.siege,
                    endedAtSeconds: each.endedAtSeconds,
                    fate: EndFate.Recorded,
                    isDefender: true,
                    isLate: false,
                    isRungAgain: isRungAgain(world, each),
                });
        const state = readCardState({
            ends: facts,
            seen: seenRef.current,
            shown,
            isOwnNightRunning,
            isWindowOpen: isWindowOpen || isOffered,
            isMenuOpen,
            isCovered,
            isDowned: !!character?.has(DownedTrait),
        });
        for (const each of facts) {
            if (!state.recorded.includes(each.night)) continue;
            const seen = readSeenEnd(
                world,
                each.night,
                each.endedAtSeconds,
                homes.get(each.night),
            );
            if (seen) ends.set(each.night, seen);
        }
        const receipt = readLocalPlayer(world)?.get(PineReceiptTrait);
        for (const each of ends.values()) {
            if (each.end.kind !== "pine") continue;
            each.pinePay = readPineSettlement(
                receipt,
                each.endedAtSeconds,
                each.pinePay,
            );
            each.pineBoard ??= readPineBoard(
                world,
                receipt,
                each.endedAtSeconds,
            );
        }
        for (const night of state.dismissed) dismissed.add(night);
        let lastHeld = lastHeldRef.current;
        const previous = lastHeld && ends.get(lastHeld);
        if (previous && isRungAgain(world, previous)) {
            lastHeldRef.current = null;
            lastHeld = null;
        }
        //  Keep the latest held plate for an explicit reopen, even after
        //  the room takes the night away.
        for (const siege of dismissed)
            if (!siege.isAlive() && siege !== lastHeld) {
                dismissed.delete(siege);
                ends.delete(siege);
            }
        for (const memory of [fought, firstSeen, homes])
            for (const siege of memory.keys())
                if (!siege.isAlive() && !ends.has(siege)) memory.delete(siege);
        seenRef.current = state.seen;
        //  Read from the result as recorded, or the night's own record.
        keepWaitingResults(
            world,
            state.owed.map(
                (night) =>
                    ends.get(night)?.lantern ??
                    night.get(SiegeTrait)?.lantern ??
                    null,
            ),
        );
        const ended = state.card === null ? undefined : ends.get(state.card);
        return {
            ended,
            pinePay: ended?.pinePay ?? null,
            pineBoard: ended?.pineBoard ?? null,
            isShown:
                state.isShown &&
                !(ended && isHeldPlate(ended) && isOwnNightRunning),
            //  As G may reopen it, but for the menu, whose row stands
            //  while the menu is open and presses once it has closed.
            canReopenFromMenu:
                lastHeld !== null &&
                !ended &&
                !isOwnNightRunning &&
                !isWindowOpen &&
                !isOffered &&
                !isCovered &&
                !character?.has(DownedTrait),
        };
    });
    const canReopen = result.canReopenFromMenu && !isMenuOpen;
    //  Reads refs alone, so one function serves every render.
    const reopen = useCallback(() => {
        const lastHeld = lastHeldRef.current;
        if (!lastHeld) return;
        dismissedRef.current.delete(lastHeld);
        seenRef.current = lastHeld;
        reopenedRef.current = lastHeld;
        redraw();
    }, []);
    useAction(night.actions.result, { enabled: canReopen, onPress: reopen });
    //  The menu's row presses the same reopen, while it is valid.
    useEffect(() => {
        if (!result.canReopenFromMenu) return;
        useResultReopen.setState({ reopen });
        return () => useResultReopen.setState({ reopen: null });
    }, [result.canReopenFromMenu, reopen]);
    const { ended, pinePay, pineBoard, isShown } = result;
    if (!ended) return null;
    return {
        ended,
        pinePay,
        pineBoard,
        isShown,
        isReopened: ended.siege === reopenedRef.current,
        dismiss: () => {
            const lastHeld = lastHeldRef.current;
            const previous = lastHeld && endsRef.current.get(lastHeld);
            if (
                isHeldPlate(ended) &&
                (!previous || ended.endedAtSeconds > previous.endedAtSeconds)
            )
                lastHeldRef.current = ended.siege;
            dismissedRef.current.add(ended.siege);
            redraw();
        },
    };
}

function isHeldPlate({ end, result }: SeenEnd) {
    return (
        result !== null && end.kind === "home" && end.stage === SiegeStage.Held
    );
}

/** What the page keeps of `siege`'s end as its card is recorded, or null
 *  for an end the game does not know. */
function readSeenEnd(
    world: World,
    siege: Entity,
    atSeconds: number,
    home: NightHome | undefined,
): SeenEnd | null {
    const record = siege.get(SiegeTrait);
    const pineEnd = readPineEnd(siege);
    if (!record || pineEnd === undefined) return null;
    const pine = siege.get(PineEventTrait);
    const isTimedOut =
        !!pine &&
        pine.deadlineAtSeconds >= 0 &&
        pine.endedAtSeconds >= pine.deadlineAtSeconds &&
        record.flame > 0;
    const group =
        (readNightHome(siege, readLocalGroup(world)) ?? home)?.group ?? null;
    return {
        end:
            pineEnd === null
                ? { kind: "home", stage: record.stage as SiegeEndStage }
                : { kind: "pine", end: pineEnd, isTimedOut },
        facts: readEndFacts(world, siege, home),
        group,
        lantern: record.lantern ?? null,
        rungAtSeconds: record.rungAtSeconds,
        endedAtSeconds: atSeconds,
        settledLevel: readSettledLevel(world, siege, record, group),
        siege,
        result: readKeptResult(record),
        pinePay: null,
        pineBoard: null,
        pineTally: pine
            ? {
                  wavesCleared: record.wavesCleared,
                  kills: record.kills,
                  seconds:
                      pine.firstWaveAtSeconds >= 0 && pine.endedAtSeconds >= 0
                          ? Math.max(
                                pine.endedAtSeconds - pine.firstWaveAtSeconds,
                                0,
                            )
                          : 0,
              }
            : null,
    };
}

/** A settled night's result from its sealed roster, copied out, or null
 *  before its settlement wrote one. */
function readKeptResult(
    record: Pick<SiegeRecord, "sealedRoster">,
): NightResultRecord | null {
    const result = record.sealedRoster?.get(NightResultTrait);
    return result && result.rows.length > 0 ? copyNightResult(result) : null;
}

/** Whole seconds `group`'s bell still rests after a lost night, or 0. */
function readRestSeconds(world: World, group: Entity | null) {
    const record = group?.get(GroupTrait);
    return record
        ? Math.ceil(readGroupRestLeft(record, readUnixSeconds(world)))
        : 0;
}

/** The offer a newcomer outside the Pine's dark reads while its event
 *  runs (C-01): the fight, which a step into the dark joins, or the plot
 *  the first objective already points at. It names no player and no
 *  distance. */
export const newcomerOffer = `The Pine's fight is on. ${pineJoinLine}, or go make your claim.`;
/** The offer before the first wave, while no smoke column marks the dark
 *  yet: the Pine itself is the way in. */
export const newcomerGatherOffer =
    "The Pine's fight is gathering. Head for the Pine to join, or go make your claim.";

/** The page's player's account, or "" with none. */
function readLocalAccount(world: World) {
    const player = readLocalPlayer(world);
    return player ? readPlayerId(player) : "";
}

/** The local player's group, or null for none, as a newcomer starts. */
function readLocalGroup(world: World) {
    const player = readLocalPlayer(world);
    return player ? findPlayerGroup(world, readPlayerId(player)) : null;
}

/** Whether the local player is in no group, as a newcomer starts. */
function isNewcomer(world: World) {
    return !!readLocalPlayer(world) && readLocalGroup(world) === null;
}

/** Whether `siege` is the night of the player of `account` in `group`:
 *  its group's, or one on its roster. Its lessons, its bar's pulses and
 *  its card's fix teach these alone, never a bystander shown a
 *  neighbour's night. */
function isOwnNightOf(siege: Entity, group: Entity | null, account: string) {
    return (
        isGroupNight(siege, group) ||
        (account !== "" && isDefender(siege, account))
    );
}

/** Whether the page's own character can still fight in this event. */
function readLocalPineDefender(world: World, siege: Entity) {
    const player = readLocalPlayer(world);
    const character = player && findCharacter(world, player);
    return character?.has(TransformTrait)
        ? isInPineFight(siege, character)
        : null;
}

/** Whether the page's player defended the night and sees its card and cues. */
function isNightDefender(world: World, siege: Entity) {
    if (isPineSiege(siege)) return readLocalPineDefender(world, siege) ?? false;
    const account = readLocalAccount(world);
    return account !== "" && isDefender(siege, account);
}

/** Whether the page's player defended `siege`, or null while the page
 *  does not hold what that and its card read: the player, a Pine night's
 *  character and its place, or a home night's sealed roster, lantern,
 *  group and what it paid the player. A lantern that went is read from what
 *  the page saw of it. */
function readNightDefender(world: World, siege: Entity): boolean | null {
    const player = readLocalPlayer(world);
    if (!player) return null;
    if (isPineSiege(siege)) return readPineEndDefender(world, siege);
    const record = siege.get(SiegeTrait);
    const lantern = record?.lantern;
    const home = lantern?.get(LanternTrait);
    //  A lantern's group is null only until the page receives it.
    if (lantern?.isAlive() && !home?.group?.has(GroupTrait)) return null;
    const roster = record?.sealedRoster?.get(SealedRosterTrait);
    if (!roster) return null;
    if (!roster.accounts.includes(readPlayerId(player))) return false;
    //  What it paid arrives with its settlement, and its result, which the
    //  room may send a step later, before its plate opens.
    if (roster.isResultKept && !record?.sealedRoster?.has(NightResultTrait))
        return null;
    return !roster.night || readOwnPay(world, siege) ? true : null;
}

/** Whether the page's player defended the Pine's ended `siege`, or null
 *  until its settlement reaches the page. The room marks the siege, which
 *  every page holds, settled in the step it writes the receipts, so a
 *  settled siege with no receipt of its end is one that did not count the
 *  player. */
function readPineEndDefender(world: World, siege: Entity) {
    const record = siege.get(SiegeTrait);
    const endedAt = record?.endedAtSeconds ?? -1;
    const receipt = readLocalPlayer(world)?.get(PineReceiptTrait);
    return readPineDefender({
        isInFight: readLocalPineDefender(world, siege),
        isPaid: record?.isSettled === true,
        isCounted: endedAt >= 0 && receipt?.endedAtSeconds === endedAt,
    });
}

/** Whether `siege` is a night at a lantern of `group`'s. */
const isGroupNight = (siege: Entity, group: Entity | null) =>
    group !== null &&
    siege.get(SiegeTrait)?.lantern?.get(LanternTrait)?.group === group;

/** The newest of `sieges`: the one running, or else the one that ended
 *  last. A lost night stands through its bell's rest, so a night rung on
 *  a later night at its lantern stands beside it. */
function findNewestNight(sieges: readonly Entity[]): Entity | null {
    let newest: Entity | null = null;
    let newestAt = -Infinity;
    for (const siege of sieges) {
        if (isRunning(siege)) return siege;
        const at = siege.get(SiegeTrait)?.endedAtSeconds ?? -1;
        if (at > newestAt) {
            newest = siege;
            newestAt = at;
        }
    }
    return newest;
}

/** Seconds the home's level stands on the bar once it can show after a
 *  rise. */
const risenLevelSeconds = 6;

/** What the level's tag has seen: the level, a rise not yet shown, and
 *  when the tag began to show it. */
interface RiseSeen {
    level: number | null;
    isPending: boolean;
    shownAtSeconds: number | null;
}

/** The home's level on the bar for a few seconds after it rises, and
 *  never at rest, so the time stands alone: the lantern's window and the
 *  map's card hold it. A rise that lands while the tag is hidden, as a
 *  held night's does, shows once the tag can, so it stays mounted. */
export function RisenLevelTag({
    level,
    isHidden,
}: {
    level: number | null;
    isHidden: boolean;
}) {
    const world = useWorld();
    const [seen, setSeen] = useState<RiseSeen>({
        level,
        isPending: false,
        shownAtSeconds: null,
    });
    let next = seen;
    if (next.level !== level)
        next = {
            level,
            isPending:
                level !== null && next.level !== null && level > next.level,
            shownAtSeconds: null,
        };
    if (next.isPending && !isHidden)
        next = {
            ...next,
            isPending: false,
            shownAtSeconds: readGameSeconds(world),
        };
    if (next !== seen) setSeen(next);
    const shownAt = next.shownAtSeconds;
    const isShown = useWorldRead(
        (each) =>
            shownAt !== null &&
            readGameSeconds(each) - shownAt < risenLevelSeconds,
    );
    return isShown && !isHidden && level !== null ? (
        <LevelTag level={level} />
    ) : null;
}

/** The day's track, its line or a siege's in its place, and the bell's
 *  window under it. The Pine's event takes the line from a home night's
 *  for a player at the Pine, or where no home night runs. */
export function DayTrack() {
    const sieges = useQuery(SiegeTrait);
    const pineSiege = sieges.find(isPineSiege) ?? null;
    const group = useWorldRead(readLocalGroup);
    //  The local group's bell's rest, which keeps its strip once a lost
    //  night's card goes.
    const restSeconds = useWorldRead((world) => readRestSeconds(world, group));
    //  The home's level, kept by the group while its home is packed.
    const level = useWorldRead((world) => readLocalHomeLevel(world, group));
    //  The player's own lantern's night first, since every page holds
    //  every night, then any, as a fixture's night has no group.
    const homeSieges = sieges.filter((each) => !isPineSiege(each));
    //  The player's own nights, the group's and those the player
    //  defends, a neighbour's helped included: one running, a defended
    //  one first, or else the one that ended last.
    const ownSiege = useWorldRead((world) => {
        const account = readLocalAccount(world);
        const isDefended = (each: Entity) =>
            account !== "" && isDefender(each, account);
        const own = homeSieges.filter(
            (each) => isDefended(each) || isGroupNight(each, group),
        );
        return (
            own.find((each) => isRunning(each) && isDefended(each)) ??
            findNewestNight(own)
        );
    });
    const homeSiege = ownSiege ?? homeSieges[0] ?? null;
    const isAtPine = useWorldRead(
        (world) =>
            !!pineSiege && readLocalPineDefender(world, pineSiege) === true,
    );
    const isNew = useWorldRead(isNewcomer);
    const isCountShown = useWorldRead(isWorldCountShown);
    const phase = useWorldRead((world) => readNightClock(world)?.phase ?? null);
    //  The offer reads the Pine's event whatever night the track shows.
    const pineEvent = useTrait(pineSiege, PineEventTrait);
    const shown = pineSiege && (!homeSiege || isAtPine) ? pineSiege : homeSiege;
    const siege = useTrait(shown, SiegeTrait);
    const account = useWorldRead(readLocalAccount);
    const isOwnNight = !!shown && isOwnNightOf(shown, group, account);
    //  The first night's card holds its lead: the lead's line and the
    //  lessons' line keep away from the bell to the first wave.
    const isNightCard = useWorldRead(isNightCardLead);
    const pine = useTrait(
        shown === pineSiege ? pineSiege : null,
        PineEventTrait,
    );
    //  The Pine's gather ends at its own deadline, whatever the hour.
    const isPineShown = shown !== null && shown === pineSiege;
    //  The Pine's gap counts to its next wave on the same clock.
    const gatherSecondsLeft = useWorldRead((world) =>
        siege?.stage === SiegeStage.Ready ||
        (isPineShown && siege?.stage === SiegeStage.Gap)
            ? Math.max(
                  Math.ceil(
                      (isPineShown
                          ? siege.stageEndAtSeconds
                          : readWaveOpensAt(world, siege)) -
                          readGameSeconds(world),
                  ),
                  0,
              )
            : 0,
    );
    //  Whole seconds to a home night's next wave, before its first and
    //  between two.
    const nextWaveSeconds = useWorldRead((world) =>
        siege?.stage === SiegeStage.Ready || siege?.stage === SiegeStage.Gap
            ? Math.max(
                  Math.ceil(
                      readWaveOpensAt(world, siege) - readGameSeconds(world),
                  ),
                  0,
              )
            : 0,
    );
    //  Whole seconds left of a home wave's time limit, null with none.
    //  Read on the room's timeline, which wrote the limit, so a page
    //  that predicts ahead neither shows it early nor sits at 0:00 early.
    const waveSecondsLeft = useWorldRead(() =>
        shown &&
        siege?.stage === SiegeStage.Wave &&
        siege.waveEndsAtSeconds >= 0
            ? Math.ceil(
                  readSecondsUntil(shown, SiegeTrait, siege.waveEndsAtSeconds),
              )
            : null,
    );
    //  The last creature has fallen on a night the player defended.
    //  Announce it through the settle, before the full plate.
    const isDefended = useWorldRead((world) => {
        const account = readLocalAccount(world);
        return (
            account !== "" &&
            homeSieges.some((each) => {
                //  The list first, so a night the player is not on costs
                //  no copy of its record.
                if (!isDefender(each, account)) return false;
                const record = each.get(SiegeTrait);
                return (
                    !!record &&
                    isSettling(record.stage, record.wave, record.waves)
                );
            })
        );
    });
    const isFought = pine
        ? pine.end === ""
        : !!siege && foughtStages.includes(siege.stage);
    //  A result shows over the line's running night too: the night it ended
    //  may have gone, and the line moved on, while its seconds still run.
    //  A place held for the player's home, over whatever the track shows.
    const offer = useWorldRead((world) =>
        readBellOffer(world, readLocalGroup(world)),
    );
    const result = useNightResult(shown, offer?.isInCircle ?? false);
    const carried = useTrait(useCharacter(), EmberCarryTrait)?.count ?? 0;
    //  The open map tells the time in its own column, so the track hides
    //  under it, still mounted, so its warnings toll.
    const isMapOpen = useMapScreen((state) => state.isOpen);
    const isWindowOpen = useOpenCards(isAnyWindowOpen);
    const isMenuOpen = useMenu((state) => state.open);
    //  The wave's creatures left, to come and standing, as the room counts
    //  them, so one past the page's interest still counts.
    const left =
        shown && siege && isFought ? readStripLeft(siege, siege.alive) : 0;
    //  The strip at home by day, while no night is fought or ending.
    const home = useWorldRead((world) =>
        !isFought && !result?.isShown ? readHomeBell(world) : null,
    );
    //  The next night's one line between holds: the bell's, from anywhere
    //  while it rests, or the away strip's. It stands in the bar beside the
    //  time, but for a home's wait in line, a sentence with the night's row
    //  to itself.
    const away = useAwayStrip(false);
    const quiet = pickQuietNightLine(
        home?.bell ??
            (restSeconds > 0
                ? { bell: "Bell rests", seconds: restSeconds, isResting: true }
                : undefined),
        away,
    );
    //  A home's night the player holds, their group's or one they help,
    //  stands in the bar's place: the time waits under it, still mounted,
    //  so its warnings toll. A bystander keeps the bar.
    const isHolding =
        isFought &&
        isOwnNight &&
        siege !== undefined &&
        !pine &&
        !result?.isShown;
    //  During a wave its defenders' lamp line and chat key step back.
    const isDefending = useWorldRead(
        (world) => !!shown && isNightDefender(world, shown),
    );
    const isWave = isFought && siege?.stage === SiegeStage.Wave && isDefending;
    useEffect(() => {
        if (!isWave) return;
        const root = document.documentElement;
        root.dataset.llWave = "";
        return () => {
            delete root.dataset.llWave;
        };
    }, [isWave]);

    return (
        <Hud>
            <OpenCardFlag />
            {isDefended && !result?.isShown && <DefendedBanner />}
            {result && (
                <ResultCard
                    key={result.ended.siege}
                    ended={result.ended}
                    pinePay={result.pinePay}
                    pineBoard={result.pineBoard}
                    isShown={result.isShown}
                    isReopened={result.isReopened}
                    onContinue={result.dismiss}
                />
            )}
            {isWave && shown && !pine && <CreatureMarks siege={shown} />}
            <Panel slot={Slot.Top} order={-1}>
                {/*  The top's fixed rows, each at its own height, so a line
                that comes or goes moves nothing else: the bar, the night's
                row, the boss's row and the news row. */}
                <Stack
                    gap={Gap.None}
                    aria-label="The day's track"
                    className={isHolding ? "ll-top ll-holding" : "ll-top"}
                    style={{ visibility: isMapOpen ? "hidden" : undefined }}
                >
                    {/*  The bar: the time of day alone in the middle, with
                    the home's level on its left for a few seconds after it
                    rises, the Deep's depth and the combat mark on its right,
                    and what tonight still needs in one line under it. */}
                    <Row gap={Gap.None} className="ll-day-row ll-top-bar">
                        <Row gap={Gap.None} className="ll-day-side">
                            {/*  The strip's own seal names the night's. */}
                            <RisenLevelTag
                                level={level}
                                isHidden={isHolding || !!result?.isShown}
                            />
                        </Row>
                        <Row gap={Gap.None} className="ll-day-time">
                            <DayCycleTrack
                                phases={nightPhases}
                                segments={segments}
                                countdown={countdown}
                                onWarning={
                                    isCountShown ? playNightWarning : undefined
                                }
                            >
                                {/*  The game's quiet line in place of the
                                track's own. */}
                                {phase !== null ? (
                                    <PhaseLine phase={phase} />
                                ) : undefined}
                            </DayCycleTrack>
                        </Row>
                        <Row gap={Gap.None} className="ll-day-side ll-day-end">
                            <DepthTag />
                            <TopRow
                                place={TopPlace.Side}
                                label="The bar's side"
                                className="ll-top-side"
                            />
                            <Row gap={Gap.None} className="ll-day-night">
                                {result?.isShown ||
                                isFought ||
                                offer ? null : quiet?.kind === "bell" ? (
                                    <BellLine {...quiet.bell} />
                                ) : (
                                    quiet?.strip.kind === "setup" && (
                                        <AwaySetupTag setup={quiet.strip} />
                                    )
                                )}
                            </Row>
                        </Row>
                    </Row>
                    {/*  The night's row: a hold's strip while it runs, or a
                    place in line for the bell. Empty on an ordinary day. */}
                    <Stack
                        aria-label="The night"
                        align={Align.Center}
                        className="ll-top-row ll-top-night"
                    >
                        {result?.isShown ? null : isFought && siege && pine ? (
                            <PineLine
                                stage={siege.stage}
                                wave={siege.wave}
                                wavesDone={pine.wavesDone}
                                flame={siege.flame}
                                fullFlame={siege.fullFlame}
                                gatherSecondsLeft={gatherSecondsLeft}
                                carried={carried}
                            />
                        ) : isFought && siege ? (
                            <NightStrip
                                night={shown}
                                stage={siege.stage}
                                wave={siege.wave}
                                waves={siege.waves}
                                left={left}
                                share={readFlameShare(siege)}
                                level={siege.level}
                                bites={isOwnNight ? countBites(siege.bites) : 0}
                                carried={carried}
                                nextWaveSeconds={nextWaveSeconds}
                                waveSecondsLeft={waveSecondsLeft}
                            />
                        ) : offer ? (
                            <OfferLine {...offer} />
                        ) : (
                            quiet?.kind === "away" &&
                            quiet.strip.kind === "waiting" && (
                                <AwayWaitLine line={quiet.strip.line} />
                            )
                        )}
                    </Stack>
                    <TopRow
                        place={TopPlace.Boss}
                        label="The boss"
                        className="ll-top-row ll-top-boss"
                    />
                    <TopRow
                        place={TopPlace.News}
                        label="The news"
                        className="ll-top-row ll-top-news"
                    />
                    {!result?.isShown &&
                        isFought &&
                        isOwnNight &&
                        !isNightCard &&
                        siege &&
                        !pine &&
                        isNightLeadShown(siege.stage, siege.wave) && (
                            <TopNews rank={NewsRank.Lead}>
                                <NightLead
                                    stage={siege.stage}
                                    wave={siege.wave}
                                />
                            </TopNews>
                        )}
                    {!result?.isShown &&
                        isFought &&
                        siege &&
                        !pine &&
                        isWaveClearedShown(
                            siege.stage,
                            siege.wave,
                            siege.waves,
                        ) && (
                            <TopNews rank={NewsRank.Cleared}>
                                <WaveCleared
                                    stage={siege.stage}
                                    wave={siege.wave}
                                    waves={siege.waves}
                                    nextWaveSeconds={nextWaveSeconds}
                                />
                            </TopNews>
                        )}
                    {!result?.isShown && isFought && (
                        //  A wait in the bell's line while another night is
                        //  fought, which the night's row gives to the strip.
                        <AwayWaitNews />
                    )}
                    {isFought && offer && (
                        //  A place offered at the home's bell while another
                        //  night is fought: a timed answer, ranked with the
                        //  night's lead.
                        <TopNews rank={NewsRank.Lead}>
                            <OfferLine {...offer} />
                        </TopNews>
                    )}
                    <LessonLine
                        siege={isFought && !pine && isOwnNight ? shown : null}
                        isHeld={
                            isWindowOpen ||
                            isMenuOpen ||
                            isNightCard ||
                            !!result?.isShown
                        }
                    />
                    {pineEvent?.end === "" && !isAtPine && isNew && (
                        <TopNews rank={NewsRank.Notice}>
                            <Text
                                className="hud-plate hud-label"
                                style={{
                                    ...playType(
                                        PlayType.Body,
                                        "var(--hud-ink-muted)",
                                    ),
                                    padding: `${formatHudLength(2)} ${formatHudLength(10)}`,
                                    //  Even lines where it breaks, never one
                                    //  word alone.
                                    textWrap: "balance",
                                }}
                            >
                                {pineEvent.firstWaveAtSeconds < 0
                                    ? newcomerGatherOffer
                                    : newcomerOffer}
                            </Text>
                        </TopNews>
                    )}
                </Stack>
            </Panel>
        </Hud>
    );
}

/** Milliseconds a card stands before Space takes it down, so a jump
 *  pressed as the last creature fell never skips a card unread. */
export const continueAfterMs = 800;

/** The night's end as one card over the blurred world, until the player
 *  continues past it on Space, or on its button: the jump's key, so a
 *  player's own binding continues, and a tap on a phone. The live reads
 *  follow the settlement, the bell and the tracker as they move. */
function ResultCard({
    ended,
    pinePay,
    pineBoard,
    isShown,
    isReopened,
    onContinue,
}: {
    ended: SeenEnd;
    pinePay: PinePay;
    pineBoard: PineBoard | null;
    isShown: boolean;
    isReopened: boolean;
    onContinue: () => void;
}) {
    const restSeconds = useWorldRead((world) =>
        readRestSeconds(world, ended.group),
    );
    const liveLevel = useTrait(ended.group, GroupTrait)?.level ?? 0;
    const groupLevel = ended.settledLevel ?? liveLevel;
    //  A night the room took away was settled before it went.
    const isSettled =
        useTrait(ended.siege, SiegeTrait)?.isSettled ?? !ended.siege.isAlive();
    const [pinePost] = useQuery(PineBoardTrait);
    const pinePostBoard = useTrait(pinePost ?? null, PineBoardTrait);
    const pineMark = pinePostBoard?.mark;
    const pineResults = pinePostBoard?.results ?? null;
    const pineAward = pinePay?.award;
    //  The lantern's window reads it, so it waits for the card.
    const world = useWorld();
    const account = useWorldRead(readLocalAccount);
    const cueAt = pinePay?.atSeconds;
    useEffect(() => {
        useResultCardShowing.setState({ isShowing: true });
        return () => useResultCardShowing.setState({ isShowing: false });
    }, []);
    const card = composeResultCard(ended.end, {
        ...ended.facts,
        groupLevel,
        isSettled,
        restSeconds,
        ...(pineAward && { pineAward }),
        ...(pineBoard && { pineBoard }),
        ...(pineMark && { pineMark }),
    });
    const plate = readPlate(ended, account, groupLevel, {
        card,
        isSettled,
        pineResults,
        ...(pineAward && { pineAward }),
        ...(pineBoard && { pineBoard }),
        ...(pineMark && { pineMark }),
    });
    const isOpen = isShown;
    //  A reopened plate, and every plate under reduced motion, shows whole.
    const isMotionHeld = useSettings(isMotionReduced);
    const isRevealed = plate !== null && !isReopened && !isMotionHeld;
    const beats = plate ? listPlateBeats(readPlateShape(card, plate)) : [];
    //  Each beat sounds as it lands, from the page's own clock.
    const sound = {
        isHeld: card.tone === ResultTone.Held,
        isRaised: card.seal.isRaised,
    };
    const reveal = usePlateReveal(isOpen, isRevealed, beats, (beat) => {
        for (const { url, pitch, volume } of readBeatSounds(beat, sound))
            playSound(url, { bus: AudioBusName.Interface, pitch, volume });
    });
    useEffect(() => {
        useResultCardShowing.setState({ isShown });
        return () => useResultCardShowing.setState({ isShown: false });
    }, [isShown]);
    //  The roll sounds once a settlement as the card shows, as a chest's
    //  answer does.
    const tier = card.award?.tier;
    useEffect(() => {
        if (
            isShown &&
            tier &&
            cueAt !== undefined &&
            takeAwardCue(world, account, cueAt)
        )
            playSound(tierCues[tier].sound, { bus: AudioBusName.Interface });
    }, [isShown, tier, world, account, cueAt]);
    const isLost = card.tone === ResultTone.Lost;
    useCardOpen(
        resultCardName,
        isLost ? OpenCardKind.Lost : OpenCardKind.Held,
        isOpen,
    );
    //  A card with no reveal to take a stray press continues once it has
    //  stood a moment, so a jump as the night ended never skips it unread.
    //  A held night's plate opens after its settle.
    const shownAtRef = useRef(Infinity);
    useEffect(() => {
        if (isOpen) shownAtRef.current = performance.now();
    }, [isOpen]);
    const onPress = () => {
        //  The first press shows a plate's reveal whole, the next continues.
        if (reveal.isRevealing) {
            reveal.finish();
            return;
        }
        if (
            !isHeldPlate(ended) &&
            !isRevealed &&
            performance.now() - shownAtRef.current < continueAfterMs
        )
            return;
        onContinue();
        //  A lost home night's way back is its lantern's window, which opens
        //  on the lost night's choices, where the player stands at it.
        const { inReach } = useLanternPanel.getState();
        if (isLost && inReach !== null && inReach === ended.lantern)
            useLanternPanel.setState({ lantern: inReach });
    };
    //  The card holds the player's input while it stands, so no key moves
    //  the character. The jump's key continues, wherever the player bound
    //  it.
    const onKey = useEffectEvent((event: KeyboardEvent) => {
        //  A key held with Ctrl, Alt or Meta is the browser's shortcut, and
        //  Space or Enter on a focused button is that button's own press.
        if (event.ctrlKey || event.altKey || event.metaKey) return false;
        //  A key in another dialog over the card, such as the engine's
        //  menu, is that dialog's.
        if (
            event.target instanceof Element &&
            event.target.closest("dialog") !== null &&
            event.target.closest(".ll-result-dialog") === null
        )
            return false;
        if (event.target instanceof HTMLButtonElement && isPressKey(event))
            return false;
        const isKey = (keys: readonly string[]) => keys.includes(event.code);
        //  The ladder's key, which a held rise's Unlocked row names, opens
        //  the lantern levels over the plate, as the row's chip does.
        if (
            plate &&
            plate.unlocks.length > 0 &&
            findLandedBeat(beats, reveal.landed, BeatKind.Unlock) !== null &&
            isKey(readBoundKeys(lanterns.actions.ladder))
        ) {
            if (!event.repeat) openLadder();
            return true;
        }
        if (!isKey(readJumpKeys())) return false;
        if (!event.repeat) onPress();
        return true;
    });
    useEffect(
        () =>
            isOpen ? takeInput({ onKey: (event) => onKey(event) }) : undefined,
        [isOpen],
    );
    //  A key held into the card presses nothing: the browser presses a
    //  focused button on each Enter it keeps and on a held Space's release.
    //  Heard ahead of the page's keys, since the chat's Enter never reaches
    //  `takeInput`.
    useEffect(() => {
        if (!isOpen) return;
        const onHeld = (event: KeyboardEvent) => {
            if (
                event.repeat &&
                isPressKey(event) &&
                event.target instanceof HTMLButtonElement &&
                event.target.closest(".ll-result-dialog") !== null
            )
                event.preventDefault();
        };
        window.addEventListener("keydown", onHeld, true);
        return () => window.removeEventListener("keydown", onHeld, true);
    }, [isOpen]);
    //  The engine's modal frees the cursor while it stands, and its dialog
    //  holds the focus on the card's own action, so Space presses that and
    //  never reaches the character's jump.
    return (
        <Modal
            open={isOpen}
            title="The night's result"
            variant={ModalVariant.Bare}
            dialogClassName={`ll-result-dialog${isLost ? " ll-lost" : ""}`}
        >
            {plate ? (
                <ResultPlateView
                    card={card}
                    plate={plate}
                    onContinue={onPress}
                    landed={reveal.landed}
                    {...(reveal.openedAt !== undefined && {
                        openedAt: reveal.openedAt,
                    })}
                    isLive={isRevealed}
                    {...(reveal.isRevealing && { onReveal: reveal.finish })}
                />
            ) : (
                <ResultCardView card={card} onContinue={onPress} />
            )}
        </Modal>
    );
}

/** The Pine's board for the card of the end at `endedAtSeconds`: the
 *  page's player's own ranking, which the settlement writes in the step
 *  it writes that end's receipt, copied out of the world. Null before the
 *  settlement, for a player it did not count, and for a cache paid on
 *  return, which its own notice names. */
function readPineBoard(
    world: World,
    receipt: PineReceipt | undefined,
    endedAtSeconds: number,
): PineBoard | null {
    if (receipt?.endedAtSeconds !== endedAtSeconds) return null;
    const ranking = readLocalPlayer(world)?.get(BoardRankingTrait);
    if (
        ranking?.results?.fight !== BoardFight.Pine ||
        ranking.owedFromSeconds >= 0 ||
        ranking.endedAtSeconds < endedAtSeconds
    )
        return null;
    return structuredClone({
        results: ranking.results,
        own: ranking.own,
        share: ranking.share,
        stashed: ranking.stashed,
    });
}

/** A plate's reveal while the card shows: how many of its `beats` have
 *  landed, read each frame from the page's clock while it runs, with
 *  `onLand` called once for each beat as it lands, and the press that
 *  shows it whole. The plate draws again only as a beat lands. A plate
 *  that is not animated shows whole at once, and one that yields
 *  mid-reveal, to a window or the knockout, comes back whole. A press
 *  that shows it whole before its level landed still sounds the level. */
function usePlateReveal(
    isOpen: boolean,
    isAnimated: boolean,
    beats: readonly PlateBeat[],
    onLand: (beat: PlateBeat) => void,
) {
    //  The beats landed and the reveal's start, which the counts keep
    //  time by.
    const [progress, setProgress] = useState<{
        landed: number;
        openedAt: number | undefined;
    }>({ landed: 0, openedAt: undefined });
    const { landed, openedAt } = progress;
    const [isFinished, setFinished] = useState(false);
    const openedAtRef = useRef<number | null>(null);
    //  Landed and sounded, apart from the state, so a frame never sounds a
    //  beat twice.
    const soundedRef = useRef(0);
    const beatsRef = useRef(beats);
    beatsRef.current = beats;
    const land = useEffectEvent((count: number, elapsedMs: number) => {
        const landing = beatsRef.current.slice(soundedRef.current, count);
        for (const beat of listSoundedBeats(landing, elapsedMs)) onLand(beat);
        soundedRef.current = Math.max(soundedRef.current, count);
    });
    const count = beats.length;
    const isDone = !isAnimated || isFinished || (count > 0 && landed >= count);
    useEffect(() => {
        if (isDone) return;
        if (!isOpen) {
            if (openedAtRef.current !== null) setFinished(true);
            return;
        }
        const openedAt = (openedAtRef.current ??= performance.now());
        let frame = requestAnimationFrame(function tick() {
            const elapsed = performance.now() - openedAt;
            const now = countLandedBeats(beatsRef.current, elapsed);
            if (now > soundedRef.current) {
                land(now, elapsed);
                setProgress({ landed: now, openedAt });
            }
            if (now < count) frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [isOpen, isDone, count]);
    const onLandRef = useRef(onLand);
    onLandRef.current = onLand;
    //  Stable for the plate's listener, which a new function would rebind.
    const finish = useRef(() => {
        const rest = beatsRef.current.slice(soundedRef.current);
        const level = rest.find(({ kind }) => kind === BeatKind.Level);
        soundedRef.current = beatsRef.current.length;
        if (level) onLandRef.current(level);
        setFinished(true);
    }).current;
    //  A beat at the reveal's start, as a lost plate's seal, stands from
    //  its first draw rather than its first frame.
    const atOpen = countLandedBeats(beats, 0);
    return {
        landed: isDone ? Infinity : Math.max(landed, atOpen),
        openedAt: isDone ? undefined : openedAt,
        isRevealing: !isDone,
        finish,
    };
}

/** What the Pine's plate reads beside the end: the card, whether its
 *  settlement reached the page, and what it paid and ranked. */
interface PinePlateReads {
    card: Pick<ResultCardRecord, "detail" | "markLines">;
    isSettled: boolean;
    pineResults: PinePlateFacts["results"];
    pineAward?: ResultFacts["pineAward"];
    pineBoard?: PineBoard;
    pineMark?: ResultFacts["pineMark"];
}

/** The plate for `ended` as `account` reads it: a home night held or
 *  lost, once its settlement wrote its result, or the Pine's win or loss
 *  once its settlement reached the page. An unfinished night and the
 *  Pine's other ends keep the card. A held rise opens what the raised
 *  level gives, read from the ladder's rows at the group's level now. */
function readPlate(
    ended: SeenEnd,
    account: string,
    groupLevel: number,
    reads: PinePlateReads,
) {
    const { end, facts, result } = ended;
    if (end.kind === "pine") {
        const isHeld = end.end === PineEnd.Held;
        if (
            (!isHeld && end.end !== PineEnd.Lost) ||
            !ended.pineTally ||
            !reads.isSettled
        )
            return null;
        return composePinePlate({
            isHeld,
            endedAtSeconds: ended.endedAtSeconds,
            tally: ended.pineTally,
            results: reads.pineResults,
            ...(reads.card.markLines && { markLines: reads.card.markLines }),
            ...(reads.pineAward && { award: reads.pineAward }),
            ...(reads.pineBoard && { board: reads.pineBoard }),
            ...(reads.pineMark && { mark: reads.pineMark }),
            restLine: reads.card.detail ?? "",
        });
    }
    if (!result || end.stage === SiegeStage.Retreat) return null;
    const isHeld = end.stage === SiegeStage.Held;
    return composeResultPlate(result, {
        account,
        isHeld,
        ownPot: facts.pot,
        gives: isHeld ? readOpenedGives(facts, groupLevel) : [],
    });
}

/** Whether `event`'s key presses a focused button. */
const isPressKey = ({ code }: KeyboardEvent) =>
    code === "Space" || code === "Enter" || code === "NumpadEnter";

/** "Night defended" over live play between the last kill and the plate. */
function DefendedBanner() {
    return (
        <Row
            gap={Gap.None}
            role="status"
            className="ll-display ll-result-title ll-held ll-defended"
        >
            Night defended
        </Row>
    );
}

/** The keys the player bound to the character's jump.
 *  ponytail: `readBoundKeys` takes a page action, not an input, so the jump
 *  is narrowed to the button it is; an engine reader of an input's bound
 *  keys would take it whole. */
function readJumpKeys() {
    const jump = characters.inputs.jump;
    return jump.kind === InputKind.Button ? readBoundKeys(jump) : [];
}

/** The name the result card holds the open-card flag by. */
const resultCardName = "result";

/** `record`'s flame as a share of its full measure, 100 for a built
 *  night that keeps none, so a recount that grows the full flame shows no
 *  jump. */
function readFlameShare(record: { flame: number; fullFlame: number }) {
    const full = record.fullFlame > 0 ? record.fullFlame : 100;
    return Math.min(Math.max(record.flame / full, 0), 1);
}

/** The next night's one line between holds, of the
 *  home's `bell` and the `away` strip: a resting bell first, since no
 *  night starts while it rests, then the wait or the setup, which already
 *  says when the night is ready, then the bell's other lines. */
export function pickQuietNightLine(
    bell: BellState | undefined,
    away: AwayStripState | null,
):
    | { kind: "bell"; bell: BellState }
    | { kind: "away"; strip: AwayStripState }
    | null {
    if (bell?.isResting) return { kind: "bell", bell };
    if (away) return { kind: "away", strip: away };
    return bell ? { kind: "bell", bell } : null;
}

/** The bell's state for a player standing in their own home lantern's
 *  light, as the lantern's window judges a start by the player, or null
 *  elsewhere. Its `bell` is the line the top bar shows, none where
 *  the state asks nothing of the player, such as a night not ready yet,
 *  which the lantern's window explains. */
function readHomeBell(world: World): { bell?: BellState } | null {
    const player = readLocalPlayer(world);
    const group = readLocalGroup(world);
    const record = group?.get(GroupTrait);
    const character = player ? findCharacter(world, player) : undefined;
    const feet = character?.get(TransformTrait)?.position;
    if (!player || !character || !group || !record || !feet) return null;
    //  The group's own homes alone, read every step by day: reading every
    //  lantern's light cost about 1.4 ms with 31 lanterns.
    let lantern: Entity | null = null;
    let nearest = Infinity;
    readEach(world, lanternRecords, ([home], entity) => {
        if (home.group !== group) return;
        const light = readLanternLight(world, entity);
        if (!light) return;
        const away = measureLength(
            feet.x - light.position.x,
            feet.z - light.position.z,
        );
        if (away <= light.radius && away < nearest) {
            lantern = entity;
            nearest = away;
        }
    });
    if (!lantern) return null;
    const facts = readWindowFacts(world, lantern);
    if (!facts) return null;
    const restSeconds = readGroupRestLeft(record, facts.nowSeconds);
    if (restSeconds > 0)
        return {
            bell: {
                bell: "Bell rests",
                seconds: Math.ceil(restSeconds),
                isResting: true,
            },
        };
    // The wait and offer each have their own line under the track.
    if (facts.wait) return {};
    if (readStartState(facts).kind === "ready")
        return {
            bell: {
                bell: readyLine,
                seconds: 0,
                isResting: false,
            },
        };
    const called = readPickedCall(record, facts.bill, facts.nowSeconds);
    if ("refusal" in called && called.refusal === "already-rung")
        return {
            bell: {
                //  Below level 4 only a repeat waits, so it names the
                //  repeat. The time beside it counts down to nightfall, so
                //  the line names it and draws no clock of its own.
                bell:
                    !facts.bill.isRise && isEarlyNight(record.level)
                        ? "Next repeat at nightfall"
                        : "Next night at nightfall",
                seconds: 0,
                isResting: false,
            },
        };
    return {};
}

interface PineLineProps {
    stage: SiegeStage;
    wave: number;
    /** The timed waves cleared, which says the last round. */
    wavesDone: number;
    flame: number;
    fullFlame: number;
    /** Seconds to the first wave while the world gathers, and to the next
     *  one in a gap. */
    gatherSecondsLeft: number;
    carried: number;
}

/** The Pine's event's line while it runs, as a home night's: the
 *  gather's countdown, then its wave and its flame's share. Its end is
 *  the result card's. Provisional, the home night's look. */
function PineLine({
    stage,
    wave,
    wavesDone,
    flame,
    fullFlame,
    gatherSecondsLeft,
    carried,
}: PineLineProps) {
    const isGathering = stage === SiegeStage.Ready;
    const share =
        fullFlame > 0 ? Math.min(Math.max(flame / fullFlame, 0), 1) : 0;
    const facts = isGathering
        ? [`First wave in ${formatClock(gatherSecondsLeft)}`]
        : stage === SiegeStage.Gap
          ? [
                readPineGapFact(
                    wave,
                    wavesDone,
                    formatClock(Math.max(gatherSecondsLeft, 1)),
                ),
                ...(carried > 0
                    ? [`Embers ${carried}/${emberDrop.carry}`]
                    : []),
            ]
          : [
                readPineWaveFact(wave, wavesDone),
                ...(carried > 0
                    ? [`Embers ${carried}/${emberDrop.carry}`]
                    : []),
            ];
    return (
        <Row
            aria-label="The Pine's event"
            align={Align.Baseline}
            className="hud-plate"
            style={{
                gap: formatHudLength(12),
                padding: `${formatHudLength(2)} ${formatHudLength(10)}`,
            }}
        >
            <Text
                className="hud-label"
                style={playType(PlayType.Body, "var(--hud-danger)")}
            >
                {isGathering ? "The Pine gathers" : "The Pine"}
            </Text>
            {!isGathering && (
                <Bar
                    label="Flame"
                    value={Math.round(share * 100)}
                    maximum={100}
                    color="var(--hud-accent)"
                    size={BarSize.Small}
                />
            )}
            {!isGathering && (
                <PineStagePips
                    isWave={stage === SiegeStage.Wave}
                    wave={wave}
                    isFinal={isLastRound(wavesDone)}
                />
            )}
            {facts.map((fact) => (
                <Text
                    key={fact}
                    className="hud-label"
                    style={playType(PlayType.Body, "var(--hud-ink-muted)")}
                >
                    {fact}
                </Text>
            ))}
        </Row>
    );
}
