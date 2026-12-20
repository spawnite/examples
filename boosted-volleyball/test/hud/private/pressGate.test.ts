import { CommandStatus } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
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
    type PressState,
    type StageCommand,
} from "../../../src/hud/private/pressGate";
import { readStartSkill } from "../../../src/hud/private/skillPicks";
import { StagePending } from "../../../src/hud/private/stagePending";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../../src/lobby/matchRoomRecord";
import { Side } from "../../../src/rules/sides";

const { Accepted, Refused, Unknown } = CommandStatus;
const { Side: SidePress, Start, Back, Skill } = StagePending;
const { Pro, Rookie, Standard } = PrivateBotSkill;

/** The stage as first drawn: this page on Orange, the room at Casual. */
const orange: DrawnStage = { side: Side.Orange, roomSkill: Standard };

/** The state with a switch to Blue sent. */
function switching(): PressState {
    return pressStage(idlePresses, SidePress, Side.Blue, orange).state;
}

/** The state with a pick of `skill` sent. */
function picking(skill: PrivateBotSkill = Pro): PressState {
    return pickStage(idlePresses, skill, orange).state;
}

describe("the stage's press gate", () => {
    it.each([
        [
            "a switch",
            SidePress,
            Side.Blue,
            { kind: SidePress, side: Side.Blue },
        ],
        ["Start", Start, null, { kind: Start, botSkill: Standard }],
        ["Back", Back, null, { kind: Back }],
    ] as const)(
        "sends %s when nothing waits",
        (_name, kind, side, command: StageCommand) => {
            const pressed = pressStage(idlePresses, kind, side, orange);
            expect(pressed.send).toEqual(command);
            expect(readWaiting(pressed.state)).toBe(kind);
        },
    );

    it("sends no switch to the side already drawn", () => {
        expect(
            pressStage(idlePresses, SidePress, Side.Orange, orange).send,
        ).toBeNull();
    });

    it.each([
        ["Side", SidePress, SidePress],
        ["Side", SidePress, Start],
        ["Side", SidePress, Back],
        ["Start", Start, SidePress],
        ["Start", Start, Start],
        ["Start", Start, Back],
        ["Back", Back, SidePress],
        ["Back", Back, Start],
        ["Back", Back, Back],
    ] as const)(
        "sends nothing while %s waits, and keeps nothing for later: %s then %s",
        (_name, first, second) => {
            const waiting = pressStage(
                idlePresses,
                first,
                Side.Blue,
                orange,
            ).state;
            const pressed = pressStage(waiting, second, Side.Blue, orange);
            expect(pressed.send).toBeNull();
            expect(pressed.state).toBe(waiting);
            expect(pickStage(waiting, Rookie, orange).send).toBeNull();
        },
    );

    it.each([
        ["a refusal", Refused, PrivateMatchRefusal.SideFull, orange],
        ["Unknown", Unknown, null, orange],
        [
            "an accepted switch",
            Accepted,
            null,
            { side: Side.Blue, roomSkill: Standard },
        ],
    ] as const)(
        "keeps the gate closed after %s until the stage draws it",
        (_name, status, refusal, drawn: DrawnStage) => {
            const answered = answerPress(switching(), status, refusal);
            expect(readWaiting(answered)).toBeNull();
            expect(isGateOpen(answered)).toBe(false);
            const shown = drawStage(answered, drawn);
            expect(isGateOpen(shown)).toBe(true);
        },
    );

    it("keeps an accepted switch closed while the stage still draws the old side", () => {
        const accepted = answerPress(switching(), Accepted, null);
        expect(drawStage(accepted, orange)).toBe(accepted);
    });

    it("keeps an accepted Start or Back closed until the stage leaves, or its time ends and the next drawing opens it", () => {
        for (const kind of [Start, Back] as const) {
            const accepted = answerPress(
                pressStage(idlePresses, kind, null, orange).state,
                Accepted,
                null,
            );
            expect(drawStage(accepted, orange)).toBe(accepted);
            const released = releasePress(accepted);
            expect(released.wait?.outcome).toBe(Unknown);
            expect(isGateOpen(drawStage(released, orange))).toBe(true);
        }
    });

    it("closes the gate while a pick is in flight, waiting or undrawn, and opens it once the answer is drawn", () => {
        const inFlight = picking(Pro);
        expect(isGateOpen(inFlight)).toBe(false);
        const waiting = pickStage(inFlight, Rookie, orange).state;
        expect(isGateOpen(waiting)).toBe(false);
        const followed = answerPick(waiting, Accepted, null, orange);
        expect(followed.send).toBe(Rookie);
        expect(isGateOpen(followed.state)).toBe(false);
        const settled = answerPick(followed.state, Accepted, null, orange);
        expect(settled.send).toBeNull();
        expect(isGateOpen(settled.state)).toBe(false);
        expect(isGateOpen(drawStage(settled.state, orange))).toBe(true);
    });

    it("lets picks follow picks, the latest sent when the one in flight answers", () => {
        const waiting = pickStage(
            pickStage(picking(Pro), Rookie, orange).state,
            Standard,
            orange,
        ).state;
        expect(answerPick(waiting, Refused, null, orange).send).toBeNull();
        const latest = pickStage(picking(Pro), Rookie, orange).state;
        expect(answerPick(latest, Unknown, null, orange).send).toBe(Rookie);
        expect(readWaiting(latest)).toBe(Skill);
    });

    it("clears a refusal only on the player's own accepted press, or when its time ends", () => {
        const refused = drawStage(
            answerPress(switching(), Refused, PrivateMatchRefusal.SideFull),
            orange,
        );
        const start = pressStage(refused, Start, null, orange).state;
        expect(answerPress(start, Unknown, null).refusal).toBe(
            PrivateMatchRefusal.SideFull,
        );
        expect(answerPress(start, Accepted, null).refusal).toBeNull();
        const picked = drawStage(
            answerPick(
                pickStage(refused, Pro, orange).state,
                Accepted,
                null,
                orange,
            ).state,
            orange,
        );
        expect(picked.refusal).toBe(PrivateMatchRefusal.SideFull);
        expect(expireRefusal(refused).refusal).toBeNull();
    });

    it("counts each refusal, so the same refusal twice restarts its time", () => {
        const once = drawStage(
            answerPress(switching(), Refused, PrivateMatchRefusal.SideFull),
            orange,
        );
        const twice = answerPress(
            pressStage(once, SidePress, Side.Blue, orange).state,
            Refused,
            PrivateMatchRefusal.SideFull,
        );
        expect(twice.refusals).toBe(once.refusals + 1);
    });

    it("leaves the state alone on an answer to nothing", () => {
        expect(answerPress(idlePresses, Accepted, null)).toBe(idlePresses);
        expect(answerPick(idlePresses, Accepted, null, orange).state).toBe(
            idlePresses,
        );
        expect(releasePress(idlePresses)).toBe(idlePresses);
        expect(drawStage(idlePresses, orange)).toBe(idlePresses);
    });
});

describe("presses that race the room's reply", () => {
    it("sends no Start while a pick waits, and Start with that pick once it is drawn", () => {
        const inFlight = picking(Pro);
        expect(pressStage(inFlight, Start, null, orange).send).toBeNull();
        const drawn = { side: Side.Orange, roomSkill: Pro };
        const shown = drawStage(
            answerPick(inFlight, Accepted, null, orange).state,
            drawn,
        );
        expect(pressStage(shown, Start, null, drawn).send).toEqual({
            kind: Start,
            botSkill: Pro,
        });
    });

    it("starts with Rookie after Pro, then Rookie, then Start under a slow reply", () => {
        const waiting = pickStage(picking(Pro), Rookie, orange).state;
        expect(readStartSkill(waiting.picks, Standard)).toBe(Rookie);
        expect(pressStage(waiting, Start, null, orange).send).toBeNull();
        const followed = answerPick(waiting, Accepted, null, orange);
        const settled = drawStage(
            answerPick(followed.state, Accepted, null, orange).state,
            { side: Side.Orange, roomSkill: Rookie },
        );
        expect(
            pressStage(settled, Start, null, {
                side: Side.Orange,
                roomSkill: Rookie,
            }).send,
        ).toEqual({ kind: Start, botSkill: Rookie });
    });

    it("sends no Start pressed during a switch the room then refuses, and a fresh Start once the refusal is drawn", () => {
        const pressedStart = pressStage(switching(), Start, null, orange);
        expect(pressedStart.send).toBeNull();
        const refused = answerPress(
            pressedStart.state,
            Refused,
            PrivateMatchRefusal.SideFull,
        );
        expect(refused.refusal).toBe(PrivateMatchRefusal.SideFull);
        expect(pressStage(refused, Start, null, orange).send).toBeNull();
        expect(
            pressStage(drawStage(refused, orange), Start, null, orange).send,
        ).toEqual({ kind: Start, botSkill: Standard });
    });

    it("keeps a refusal that lands while the gate is closed", () => {
        const refused = answerPick(
            picking(Pro),
            Refused,
            PrivateMatchRefusal.NotSetup,
            orange,
        ).state;
        expect(refused.refusal).toBe(PrivateMatchRefusal.NotSetup);
        expect(isGateOpen(refused)).toBe(false);
        expect(pressStage(refused, Back, null, orange).state.refusal).toBe(
            PrivateMatchRefusal.NotSetup,
        );
    });

    it("sends no pick after Start or Back, in either reply order", () => {
        const waiting = pickStage(picking(Pro), Rookie, orange).state;
        for (const kind of [Start, Back] as const)
            expect(pressStage(waiting, kind, null, orange).send).toBeNull();
    });

    it("returns to Casual after Pro is accepted and before the room shows it", () => {
        const accepted = answerPick(picking(Pro), Accepted, null, orange).state;
        const back = pickStage(accepted, Standard, orange);
        expect(back.send).toBe(Standard);
    });
});
//  ponytail: each drawing copies the room at once, and an accepted Start or
//  Back ends the model, so no sequence draws an old copy after an answer,
//  and a pick's follow-up is not checked against the press that made it.
//  Modelling the answer, the copy and the drawing apart would lift it.
//  Every sequence of up to four presses from pick A, pick B, Side, Start
//  and Back, with each command the page sends answered accepted, refused
//  or Unknown, in every order, and the stage drawn or not between any two
//  steps. A tiny room applies what it accepts. The search walks each
//  reachable state once and counts the sequences through it, checking
//  the rule's three invariants on every step.

/** An answer the room gives, with whether an Unknown one ran. */
enum RoomAnswer {
    Accepted = "accepted",
    Refused = "refused",
    UnknownRan = "unknown-ran",
    UnknownLost = "unknown-lost",
}

/** A skill pick the page sent. */
interface PickCommand {
    kind: StagePending.Skill;
    botSkill: PrivateBotSkill;
}

/** A command the page sent and the room has not answered. */
interface Sent {
    command: StageCommand | PickCommand;
    /** The refusal count the stage showed when its press was made, null
     *  for a pick's follow-up or with no refusal drawn. */
    seenRefusals: number | null;
}

/** The page, the room and what the stage last drew. */
interface World {
    state: PressState;
    roomSide: Side;
    roomSkill: PrivateBotSkill;
    isLeft: boolean;
    drawn: DrawnStage;
    /** The skill the leader's row marked at the last drawing. */
    shownSkill: PrivateBotSkill;
    /** The refusal count shown at the last drawing, null with no line. */
    shownRefusals: number | null;
    sent: Sent[];
    isDirty: boolean;
    pressesLeft: number;
}

function otherSideOf(side: Side | null): Side {
    return side === Side.Blue ? Side.Orange : Side.Blue;
}

function draw(world: World): World {
    const drawn = { side: world.roomSide, roomSkill: world.roomSkill };
    return {
        ...world,
        drawn,
        shownSkill: readStartSkill(world.state.picks, world.roomSkill),
        shownRefusals:
            world.state.refusal === null ? null : world.state.refusals,
        state: drawStage(world.state, drawn),
        isDirty: false,
    };
}

/** Each next step from `world`, with a check of the invariants. */
function readSteps(world: World): World[] {
    const steps: World[] = [];
    if (world.isDirty) steps.push(draw(world));
    if (world.isLeft) return steps;
    const stageBusy = world.sent.some(
        (each) => each.command.kind !== StagePending.Skill,
    );
    const pickBusy = world.sent.some(
        (each) => each.command.kind === StagePending.Skill,
    );
    if (world.pressesLeft > 0) {
        const left = world.pressesLeft - 1;
        for (const skill of [Pro, Rookie]) {
            const picked = pickStage(world.state, skill, world.drawn);
            const sent = [...world.sent];
            if (picked.send !== null) {
                //  (i) A pick goes only with no stage press waiting.
                expect(stageBusy).toBe(false);
                expect(pickBusy).toBe(false);
                sent.push({
                    command: {
                        kind: StagePending.Skill,
                        botSkill: picked.send,
                    },
                    seenRefusals: null,
                });
            }
            steps.push({
                ...world,
                state: picked.state,
                sent,
                isDirty: true,
                pressesLeft: left,
            });
        }
        for (const kind of [
            StagePending.Side,
            StagePending.Start,
            StagePending.Back,
        ] as const) {
            const pressed = pressStage(
                world.state,
                kind,
                kind === StagePending.Side
                    ? otherSideOf(world.drawn.side)
                    : null,
                world.drawn,
            );
            const sent = [...world.sent];
            if (pressed.send !== null) {
                //  (i) A stage press goes alone, in its own press.
                expect(pressed.send.kind).toBe(kind);
                expect(world.sent).toEqual([]);
                //  (ii) Start carries the skill and the side on screen.
                if (pressed.send.kind === StagePending.Start) {
                    expect(pressed.send.botSkill).toBe(world.shownSkill);
                    expect(world.roomSide).toBe(world.drawn.side);
                    expect(world.roomSkill).toBe(world.drawn.roomSkill);
                }
                sent.push({
                    command: pressed.send,
                    seenRefusals: world.shownRefusals,
                });
            }
            steps.push({
                ...world,
                state: pressed.state,
                sent,
                isDirty: true,
                pressesLeft: left,
            });
        }
    }
    world.sent.forEach((each, index) => {
        const rest = world.sent.filter((_, other) => other !== index);
        for (const answer of Object.values(RoomAnswer)) {
            const ran =
                answer === RoomAnswer.Accepted ||
                answer === RoomAnswer.UnknownRan;
            const status =
                answer === RoomAnswer.Accepted
                    ? CommandStatus.Accepted
                    : answer === RoomAnswer.Refused
                      ? CommandStatus.Refused
                      : CommandStatus.Unknown;
            let { roomSide, roomSkill, isLeft } = world;
            const { command } = each;
            if (ran) {
                if (command.kind === StagePending.Side) roomSide = command.side;
                else if (command.kind === StagePending.Skill)
                    roomSkill = command.botSkill;
                else isLeft = true;
            }
            const before = world.state;
            let state: PressState;
            const sent = [...rest];
            if (command.kind === StagePending.Skill) {
                const answered = answerPick(
                    before,
                    status,
                    PrivateMatchRefusal.NotSetup,
                    world.drawn,
                );
                state = answered.state;
                //  (iii) A pick's answer never clears a refusal.
                if (before.refusal !== null)
                    expect(state.refusal).not.toBeNull();
                if (answered.send !== null)
                    sent.push({
                        command: {
                            kind: StagePending.Skill,
                            botSkill: answered.send,
                        },
                        seenRefusals: null,
                    });
            } else {
                state = answerPress(before, status, PrivateMatchRefusal.Busy);
                //  (iii) Only an accepted press made after the line was
                //  drawn clears it.
                if (before.refusal !== null && state.refusal === null) {
                    expect(status).toBe(CommandStatus.Accepted);
                    expect(each.seenRefusals).toBe(before.refusals);
                }
            }
            steps.push({
                ...world,
                state,
                roomSide,
                roomSkill,
                isLeft,
                sent,
                isDirty: true,
            });
        }
    });
    return steps;
}

/** The sequences from `world` to a settled end, counted once per state. */
function countSequences(world: World, counted: Map<string, number>): number {
    const key = JSON.stringify(world);
    const known = counted.get(key);
    if (known !== undefined) return known;
    const isSettled = !world.isDirty && world.sent.length === 0;
    let count = isSettled ? 1 : 0;
    for (const step of readSteps(world)) count += countSequences(step, counted);
    counted.set(key, count);
    return count;
}

describe("every sequence of up to four presses", () => {
    it("keeps the rule's three invariants", () => {
        const start: World = {
            state: idlePresses,
            roomSide: Side.Orange,
            roomSkill: Standard,
            isLeft: false,
            drawn: { side: Side.Orange, roomSkill: Standard },
            shownSkill: Standard,
            shownRefusals: null,
            sent: [],
            isDirty: false,
            pressesLeft: 4,
        };
        const counted = new Map<string, number>();
        const sequences = countSequences(start, counted);
        //  The counts say the search ran whole: a change to the rule or
        //  the room model moves them, and the new counts go in the body.
        expect({ sequences, states: counted.size }).toEqual({
            sequences: 7_192_505,
            states: 3_822,
        });
    });
});
