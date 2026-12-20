import { CommandStatus } from "@spawnite/engine/core";
import type {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../lobby/matchRoomRecord";
import type { Side } from "../../rules/sides";
import {
    answerSkill,
    noPicks,
    pickSkill,
    readStartSkill,
    seeRoomSkill,
    type SkillPicks,
} from "./skillPicks";
import { StagePending } from "./stagePending";

//  The private setup's presses as one rule, with two lanes that never
//  overlap. The stage's presses, Side, Start and Back, go one at a time,
//  and only while the leader's skill picks are settled. The picks follow
//  each other, the latest sent when the one in flight is answered, and
//  only while no stage press waits. A lane is settled once the stage has
//  drawn its last answer, so every press is made against the screen the
//  player sees, and nothing waits behind a press to be sent later.

/** A press that waits for the room, one at a time. */
export type GatedPress =
    StagePending.Side | StagePending.Start | StagePending.Back;

/** The stage press the page waits on. */
export interface PressWait {
    kind: GatedPress;
    /** The side a switch asked for, null for Start and Back. */
    side: Side | null;
    /** The room's answer, null until it arrives. */
    outcome: CommandStatus | null;
}

/** Both lanes and the room's last refusal. */
export interface PressState {
    wait: PressWait | null;
    picks: SkillPicks;
    /** Whether a pick was answered since the stage last drew. */
    isPickUndrawn: boolean;
    /** The room's last refusal, which stays until one of the player's own
     *  stage presses is accepted or its time ends, null for none. */
    refusal: PrivateMatchRefusal | null;
    /** Counts refusals, so the same refusal twice restarts its time. */
    refusals: number;
}

export const idlePresses: PressState = {
    wait: null,
    picks: noPicks,
    isPickUndrawn: false,
    refusal: null,
    refusals: 0,
};

/** What the stage's last drawing showed this page. */
export interface DrawnStage {
    side: Side | null;
    /** The room's bot skill as drawn. */
    roomSkill: PrivateBotSkill;
}

/** A switch to send. */
export interface SideCommand {
    kind: StagePending.Side;
    side: Side;
}

/** A Start to send, with the skill the stage shows. */
export interface StartCommand {
    kind: StagePending.Start;
    botSkill: PrivateBotSkill;
}

/** A Back to send. */
export interface BackCommand {
    kind: StagePending.Back;
}

export type StageCommand = SideCommand | StartCommand | BackCommand;

/** The state after a stage press, and the command it sends, if any. */
export interface PressStep {
    state: PressState;
    send: StageCommand | null;
}

/** The state after a pick or its answer, and the pick it sends, if any. */
export interface PickStep {
    state: PressState;
    send: PrivateBotSkill | null;
}

/** Whether the pick lane is settled: nothing in flight, nothing waiting,
 *  and its last answer drawn. */
function isPickSettled(state: PressState): boolean {
    return (
        state.picks.inFlight === null &&
        state.picks.wanted === null &&
        !state.isPickUndrawn
    );
}

/** Whether a stage press may go to the room now. */
export function isGateOpen(state: PressState): boolean {
    return state.wait === null && isPickSettled(state);
}

/** Whether a skill pick may go to the room now: while no stage press
 *  waits. */
export function canPick(state: PressState): boolean {
    return state.wait === null;
}

/** A stage press of `kind`, with the side a switch asks for: sent when
 *  the gate is open, and dropped otherwise, never kept for later. Start
 *  carries the skill the stage shows, which the settled lane makes the
 *  room's or the leader's accepted pick. */
export function pressStage(
    state: PressState,
    kind: GatedPress,
    side: Side | null,
    drawn: DrawnStage,
): PressStep {
    if (!isGateOpen(state)) return { state, send: null };
    let send: StageCommand;
    if (kind === StagePending.Side) {
        if (side === null || side === drawn.side) return { state, send: null };
        send = { kind, side };
    } else if (kind === StagePending.Start)
        send = {
            kind,
            botSkill: readStartSkill(state.picks, drawn.roomSkill),
        };
    else send = { kind };
    return {
        state: {
            ...state,
            wait: {
                kind,
                side: send.kind === StagePending.Side ? side : null,
                outcome: null,
            },
        },
        send,
    };
}

/** The leader picks `skill`: sent at once with the lane idle, kept as
 *  the latest while one is in flight, and dropped while a stage press
 *  waits. */
export function pickStage(
    state: PressState,
    skill: PrivateBotSkill,
    drawn: DrawnStage,
): PickStep {
    if (!canPick(state)) return { state, send: null };
    const picked = pickSkill(state.picks, skill, drawn.roomSkill);
    if (picked.picks === state.picks) return { state, send: picked.send };
    return { state: { ...state, picks: picked.picks }, send: picked.send };
}

/** The room answers the stage press that waits. The gate stays closed
 *  until the stage draws the outcome, `drawStage`. An accepted press
 *  clears the refusal, since the player pressed it after the refusal was
 *  drawn. */
export function answerPress(
    state: PressState,
    status: CommandStatus,
    refusal: PrivateMatchRefusal | null,
): PressState {
    if (!state.wait || state.wait.outcome !== null) return state;
    const wait = { ...state.wait, outcome: status };
    if (status === CommandStatus.Accepted)
        return { ...state, wait, refusal: null };
    if (status === CommandStatus.Refused)
        return { ...state, wait, refusal, refusals: state.refusals + 1 };
    return { ...state, wait };
}

/** The room answers the pick in flight, and the latest pick goes next.
 *  A refused pick shows its line. An accepted one leaves the line alone,
 *  since the page sends a follow-up by itself. */
export function answerPick(
    state: PressState,
    status: CommandStatus,
    refusal: PrivateMatchRefusal | null,
    drawn: DrawnStage,
): PickStep {
    if (state.picks.inFlight === null) return { state, send: null };
    //  ponytail: an Unknown answer compares the latest pick with the room's
    //  skill as drawn, so a pick back to that skill is dropped when the
    //  lost pick did run, and the row then marks the lost pick until the
    //  leader picks again. Comparing with the room's fresh skill once drawn
    //  would lift it.
    const answered = answerSkill(
        state.picks,
        status === CommandStatus.Accepted,
        drawn.roomSkill,
    );
    const isRefused = status === CommandStatus.Refused;
    return {
        state: {
            ...state,
            picks: answered.picks,
            isPickUndrawn: true,
            refusal: isRefused ? refusal : state.refusal,
            refusals: isRefused ? state.refusals + 1 : state.refusals,
        },
        send: answered.send,
    };
}

/** The stage has drawn `drawn` after the state's last change. A pick's
 *  answer is then on screen. A stage press's outcome is on screen once
 *  drawn: a refusal and Unknown at once, as the refusal's line and the
 *  room's fresh state, an accepted switch once the side shows, and an
 *  accepted Start or Back by the stage leaving, which ends this state. */
export function drawStage(state: PressState, drawn: DrawnStage): PressState {
    let next = state;
    const picks = seeRoomSkill(state.picks, drawn.roomSkill);
    if (picks !== state.picks || state.isPickUndrawn)
        next = { ...next, picks, isPickUndrawn: false };
    const { wait } = next;
    if (wait && wait.outcome !== null) {
        const isShown =
            wait.outcome !== CommandStatus.Accepted ||
            (wait.kind === StagePending.Side && wait.side === drawn.side);
        if (isShown) next = { ...next, wait: null };
    }
    return next;
}

/** An accepted press the stage has not drawn in its time is read as
 *  Unknown, so the next drawing opens the gate on the room's state as
 *  drawn and a lost update never leaves the stage closed. */
export function releasePress(state: PressState): PressState {
    const { wait } = state;
    if (wait?.outcome !== CommandStatus.Accepted) return state;
    //  ponytail: an accepted switch the stage has not drawn after the
    //  fallback reopens Start on the side as drawn, and the room starts
    //  the side it accepted, which the leader asked for. It needs
    //  replication more than the fallback's time late. Holding Start alone
    //  closed until the side draws would lift it.
    return { ...state, wait: { ...wait, outcome: CommandStatus.Unknown } };
}

/** The refusal's time ended. */
export function expireRefusal(state: PressState): PressState {
    return state.refusal === null ? state : { ...state, refusal: null };
}

/** The press whose line may show: a stage press until its answer, or a
 *  pick in flight. */
export function readWaiting(state: PressState): StagePending | null {
    if (state.wait && state.wait.outcome === null) return state.wait.kind;
    return state.picks.inFlight !== null ? StagePending.Skill : null;
}
