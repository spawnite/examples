import {
    Gap,
    InCanvas,
    readDrawnPose,
    Row,
    Stack,
    Text,
    useUnscaledFrame,
    useWorld,
    useWorldRead,
    WorldMarker,
} from "@spawnite/engine";
import {
    createQuery,
    HealthTrait,
    ReadOnly,
    readEach,
    readGameSeconds,
    readLocalPlayer,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { useEffect, useRef, useState } from "react";
import { Quaternion, Vector3 } from "three";
import { formatClock } from "./clock";
import { emberDrop, lastCreatureMarkSeconds, waveLimit } from "../night/table";
import { countThreatsLeft } from "../night/stream";
import {
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    type SiegeRecord,
} from "../night/siege";
import { FlameBar, isLowFlame } from "./Card";
import { noteBiterMarks, readBiterNight, readMarksBiters } from "./biterNight";
import { Lesson, readLessonsSeen } from "./lessons";
import { Seal } from "./Seal";

//  The night's strip, right under the compass while a home's night is
//  fought. The lantern's life leads it, since the night is lost with it:
//  the seal, the top's largest bar and its share, which pulses once at each
//  bite and turns red under a third. The wave and the creatures left stand
//  small beside it. Its width holds from state to state, the lantern on its
//  left and the facts on its right, so a count that changes moves nothing.

/** The strip's seal and the top bar's level tag's, in HUD units: the
 *  strip's bar is `.ll-flame` and its width `.ll-strip.ll-night` in
 *  src/styles.css. */
const stripSizes = { seal: 34, tag: 16 } as const;

const creatures = createQuery(
    ReadOnly(SiegeShadeTrait, HealthTrait, TransformTrait),
);

/** A night's creature standing now. */
interface StandingCreature {
    entity: Entity;
    x: number;
    y: number;
    z: number;
    isRunner: boolean;
    isFlameBiter: boolean;
}

/** `siege`'s creatures standing now, with their health above none. */
export function readStandingCreatures(
    world: World,
    siege: Entity,
): StandingCreature[] {
    const standing: StandingCreature[] = [];
    readEach(world, creatures, ([creature, health, { position }], entity) => {
        if (creature.siege !== siege || health.current <= 0) return;
        standing.push({
            entity,
            x: position.x,
            y: position.y,
            z: position.z,
            isRunner: creature.isRunner,
            isFlameBiter: creature.isFlameBiter,
        });
    });
    return standing;
}

/** The creatures a wave has left: those still to come out of the dark
 *  and those standing. */
export const countCreaturesLeft = (
    record: Pick<
        SiegeRecord,
        | "shadesLeft"
        | "castersLeft"
        | "breakersLeft"
        | "runnersLeft"
        | "bitersLeft"
    >,
    standing: number,
) => record.shadesLeft + countThreatsLeft(record) + standing;

/** The count the strip reads. A wave reads 1 at the least, since its last
 *  creature falls a step before the room closes the wave. */
export const readStripLeft = (
    record: Pick<
        SiegeRecord,
        | "stage"
        | "shadesLeft"
        | "castersLeft"
        | "breakersLeft"
        | "runnersLeft"
        | "bitersLeft"
    >,
    standing: number,
) => {
    const left = countCreaturesLeft(record, standing);
    return record.stage === SiegeStage.Wave ? Math.max(left, 1) : left;
};

/** Seconds the wave's last creature stands before its mark shows, as the
 *  room's table holds it. */
export const lastMarkSeconds = lastCreatureMarkSeconds;

/** Whether a wave marks its last creature: the room's record has held one
 *  creature alive with none to come, `lastAtSeconds`, for
 *  `lastMarkSeconds` of the game clock to `now`. The room counts every
 *  creature, so a page that holds one of two never marks it. */
export const isLastMarked = (
    record: Pick<SiegeRecord, "lastAtSeconds">,
    now: number,
) => record.lastAtSeconds >= 0 && now - record.lastAtSeconds >= lastMarkSeconds;

/** The flame's bites so far, summed over the kinds, which the bar pulses
 *  once for each. */
export const countBites = (bites: SiegeRecord["bites"]) =>
    Object.values(bites).reduce((sum, each) => sum + (each?.count ?? 0), 0);

/** How many times `count` has risen while `key` stayed the same, from
 *  the first render: none on mount, and none when `key` changes, as a
 *  page that joins mid-night or shows another night sees no new bite. */
export function useRises(key: unknown, count: number) {
    const [seen, setSeen] = useState({ key, count, rises: 0 });
    if (seen.key === key && seen.count === count) return seen.rises;
    const next = {
        key,
        count,
        rises: seen.rises + (seen.key === key && count > seen.count ? 1 : 0),
    };
    //  React's own pattern for state that follows a prop: it renders
    //  again at once, before the browser paints.
    setSeen(next);
    return next.rises;
}

/** Whether a night stands in the settle after its last wave, which calls
 *  no wave. */
export const isSettling = (stage: SiegeStage, wave: number, waves: number) =>
    stage === SiegeStage.Gap && waves > 0 && wave >= waves;

/** What `NightStrip` takes. */
export interface NightStripProps {
    /** The night's record, whose own bites alone pulse the bar. */
    night: Entity;
    stage: SiegeStage;
    wave: number;
    waves: number;
    /** The wave's creatures left, to come and standing. */
    left: number;
    /** The flame's share of its full measure. */
    share: number;
    /** The level the night is fought at, in the seal. */
    level: number;
    /** The flame's bites so far, which pulse the bar once at each rise. */
    bites: number;
    /** Whole seconds to the next wave, before the first and between two. */
    nextWaveSeconds: number;
    /** Whole seconds left of the wave's time limit, null with none. */
    waveSecondsLeft: number | null;
    /** Embers the local player carries, shown while any are. */
    carried: number;
}

/** The night's strip: the seal and the lantern's bar, then in a wave
 *  "Wave 2 / 4", "12 left" and the wave's time limit in its last 2
 *  minutes; before a wave, its count. Red is the lantern's under a third, and the limit's
 *  under 30 s. */
export function NightStrip({
    night,
    stage,
    wave,
    waves,
    left,
    share,
    level,
    bites,
    nextWaveSeconds,
    waveSecondsLeft,
    carried,
}: NightStripProps) {
    const isLow = isLowFlame(share);
    const isFought = stage === SiegeStage.Wave;
    const pulses = useRises(night, bites);
    const seconds = readShownSeconds(nextWaveSeconds);
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="The lantern's night"
            className={isLow ? "ll-strip ll-night ll-low" : "ll-strip ll-night"}
        >
            <Seal level={level} size={stripSizes.seal} />
            <Stack gap={Gap.None} className="ll-night-lantern">
                <Text className="ll-strip-small">Lantern</Text>
                <FlameBar share={share} biteKey={pulses} />
            </Stack>
            <Text className="ll-strip-share">{Math.round(share * 100)}%</Text>
            <Separator />
            <Row gap={Gap.None} className="ll-strip-facts">
                {isFought ? (
                    <>
                        <Text className="ll-strip-big">
                            Wave {wave}
                            <Text style={{ color: "var(--hud-ink-faint)" }}>
                                {" "}
                                / {waves}
                            </Text>
                        </Text>
                        <Separator />
                        <Text>
                            <Text
                                className="ll-strip-big ll-strip-count"
                                style={
                                    isLow
                                        ? { color: "var(--hud-harm-ink)" }
                                        : undefined
                                }
                            >
                                {left}
                            </Text>{" "}
                            <Text className="ll-strip-small">left</Text>
                        </Text>
                        {waveSecondsLeft !== null &&
                            waveSecondsLeft <= waveLimit.shownSeconds && (
                                <WaveTimer seconds={waveSecondsLeft} />
                            )}
                    </>
                ) : isSettling(stage, wave, waves) ? (
                    <Text className="ll-strip-big">The last wave is down</Text>
                ) : wave >= 1 ? (
                    //  The cleared row under the strip counts the gap's
                    //  seconds.
                    <Text className="ll-strip-big">Wave {wave + 1} next</Text>
                ) : (
                    <Text className="ll-strip-big">
                        Wave {wave + 1} in{" "}
                        <Text style={{ color: "var(--hud-accent)" }}>
                            {formatClock(seconds)}
                        </Text>
                    </Text>
                )}
                {carried > 0 && (
                    <>
                        <Separator />
                        <Text>
                            <Text
                                className="ll-strip-big"
                                style={{ color: "var(--hud-accent)" }}
                            >
                                {carried}/{emberDrop.carry}
                            </Text>{" "}
                            <Text className="ll-strip-small">embers</Text>
                        </Text>
                    </>
                )}
            </Row>
        </Row>
    );
}

/** The wave's time limit in its last 2 minutes: the wave is lost at 0
 *  unless it is cleared. */
function WaveTimer({ seconds }: { seconds: number }) {
    const isUrgent = seconds < waveLimit.urgentSeconds;
    return (
        <>
            <Separator />
            <Row
                gap={Gap.None}
                role="timer"
                aria-label="Time to clear the wave"
                className={
                    isUrgent ? "ll-wave-timer ll-urgent" : "ll-wave-timer"
                }
            >
                <Text>
                    <Text
                        tabular
                        className="ll-strip-big ll-strip-timer"
                        style={
                            isUrgent
                                ? { color: "var(--hud-harm-ink)" }
                                : undefined
                        }
                    >
                        {formatClock(Math.max(seconds, 0))}
                    </Text>{" "}
                    <Text className="ll-strip-small">to clear</Text>
                </Text>
            </Row>
        </>
    );
}

/** What `WaveCleared` takes of the night. */
export type WaveClearedProps = Pick<
    NightStripProps,
    "stage" | "wave" | "waves" | "nextWaveSeconds"
>;

/** Whether a night stands between two waves, which `WaveCleared` names:
 *  not in a wave, before the first or after the last. */
export const isWaveClearedShown = (
    stage: SiegeStage,
    wave: number,
    waves: number,
) => stage === SiegeStage.Gap && wave >= 1 && !isSettling(stage, wave, waves);

/** Between two waves, in the top's news row: the wave just cleared, large,
 *  and the seconds to the next, so neither the lull nor its end passes
 *  unseen. Nothing in a wave, before the first and after the last. */
export function WaveCleared({
    stage,
    wave,
    waves,
    nextWaveSeconds,
}: WaveClearedProps) {
    if (!isWaveClearedShown(stage, wave, waves)) return null;
    return (
        <Stack
            role="group"
            aria-label="The wave cleared"
            className="ll-cleared"
            //  Each wave's own, so its rise plays once.
            key={wave}
        >
            <Text className="ll-cleared-title ll-wave-title">
                Wave {wave} cleared
            </Text>
            <Text className="ll-strip-small">
                Next wave in{" "}
                <Text className="ll-cleared-count">
                    {readShownSeconds(nextWaveSeconds)}
                </Text>
            </Text>
        </Stack>
    );
}

/** What `NightLead` takes of the night. */
export type NightLeadProps = Pick<NightStripProps, "stage" | "wave">;

/** Whether the bell's lead stands before a night's first wave, which
 *  `NightLead` speaks through. */
export const isNightLeadShown = (stage: SiegeStage, wave: number) =>
    stage === SiegeStage.Ready && wave === 0;

/** The line the bell's lead shows the night's own players in the top's
 *  news row, while the first wave gathers: what the player is there to
 *  do, so the wait reads as the night's start. Nothing once a wave is out,
 *  when the bell's lesson takes it up. */
export function NightLead({ stage, wave }: NightLeadProps) {
    if (!isNightLeadShown(stage, wave)) return null;
    return (
        <Stack
            role="group"
            aria-label="The night's start"
            className="ll-cleared"
        >
            <Text className="ll-cleared-title">Protect your lantern</Text>
        </Stack>
    );
}

/** The whole seconds to the next wave as the HUD counts them: the last one
 *  stands on the tick it runs out. */
const readShownSeconds = (nextWaveSeconds: number) =>
    Math.max(nextWaveSeconds, 1);

/** The thin rule between the strip's facts. */
const Separator = () => <Text className="ll-strip-sep">{null}</Text>;

/** The home's level on the top bar's left: its seal and "Level 4", small
 *  and on no plate, from anywhere, so it is there when wanted and never
 *  in the way. */
export function LevelTag({ level }: { level: number }) {
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="Your home lantern"
            className="ll-top-tag"
        >
            <Seal level={level} size={stripSizes.tag} />
            <Text>Level {level}</Text>
        </Row>
    );
}

/** The bell's state in words, such as "Bell rests", with
 *  its clock where it has one. */
export interface BellState {
    bell: string;
    seconds: number;
    /** Whether the bell's state is a wait the player meets as a harm. */
    isResting: boolean;
}

/** The next night's one plain line under the time, between holds: the
 *  bell's state where it says something the player acts on, such as that
 *  tonight is ready or a rest's clock. */
export function BellLine({ bell, seconds, isResting }: BellState) {
    return (
        <Row
            gap={Gap.None}
            role="group"
            aria-label="The next night"
            className={`ll-top-tag ${isResting ? "ll-top-rest" : "ll-top-lit"}`}
        >
            <Text>{bell}</Text>
            {seconds > 0 && (
                <Text className="ll-strip-clock hud-number">
                    {formatClock(seconds)}
                </Text>
            )}
        </Row>
    );
}

/** A diamond of `size` units with a mark inside, as the creature marks
 *  draw over their creature or pinned at the screen's edge. */
function Diamond({ size }: { size: number }) {
    const half = size / 2;
    const inset = size * 0.16;
    return (
        <>
            <path
                d={`M${half} ${inset} L${size - inset} ${half} L${half} ${size - inset} L${inset} ${half} Z`}
                fill="rgb(10 9 8 / 70%)"
                stroke="currentColor"
                strokeWidth={2}
            />
            <circle cx={half} cy={half} r={size * 0.09} fill="currentColor" />
        </>
    );
}

/** Scratch pose written in place each drawn frame by `CreatureMarkPose`. */
const drawnPose = { position: new Vector3(), rotation: new Quaternion() };

/** `place` rounded to 0.1 m for a held mark's initial fallback, matching the
 *  pre-existing list read so sub-0.1 m ticks do not churn `useCreatureMarks`
 *  while `CreatureMarkPose` tracks the exact smoothed pose per frame. */
const roundPlace = (place: { x: number; y: number; z: number }) => ({
    x: Math.round(place.x * 10) / 10,
    y: Math.round(place.y * 10) / 10,
    z: Math.round(place.z * 10) / 10,
});

/** A creature's world position as `CreatureMark` carries it. */
interface MarkPlace {
    x: number;
    y: number;
    z: number;
}

/** The marks `siege`'s fought wave shows now: each runner, and each
 *  flame-biter where `marksBiters`, or once the room has held one creature
 *  last `lastMarkSeconds`, that one alone. */
export function useCreatureMarks(siege: Entity, marksBiters = false) {
    return useWorldRead((world) => {
        const record = siege.get(SiegeTrait);
        if (!record || record.stage !== SiegeStage.Wave) return [];
        const isLast = isLastMarked(record, readGameSeconds(world));
        const standing = readStandingCreatures(world, siege);
        //  One mark, on the creature the room names: where the page holds
        //  it, else where the record holds it, past the page's interest.
        if (isLast) {
            const held = standing.find(
                (creature) => !!record.last && creature.entity === record.last,
            );
            return [
                held
                    ? { ...held, isLast, ...roundPlace(held) }
                    : {
                          entity: undefined,
                          isRunner: false,
                          isFlameBiter: false,
                          isLast,
                          x: record.lastX,
                          y: record.lastY,
                          z: record.lastZ,
                      },
            ];
        }
        return standing
            .filter(
                (creature) =>
                    creature.isRunner || (marksBiters && creature.isFlameBiter),
            )
            .map((creature) => ({
                ...creature,
                isLast,
                ...roundPlace(creature),
            }));
    });
}

/** Whether the page marks `siege`'s flame-biters, `readMarksBiters`. */
function useMarksBiters(siege: Entity) {
    const world = useWorld();
    const isTaught = useWorldRead((read) =>
        readLessonsSeen(readLocalPlayer(read) ?? null).includes(
            Lesson.FlameBiter,
        ),
    );
    const state = readBiterNight(world);
    const marks = readMarksBiters({ siege, isTaught, state });
    useEffect(() => {
        if (marks && !isTaught) noteBiterMarks(world, siege);
    }, [marks, isTaught, siege, world]);
    return marks;
}

/** Reads `entity`'s smoothed drawn pose on every canvas frame and reports
 *  changes to `onMove`. */
function CreatureMarkPose({
    world,
    entity,
    onMove,
}: {
    world: World;
    entity: Entity;
    onMove: (place: MarkPlace) => void;
}) {
    const lastRef = useRef<MarkPlace | null>(null);
    useUnscaledFrame(() => {
        if (!readDrawnPose(world, entity, drawnPose)) return;
        const { x, y, z } = drawnPose.position;
        const last = lastRef.current;
        if (last && last.x === x && last.y === y && last.z === z) return;
        const next = { x, y, z };
        lastRef.current = next;
        onMove(next);
    });
    return null;
}

//  ponytail: WorldMarker takes only static x/y/z props, so this wrapper
//  bridges into the canvas to read readDrawnPose each frame and passes the
//  smoothed position through state. That costs per-frame React renders and
//  places the mark one frame behind because Frameloop runs FrameStage.Camera
//  before default-priority useFrame and WorldMarker copies props in
//  useLayoutEffect. Remove this wrapper once the engine's WorldMarker follows
//  an entity directly inside FrameStage.Camera.
function CreatureMark({
    entity,
    fallback,
    isLast,
}: {
    entity: Entity;
    fallback: MarkPlace;
    isLast: boolean;
}) {
    const world = useWorld();
    const [drawn, setDrawn] = useState<MarkPlace | null>(null);
    const place = drawn ?? fallback;
    return (
        <>
            <InCanvas>
                <CreatureMarkPose
                    world={world}
                    entity={entity}
                    onMove={setDrawn}
                />
            </InCanvas>
            <WorldMarker
                x={place.x}
                y={place.y + markHeight}
                z={place.z}
                size={30}
                occlusionIgnore={[entity]}
                className={
                    isLast
                        ? "text-[var(--hud-harm-ink)]"
                        : "text-[var(--ll-creature-green)]"
                }
            >
                <Diamond size={30} />
            </WorldMarker>
        </>
    );
}

/** The marks of a fought wave's creatures: each runner, after the
 *  lantern, in the creatures' green, each flame-biter the same on the
 *  night that teaches them, and the wave's last creature in red once it
 *  has stood alone `lastMarkSeconds`, each pinned to the screen's edge
 *  with its distance while off it. */
export function CreatureMarks({ siege }: { siege: Entity }) {
    const marks = useCreatureMarks(siege, useMarksBiters(siege));
    if (marks.length === 0) return null;
    //  Inside the day's track's Hud.
    return (
        <>
            {marks.map((mark) =>
                mark.entity ? (
                    <CreatureMark
                        key={String(mark.entity)}
                        entity={mark.entity}
                        fallback={mark}
                        isLast={mark.isLast}
                    />
                ) : (
                    <WorldMarker
                        key="last"
                        x={mark.x}
                        y={mark.y + markHeight}
                        z={mark.z}
                        size={30}
                        occlusionIgnore={[]}
                        className={
                            mark.isLast
                                ? "text-[var(--hud-harm-ink)]"
                                : "text-[var(--ll-creature-green)]"
                        }
                    >
                        <Diamond size={30} />
                    </WorldMarker>
                ),
            )}
        </>
    );
}

/** Metres over a creature's feet its mark stands at, over a common's
 *  head. */
const markHeight = 2.4;
