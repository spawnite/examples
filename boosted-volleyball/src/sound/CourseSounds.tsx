import { useWorldRead } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { useEffect, useRef } from "react";
import {
    FlightCourseTrait,
    PracticeActivity,
    PracticePhase,
    readPracticeActivity,
} from "../practice/activity";
import {
    emptyCueQueue,
    queueCourseCues,
    takeCourseCue,
    type CourseMoment,
    type CueQueue,
} from "./courseCues";
import { courseCueGap, playCourseCue } from "./courtSounds";

/** The circuit as the page holds it, copied out so it compares by value:
 *  null outside one. */
function readCourseMoment(world: World): CourseMoment | null {
    if (readPracticeActivity(world).activity !== PracticeActivity.FlightCourse)
        return null;
    const course = world.queryFirst(FlightCourseTrait)?.get(FlightCourseTrait);
    if (!course) return null;
    return {
        courseId: course.courseId,
        repEpoch: course.repEpoch,
        gateIndex: course.gateIndex,
        isFinished: course.phase === PracticePhase.Result,
    };
}

function readClock() {
    return performance.now() / 1000;
}

/** The flight course's chimes, as `courseCues.ts` picks and queues them,
 *  each started here when its turn comes. */
export function CourseSounds() {
    const moment = useWorldRead(readCourseMoment);
    const beforeRef = useRef<CourseMoment | null>(null);
    const queueRef = useRef<CueQueue>(emptyCueQueue);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        queueRef.current = queueCourseCues(
            queueRef.current,
            beforeRef.current,
            moment,
        );
        beforeRef.current = moment;
        const drain = () => {
            timerRef.current = null;
            for (;;) {
                const take = takeCourseCue(
                    queueRef.current,
                    readClock(),
                    courseCueGap,
                );
                queueRef.current = take.queue;
                if (take.cue) {
                    playCourseCue(take.cue);
                    continue;
                }
                if (take.waitSeconds !== null)
                    timerRef.current = setTimeout(
                        drain,
                        take.waitSeconds * 1000,
                    );
                return;
            }
        };
        if (timerRef.current === null) drain();
    }, [moment]);
    useEffect(
        () => () => {
            if (timerRef.current !== null) clearTimeout(timerRef.current);
            //  An effect that runs again, as after an edit, drains the rest.
            timerRef.current = null;
        },
        [],
    );
    return null;
}
