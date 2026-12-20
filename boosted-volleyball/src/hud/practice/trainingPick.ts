import {
    CommandStatus,
    readLocalPlayer,
    type World,
} from "@spawnite/engine/core";
import { startFirstLesson } from "../../lobby/useHome";
import { CourseId } from "../../practice/activity";
import { courseWords } from "../../practice/courseWords";
import type { BuiltCourseId } from "../../practice/courses";
import { sendCourtCommand } from "../../practice/courtSender";
import { DrillRefusal, drills } from "../../practice/drills";
import { Onboarding, PracticeProgressTrait } from "../../practice/progress";
import { useCoursePicker } from "../coursePicker";
import { practiceWords } from "./practiceWords";
import { TileExtra, type TileKind } from "./tileKind";
import { readRefusalWord } from "./trainingTiles";

//  What a pick on the Training page sends, and the reads its tiles take
//  from the player's saved progress. Each pick sends one court command,
//  so the room enters Practice and resets the chosen activity in one step.

/** A pick's answer from the room, as a card reads it. */
export type PickAnswer =
    | { readonly status: CommandStatus.Refused; readonly reason: string }
    | { readonly status: Exclude<CommandStatus, CommandStatus.Refused> };

/** The drill the local player last started, from their saved progress. */
export function readLastDrill(world: World) {
    return (
        readLocalPlayer(world)?.get(PracticeProgressTrait)?.lastDrill ?? null
    );
}

/** Whether the local player has not finished the lesson, from their saved
 *  progress, read as false until it arrives. */
export function readIsNewPlayer(world: World) {
    const onboarding = readLocalPlayer(world)?.get(
        PracticeProgressTrait,
    )?.onboarding;
    return onboarding !== undefined && onboarding !== Onboarding.Done;
}

/** Asks the room for `courseId`, one start at a time: a press while a
 *  start waits is answered as pending. */
export async function sendCourseStart(
    world: World,
    courseId: BuiltCourseId,
): Promise<PickAnswer> {
    const picker = useCoursePicker.getState();
    if (picker.isStarting) return { status: CommandStatus.Pending };
    picker.setStarting(true);
    return sendCourtCommand(world, drills.commands.startFlightCourse, {
        courseId,
    }).finally(() => useCoursePicker.getState().setStarting(false));
}

/** Starts `kind` from the lobby in one room step: lessons, courses, Free
 *  play, and drill packs each enter Practice atomically with their chosen
 *  activity on acceptance, leaving Home untouched on refusal. */
export async function sendTrainingPick(
    world: World,
    kind: TileKind,
): Promise<PickAnswer> {
    if (kind === TileExtra.Learn) return startFirstLesson(world);
    if (kind === TileExtra.Course)
        return sendCourseStart(world, CourseId.BayFirstFlight);
    return sendCourtCommand(world, drills.commands.startDrill, {
        drill: kind,
    });
}

const drillRefusals: ReadonlySet<string> = new Set(Object.values(DrillRefusal));

/** Whether a command's refusal is the drills' own. */
export function isDrillRefusal(reason: string): reason is DrillRefusal {
    return drillRefusals.has(reason);
}

/** The reason a pick did not start, as the page and the court show it:
 *  the room's own, the lobby's busy court among them, or a plea to try
 *  again where it gives none, or the answer was lost with the room. A
 *  busy court asks for the search's cancel where `isSearchCancellable`. */
export function readPickRefusal(
    answer: PickAnswer,
    isSearchCancellable: boolean,
): string {
    if (answer.status !== CommandStatus.Refused) return practiceWords.tryAgain;
    if (answer.reason === DrillRefusal.NoClearSpawn)
        return courseWords.tooSmallNow;
    return (
        (isDrillRefusal(answer.reason)
            ? readRefusalWord(answer.reason, isSearchCancellable)
            : null) ?? practiceWords.tryAgain
    );
}

/** A pick the room did not take, as the page heard it: whether the room
 *  holds that kind of pick for a search, as it holds the lesson and the
 *  course but not a pack, and whether the party searched as it was
 *  pressed. */
export interface HeardPick {
    answer: PickAnswer;
    isSearchHeld: boolean;
    isDuringSearch: boolean;
}

/** The page's notice for `heard`, worded as each frame draws it. A busy
 *  court a held pick met while the party searched lasts no longer than
 *  that search, so it goes as the search ends, a reply that lands after
 *  the cancel included. */
export function readPickNotice(
    heard: HeardPick | null,
    {
        isSearching,
        isSearchCancellable,
    }: { isSearching: boolean; isSearchCancellable: boolean },
): string | null {
    if (!heard) return null;
    const { answer, isSearchHeld, isDuringSearch } = heard;
    const isSearchBusy =
        isSearchHeld &&
        isDuringSearch &&
        answer.status === CommandStatus.Refused &&
        answer.reason === DrillRefusal.Busy;
    if (isSearchBusy && !isSearching) return null;
    return readPickRefusal(answer, isSearchCancellable && isSearchHeld);
}
