import { readRoomId, type World } from "@spawnite/engine/core";

//  Which private contests came from the lesson's finish: the first bot
//  match and its rematches, whose results offer no setup. The room accepts
//  each start at the epoch after the one the page sent, so the page keeps
//  the epochs the room accepted and guesses none. A close moves the epoch
//  on too, so a custom match started later never falls in the run.
//  ponytail: the page alone knows this, so a reload during the match
//  shows Back to setup again. A flag on `PrivateMatchTrait`, set by the
//  room's start, would lift it.

/** A run of accepted contests in one room, the first match's epoch to the
 *  last rematch's. */
interface TutorialContests {
    roomId: ReturnType<typeof readRoomId>;
    firstEpoch: number;
    lastEpoch: number;
}

const pageContests = new WeakMap<World, TutorialContests>();

/** Notes the first bot match, which the room accepted at `epoch`. */
export function noteTutorialContest(world: World, epoch: number) {
    pageContests.set(world, {
        roomId: readRoomId(world),
        firstEpoch: epoch,
        lastEpoch: epoch,
    });
}

/** Notes that the room accepted a rematch of the contest at `epoch`,
 *  which only the last contest of the run can have. */
export function noteTutorialRematch(world: World, epoch: number) {
    const contests = pageContests.get(world);
    if (contests && isTutorialContest(world, epoch))
        contests.lastEpoch = Math.max(contests.lastEpoch, epoch + 1);
}

/** Whether the contest at `epoch` is the first bot match or one of its
 *  rematches. */
export function isTutorialContest(world: World, epoch: number) {
    const contests = pageContests.get(world);
    return (
        contests !== undefined &&
        contests.roomId === readRoomId(world) &&
        epoch >= contests.firstEpoch &&
        epoch <= contests.lastEpoch
    );
}
