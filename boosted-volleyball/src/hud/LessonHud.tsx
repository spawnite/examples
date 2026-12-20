import { useFrame } from "@react-three/fiber";
import {
    Hud,
    InputType,
    MenuItem,
    MenuItemPlacement,
    readDrawnPose,
    Text,
    useAction,
    useMenu,
    usePreferredInput,
    useWorld,
    useWorldRead,
    type DrawnPose,
} from "@spawnite/engine";
import {
    CommandStatus,
    measureLength,
    readFlight,
    readGameSeconds,
    readRoomSeconds,
    readTrait,
    sendCommand,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { Gap, Stack } from "@spawnite/ui";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Quaternion, Vector3 } from "three";
import { findBall } from "../ball/ball";
import { CarTrait, readLocalCar } from "../car/car";
import { isCarStrikeCued } from "../car/cars";
import { FlipMode } from "../car/flipAssist";
import { driving } from "../car/inputs";
import {
    LessonAction,
    LessonId,
    lessonSequence,
    LessonTrait,
    PracticeActivity,
    readPracticeActivity,
} from "../practice/activity";
import { DrillRefusal, drills } from "../practice/drills";
import { LessonCue, readLessonCues } from "../practice/lessonCues";
import { ControlItem, listShownItems } from "../practice/lessonChecklist";
import {
    atStart,
    countMisses,
    readLessonScreen,
    TopKind,
    type LessonSight,
} from "../practice/lessonScreen";
import {
    controlNames,
    lessonAxisGlyphs,
    lessonGlyphs,
    lessonWords,
    type LessonLine,
} from "../practice/lessonWords";
import { PracticeCue } from "../sound/practiceCues";
import { playPracticeCue, playTouchLocked } from "../sound/courtSounds";
import { useControlSettings } from "../settings/controlSettings";
import { findPartnerCar } from "./lessonPartner";
import { readScreenPoint } from "../views/camera/screenProjection";
import { useHudClass } from "./hudClass";
import { InputGlyph, type GlyphInput } from "./kit/glyphs";
import { pillHeight, placeMark } from "./match/CourtMarks";
import { LessonFinish } from "./lesson/LessonFinish";
import { useLessonProgress } from "./lessonProgress";
import "./kit/kit.css";
import "./lesson/lesson.css";

const lessonIds = lessonSequence;

/** The lesson's state, as the page reads it, or null outside a lesson. */
export function readLessonView(world: World) {
    const activity = readPracticeActivity(world);
    if (activity.activity !== PracticeActivity.Lesson) return null;
    const lesson = world.queryFirst(LessonTrait)?.get(LessonTrait);
    if (!lesson) return null;
    return {
        ...lesson,
        repEpoch: activity.repEpoch,
        activityId: activity.activityId,
    };
}

/** What the lesson's screen shows: the room's state and the player's. */
export type LessonView = NonNullable<ReturnType<typeof readLessonView>>;

/** Sends `action`, stamped for the lesson and the rep the player saw,
 *  `seen`. A Skip that crossed a retry of the same step, which the room
 *  refuses as stale, goes again for the rep now running, so the step is
 *  skipped still. One that crossed a clear, or an exit and a new entry,
 *  does not, so it only ever skips the step it was pressed on. */
export async function sendLessonAction(
    world: World,
    action: LessonAction,
    seen: Pick<LessonView, "lessonId" | "repEpoch" | "activityId">,
) {
    const send = (repEpoch: number) =>
        sendCommand(world, drills.commands.lessonAction, {
            expectedActivityId: seen.activityId,
            action,
            expectedEpoch: repEpoch,
        });
    const result = await send(seen.repEpoch);
    if (
        action !== LessonAction.Skip ||
        result.status === CommandStatus.Accepted ||
        !("reason" in result) ||
        result.reason !== DrillRefusal.StaleEpoch
    )
        return;
    const now = readLessonView(world);
    if (
        now?.activityId === seen.activityId &&
        now.lessonId === seen.lessonId &&
        now.repEpoch !== seen.repEpoch
    )
        await send(now.repEpoch);
}

/** Update the Reset and Skip prompts five times a second. */
const clockSteps = 5;

/** Seconds the rep `repEpoch` has run on the page, to a fifth of a
 *  second, from the steps the page has run since it first saw the rep:
 *  the stepped clock moves only with a step, so the read stays steady
 *  between frames. */
function useRepSeconds(repEpoch: number) {
    const now = useWorldRead(
        (world) => Math.floor(readGameSeconds(world) * clockSteps) / clockSteps,
    );
    const startRef = useRef({ repEpoch, atSeconds: now });
    if (startRef.current.repEpoch !== repEpoch)
        startRef.current = { repEpoch, atSeconds: now };
    return Math.max(0, now - startRef.current.atSeconds);
}

/** Plays what the lesson's change from `before` to `view` calls for: a
 *  chime for each ring and for the set, a dull note for a ring or a gate
 *  missed, and the step's chime once as a step is done. The set ticks its
 *  row through `mark`. */
function playLessonCues(
    { before, view }: { before: LessonView | null; view: LessonView },
    mark: (item: ControlItem) => void,
) {
    for (const played of readLessonCues(before, view))
        switch (played.cue) {
            case LessonCue.RingPassed:
                playPracticeCue(PracticeCue.RingCleared, played.ring);
                break;
            case LessonCue.SetUp:
                playPracticeCue(PracticeCue.RingCleared, 0);
                mark(ControlItem.Set);
                break;
            case LessonCue.TargetMissed:
                playTouchLocked();
                break;
            case LessonCue.StepCleared:
                playPracticeCue(PracticeCue.LessonStep);
                //  A set with no Kai to play on ends as it goes up.
                if (view.lessonId === LessonId.Set) mark(ControlItem.Set);
                break;
        }
}

/** Plays each change of the lesson's cues once, as `view` moves on. */
function useLessonCues(view: LessonView) {
    const beforeRef = useRef<LessonView | null>(null);
    const mark = useLessonProgress((state) => state.mark);
    useEffect(() => {
        playLessonCues({ before: beforeRef.current, view }, mark);
        beforeRef.current = view;
    }, [view, mark]);
}

/** Metres a second at which the car is driving, not settling. */
const movingSpeed = 2;

/** What the press to make next reads of the player's own car and the
 *  ball. */
function readLessonSight(world: World): LessonSight {
    const car = readLocalCar(world);
    const state = car ? readTrait(car, CarTrait) : undefined;
    if (!car || !state) return atStart;
    const ball = findBall(world);
    const ballAt = ball ? readTrait(ball, TransformTrait)?.position : null;
    return {
        isBallReleased:
            !!ball &&
            readFlight(world, ball, { atSeconds: readRoomSeconds(world) })
                ?.isHeld === false,
        isMoving:
            measureLength(state.velocity.x, state.velocity.z) > movingSpeed,
        isAirborne: !state.isGrounded,
        isLifting: state.isLifting,
        //  To a tenth, so the screen draws again only as it changes.
        ballDistance: ballAt
            ? Math.round(
                  measureLength(
                      ballAt.x - state.centre.x,
                      ballAt.z - state.centre.z,
                  ) * 10,
              ) / 10
            : Infinity,
        hasFlipped: state.flipsSpent > 0,
        isStrikeReady: isCarStrikeCued(world, car, readGameSeconds(world)),
        height: Math.round(state.centre.y * 10) / 10,
    };
}

/** The lesson's screen, while the room runs a lesson. */
export function LessonHud() {
    const view = useWorldRead(readLessonView);
    const world = useWorld();
    if (!view) return null;
    if (view.endsAtTick !== null)
        return (
            <LessonFinish
                world={world}
                onExit={() =>
                    void sendLessonAction(world, LessonAction.Exit, view)
                }
            />
        );
    return <LiveLessonHud world={world} view={view} />;
}

function LiveLessonHud({ world, view }: { world: World; view: LessonView }) {
    const isAssisted = useControlSettings(
        (state) => state.flipMode === FlipMode.Assisted,
    );
    const secondsInRep = useRepSeconds(view.repEpoch);
    const sight = useWorldRead(readLessonSight);
    useLessonCues(view);
    const press = (action: LessonAction) =>
        void sendLessonAction(world, action, view);
    return (
        <>
            <LessonHudView
                view={view}
                secondsInRep={secondsInRep}
                isAssisted={isAssisted}
                sight={sight}
                onPress={press}
            />
            {view.lessonId === LessonId.Set && <PartnerName world={world} />}
        </>
    );
}

const partnerPose: DrawnPose = {
    position: new Vector3(),
    rotation: new Quaternion(),
};
const nameFoot = new Vector3();
/** Metres up at which the partner is near the set's ball. */
const nameCeiling = 5;

/** The partner's name over its car, on the plate a match gives it. */
function PartnerName({ world }: { world: World }) {
    const hudClass = useHudClass();
    const nameRef = useRef<HTMLDivElement | null>(null);
    useFrame(({ camera, size }) => {
        const car = findPartnerCar(world);
        //  Off as Kai climbs to the ball, which it would cover.
        const isDrawn =
            car &&
            readDrawnPose(world, car, partnerPose) &&
            partnerPose.position.y < nameCeiling;
        camera.updateMatrixWorld();
        const foot = isDrawn
            ? readScreenPoint(
                  nameFoot
                      .copy(partnerPose.position)
                      .setY(partnerPose.position.y + pillHeight),
                  camera,
                  size,
              )
            : null;
        placeMark(nameRef.current, foot?.isBehind ? null : foot);
    });
    return (
        <Hud>
            <Text as="div" className={`${hudClass} ss-match-world`}>
                <Stack
                    ref={nameRef}
                    gap={Gap.None}
                    className="ss-world-mark ss-mate is-plain"
                >
                    <Text className="ss-mate-pill">{lessonWords.partner}</Text>
                </Stack>
            </Text>
        </Hud>
    );
}

interface LessonHudViewProps {
    view: LessonView;
    secondsInRep: number;
    isAssisted: boolean;
    sight?: LessonSight;
    onPress: (action: LessonAction) => void;
}

/** The lesson's layout for its props, so a look pass replaces this alone. */
export function LessonHudView({
    view,
    secondsInRep,
    isAssisted,
    sight = atStart,
    onPress,
}: LessonHudViewProps) {
    const hudClass = useHudClass();
    const isMenuOpen = useMenu((state) => state.open || state.settingsOpen);
    //  The miss this frame shows counts at once, and the record keeps it
    //  for the frames after.
    const seenMisses = useLessonProgress((state) => state.misses);
    const noteRep = useLessonProgress((state) => state.noteRep);
    const misses = countMisses(seenMisses, view);
    useEffect(() => noteRep(view), [noteRep, view]);
    const screen = readLessonScreen({
        ...view,
        misses: misses.count,
        missReason: misses.reason,
        secondsInRep,
        isAssisted,
        sight,
    });
    //  Kai's smash plays out whole, over in a few seconds.
    const isWatching = view.lessonId === LessonId.Set && view.beat > 0;
    useAction(drills.actions.resetDrill, {
        enabled: !isMenuOpen && !isWatching,
        onPress: () => onPress(LessonAction.Retry),
    });
    useAction(drills.actions.nextDrill, {
        enabled: !isMenuOpen && !isWatching && screen.isStuck,
        onPress: () => onPress(LessonAction.Skip),
    });
    return (
        <Hud>
            <MenuItem
                label={lessonWords.leave}
                placement={MenuItemPlacement.Top}
                order={0}
                onPress={() => onPress(LessonAction.Exit)}
            />
            <Text as="div" className={`${hudClass} ss-match-frame`}>
                <PlacementFade key={view.activityId} repEpoch={view.repEpoch} />
                <TopPlate screen={screen} />
                {!isWatching &&
                    (screen.top.kind === TopKind.Prompt ||
                        screen.top.kind === TopKind.Missed) && (
                        <Checklist
                            view={view}
                            isAssisted={isAssisted}
                            isResetShown={screen.isResetShown}
                            isStuck={screen.isStuck}
                        />
                    )}
            </Text>
        </Hud>
    );
}

//  Opening the HUD, including after Escape, leaves the car in view.
//  Only fade when the room moves it to its next starting position.
function PlacementFade({ repEpoch }: { repEpoch: number }) {
    const [first] = useState(repEpoch);
    if (repEpoch === first) return null;
    return (
        <Text as="div" key={repEpoch} className="ss-lesson-dip" aria-hidden>
            {null}
        </Text>
    );
}

/** A line of words with its glyphs drawn for the device in hand, one
 *  binding each: the first of the device used last. */
export function LessonText({ line }: { line: LessonLine }) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    return (
        <>
            {line.map((part, index) => {
                const key = readPartKey(part, index);
                if (typeof part === "string")
                    return <Fragment key={key}>{part}</Fragment>;
                if ("glyph" in part)
                    return (
                        <InputGlyph
                            key={key}
                            input={lessonGlyphs[part.glyph]}
                        />
                    );
                const axis = lessonAxisGlyphs[part.axis];
                const input =
                    ("padInput" in axis && isPad && axis.padInput) ||
                    axis.input;
                return "direction" in axis ? (
                    <InputGlyph
                        key={key}
                        input={input}
                        direction={axis.direction}
                    />
                ) : (
                    <InputGlyph key={key} input={input} />
                );
            })}
        </>
    );
}

/** A line part's key: its words or its glyph's name, with its place. */
function readPartKey(part: LessonLine[number] | undefined, place: number) {
    if (part === undefined) return `${place}`;
    const name =
        typeof part === "string"
            ? part
            : "glyph" in part
              ? part.glyph
              : part.axis;
    return `${place}:${name}`;
}

/** Show one instruction or result above the ball. */
function TopPlate({ screen }: { screen: ReturnType<typeof readLessonScreen> }) {
    const { top } = screen;
    return (
        <Text as="div" className="ss-lesson-top">
            {top.kind === TopKind.Cleared && (
                <>
                    <Text as="div" className="ss-slab is-mint ss-lesson-done">
                        <Text>{top.title}</Text>
                    </Text>
                    <Text as="div" className="ss-lesson-prompt ss-plate">
                        <Text as="div" className="ss-lesson-line">
                            {top.line}
                        </Text>
                    </Text>
                </>
            )}
            {top.kind === TopKind.Missed && (
                <Text as="div" className="ss-lesson-prompt ss-plate is-miss">
                    <Text as="div" className="ss-lesson-line">
                        <LessonText line={top.line} />
                    </Text>
                </Text>
            )}
            {top.kind === TopKind.Prompt && (
                <Text as="div" className="ss-lesson-prompt ss-plate">
                    <Text
                        as="div"
                        className={`ss-lesson-steps${top.current === null ? " is-spent" : ""}`}
                    >
                        {top.steps.map((line, index) => (
                            <Text
                                as="div"
                                key={readPartKey(line[1] ?? line[0], index)}
                                className={`ss-lesson-line ss-lesson-step${index === top.current ? " is-now" : ""}`}
                            >
                                <LessonText line={line} />
                            </Text>
                        ))}
                    </Text>
                    {top.hint && (
                        <Text as="div" className="ss-lesson-second">
                            <LessonText line={top.hint} />
                        </Text>
                    )}
                </Text>
            )}
        </Text>
    );
}

/** One input on a checklist row, with every binding it has, where the
 *  plate draws the one of the device in hand. */
function RowGlyph(prompt: GlyphInput) {
    return <InputGlyph {...prompt} bindings="all" />;
}

/** One place of a chord or a sequence on a checklist row: every binding
 *  of its inputs, joined by a slash so a row of several places fits the
 *  rail, and the "+" and "then" between places stand out. */
function PlaceGlyph(prompt: GlyphInput) {
    return <InputGlyph {...prompt} bindings="all" separator="/" />;
}

/** A control's glyphs on its checklist row: every binding a row names,
 *  a chord with "+" and a sequence with "then". */
function ControlGlyphs({
    item,
    isAssisted,
}: {
    item: ControlItem;
    isAssisted: boolean;
}) {
    const isPad = usePreferredInput() === InputType.Gamepad;
    const forward = isPad ? driving.inputs.stickPitch : driving.inputs.pitch;
    const join = (word: string) => <Text className="ss-glyph-or">{word}</Text>;
    let glyphs: ReactNode;
    switch (item) {
        case ControlItem.Drive:
            glyphs = (
                <RowGlyph
                    input={driving.inputs.throttle}
                    direction={lessonAxisGlyphs.drive.direction}
                />
            );
            break;
        case ControlItem.Steer:
            glyphs = <RowGlyph input={driving.inputs.steer} />;
            break;
        case ControlItem.Boost:
            glyphs = <RowGlyph input={driving.inputs.boost} />;
            break;
        case ControlItem.Jump:
            glyphs = <RowGlyph input={driving.inputs.jump} />;
            break;
        case ControlItem.Flip:
            glyphs = (
                <>
                    <PlaceGlyph input={driving.inputs.jump} />
                    {join("then")}
                    <PlaceGlyph
                        input={forward}
                        direction={lessonAxisGlyphs.forward.direction}
                    />
                    {join("+")}
                    <PlaceGlyph input={driving.inputs.jump} />
                </>
            );
            break;
        //  One press in Assisted, which finds the ball itself.
        case ControlItem.Smash:
            glyphs = isAssisted ? (
                <RowGlyph input={driving.inputs.jump} />
            ) : (
                <>
                    <PlaceGlyph
                        input={forward}
                        direction={lessonAxisGlyphs.forward.direction}
                    />
                    {join("+")}
                    <PlaceGlyph input={driving.inputs.jump} />
                </>
            );
            break;
        case ControlItem.Lift:
            glyphs = <RowGlyph input={driving.inputs.lift} />;
            break;
        case ControlItem.Set:
            glyphs = <RowGlyph input={lessonGlyphs.set} />;
            break;
    }
    return <Text className="ss-glyph-run">{glyphs}</Text>;
}

function Checklist({
    view,
    isAssisted,
    isResetShown,
    isStuck,
}: {
    view: LessonView;
    isAssisted: boolean;
    isResetShown: boolean;
    isStuck: boolean;
}) {
    const done = useLessonProgress((state) =>
        state.misses.activityId === view.activityId &&
        state.misses.lessonId === view.lessonId
            ? state.checklist.done
            : null,
    );
    const index = lessonIds.indexOf(view.lessonId);
    const rows = listShownItems(view.lessonId);
    return (
        <Text as="div" className="ss-lesson-checklist">
            <Text as="div" className="ss-lesson-head">
                <Text className="ss-label">{lessonWords.controls}</Text>
                <Text className="ss-lesson-count">
                    {lessonWords.step(index + 1, lessonIds.length)}
                </Text>
            </Text>
            {rows.map((item) => (
                <Text
                    as="div"
                    key={item}
                    className={`ss-lesson-row is-${done?.includes(item) ? "done" : "now"}`}
                >
                    <Text className="ss-lesson-tick" aria-hidden>
                        <svg viewBox="0 0 16 16">
                            <path
                                d="M3 8.5l3.2 3L13 4.5"
                                fill="none"
                                stroke="currentcolor"
                                strokeWidth="2.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    </Text>
                    <Text className="ss-lesson-name">{controlNames[item]}</Text>
                    <ControlGlyphs item={item} isAssisted={isAssisted} />
                </Text>
            ))}
            {(isResetShown || isStuck) && (
                <Text as="div" className="ss-lesson-foot">
                    {isResetShown && (
                        <Text as="div" className="ss-hint">
                            <InputGlyph input={drills.actions.resetDrill} />
                            <Text>{lessonWords.reset}</Text>
                        </Text>
                    )}
                    {isStuck && (
                        <Text as="div" className="ss-hint">
                            <InputGlyph input={drills.actions.nextDrill} />
                            <Text>{lessonWords.skipStep}</Text>
                        </Text>
                    )}
                </Text>
            )}
        </Text>
    );
}
