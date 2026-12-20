import { RepOutcome } from "../../practice/activity";
import { DrillKind } from "../../practice/drills";
import { readPackShots } from "../../practice/drillShots";

//  A pack's run as data: which of its shots the player made, from the
//  room's rep results, and what practice's screen shows for it. The room
//  places each shot and judges each rep, and raises its rep epoch at the
//  next placement, so "the result beat" is a result heard for the epoch
//  that still stands.
//  ponytail: the room keeps no run, so the page counts the reps it heard
//  and a page that joins mid-pack, or reloads, starts an empty run; a run
//  in the room's record would replace `hearPackRep`.

/** A rep's result as the callout names it. */
export enum RepResult {
    Made = "made",
    Missed = "missed",
}

/** The shots one player made of one pack in one practice activity. */
export interface PackRun {
    drill: DrillKind | null;
    activityId: number;
    /** One entry a shot of the pack, true once that shot is made. */
    made: readonly boolean[];
    /** One entry a shot, true once that shot was missed in this run
     *  before its first make. */
    missed: readonly boolean[];
    /** The rep epoch of the last rep counted, or null for none. */
    lastEpoch: number | null;
    lastResult: RepResult | null;
    /** The shot the last counted rep judged, or null for none. */
    lastShot: number | null;
    /** The last rep epoch before the run started again, whose results
     *  belong to the run before: null where none is fenced off. */
    afterEpoch: number | null;
}

/** A run of `drill` with nothing made, `length` shots long, deaf to the
 *  results of epochs up to `afterEpoch`. */
export function startPackRun(
    drill: DrillKind | null,
    activityId: number,
    length: number,
    afterEpoch: number | null = null,
): PackRun {
    const none = Array.from({ length }, () => false);
    return {
        drill,
        activityId,
        made: none,
        missed: none,
        lastEpoch: null,
        lastResult: null,
        lastShot: null,
        afterEpoch,
    };
}

export const emptyPackRun: PackRun = Object.freeze(startPackRun(null, 0, 0));

/** A rep result as `PracticeRepResolvedEvent` carries it. */
export interface HeardRep {
    drillId: DrillKind | null;
    repEpoch: number;
    outcome: RepOutcome;
}

/** The result a rep's record ends with, or null where it ends none: a
 *  milestone, a lesson's, or free play's. */
function readRepResult(rep: HeardRep): RepResult | null {
    if (rep.drillId === null || rep.drillId === DrillKind.FreePlay) return null;
    switch (rep.outcome) {
        case RepOutcome.Clear:
            return RepResult.Made;
        case RepOutcome.Miss:
            return RepResult.Missed;
        default:
            return null;
    }
}

/** The entry of `drill`'s pack a rep's `shotId` names, the entry's id
 *  with the pace the room fed it at, or null where it names none. */
export function readJudgedShot(drill: DrillKind, shotId: string) {
    const at = readPackShots(drill).findIndex(
        ({ id }) => shotId === id || shotId.startsWith(`${id}:`),
    );
    return at === -1 ? null : at;
}

/** The packs whose held ball launches on the player's first input, as
 *  the room's `holdShot` holds them: the machine's feeds and the smash's
 *  set. The serve and the hanging ball wait for a touch instead.
 *  ponytail: the room keeps which shot waits in an authority-only field,
 *  so the page names these packs; a replicated wait would replace this
 *  list. */
const launchedOnInput: ReadonlySet<DrillKind> = new Set([
    DrillKind.Dig,
    DrillKind.Smash,
    DrillKind.WallRead,
]);

/** Whether `drill`'s shots wait for the player's first input. */
export function isLaunchedOnInput(drill: DrillKind) {
    return launchedOnInput.has(drill);
}

/** Whether `drill`'s shot waits for the player, its ball held still: a
 *  fed shot until the first input launches it, a serve or a hanging ball
 *  until the player hits it. A blocked feed holds the ball too, but waits
 *  for no one, and a shot in its kickoff hold waits for no input yet. */
export function isBallWaiting({
    drill,
    isBallHeld,
    isFeedBlocked,
    isKickoffHeld,
}: {
    drill: DrillKind;
    isBallHeld: boolean;
    isFeedBlocked: boolean;
    isKickoffHeld: boolean;
}) {
    return (
        drill !== DrillKind.FreePlay &&
        isBallHeld &&
        !isFeedBlocked &&
        !isKickoffHeld
    );
}

/** Whether every shot of `run` is made. */
export function isPackDone(run: PackRun) {
    return run.made.length > 0 && run.made.every(Boolean);
}

/** The run after the page hears `rep` of the pack's shot `shot`, `length`
 *  shots long, in practice activity `activityId`. The first result of an
 *  epoch counts. Another drill or activity starts a new run. A finished
 *  run stays finished, so a ball the room places after the pack's end
 *  closes no end plate: only a pick starts it again. */
export function hearPackRep(
    run: PackRun,
    rep: HeardRep,
    {
        activityId,
        shot,
        length,
    }: { activityId: number; shot: number; length: number },
): PackRun {
    const result = readRepResult(rep);
    if (result === null || rep.drillId === null) return run;
    if (
        run.drill === rep.drillId &&
        run.afterEpoch !== null &&
        rep.repEpoch <= run.afterEpoch
    )
        return run;
    const isOwn =
        run.drill === rep.drillId &&
        run.activityId === activityId &&
        run.made.length === length;
    if (isOwn && (run.lastEpoch === rep.repEpoch || isPackDone(run)))
        return run;
    const own = isOwn ? run : startPackRun(rep.drillId, activityId, length);
    const isMade = result === RepResult.Made;
    return {
        ...own,
        made: own.made.map((each, index) => each || (isMade && index === shot)),
        //  A miss after the shot's make, as the player steps back to it,
        //  takes nothing from its first try.
        missed: own.missed.map(
            (each, index) =>
                each || (!isMade && index === shot && !own.made[index]),
        ),
        lastEpoch: rep.repEpoch,
        lastResult: result,
        lastShot: shot,
    };
}

/** The run once the page sees practice on `drill` in activity
 *  `activityId`: the same run while both hold, else an empty one, so a
 *  pack left and come back to starts again. */
export function watchPackRun(
    run: PackRun,
    drill: DrillKind,
    activityId: number,
    length: number,
): PackRun {
    return run.drill === drill &&
        run.activityId === activityId &&
        run.made.length === length
        ? run
        : startPackRun(drill, activityId, length);
}

/** How the player did over a finished pack. */
export interface PackScore {
    /** Shots made with no miss before them. */
    firstTry: number;
    length: number;
}

/** What practice's screen shows. */
export type PracticeShown =
    | { kind: "free" }
    | {
          kind: "pack";
          drill: DrillKind;
          /** The shot under way, an index into `made`. */
          shot: number;
          made: readonly boolean[];
          /** One entry a shot, true once it was missed in this run, so
           *  a shot made only after a miss reads apart. */
          missed: readonly boolean[];
          /** The result of the rep just judged, during its beat. */
          result: RepResult | null;
          /** Whether the shot under way was just missed, so the room
           *  holds it for another try, made before or not. */
          isRetry: boolean;
          /** The end plate, once every shot is made and its beat is
           *  over, until a pick starts another run. */
          end: PackScore | null;
      };

/** Practice's screen for `drill` with the room at `repEpoch` on the
 *  pack's shot `shot`, and the page's `run` of it. */
export function readPracticeShown({
    drill,
    repEpoch,
    shot,
    run,
}: {
    drill: DrillKind;
    repEpoch: number;
    shot: number;
    run: PackRun;
}): PracticeShown {
    if (drill === DrillKind.FreePlay) return { kind: "free" };
    const isBeat = run.lastEpoch === repEpoch && run.lastResult !== null;
    const isDone = isPackDone(run);
    return {
        kind: "pack",
        drill,
        shot,
        made: run.made,
        missed: run.missed,
        result: isBeat ? run.lastResult : null,
        isRetry:
            !isBeat &&
            run.lastResult === RepResult.Missed &&
            run.lastShot === shot,
        end:
            isDone && !isBeat
                ? {
                      firstTry: run.made.filter(
                          (_, index) => !run.missed[index],
                      ).length,
                      length: run.made.length,
                  }
                : null,
    };
}
