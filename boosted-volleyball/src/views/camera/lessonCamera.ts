import type { World } from "@spawnite/engine/core";
import {
    LessonId,
    LessonTrait,
    PracticeActivity,
    findPracticeActivity,
    PracticeActivityTrait,
} from "../../practice/activity";

/** The first exercises park the unused ball across the net. It isn't a
 *  camera target until the player has a ball to play. */
export function isLessonBallParked(world: World) {
    const activity = findPracticeActivity(world);
    if (
        activity?.get(PracticeActivityTrait)?.activity !==
        PracticeActivity.Lesson
    )
        return false;
    const lesson = activity.get(LessonTrait);
    return (
        lesson?.lessonId === LessonId.Drive ||
        lesson?.lessonId === LessonId.Boost ||
        (lesson?.lessonId === LessonId.Flip && lesson.beat === 0)
    );
}
