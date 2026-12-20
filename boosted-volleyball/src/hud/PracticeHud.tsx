import { CourseHud } from "./CourseHud";
import { HitReadout } from "./HitReadout";
import { HitHistoryCollector } from "./hitHistory";
import { LessonHud } from "./LessonHud";

/** The practice's screen: the lesson's cards and cue while a lesson runs,
 *  the hit readout, and the hits the Drills panel lists. The tuning tools'
 *  area owns this file. */
export function PracticeHud() {
    return (
        <>
            <LessonHud />
            <HitReadout />
            <HitHistoryCollector />
            <CourseHud />
        </>
    );
}
