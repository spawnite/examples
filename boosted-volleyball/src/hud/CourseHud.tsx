import { Hud, useAction, useWorld, useWorldRead } from "@spawnite/engine";
import {
    CommandStatus,
    readGameSeconds,
    readLocalPlayer,
    readTickRate,
    type World,
} from "@spawnite/engine/core";
import { useMemo, useState } from "react";
import {
    CourseAction,
    CourseId,
    FlightCourseTrait,
    PracticeActivity,
    PracticePhase,
    readPracticeActivity,
} from "../practice/activity";
import {
    builtCourses,
    countCourseStars,
    courseLayouts,
    findCourse,
    isBuiltCourse,
    isCourseOpen,
    isCourseStars,
    readNextStar,
    type BuiltCourseId,
    type CourseTimes,
} from "../practice/courses";
import {
    courseNames,
    courseWords,
    formatCourseTime,
    readCourseStartLine,
} from "../practice/courseWords";
import { HomePage, useHomePage } from "../lobby/homePage";
import { findCourtCourseBlock, readArenaVersion } from "../practice/courseFit";
import { sendCourtCommand } from "../practice/courtSender";
import { DrillRefusal, drills } from "../practice/drills";
import { PracticeProgressTrait } from "../practice/progress";
import { readAppliedKey } from "../tuning/tuning";
import { CourseHudView } from "./course/CourseHudView";
import {
    CourseClockPlate,
    CourseResultPlates,
    readCourseSegments,
    type CircuitRow,
} from "./course/CoursePlates";
import { useClosePickerOffCourse, useCoursePicker } from "./coursePicker";

//  The flight course's screen, read from the room: the clock and the ring
//  count while a circuit runs, the circuit's name and skill while its
//  clock waits, the result's time and stars for the beat before the next
//  circuit starts by itself, and the circuits with each one's stars, a
//  circuit opening once the one before it is cleared.
//  Rocket League's training keeps the shot's clock and its reset on the
//  court in the same way; Trackmania's medals are the stars' model, and
//  its finish runs on to the next map without a press.

/** What the course's screen reads, copied out so it compares by value. */
function readCourseScreen(world: World) {
    const activity = readPracticeActivity(world).activity;
    const course = world.queryFirst(FlightCourseTrait)?.get(FlightCourseTrait);
    if (activity !== PracticeActivity.FlightCourse || !course) return null;
    return {
        courseId: course.courseId,
        phase: course.phase,
        repEpoch: course.repEpoch,
        gateIndex: course.gateIndex,
        startTick: course.startTick,
        finishTick: course.finishTick,
        retries: course.retries,
        isSandRestart: readAppliedKey(world, "courseSandRestarts") === 1,
    };
}

type CourseScreen = NonNullable<ReturnType<typeof readCourseScreen>>;

/** The local player's best on each circuit, seconds, or null. */
function readCourseBests(world: World) {
    const progress = readLocalPlayer(world)?.get(PracticeProgressTrait);
    const rate = readTickRate(world);
    return builtCourses.map((id) => {
        const ticks = progress?.courses[id]?.bestTicks ?? null;
        return ticks === null ? null : ticks / rate;
    });
}

/** Whether the local player may start each built circuit. */
function readOpenCourses(world: World) {
    const courses =
        readLocalPlayer(world)?.get(PracticeProgressTrait)?.courses ?? {};
    return builtCourses.map((id) => isCourseOpen(id, courses));
}

function readBest(bests: readonly (number | null)[], id: CourseId) {
    const index = (builtCourses as readonly CourseId[]).indexOf(id);
    return index < 0 ? null : (bests[index] ?? null);
}

/** Whether the court as it stands is too small for each built circuit,
 *  read again when the arena is rebuilt, so the picker and Next offer only
 *  a circuit the room will start. */
function useBlockedCourses() {
    const world = useWorld();
    const arenaVersion = useWorldRead(readArenaVersion);
    return useMemo(
        () =>
            builtCourses.map(
                (id) => findCourtCourseBlock(world, courseLayouts[id]) !== null,
            ),
        //  The arena's version is what a circuit's fit changes with.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [world, arenaVersion],
    );
}

/** The course's screen: the clock or the result, the hint plate or the
 *  circuits, and the course's rows in the Escape and Start menu. */
export function CourseHud() {
    const world = useWorld();
    const screen = useWorldRead(readCourseScreen);
    const bests = useWorldRead(readCourseBests);
    const bestBefore = useBestBefore(screen, bests);
    const circuits = useCircuitRows(screen?.courseId ?? null);
    const picker = useCoursePicker();
    useClosePickerOffCourse(screen !== null);
    const send = useCourseSend();
    //  The lessons' Retry key: the drills' reset, which also flies a
    //  cleared circuit again.
    useAction(drills.actions.resetDrill, {
        onPress: () => {
            if (screen) send.act(CourseAction.Retry);
        },
    });
    if (!screen) {
        //  A pick refused from free play reopens the list with its reason.
        return picker.isOpen ? (
            <Hud>
                <CourseHudView
                    top={null}
                    waiting={undefined}
                    isPicking
                    hasMenuRows={false}
                    circuits={circuits}
                    notice={picker.notice}
                    onExit={picker.close}
                    onOpenCircuits={picker.open}
                    onCloseCircuits={picker.close}
                    onPick={(id) => pickCircuit(world, id)}
                />
            </Hud>
        ) : null;
    }
    const id = isBuiltCourse(screen.courseId) ? screen.courseId : null;
    return (
        <Hud>
            <CourseHudView
                top={
                    screen.phase === PracticePhase.Result ? (
                        <CourseResult
                            screen={screen}
                            bestBefore={bestBefore}
                            savedBest={readBest(bests, screen.courseId)}
                        />
                    ) : (
                        <CourseClock screen={screen} />
                    )
                }
                waiting={
                    screen.phase === PracticePhase.Result
                        ? undefined
                        : readWaiting(screen, id)
                }
                isPicking={picker.isOpen}
                hasMenuRows
                circuits={circuits}
                notice={picker.notice}
                onExit={() => {
                    picker.close();
                    //  The room takes the player to the lobby's menu, which
                    //  opens on the page the course is started from.
                    useHomePage.getState().setPage(HomePage.Training);
                    send.act(CourseAction.Exit);
                }}
                onOpenCircuits={picker.open}
                onCloseCircuits={picker.close}
                onPick={(pickedId) => pickCircuit(world, pickedId)}
            />
        </Hud>
    );
}

/** The circuit's best as it stood before its result, seconds, so the
 *  result tells a new best from a tie: the room saves the best on the
 *  same tick the result shows. Undefined where the screen first showed
 *  the result, with no earlier best seen. */
function useBestBefore(
    screen: CourseScreen | null,
    bests: readonly (number | null)[],
) {
    const [before, setBefore] = useState<number | null | undefined>(undefined);
    const phase = screen?.phase;
    const best = screen ? readBest(bests, screen.courseId) : null;
    //  Adjusted while rendering, as React adjusts state on a changed prop:
    //  every phase but the result keeps the best as it stands.
    if (
        phase !== undefined &&
        phase !== PracticePhase.Result &&
        before !== best
    )
        setBefore(best);
    return before;
}

/** Each built circuit as the list's row shows it: its best and stars, or
 *  why it is shut. While a start waits for the room, none is offered. */
function useCircuitRows(current: CourseId | null): CircuitRow[] {
    const bests = useWorldRead(readCourseBests);
    const blocked = useBlockedCourses();
    const opened = useWorldRead(readOpenCourses);
    const isStarting = useCoursePicker((state) => state.isStarting);
    return builtCourses.map((id, index) => {
        const best = bests[index] ?? null;
        const isBlocked = blocked[index] === true;
        const isLocked = opened[index] !== true;
        return {
            id,
            label: `${index + 1}. ${courseNames[id].label}`,
            best: best === null ? null : formatCourseTime(best),
            stars: isCourseStars
                ? countCourseStars(courseLayouts[id].times, best)
                : null,
            note: isLocked
                ? courseWords.locked
                : isBlocked
                  ? courseWords.tooSmall
                  : null,
            isOffered: !isBlocked && !isLocked && !isStarting,
            isCurrent: id === current,
        };
    });
}

/** Starts the picked circuit, the list closed: the circuit under way
 *  picked again starts over. */
function pickCircuit(world: World, id: CourseId) {
    const picker = useCoursePicker.getState();
    if (picker.isStarting || !isBuiltCourse(id)) return;
    picker.close();
    const screen = readCourseScreen(world);
    if (screen?.courseId === id && screen.phase === PracticePhase.Running) {
        void sendCourtCommand(world, drills.commands.courseAction, {
            action: CourseAction.Retry,
            expectedEpoch: readPracticeActivity(world).repEpoch,
        });
        return;
    }
    void startCourse(world, id);
}

/** Starts `courseId`, from free play or in place of the circuit under
 *  way, and opens the picker again with the reason where the room refuses
 *  it, the circuit under way left as it was. */
export async function startCourse(world: World, courseId: BuiltCourseId) {
    const picker = useCoursePicker.getState();
    //  One start at a time: a second press would ask for the circuit the
    //  first has just started, which the room refuses.
    if (picker.isStarting) return;
    picker.setStarting(true);
    const isFromCourse = readCourseScreen(world) !== null;
    const result = await sendCourtCommand(
        world,
        drills.commands.startFlightCourse,
        { courseId },
    ).finally(() => picker.setStarting(false));
    if (result.status === CommandStatus.Accepted) return;
    //  Refused because the circuit already runs, as a late copy of a start
    //  that went through: nothing to tell.
    const screen = readCourseScreen(world);
    if (screen?.courseId === courseId && screen.phase !== PracticePhase.Result)
        return;
    //  A pick from a course the player has left since: its list closed
    //  with the visit, and opens on no court.
    if (isFromCourse && !screen) return;
    const isTooSmall =
        "reason" in result && result.reason === DrillRefusal.NoClearSpawn;
    useCoursePicker
        .getState()
        .reopen(isTooSmall ? courseWords.tooSmallNow : courseWords.didNotStart);
}

function useCourseSend() {
    const world = useWorld();
    return {
        act: (action: CourseAction) =>
            void sendCourtCommand(world, drills.commands.courseAction, {
                action,
                expectedEpoch: readPracticeActivity(world).repEpoch,
            }),
        start: (courseId: BuiltCourseId) => void startCourse(world, courseId),
    };
}

/** Seconds on the clock now: the room's ticks since the first input. */
function readRunSeconds(world: World, startTick: number | null) {
    if (startTick === null) return 0;
    return Math.max(
        0,
        readGameSeconds(world) - startTick / readTickRate(world),
    );
}

/** The clock's plate, alone so only it draws again on each step of the
 *  world. */
function CourseClock({ screen }: { screen: CourseScreen }) {
    const hundredths = useWorldRead((world) =>
        Math.floor(readRunSeconds(world, screen.startTick) * 100),
    );
    const count = findCourse(screen.courseId)?.gates.length ?? 0;
    return (
        <CourseClockPlate
            time={formatCourseTime(hundredths / 100)}
            segments={readCourseSegments(screen.gateIndex, count)}
            label={
                screen.gateIndex >= count
                    ? courseWords.land
                    : courseWords.ring(screen.gateIndex + 1, count)
            }
        />
    );
}

/** The circuit's name and how it flies, while its clock waits. */
function readWaiting(screen: CourseScreen, id: BuiltCourseId | null) {
    if (screen.startTick !== null || !id) return undefined;
    return {
        title: `${builtCourses.indexOf(id) + 1}. ${courseNames[id].label}`,
        hint: readCourseStartLine(id, {
            isSandRestart: screen.isSandRestart,
        }),
    };
}

/** What a result says of the best: a new best only against the best
 *  seen before it, `bestBefore`, undefined where the screen first opened
 *  on the result, and the circuit's best as saved now beside any other
 *  clear, so a screen first opened on a result still shows it. */
export function readResultBest({
    seconds,
    bestBefore,
    savedBest,
}: {
    seconds: number;
    bestBefore: number | null | undefined;
    savedBest: number | null;
}) {
    const isNewBest =
        bestBefore !== undefined &&
        (bestBefore === null || seconds < bestBefore);
    return { isNewBest, best: isNewBest ? null : savedBest };
}

/** The next star the run missed, as the result shows it, or null with
 *  the stars off. */
function readShownNextStar(times: CourseTimes, seconds: number) {
    const next = isCourseStars ? readNextStar(times, seconds) : null;
    return next && { stars: next.stars, time: formatCourseTime(next.seconds) };
}

/** The result's plates: the run's time and stars, and a new best or the
 *  saved best it did not beat. */
function CourseResult({
    screen,
    bestBefore,
    savedBest,
}: {
    screen: CourseScreen;
    bestBefore: number | null | undefined;
    savedBest: number | null;
}) {
    const rate = useWorldRead(readTickRate);
    if (!isBuiltCourse(screen.courseId)) return null;
    const { times, gates } = courseLayouts[screen.courseId];
    const seconds =
        screen.finishTick !== null && screen.startTick !== null
            ? (screen.finishTick - screen.startTick) / rate
            : null;
    if (seconds === null) return null;
    const { isNewBest, best } = readResultBest({
        seconds,
        bestBefore,
        savedBest,
    });
    return (
        <CourseResultPlates
            courseId={screen.courseId}
            time={formatCourseTime(seconds)}
            ringCount={gates.length}
            stars={isCourseStars ? countCourseStars(times, seconds) : null}
            nextStar={readShownNextStar(times, seconds)}
            best={best === null ? null : formatCourseTime(best)}
            isNewBest={isNewBest}
        />
    );
}
