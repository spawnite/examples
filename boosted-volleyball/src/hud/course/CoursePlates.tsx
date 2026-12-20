import {
    Button,
    ButtonVariant,
    Heading,
    takeInput,
    Text,
    useFreeCursor,
} from "@spawnite/engine";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { CourseId } from "../../practice/activity";
import { courseWords } from "../../practice/courseWords";
import { builtCourses, type BuiltCourseId } from "../../practice/courses";
import { drills } from "../../practice/drills";
import { walkRowsInside } from "../focusInside";
import { InputGlyph } from "../kit/glyphs";
import "../match/match.css";
import "../practice/practice.css";
import "./course.css";

//  The course's plates on the kit: the clock on a slanted plate at the top
//  centre with a segment for each ring and one for the landing, the
//  result in its place for a beat after a clear, the restart's key on the
//  hint plate at the top left, and the circuits as the kit's rows in that
//  plate's place while the player picks. The bars are the match's plate at
//  the bottom right, its set key hidden here. The bottom stays clear for
//  the car, so the clock takes the score's place.

/** A segment's state: a ring passed, the ring or landing to take now, or
 *  one still ahead. */
export enum SegmentState {
    Done = "done",
    Now = "now",
    Next = "next",
}

/** One segment for each of a circuit's `ringCount` rings and one for its
 *  landing, with `passed` rings taken. */
export function readCourseSegments(passed: number, ringCount: number) {
    const now = Math.min(passed, ringCount);
    return Array.from({ length: ringCount + 1 }, (_, index) =>
        index < now
            ? SegmentState.Done
            : index === now
              ? SegmentState.Now
              : SegmentState.Next,
    );
}

/** The most rings a circuit's segments show: past it the strip is a
 *  comb of hairlines at 1366 wide, so a count stands in its place. */
const mostSegmentRings = 10;

/** What a long circuit's count says: the ring to take of all of them,
 *  or the landing once every ring is passed. */
function readRingCount(segments: readonly SegmentState[]) {
    const rings = segments.length - 1;
    const now = segments.indexOf(SegmentState.Now);
    if (now === -1) return courseWords.ringCount(rings, rings);
    return now >= rings
        ? courseWords.landShort
        : courseWords.ringCount(now + 1, rings);
}

const segmentClass: Record<SegmentState, string> = {
    [SegmentState.Done]: " is-done",
    [SegmentState.Now]: " is-now",
    [SegmentState.Next]: "",
};

interface CourseClockPlateProps {
    /** The clock as `formatCourseTime` writes it. */
    time: string;
    segments: readonly SegmentState[];
    /** What the segments say in words, read out in their place. */
    label: string;
    /** What stands under the segments, such as a result. */
    children?: ReactNode;
}

/** The clock at the top centre, its hundredths smaller, and the segments
 *  under it, the last the landing's in the finish deck's check. */
export function CourseClockPlate({
    time,
    segments,
    label,
    children,
}: CourseClockPlateProps) {
    const point = time.lastIndexOf(".");
    return (
        <Text as="div" className="ss-course-top">
            <Text as="div" className="ss-course-clock ss-skew ss-plate">
                <Text className="ss-course-clock-time">
                    <Text className="ss-course-clock-whole">
                        {time.slice(0, point)}
                    </Text>
                    <Text className="ss-course-clock-part">
                        {time.slice(point)}
                    </Text>
                </Text>
            </Text>
            {segments.length - 1 > mostSegmentRings ? (
                <Text as="div" className="ss-course-segments ss-plate">
                    <Text className="sr-only">{label}</Text>
                    <Text className="ss-course-count" aria-hidden>
                        {readRingCount(segments)}
                    </Text>
                </Text>
            ) : (
                <Text as="div" className="ss-course-segments ss-plate">
                    <Text className="sr-only">{label}</Text>
                    {segments.map((state, index) => (
                        <Text
                            key={index}
                            className={`ss-course-segment${segmentClass[state]}${index === segments.length - 1 ? " is-landing" : ""}`}
                        >
                            {null}
                        </Text>
                    ))}
                </Text>
            )}
            {children}
        </Text>
    );
}

interface CourseHintsProps {
    /** The circuit's name and how it flies, while its clock waits. */
    waiting?: { title: string; hint: string };
}

/** The hint plate at the top left, clear of the rings ahead: while the
 *  clock waits the circuit's name and how it flies, then the drills' reset
 *  key and its word. The retries stay for the result card: a count
 *  beside the key reads as tries left. */
export function CourseHints({ waiting }: CourseHintsProps) {
    return (
        <Text as="div" className="ss-hints ss-plate ss-notch">
            {waiting && (
                <Text as="div" className="ss-course-waiting">
                    <Heading level={2} className="ss-course-waiting-title">
                        {waiting.title}
                    </Heading>
                    <Text className="ss-course-waiting-hint">
                        {waiting.hint}
                    </Text>
                </Text>
            )}
            <Text as="div" className="ss-hint">
                <InputGlyph input={drills.actions.resetDrill} />
                <Text>{courseWords.retry}</Text>
            </Text>
        </Text>
    );
}

/** Three stars at most: a clear, the target and the top time. */
export const mostStars = 3;

/** Filled stars for those earned, open ones for the rest. */
export function readStarLine(count: number) {
    return Array.from({ length: mostStars }, (_, index) =>
        index < count ? "★" : "☆",
    ).join(" ");
}

interface CourseResultPlatesProps {
    courseId: BuiltCourseId;
    /** The run's time as `formatCourseTime` writes it. */
    time: string;
    /** The circuit's rings, each lit with its landing. */
    ringCount: number;
    /** The stars the run's time earns, or null with the stars off. */
    stars: number | null;
    /** The next star the run missed and its time as the clock writes
     *  it, or null for a run with every star or the stars off. */
    nextStar?: { stars: number; time: string } | null;
    /** The circuit's saved best as the clock writes it, or null. */
    best: string | null;
    isNewBest: boolean;
}

/** A clear, in the clock's place for the result's beat: the run's time
 *  with every segment lit, then a mint slab for the clear or the new best,
 *  the saved best beside a clear that did not beat it, and a plate with
 *  the run's stars. Nothing to press: the next circuit starts by itself,
 *  and the restart keeps its key. */
export function CourseResultPlates({
    courseId,
    time,
    ringCount,
    stars,
    nextStar = null,
    best,
    isNewBest,
}: CourseResultPlatesProps) {
    return (
        <CourseClockPlate
            time={time}
            segments={Array.from(
                { length: ringCount + 1 },
                () => SegmentState.Done,
            )}
            label={courseWords.cleared}
        >
            <Text as="div" className="ss-course-stage ss-plate">
                {courseWords.circuitOf(
                    builtCourses.indexOf(courseId) + 1,
                    builtCourses.length,
                )}
            </Text>
            <Text as="div" className="ss-course-result">
                <Text as="div" className="ss-slab is-mint">
                    <Text>
                        {isNewBest ? courseWords.newBest : courseWords.cleared}
                    </Text>
                </Text>
                {!isNewBest && best !== null ? (
                    <Text as="div" className="ss-plate ss-skew ss-course-best">
                        {`${courseWords.best} ${best}`}
                    </Text>
                ) : null}
                {stars === null ? null : (
                    <Text
                        as="div"
                        className="ss-plate ss-skew ss-course-stars"
                        aria-label={courseWords.stars(stars, mostStars)}
                    >
                        <Text aria-hidden>{readStarLine(stars)}</Text>
                    </Text>
                )}
                {stars !== null && nextStar !== null ? (
                    <Text
                        as="div"
                        className="ss-plate ss-skew ss-course-next-star"
                    >
                        {courseWords.nextStar(nextStar.stars, nextStar.time)}
                    </Text>
                ) : null}
            </Text>
        </CourseClockPlate>
    );
}

/** One circuit as the list's row shows it. */
export interface CircuitRow {
    id: CourseId;
    /** Its number and name. */
    label: string;
    /** Its best as the clock writes it, or null before one. */
    best: string | null;
    /** The stars its best earns, or null with the stars off, where a
     *  clear shows a tick. */
    stars: number | null;
    /** Why it cannot be picked now, shown in the stars' place, or null. */
    note: string | null;
    isOffered: boolean;
    /** Whether it is the circuit under way. */
    isCurrent: boolean;
}

interface CircuitListProps {
    circuits: readonly CircuitRow[];
    /** Why the last pick did not start, or null. */
    notice: string | null;
    onPick: (id: CourseId) => void;
    onClose: () => void;
}

/** The circuits as the kit's rows on the left column's plate, in the hint
 *  plate's place: each with its best and stars, or why it is shut, and
 *  Back. It takes the player's input while it shows, the focus on the
 *  circuit under way, so the keys and a pad walk its rows. */
export function CircuitList({
    circuits,
    notice,
    onPick,
    onClose,
}: CircuitListProps) {
    //  Back's press, whose plate is the list's root: a plain text element
    //  takes no ref.
    const [back, setBack] = useState<HTMLButtonElement | null>(null);
    const root = back?.closest<HTMLElement>(".ss-course-list") ?? null;
    useFreeCursor();
    useEffect(() => (root ? takeInput({ root }) : undefined), [root]);
    useEffect(() => {
        if (!root) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (walkRowsInside(root, event)) event.preventDefault();
        };
        root.addEventListener("keydown", onKeyDown);
        return () => root.removeEventListener("keydown", onKeyDown);
    }, [root]);
    //  The circuit under way takes the focus, else the first offered, else
    //  Back.
    useLayoutEffect(() => {
        if (!root) return;
        const rows = [
            ...root.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
            ),
        ];
        const current = root.querySelector<HTMLButtonElement>(
            "button[aria-pressed='true']:not(:disabled)",
        );
        (current ?? rows[0])?.focus();
    }, [root]);
    return (
        <Text
            as="div"
            className="ss-hints ss-plate ss-notch ss-practice-menu ss-course-list"
        >
            <Text as="h2" className="ss-practice-heading">
                {courseWords.circuits}
            </Text>
            {notice ? (
                <Text className="ss-hint ss-practice-notice">{notice}</Text>
            ) : null}
            <Text as="div" className="ss-practice-group">
                {circuits.map((circuit) => (
                    <Button
                        key={circuit.id}
                        variant={ButtonVariant.Plain}
                        className="ss-practice-row ss-notch ss-course-row"
                        //  Only the circuit under way is a pressed toggle: the
                        //  engine dims an unpressed one, which reads as shut.
                        pressed={circuit.isCurrent || undefined}
                        disabled={!circuit.isOffered}
                        onPress={() => onPick(circuit.id)}
                    >
                        <Text className="ss-practice-word">
                            {circuit.label}
                        </Text>
                        <Text className="ss-course-row-score">
                            {circuit.note ?? (
                                <>
                                    {circuit.best}
                                    {circuit.stars === null ? (
                                        circuit.best === null ? null : (
                                            <Text
                                                className="ss-course-row-stars"
                                                aria-label={courseWords.cleared}
                                            >
                                                ✓
                                            </Text>
                                        )
                                    ) : (
                                        <Text
                                            className="ss-course-row-stars"
                                            aria-label={courseWords.stars(
                                                circuit.stars,
                                                mostStars,
                                            )}
                                        >
                                            {readStarLine(circuit.stars)}
                                        </Text>
                                    )}
                                </>
                            )}
                        </Text>
                    </Button>
                ))}
            </Text>
            <Text as="div" className="ss-practice-group">
                <Button
                    variant={ButtonVariant.Plain}
                    className="ss-practice-row ss-notch"
                    ref={setBack}
                    onPress={onClose}
                >
                    {courseWords.back}
                </Button>
            </Text>
        </Text>
    );
}
