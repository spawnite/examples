import { CommandStatus } from "@spawnite/engine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../lobby/matchRoomRecord";
import type { Side } from "../../rules/sides";
import {
    answerPick,
    answerPress,
    drawStage,
    expireRefusal,
    idlePresses,
    isGateOpen,
    pickStage,
    pressStage,
    readWaiting,
    releasePress,
    type DrawnStage,
    type GatedPress,
    type PressState,
    type StageCommand,
} from "./pressGate";
import { readStartSkill } from "./skillPicks";
import { StagePending } from "./stagePending";

//  The stage's presses on their way to the room, by the rule of
//  `pressGate`, with the times each line keeps.

/** Milliseconds before a waiting press shows its line, so a quick answer
 *  draws no line at all. */
const waitLineMs = 250;
/** Milliseconds an accepted press holds the gate for the stage to draw
 *  it, before it is read as Unknown and the gate opens on the room's
 *  state as drawn. */
const drawMs = 2000;
/** Milliseconds a refusal's line stays. */
const refusalMs = 6000;

/** The room's answer to one press. */
export interface PressResult {
    status: CommandStatus;
    reason?: unknown;
}

/** Sends each press to the room. */
export interface StagePressSenders {
    side: (side: Side) => Promise<PressResult>;
    start: (botSkill: PrivateBotSkill) => Promise<PressResult>;
    back: () => Promise<PressResult>;
    pick: (botSkill: PrivateBotSkill) => Promise<PressResult>;
}

export interface StagePressOptions {
    senders: StagePressSenders;
    /** This page's side as the stage draws it. */
    mySide: Side | null;
    /** The room's bot skill as the stage draws it. */
    roomSkill: PrivateBotSkill;
}

/** The stage's presses and the lines they show. */
export interface StagePresses {
    /** The press whose line shows, null for none. */
    pending: StagePending | null;
    refusal: PrivateMatchRefusal | null;
    /** The skill the leader picked last, which Start carries. */
    pickedSkill: PrivateBotSkill;
    /** Whether a press would go now, with no other on its way. */
    isGateOpen: boolean;
    chooseSide: (side: Side) => void;
    chooseSkill: (skill: PrivateBotSkill) => void;
    start: () => void;
    back: () => void;
}

/** The room's refusal as the stage words it: a lobby refusal, such as a
 *  Back the room found busy, reads as the court being busy. */
function readRefusal(reason: unknown): PrivateMatchRefusal {
    return (
        Object.values(PrivateMatchRefusal).find((value) => value === reason) ??
        PrivateMatchRefusal.Busy
    );
}

/** The stage's presses for this page. */
export function useStagePresses({
    senders,
    mySide,
    roomSkill,
}: StagePressOptions): StagePresses {
    //  Each press reads and writes the state at once, so two presses in
    //  one frame see each other; the state draws them.
    const stateRef = useRef<PressState>(idlePresses);
    const [state, setState] = useState<PressState>(idlePresses);
    const isMountedRef = useRef(true);
    const sendersRef = useRef(senders);
    sendersRef.current = senders;
    //  What the last drawing showed, which every press is read against.
    const drawnRef = useRef<DrawnStage>({ side: mySide, roomSkill });

    const write = useCallback((next: PressState) => {
        if (next === stateRef.current) return;
        stateRef.current = next;
        setState(next);
    }, []);
    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const sendPick = useCallback(
        (botSkill: PrivateBotSkill) => {
            void sendersRef.current.pick(botSkill).then((result) => {
                if (!isMountedRef.current) return;
                const answered = answerPick(
                    stateRef.current,
                    result.status,
                    readRefusal(result.reason),
                    drawnRef.current,
                );
                write(answered.state);
                if (answered.send) sendPick(answered.send);
            });
        },
        [write],
    );

    const sendCommand = useCallback(
        (command: StageCommand) => {
            const sent = sendersRef.current;
            const reply =
                command.kind === StagePending.Side
                    ? sent.side(command.side)
                    : command.kind === StagePending.Start
                      ? sent.start(command.botSkill)
                      : sent.back();
            void reply.then((result) => {
                if (!isMountedRef.current) return;
                write(
                    answerPress(
                        stateRef.current,
                        result.status,
                        readRefusal(result.reason),
                    ),
                );
            });
        },
        [write],
    );

    const press = useCallback(
        (kind: GatedPress, side: Side | null) => {
            const pressed = pressStage(
                stateRef.current,
                kind,
                side,
                drawnRef.current,
            );
            write(pressed.state);
            if (pressed.send) sendCommand(pressed.send);
        },
        [write, sendCommand],
    );
    const chooseSide = useCallback(
        (side: Side) => press(StagePending.Side, side),
        [press],
    );
    const start = useCallback(() => press(StagePending.Start, null), [press]);
    const back = useCallback(() => press(StagePending.Back, null), [press]);
    const chooseSkill = useCallback(
        (skill: PrivateBotSkill) => {
            const picked = pickStage(stateRef.current, skill, drawnRef.current);
            write(picked.state);
            if (picked.send) sendPick(picked.send);
        },
        [write, sendPick],
    );

    //  Runs after each drawing of the stage: the presses are read against
    //  what it showed, and a lane opens once its outcome is on screen,
    //  never in the answer's callback.
    useEffect(() => {
        drawnRef.current = { side: mySide, roomSkill };
        write(drawStage(stateRef.current, drawnRef.current));
    }, [state, mySide, roomSkill, write]);

    const isAccepted = state.wait?.outcome === CommandStatus.Accepted;
    useEffect(() => {
        if (!isAccepted) return;
        const timer = setTimeout(
            () => write(releasePress(stateRef.current)),
            drawMs,
        );
        return () => clearTimeout(timer);
    }, [isAccepted, write]);
    //  ponytail: a refusal whose time ends while a later press waits past
    //  its quarter second gives the status line straight to the waiting
    //  line. Holding the waiting line a frame after the expiry would lift it.
    useEffect(() => {
        if (state.refusal === null) return;
        const timer = setTimeout(
            () => write(expireRefusal(stateRef.current)),
            refusalMs,
        );
        return () => clearTimeout(timer);
    }, [state.refusal, state.refusals, write]);

    //  The wait whose line may show, only while it is unanswered, so a
    //  refusal clears to nothing: each press or pick starts its own
    //  quarter second.
    const waiting = readWaiting(state);
    const waitToken: object | null =
        waiting === null
            ? null
            : waiting === StagePending.Skill
              ? state.picks
              : state.wait;
    const [shownToken, setShownToken] = useState<object | null>(null);
    useEffect(() => {
        if (waitToken === null) return;
        const timer = setTimeout(() => setShownToken(waitToken), waitLineMs);
        return () => clearTimeout(timer);
    }, [waitToken]);

    return {
        pending:
            waitToken !== null && shownToken === waitToken ? waiting : null,
        refusal: state.refusal,
        pickedSkill: readStartSkill(state.picks, roomSkill),
        isGateOpen: isGateOpen(state),
        chooseSide,
        chooseSkill,
        start,
        back,
    };
}
