import { courseLayouts, type BuiltCourseId } from "./courses";
import { CourseId } from "./activity";

//  The flight course's words, as data, so a look pass replaces the layouts
//  in `hud/Course*.tsx` and keeps the words.

/** Each circuit's name, the way its rings lead, and the deck it ends on,
 *  as the start card puts them. */
export const courseNames: Readonly<
    Record<BuiltCourseId, { label: string; route: string; finish: string }>
> = {
    [CourseId.BayFirstFlight]: {
        label: "First flight",
        route: "over the water",
        finish: "Land on the pontoon",
    },
    [CourseId.BaySteps]: {
        label: "Steps",
        route: "up round the rock",
        finish: "Land on the high deck",
    },
    [CourseId.BayLongReach]: {
        label: "Long reach",
        route: "across the bay",
        finish: "Land by the wheel",
    },
    [CourseId.BayPierRun]: {
        label: "Pier run",
        route: "round the pier's end",
        finish: "Land past the pier",
    },
    [CourseId.BayShoreline]: {
        label: "Shoreline",
        route: "along the surf",
        finish: "Land on the beach deck",
    },
    [CourseId.BayGrandLap]: {
        label: "Grand lap",
        route: "round the bay",
        finish: "Land on the beach deck",
    },
};

/** Every other sentence the course shows. */
export const courseWords = {
    /** The drill picker's entry. */
    entry: "Flight course",
    /** While the lobby searches, which ends a course on the shared court. */
    entrySearching: "You can fly the course when the search ends.",
    /** While the clock waits, where a touch of the sand restarts. */
    sandRule: "Sand or sea restarts.",
    retry: "Retry",
    circuits: "Circuits",
    exit: "Leave course",
    back: "Back",
    newBest: "New best",
    /** Beside a clear that did not beat it: the circuit's saved best. */
    best: "Best",
    ring: (index: number, count: number) => `Ring ${index} of ${count}`,
    circuitOf: (index: number, count: number) =>
        index === count
            ? `Circuit ${index} of ${count} · Course complete`
            : `Circuit ${index} of ${count}`,
    land: "Land on the deck",
    /** A circuit not open yet: the one before it is not cleared. */
    locked: "Locked",
    cleared: "Clear",
    stars: (count: number, most: number) => `${count} of ${most} stars`,
    /** Beside a result: the next star's time, which the run missed. */
    nextStar: (count: number, time: string) => `${count} stars under ${time}`,
    /** A long circuit's ring to take, and the landing after its last. */
    ringCount: (index: number, count: number) => `${index} / ${count}`,
    landShort: "Land",
    /** A circuit the court as it stands is too small to hold. */
    tooSmall: "Court too small",
    /** A pick the room refused: the court changed under it. */
    tooSmallNow: "The court changed: it is too small for that circuit.",
    /** A pick the room refused for another reason. */
    didNotStart: "That circuit did not start.",
};

/** `seconds` as a clock reads it: "12.34" under a minute, "1:02.34" past. */
export function formatCourseTime(seconds: number) {
    const hundredths = Math.floor(seconds * 100 + 1e-6);
    const minutes = Math.floor(hundredths / 6000);
    const rest = (hundredths % 6000) / 100;
    return minutes > 0
        ? `${minutes}:${rest.toFixed(2).padStart(5, "0")}`
        : rest.toFixed(2);
}

interface StartLineOptions {
    /** Whether a touch of the sand or the sea restarts the circuit. */
    isSandRestart: boolean;
}

/** The start card's line under `id`'s name: its rings and their way, the
 *  deck that stops the clock, and what restarts it. */
export function readCourseStartLine(
    id: BuiltCourseId,
    { isSandRestart }: StartLineOptions,
) {
    const { route, finish } = courseNames[id];
    const rings = courseLayouts[id].gates.length;
    return [
        `${rings} rings ${route}.`,
        `${finish} to finish.`,
        isSandRestart ? courseWords.sandRule : "",
    ]
        .filter(Boolean)
        .join(" ");
}
