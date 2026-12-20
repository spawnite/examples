import {
    MenuItem,
    MenuItemPlacement,
    takeInput,
    useAction,
    useEvent,
    useMenu,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import {
    CommandStatus,
    readFlight,
    readGameSeconds,
    type World,
} from "@spawnite/engine/core";
import { useCallback, useEffect, useState } from "react";
import { isOnPrivateCourt } from "../../arena/courts";
import { findBall } from "../../ball/ball";
import { HomePage, useHomePage } from "../../lobby/homePage";
import { MenuAction } from "../../lobby/menuContent";
import type { LobbyMenuModel } from "../../lobby/useLobbyMenu";
import {
    PracticeActivity,
    PracticeRepResolvedEvent,
    readPracticeActivity,
} from "../../practice/activity";
import {
    sendCourtCommand,
    sendLeavePrivateCourt,
} from "../../practice/courtSender";
import { readPackIndex, readPackShots } from "../../practice/drillShots";
import {
    DrillKind,
    DrillTrait,
    drills,
    isKickoffHeld,
} from "../../practice/drills";
import {
    findMatchEntity,
    MatchPhase,
    MatchTrait,
} from "../../rules/matchState";
import {
    emptyPackRun,
    hearPackRep,
    isBallWaiting,
    isPackDone,
    readPracticeShown,
    startPackRun,
    watchPackRun,
    type PackRun,
    readJudgedShot,
} from "./packRun";
import { practiceWords } from "./practiceWords";
import { PracticeView } from "./PracticeView";
import { type PickAnswer, readPickRefusal } from "./trainingPick";
import { readNextPack } from "./trainingTiles";

//  Practice's screens over the court in open play, wired to the room: the
//  drill and the shot under way, the reps it judges, the keys, the pack's
//  end plate, and practice's rows of the engine's Escape menu. Picking
//  what to practice is the lobby's Training page, which the player's
//  Training key returns to. A lesson and a flight course draw
//  their own screens, and a match on the practice court draws the
//  match's. `PracticeView` draws the layout.

/** Whether practice's screen shows: open play, with no match on. */
export function readIsPracticeShown(world: World) {
    const phase = findMatchEntity(world)?.get(MatchTrait)?.phase;
    return (
        readPracticeActivity(world).activity === PracticeActivity.Open &&
        (phase ?? MatchPhase.Off) === MatchPhase.Off
    );
}

/** The pack's entry under way for the drill record the page sees. */
function readShot(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    if (!held) return 0;
    return readPackIndex(held.drill, held);
}

/** The drill record's fields the screen reads, and the room's epochs. */
function readDrillRecord(world: World) {
    const held = world.queryFirst(DrillTrait)?.get(DrillTrait);
    const { activityId, repEpoch } = readPracticeActivity(world);
    return {
        shot: readShot(world),
        feedBlock: held?.lastFeedBlock ?? null,
        activityId,
        repEpoch,
    };
}

/** The run of `drill`'s pack this page heard in practice activity
 *  `activityId`, with the setter a press uses to restart it. A page that
 *  joins mid-pack starts an empty run, and so does any change of drill or
 *  activity the page sees, result or not. */
function usePackRun(drill: DrillKind, activityId: number) {
    const world = useWorld();
    const length = readPackShots(drill).length;
    const [run, setRun] = useState<PackRun>(emptyPackRun);
    useEvent(PracticeRepResolvedEvent, ({ record }) => {
        //  A result of another pack, or of a lesson, arrives late from a
        //  pack the player has left: it is not this run's.
        if (record.drillId !== drill) return;
        //  The rep names the shot it judged: the record may already hold
        //  the next placement when both arrive in one frame. The record
        //  stands in only while it still holds the judged attempt.
        const { activityId, repEpoch } = readPracticeActivity(world);
        const shot =
            readJudgedShot(drill, record.shotId) ??
            (repEpoch === record.repEpoch ? readShot(world) : null);
        if (shot === null) return;
        setRun((previous) =>
            hearPackRep(previous, record, { activityId, shot, length }),
        );
    });
    //  Adjusted while rendering, as React adjusts state on a prop's
    //  change, so no frame draws the old drill's run.
    const watched = watchPackRun(run, drill, activityId, length);
    if (watched !== run) setRun(watched);
    return [watched, setRun] as const;
}

/** Whether the court's ball is held still now, from its replicated
 *  flight, as the room holds a shot for the first input. */
function isCourtBallHeld(world: World) {
    const ball = findBall(world);
    if (!ball) return false;
    return (
        readFlight(world, ball, { atSeconds: readGameSeconds(world) })
            ?.isHeld ?? false
    );
}

/** Practice's screens for the lobby's model, in open play alone. */
export function PracticeScreen({ model }: { model: LobbyMenuModel }) {
    const isShown = useWorldRead(readIsPracticeShown);
    if (!isShown || !model.practice) return null;
    return <PracticeOpenScreen model={model} drill={model.practice.drill} />;
}

function PracticeOpenScreen({
    model,
    drill,
}: {
    model: LobbyMenuModel;
    drill: DrillKind;
}) {
    const world = useWorld();
    const record = useWorldRead(readDrillRecord);
    const [run, setRun] = usePackRun(drill, record.activityId);
    const isBallHeld = useWorldRead(isCourtBallHeld);
    //  The deck and its cue come as the kickoff hold ends, so nobody
    //  presses into a held car.
    const isHeldForKickoff = useWorldRead(isKickoffHeld);
    const isBallWaitingNow = isBallWaiting({
        drill,
        isBallHeld,
        isFeedBlocked: record.feedBlock !== null,
        isKickoffHeld: isHeldForKickoff,
    });
    // On a personal court the player leads the drill. Only the party's
    // leader can cancel a search.
    const isOwnCourt = useWorldRead(isOnPrivateCourt);
    const isLeader = model.isLeader || isOwnCourt;
    //  The last pick's answer where the room did not take it, worded as
    //  each frame draws it, so a busy court's words follow the search.
    const [pickAnswer, setPickAnswer] = useState<PickAnswer | null>(null);
    const shown = readPracticeShown({
        drill,
        repEpoch: record.repEpoch,
        shot: record.shot,
        run,
    });
    const isEndShown = shown.kind === "pack" && shown.end !== null;
    const isRunDone = drill !== DrillKind.FreePlay && isPackDone(run);
    //  The room places the pack's first shot again after the last one's
    //  beat, and a key still held would launch it: the input goes as the
    //  last shot is made, and the end plate's card keeps it.
    useEffect(
        () =>
            isRunDone
                ? takeInput({
                      //  As the end plate's card keeps them: a key one
                      //  hold drops, the other cannot give back.
                      keepInputs: [
                          drills.actions.lessonMenu,
                          drills.actions.cancelSearch,
                      ],
                  })
                : undefined,
        [isRunDone],
    );
    //  The engine's menu or Settings over the screen takes the player's
    //  keys: a remapped letter pressed on one of its buttons still reaches
    //  the game, and must not leave the court under it.
    const isEngineMenuOpen = useMenu(
        (state) => state.open || state.settingsOpen,
    );
    //  On the shared court the party's leader goes back to the lobby's
    //  Training page, which the menu's return draws, and the party with
    //  them. On a court of their own a player leaves it alone, and the
    //  party stays where it is.
    const press = model.press;
    const exitTo = useCallback(
        (open: () => void) => {
            open();
            if (isOwnCourt) void sendLeavePrivateCourt(world);
            else press(MenuAction.Back);
        },
        [isOwnCourt, press, world],
    );
    const returnToTraining = useCallback(
        () => exitTo(() => useHomePage.getState().openTrainingFrom(drill)),
        [exitTo, drill],
    );
    const onTraining = isLeader ? returnToTraining : null;
    //  Leaving Practice itself goes to Home's modes.
    const leave = useCallback(
        () => exitTo(() => useHomePage.getState().setPage(HomePage.Modes)),
        [exitTo],
    );
    const isPlaying = !isEndShown && !isEngineMenuOpen;
    const onCancelSearch =
        model.isLeader && model.search.isActive && model.search.canCancel
            ? () => model.press(MenuAction.CancelSearch)
            : null;
    const stepShot = (direction: "next" | "previous") =>
        void sendCourtCommand(world, drills.commands.stepShot, {
            direction,
            expectedEpoch: record.repEpoch,
        });
    const canStepShot =
        drill !== DrillKind.FreePlay && readPackShots(drill).length > 1;
    useAction(drills.actions.previousDrill, {
        onPress: () => stepShot("previous"),
        enabled: isLeader && canStepShot && isPlaying,
    });
    useAction(drills.actions.nextDrill, {
        onPress: () => stepShot("next"),
        enabled: isLeader && canStepShot && isPlaying,
    });
    useAction(drills.actions.resetDrill, {
        onPress: () => model.press(MenuAction.ResetDrill),
        enabled: isLeader && isPlaying,
    });
    useAction(drills.actions.lessonMenu, {
        onPress: returnToTraining,
        enabled: isLeader && !isEngineMenuOpen,
    });
    /** Starts `kind`'s pack, the same one from its first shot, deaf to
     *  the results of the attempt under way as the press went. The plate
     *  that sent it stays, with the reason, unless the room takes it. */
    const startPack = (kind: DrillKind) => {
        const pressedEpoch = record.repEpoch;
        setPickAnswer(null);
        void sendCourtCommand(world, drills.commands.startDrill, {
            drill: kind,
        }).then((answer) => {
            if (answer.status !== CommandStatus.Accepted) {
                setPickAnswer(answer);
                return;
            }
            if (kind === drill)
                setRun((previous) =>
                    startPackRun(
                        kind,
                        previous.activityId,
                        previous.made.length,
                        pressedEpoch,
                    ),
                );
        });
    };
    //  A refusal shows on the court when an in-court pack restart fails.
    //  The room starts a pack through a search, so its busy is a found
    //  match's, which Cancel search cannot answer.
    const refused = pickAnswer ? readPickRefusal(pickAnswer, false) : null;
    return (
        <>
            <PracticeMenuItems
                isLeader={isLeader}
                onTraining={returnToTraining}
                onRestart={
                    drill === DrillKind.FreePlay ? null : () => startPack(drill)
                }
                //  Once the pack is done no shot is under way: Restart
                //  pack is the one restart.
                onReset={
                    isRunDone ? null : () => model.press(MenuAction.ResetDrill)
                }
                onLeave={leave}
            />
            <PracticeView
                shown={shown}
                isLeader={isLeader}
                leaderName={model.leaderName}
                resetByName={model.practice?.resetByName ?? null}
                notice={model.notice ?? null}
                pickNotice={refused}
                feedBlock={record.feedBlock}
                isBallWaiting={isBallWaitingNow}
                isBallHeld={isBallHeld}
                hintsKey={`${drill}:${record.activityId}`}
                onTraining={onTraining}
                onLeave={isLeader ? leave : null}
                onCancelSearch={onCancelSearch}
                onAgain={() => startPack(drill)}
                onNextPack={() => startPack(readNextPack(drill))}
            />
        </>
    );
}

/** Practice's rows of the engine's Escape and Start menu, above its
 *  Settings: the pack's restart and the shot's reset for the drill's
 *  leader, and for whoever leads the court, the party's leader or the
 *  owner of a court of their own, the Training page and the way back to
 *  the home. The lobby's menu adds Cancel search, and the controls stay where
 *  the engine's menu lists them. */
export function PracticeMenuItems({
    isLeader,
    onTraining,
    onRestart = null,
    onReset,
    onLeave,
}: {
    isLeader: boolean;
    /** Takes the court's leader back to the lobby's Training page, with
     *  the party only from the shared court. */
    onTraining: () => void;
    /** Starts the pack under way again from its first shot, in a pack. */
    onRestart?: (() => void) | null;
    /** Sets the shot under way again, while one is. */
    onReset: (() => void) | null;
    onLeave: () => void;
}) {
    return (
        <>
            {isLeader ? (
                <MenuItem
                    label={practiceWords.trainingMenuRow}
                    placement={MenuItemPlacement.Top}
                    order={0}
                    onPress={onTraining}
                />
            ) : null}
            {isLeader && onRestart ? (
                <MenuItem
                    label={practiceWords.restartPack}
                    placement={MenuItemPlacement.Top}
                    order={1}
                    onPress={onRestart}
                />
            ) : null}
            {isLeader && onReset ? (
                <MenuItem
                    label={practiceWords.reset}
                    placement={MenuItemPlacement.Top}
                    order={2}
                    onPress={onReset}
                />
            ) : null}
            {isLeader ? (
                <MenuItem
                    label={practiceWords.leave}
                    placement={MenuItemPlacement.Top}
                    order={3}
                    onPress={onLeave}
                />
            ) : null}
        </>
    );
}
