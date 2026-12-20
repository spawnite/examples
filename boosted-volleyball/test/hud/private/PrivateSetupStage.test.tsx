// @vitest-environment jsdom
import { GamepadButton, useMenu } from "@spawnite/engine";
import { CommandStatus } from "@spawnite/engine/core";
import { act, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
    StageScreen,
    type StageScreenProps,
} from "../../../src/hud/private/PrivateSetupStage";
import {
    readStage,
    StagePending,
    type StageFacts,
    type StageMember,
} from "../../../src/hud/private/stageModel";
import { PartyAskKind, usePartyAsk } from "../../../src/hud/party/partyAsk";
import { PartyRole } from "../../../src/lobby/partyRole";
import { stageWords } from "../../../src/hud/private/stageWords";
import type { PrivateStage } from "../../../src/hud/private/usePrivateStage";
import {
    useStagePresses,
    type PressResult,
    type StagePressSenders,
} from "../../../src/hud/private/useStagePresses";
import {
    hintWords,
    privateWords,
    stripWords,
} from "../../../src/lobby/homeContent";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../../src/lobby/matchRoomRecord";
import { RankTier } from "../../../src/lobby/rankDisplay";
import type { StripView } from "../../../src/lobby/searchStrip";
import { Side } from "../../../src/rules/sides";

//  The setup's screen drawn over each state of its model: the leader's
//  and a member's controls, each held in place with its reason, the
//  focus on the one action that works, the keys and the pad's buttons,
//  and the slots that keep their place. The rules behind each state are
//  `stageModel`'s own test.

const held = vi.hoisted(() => ({
    onKey: null as ((event: KeyboardEvent) => boolean | void) | null,
    onGamepad: null as ((button: string) => boolean | void) | null,
    cancel: [] as (() => void)[],
    leaveToHome: vi.fn(),
    /** What the app answers a leave for home. */
    home: "leaving",
    /** Whether the page's link to the room is joined. */
    isLinked: true,
    isPad: false,
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        takeInput: (options?: {
            onKey?: typeof held.onKey;
            onGamepad?: typeof held.onGamepad;
        }) => {
            if (!options) return () => undefined;
            const previousKey = held.onKey;
            const previousPad = held.onGamepad;
            held.onKey = options.onKey ?? null;
            held.onGamepad = options.onGamepad ?? null;
            return () => {
                held.onKey = previousKey;
                held.onGamepad = previousPad;
            };
        },
        takeCancel: (close: () => void) => {
            held.cancel.push(close);
            return () => {
                held.cancel.splice(held.cancel.indexOf(close), 1);
            };
        },
        leaveToHome: () => {
            held.leaveToHome();
            return Promise.resolve(held.home);
        },
        useFreeCursor: () => undefined,
        usePreferredInput: () =>
            held.isPad
                ? engine.InputType.Gamepad
                : engine.InputType.KeyboardAndMouse,
        useRoom: (select: (state: { status: string }) => unknown) =>
            select({
                status: held.isLinked
                    ? engine.RoomStatus.Joined
                    : engine.RoomStatus.Closed,
            }),
        //  A dialog the test reads in place, as the home's test does.
        Modal: ({
            open,
            title,
            children,
        }: {
            open: boolean;
            title: string;
            children: ReactNode;
        }) =>
            open ? (
                <dialog open aria-label={title}>
                    {children}
                </dialog>
            ) : null,
    };
});

afterEach(() => {
    usePartyAsk.setState({ open: null, lock: null, context: null });
    document.body.replaceChildren();
    held.cancel.length = 0;
    held.leaveToHome.mockReset();
    held.home = "leaving";
    held.isLinked = true;
    held.isPad = false;
    useMenu.getState().closeMenu();
});

function member(
    id: string,
    side: Side,
    more: Partial<StageMember> = {},
): StageMember {
    return {
        id,
        name: id,
        side,
        isYou: false,
        isLeader: false,
        badge: { tier: RankTier.Silver, division: 1 },
        isAway: false,
        isArriving: false,
        ...more,
    };
}

/** Jamie leads on Orange, Alex on Blue; `asMember` draws Alex's page. */
function facts(more: Partial<StageFacts> = {}, asMember = false): StageFacts {
    return {
        members: [
            member("Jamie", Side.Orange, { isLeader: true, isYou: !asMember }),
            member("Alex", Side.Blue, { isYou: asMember }),
        ],
        standing: new Map(),
        isLeader: !asMember,
        leaderName: "Jamie",
        botSkill: PrivateBotSkill.Standard,
        pending: null,
        refusal: null,
        isSearching: false,
        ...more,
    };
}

/** The hint row's verbs, as the screen draws them. */
function hintRow() {
    return Array.from(
        document.querySelectorAll(".ss-stage-hints .ss-k-hint"),
        (hint) => hint.lastChild?.textContent,
    );
}

function model(shown: StageFacts): PrivateStage {
    return {
        stage: readStage(shown),
        cars: new Map(),
        arrivals: [],
        isPressOpen: true,
        switchSide: vi.fn(),
        chooseSkill: vi.fn(),
        start: vi.fn(),
        back: vi.fn(),
    };
}

function draw(
    shown: PrivateStage,
    strip: StripView | null = null,
    onCancelSearch = vi.fn(),
    onSettings = vi.fn(),
    { invite = null, onInvite = vi.fn() }: Partial<StageScreenProps> = {},
) {
    return render(
        <StageScreen
            model={shown}
            strip={strip}
            invite={invite}
            notice={null}
            onCancelSearch={onCancelSearch}
            onInvite={onInvite}
            onSettings={onSettings}
        />,
    );
}

/** A text field outside the stage, as the court's chat is. */
function addChatField() {
    const field = document.createElement("input");
    document.body.append(field);
    return field;
}

function button(name: string) {
    return screen.getByRole("button", { name });
}

/** A side's heading over its half. */
function heading(side: Side) {
    const found = document.querySelector<HTMLElement>(
        `.ss-stage-head.is-${side}`,
    );
    if (!found) throw new Error(`no ${side} heading`);
    return found;
}

/** One choice of the setup's steppers, a radio by its label. */
function choice(name: string) {
    return screen.getByRole("radio", { name });
}

/** An open seat's Invite plate over the court, as the scene's anchored
 *  panel draws it outside the screen's root. */
function addStagePlate() {
    const pane = document.createElement("div");
    pane.className = "ss-plate-pane is-stage";
    const invite = document.createElement("button");
    invite.textContent = "Invite a friend";
    pane.append(invite);
    document.body.append(pane);
    return invite;
}

/** Where the 1056 by 660 page draws each control, read from the live
 *  setup with `spawnite play ui`, so an arrow walks the real places. */
const placedControls: readonly (readonly [string, readonly number[]])[] = [
    [".ss-stage-start button", [695, 524, 335, 48]],
    [".ss-stage-leave button", [519, 526, 169, 44]],
    [".ss-stage-skill [role=radio]", [140, 535, 78, 28]],
    [".ss-stage-skill .ss-k-arrow", [107, 535, 28, 28]],
    [".ss-stage-join button", [703, 211, 46, 28]],
    [".ss-stage-settings-button button", [920, 56, 109, 32]],
    [".ss-stage-hints button", [925, 576, 105, 29]],
];

/** Lays the setup's controls out as the page does, and `plate` over the
 *  far seat on Blue. */
function placeControls(plate: HTMLElement) {
    const spy = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: HTMLElement) {
            const found =
                this === plate
                    ? [794, 281, 101, 53]
                    : placedControls.find(([selector]) =>
                          this.matches(selector),
                      )?.[1];
            const [left = 0, top = 0, width = 0, height = 0] = found ?? [];
            return DOMRect.fromRect({ x: left, y: top, width, height });
        });
    onTestFinished(() => spy.mockRestore());
}

/** Sends an arrow key to the stage's input, as the page's keydown does:
 *  whether the stage used it. */
function pressArrow(key: string, repeat = false) {
    let used: boolean | void = undefined;
    act(() => {
        used = held.onKey?.(
            new KeyboardEvent("keydown", { key, code: key, repeat }),
        );
    });
    return used;
}

/** A pointer coming over an element, from a mouse or a finger. */
function pointerOver(pointerType: string) {
    const event = new MouseEvent("pointerover", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    return event;
}

describe("StageScreen", () => {
    it("gives the leader Leave custom match, the bots' skill, Start focused, and Join on the other side's heading (V-28)", () => {
        const leader = model(facts());
        draw(leader);
        expect(button(privateWords.start)).toHaveFocus();
        expect(screen.getByText(privateWords.line).textContent).toBe(
            "2v2 · First to 7",
        );
        expect(choice("Casual")).toHaveAttribute("aria-checked", "true");
        button("Bot skill: next").click();
        expect(leader.chooseSkill).toHaveBeenCalledWith(PrivateBotSkill.Pro);
        button(privateWords.start).click();
        expect(leader.start).toHaveBeenCalled();
        //  Join on the other side's heading moves the leader across, and
        //  no selector of a side stands in the bar.
        expect(within(heading(Side.Orange)).queryByRole("button")).toBeNull();
        //  Its spoken name says the side it joins.
        within(heading(Side.Blue))
            .getByRole("button", { name: "Join Blue" })
            .click();
        expect(leader.switchSide).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("radio", { name: "Blue" })).toBeNull();
        expect(
            screen.queryByRole("button", { name: privateWords.switchSide }),
        ).toBeNull();
    });

    it("asks the leader once before Leave ends the match for a friend too, Stay focused", () => {
        const leader = model(facts());
        draw(leader);
        act(() => button(privateWords.leave).click());
        const ask = screen.getByRole("dialog", { name: privateWords.leaveAsk });
        //  Under the question: where the press takes everyone.
        expect(within(ask).getByText(privateWords.leaveDetail)).toBeTruthy();
        expect(button(privateWords.leaveNo)).toHaveFocus();
        //  The real dialog's showModal() focuses its autofocus control, so
        //  Enter or the pad's A on the opened ask stays.
        expect(button(privateWords.leaveNo)).toHaveAttribute("autofocus");
        expect(leader.back).not.toHaveBeenCalled();
        expect(held.cancel).toHaveLength(2);
        act(() => held.cancel.at(-1)?.());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(leader.back).not.toHaveBeenCalled();
        act(() => {
            held.cancel.at(-1)?.();
        });
        act(() => button(privateWords.endMatch).click());
        expect(leader.back).toHaveBeenCalledTimes(1);
    });

    it("shows Backspace on Stay once and stays on the engine's cancel", () => {
        const leader = model(facts());
        draw(leader);
        act(() => button(privateWords.leave).click());
        const ask = within(screen.getByRole("dialog"));
        const stay = ask.getByRole("button", { name: privateWords.leaveNo });
        expect(within(stay).getByLabelText("Backspace")).toBeTruthy();
        expect(ask.getAllByText(privateWords.leaveNo)).toHaveLength(1);
        //  The ask holds cancel over the page under it.
        act(() => held.cancel.at(-1)?.());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(leader.back).not.toHaveBeenCalled();
    });

    it("asks the leader once on a click of Back too, as Leave does, and Stay keeps the match", () => {
        const leader = model(facts());
        draw(leader);
        act(() => button(stageWords.back).click());
        expect(
            screen.getByRole("dialog", { name: privateWords.leaveAsk }),
        ).toBeTruthy();
        expect(button(privateWords.leaveNo)).toHaveFocus();
        expect(leader.back).not.toHaveBeenCalled();
        act(() => button(privateWords.leaveNo).click());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(leader.back).not.toHaveBeenCalled();
        act(() => button(stageWords.back).click());
        act(() => button(privateWords.endMatch).click());
        expect(leader.back).toHaveBeenCalledTimes(1);
    });

    it.each([privateWords.leave, stageWords.back])(
        "lets the leader alone leave at once on %s",
        (name) => {
            const leader = model(
                facts({
                    members: [
                        member("Jamie", Side.Orange, {
                            isLeader: true,
                            isYou: true,
                        }),
                    ],
                }),
            );
            draw(leader);
            act(() => button(name).click());
            expect(leader.back).toHaveBeenCalledTimes(1);
            expect(screen.queryByRole("dialog")).toBeNull();
        },
    );

    it("leaves on the engine's cancel where the leader is alone", () => {
        const leader = model(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                ],
            }),
        );
        draw(leader);
        act(() => held.cancel.at(-1)?.());
        expect(leader.back).toHaveBeenCalledTimes(1);
    });

    it("gives a member Join on the other side's heading, focused, the wait in Start's place, the room's skill, closed, and Leave party (V-29)", () => {
        const alex = model(facts({}, true));
        draw(alex);
        expect(within(heading(Side.Blue)).queryByRole("button")).toBeNull();
        expect(
            within(heading(Side.Orange)).getByRole("button", {
                name: "Join Orange",
            }),
        ).toHaveFocus();
        expect(
            screen.queryByRole("button", { name: privateWords.leave }),
        ).toBeNull();
        expect(button(privateWords.leaveParty)).toBeTruthy();
        expect(document.querySelector(".ss-stage-wait")?.textContent).toBe(
            privateWords.waiting("Jamie"),
        );
        expect(screen.getByText(stageWords.picks("Jamie"))).toBeTruthy();
        expect(
            screen.queryByRole("button", { name: privateWords.start }),
        ).toBeNull();
        for (const skill of ["Rookie", "Casual", "Pro"]) {
            expect(choice(skill)).toBeDisabled();
            expect(choice(skill)).toHaveAttribute(
                "aria-checked",
                String(skill === "Casual"),
            );
        }
    });

    it("opens the invite on I and the pad's Y while a seat is open, its key on the open seat alone", () => {
        const onInvite = vi.fn();
        draw(model(facts()), null, vi.fn(), vi.fn(), {
            invite: { isEnabled: true },
            onInvite,
        });
        act(() => {
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyI" }));
        });
        expect(held.onGamepad?.(GamepadButton.North)).toBe(true);
        expect(onInvite).toHaveBeenCalledTimes(2);
        //  The open seat's Invite carries its key, so the bar does not.
        expect(screen.queryByText(hintWords.invite)).toBeNull();
    });

    it("leaves I and the pad's Y alone with the lobby full or offline", () => {
        const onInvite = vi.fn();
        draw(model(facts()), null, vi.fn(), vi.fn(), {
            invite: { isEnabled: false },
            onInvite,
        });
        act(() => {
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyI" }));
        });
        expect(held.onGamepad?.(GamepadButton.North)).toBe(false);
        expect(onInvite).not.toHaveBeenCalled();
        expect(screen.queryByText(hintWords.invite)).toBeNull();
    });

    it("opens the page's one Leave party ask for a member, on the button, Back and B", () => {
        const alex = model(facts({}, true));
        const settings = vi.fn();
        draw(alex, null, vi.fn(), settings);
        //  The lobby's menu hosts the page's one party ask.
        usePartyAsk.getState().publish({
            screen: "setup",
            role: PartyRole.Member,
            playerId: "alex",
            memberIds: ["alex", "sam"],
        });
        act(() => button(privateWords.leaveParty).click());
        //  The host draws the ask, so the stage draws none.
        expect(usePartyAsk.getState().open?.kind).toBe(PartyAskKind.LeaveParty);
        expect(screen.queryByRole("dialog")).toBeNull();
        act(() =>
            usePartyAsk
                .getState()
                .stay(usePartyAsk.getState().open?.opening ?? 0),
        );
        act(() => button(stageWords.back).click());
        expect(usePartyAsk.getState().open?.kind).toBe(PartyAskKind.LeaveParty);
        expect(screen.queryByRole("dialog")).toBeNull();
        act(() =>
            usePartyAsk
                .getState()
                .stay(usePartyAsk.getState().open?.opening ?? 0),
        );
        act(() => {
            held.cancel.at(-1)?.();
        });
        expect(usePartyAsk.getState().open?.kind).toBe(PartyAskKind.LeaveParty);
        expect(held.leaveToHome).not.toHaveBeenCalled();
        expect(alex.back).not.toHaveBeenCalled();
        expect(settings).not.toHaveBeenCalled();
    });

    it("hides a member's Leave party and its Back while the page's link is lost, and brings them back with it", () => {
        const alex = model(facts({}, true));
        const stage = () => (
            <StageScreen
                model={alex}
                strip={null}
                invite={null}
                notice={null}
                onCancelSearch={vi.fn()}
                onInvite={vi.fn()}
                onSettings={vi.fn()}
            />
        );
        const { rerender } = render(stage());
        expect(button(stageWords.back)).toBeEnabled();
        held.isLinked = false;
        rerender(stage());
        expect(
            screen.queryByRole("button", { name: privateWords.leaveParty }),
        ).toBeNull();
        expect(
            screen.queryByRole("button", { name: stageWords.back }),
        ).toBeNull();
        expect(document.querySelector(".ss-stage-hints")).not.toHaveTextContent(
            stageWords.back,
        );
        expect(
            held.onKey?.(new KeyboardEvent("keydown", { code: "Backspace" })),
        ).toBe(false);
        expect(held.onGamepad?.(GamepadButton.East)).toBe(false);
        expect(held.cancel).toHaveLength(0);
        held.isLinked = true;
        rerender(stage());
        expect(button(privateWords.leaveParty)).toBeTruthy();
        expect(button(stageWords.back)).toBeTruthy();
        expect(usePartyAsk.getState().open).toBeNull();
        usePartyAsk.getState().publish({
            screen: "setup",
            role: PartyRole.Member,
            playerId: "alex",
            memberIds: ["alex", "sam"],
        });
        act(() => held.cancel.at(-1)?.());
        expect(usePartyAsk.getState().open?.kind).toBe(PartyAskKind.LeaveParty);
    });

    it("swallows Enter and Space repeats on the focused control, so a key held through the board's Back to lobby never starts the match", () => {
        draw(model(facts()));
        const start = button(privateWords.start);
        expect(start).toHaveFocus();
        for (const code of ["Enter", "NumpadEnter", "Space"]) {
            //  The engine keeps Enter as a page key, so the browser's own
            //  press of the focused button is what a repeat must not reach.
            const repeat = new KeyboardEvent("keydown", {
                code,
                repeat: true,
                bubbles: true,
                cancelable: true,
            });
            start.dispatchEvent(repeat);
            expect(repeat.defaultPrevented).toBe(true);
            const fresh = new KeyboardEvent("keydown", {
                code,
                bubbles: true,
                cancelable: true,
            });
            start.dispatchEvent(fresh);
            expect(fresh.defaultPrevented).toBe(false);
        }
    });

    it("keeps a member's wait whole with a long leader's name, the name alone cut", () => {
        const name = "WWWWWWWWWWWWWWWWWWWW";
        draw(model(facts({ leaderName: name }, true)));
        const wait = document.querySelector(".ss-stage-wait");
        expect(wait?.textContent).toBe(privateWords.waiting(name));
        expect(wait?.querySelector(".ss-stage-wait-name")?.textContent).toBe(
            name,
        );
    });

    it("switches side on S and the pad's X", () => {
        const leader = model(facts());
        draw(leader);
        act(() => {
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyS" }));
        });
        act(() => {
            held.onGamepad?.(GamepadButton.West);
        });
        expect(leader.switchSide).toHaveBeenCalledTimes(2);
    });

    it("leaves S to a party ask in front, wherever the focus went, and switches again once it closes", () => {
        const leader = model(facts());
        draw(leader);
        act(() => {
            const ask = usePartyAsk.getState();
            ask.publish({
                screen: "setup",
                role: PartyRole.Leader,
                playerId: "me",
                memberIds: ["me", "sam"],
            });
            ask.openAsk({
                kind: PartyAskKind.Remove,
                targetId: "sam",
                targetName: "Sam",
            });
        });
        //  The focus on the page's body, as the ask's pressed button turns
        //  disabled.
        (document.activeElement as HTMLElement | null)?.blur();
        const pressS = () =>
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyS" }));
        expect(pressS()).toBe(false);
        expect(leader.switchSide).not.toHaveBeenCalled();
        act(() => usePartyAsk.getState().publish(null));
        expect(pressS()).toBe(true);
        expect(leader.switchSide).toHaveBeenCalledTimes(1);
    });

    it("leaves S and the pad's X to the menu, a text field and a chord", () => {
        const leader = model(facts());
        draw(leader);
        act(() => {
            held.onKey?.(
                new KeyboardEvent("keydown", { code: "KeyS", ctrlKey: true }),
            );
        });
        const field = addChatField();
        field.focus();
        act(() => {
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyS" }));
        });
        field.blur();
        act(() => {
            useMenu.getState().openSettings();
        });
        act(() => {
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyS" }));
            held.onGamepad?.(GamepadButton.West);
        });
        expect(leader.switchSide).not.toHaveBeenCalled();
    });

    it.each([
        { from: "Start", field: false, press: true },
        { from: "the chat's field", field: true, press: true },
        { from: "the chat's field by Enter", field: true, press: false },
    ])(
        "puts Start's focus back on the next frame only after a press, dropped from $from",
        ({ field, press }) => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
            try {
                draw(model(facts()));
                const start = button(privateWords.start);
                const dropped = field ? addChatField() : start;
                if (field) dropped.focus();
                //  A press on the court or the stage's bare plate moves the
                //  focus to the page, and nothing on the stage draws again;
                //  a chat line sent with Enter blurs its field with no press.
                act(() => {
                    if (press)
                        document.body.dispatchEvent(
                            new Event("pointerdown", { bubbles: true }),
                        );
                    dropped.blur();
                });
                expect(document.activeElement).toBe(document.body);
                act(() => {
                    vi.advanceTimersToNextFrame();
                });
                if (press) expect(start).toHaveFocus();
                else expect(document.activeElement).toBe(document.body);
            } finally {
                vi.useRealTimers();
            }
        },
    );

    it("leaves the focus in the chat's field as the stage draws again", () => {
        const { rerender } = draw(model(facts()));
        const field = addChatField();
        field.focus();
        rerender(
            <StageScreen
                model={model(facts({ pending: StagePending.Side }))}
                strip={null}
                invite={null}
                notice={null}
                onCancelSearch={vi.fn()}
                onInvite={vi.fn()}
                onSettings={vi.fn()}
            />,
        );
        expect(field).toHaveFocus();
    });

    it.each([true, false])(
        "gives X to Cancel and keeps the keyboard's S hint during search (pad %s)",
        (isPad) => {
            held.isPad = isPad;
            const leader = model(facts({ isSearching: true }));
            const cancel = vi.fn();
            draw(
                leader,
                {
                    title: "Searching for Quick Play",
                    clock: "0:12",
                    line: null,
                    canCancel: true,
                    isWorking: true,
                    nextMode: null,
                },
                cancel,
            );
            expect(button(stripWords.cancel)).toBeTruthy();
            expect(hintRow().includes(privateWords.switchSide)).toBe(!isPad);
            act(() => {
                held.onGamepad?.(GamepadButton.West);
            });
            expect(cancel).toHaveBeenCalled();
            expect(leader.switchSide).not.toHaveBeenCalled();
            expect(button(privateWords.start)).toBeDisabled();
        },
    );

    it("offers no Join while the other side is full", () => {
        const shown = facts({
            members: [
                member("Jamie", Side.Blue, { isLeader: true, isYou: true }),
                member("Alex", Side.Orange),
                member("Sam", Side.Orange),
            ],
        });
        draw(model(shown));
        expect(screen.queryByRole("button", { name: /^Join/ })).toBeNull();
        expect(button(privateWords.start)).not.toBeDisabled();
        //  The hint row drops Switch side while it cannot work.
        expect(hintRow()).toEqual([]);
        expect(button(stageWords.back)).toBeEnabled();
    });

    it("walks the setup's controls and the plates on the arrow keys, and leaves Left and Right to the skill's value", () => {
        const plate = addStagePlate();
        placeControls(plate);
        draw(model(facts()));
        const leave = document.querySelector(".ss-stage-leave button");
        expect(button(privateWords.start)).toHaveFocus();
        expect(pressArrow("ArrowLeft")).toBe(true);
        expect(leave).toHaveFocus();
        expect(pressArrow("ArrowLeft")).toBe(true);
        expect(choice("Casual")).toHaveFocus();
        //  The stepper's own keys step its value from here.
        expect(pressArrow("ArrowRight")).toBe(false);
        expect(choice("Casual")).toHaveFocus();
        expect(pressArrow("ArrowUp")).toBe(true);
        expect(button("Join Blue")).toHaveFocus();
        expect(pressArrow("ArrowDown")).toBe(true);
        expect(plate).toHaveFocus();
        expect(pressArrow("ArrowDown")).toBe(true);
        expect(button(privateWords.start)).toHaveFocus();
        //  Back lies below Start, and nothing below Back: the focus stays,
        //  and the key is used.
        expect(pressArrow("ArrowDown")).toBe(true);
        expect(button(stageWords.back)).toHaveFocus();
        expect(pressArrow("ArrowDown", true)).toBe(true);
        expect(button(stageWords.back)).toHaveFocus();
        expect(pressArrow("ArrowLeft")).toBe(true);
        expect(button(stageWords.back)).toHaveFocus();
        expect(pressArrow("ArrowUp")).toBe(true);
        expect(button(privateWords.start)).toHaveFocus();
    });

    it("leaves an arrow to a control outside the stage and its plates, and walks in from the page", () => {
        const plate = addStagePlate();
        placeControls(plate);
        draw(model(facts()));
        //  Such as the engine's chat button in the corner.
        const outside = document.createElement("button");
        outside.textContent = "Chat";
        document.body.append(outside);
        outside.focus();
        expect(pressArrow("ArrowLeft")).toBe(false);
        expect(outside).toHaveFocus();
        outside.blur();
        expect(document.body).toHaveFocus();
        //  As after a chat line sent with Enter: the walk comes back to
        //  Start, not to the page's first button, Settings.
        expect(pressArrow("ArrowLeft")).toBe(true);
        expect(button(privateWords.start)).toHaveFocus();
    });

    it("moves the focus to a plate's button under the pointer, as a kit button takes it, and not under a finger", () => {
        const plate = addStagePlate();
        draw(model(facts()));
        expect(button(privateWords.start)).toHaveFocus();
        act(() => {
            plate.dispatchEvent(pointerOver("touch"));
        });
        expect(button(privateWords.start)).toHaveFocus();
        act(() => {
            plate.dispatchEvent(pointerOver("mouse"));
        });
        expect(plate).toHaveFocus();
    });

    it("leaves the focus where it is under the pointer while a text field, Settings or the menu holds it", () => {
        const plate = addStagePlate();
        draw(model(facts()));
        const field = addChatField();
        field.focus();
        act(() => {
            plate.dispatchEvent(pointerOver("mouse"));
        });
        expect(field).toHaveFocus();
        field.blur();
        const start = button(privateWords.start);
        start.focus();
        for (const open of [
            () => useMenu.getState().openSettings(),
            () => useMenu.getState().openMenu(),
        ]) {
            act(open);
            act(() => {
                plate.dispatchEvent(pointerOver("mouse"));
            });
            expect(plate).not.toHaveFocus();
            act(() => {
                useMenu.getState().closeSettings();
                useMenu.getState().closeMenu();
            });
        }
    });

    it("keeps the pad on the skill's value at its ends", () => {
        draw(model(facts()));
        const group = choice("Casual").closest<HTMLElement>(
            "[data-focus-edge-left]",
        );
        expect(group?.dataset.focusEdgeLeft).toBe("stop");
        expect(group?.dataset.focusEdgeRight).toBe("stop");
    });

    it("names Switch side in the hint row while a side is open, with Back a button beside it", () => {
        draw(model(facts()));
        expect(hintRow()).toEqual([privateWords.switchSide]);
        expect(
            within(button(stageWords.back)).getByLabelText("Backspace"),
        ).toBeTruthy();
    });

    it("keeps a pending press and a refusal in the bar's status line", () => {
        const { rerender } = draw(
            model(facts({ pending: StagePending.Start })),
        );
        expect(
            screen.getByText(stageWords.pending[StagePending.Start]),
        ).toBeTruthy();
        expect(button(privateWords.start)).toHaveFocus();
        rerender(
            <StageScreen
                model={model(
                    facts({ refusal: PrivateMatchRefusal.StaleEpoch }),
                )}
                strip={null}
                invite={null}
                notice={null}
                onCancelSearch={vi.fn()}
                onInvite={vi.fn()}
                onSettings={vi.fn()}
            />,
        );
        expect(
            screen.getByText(
                stageWords.refusals[PrivateMatchRefusal.StaleEpoch],
            ),
        ).toBeTruthy();
        expect(button(privateWords.start)).toHaveFocus();
    });

    it("keeps every slot of the setup in place as a side fills and a press pends", () => {
        //  Each named slot and the control it holds.
        const slots = () =>
            [
                ".ss-stage-settings .ss-stage-note",
                ".ss-stage-skill [role=radio]",
                ".ss-stage-actions .ss-stage-leave button",
                ".ss-stage-actions .ss-stage-start button",
                ".ss-stage-hints .ss-k-foot-back",
            ].map((slot) => document.querySelectorAll(slot).length);
        const { rerender } = draw(model(facts()));
        const before = slots();
        expect(before.every((count) => count > 0)).toBe(true);
        rerender(
            <StageScreen
                model={model(
                    facts({
                        pending: StagePending.Side,
                        members: [
                            member("Jamie", Side.Blue, {
                                isLeader: true,
                                isYou: true,
                            }),
                            member("Alex", Side.Orange),
                            member("Sam", Side.Orange),
                        ],
                    }),
                )}
                strip={null}
                invite={null}
                notice={null}
                onCancelSearch={vi.fn()}
                onInvite={vi.fn()}
                onSettings={vi.fn()}
            />,
        );
        expect(slots()).toEqual(before);
        //  One note over the bar says the press's line first, so the bar
        //  keeps one row of controls with no empty line under them.
        const notes = document.querySelectorAll(".ss-stage-note");
        expect(notes).toHaveLength(1);
        expect(notes[0]?.textContent).toBe(
            stageWords.pending[StagePending.Side],
        );
        expect(document.querySelector(".ss-stage-reason")).toBeNull();
    });

    it("keeps the bar's note empty while nothing waits, with a side full too", () => {
        const { rerender } = draw(model(facts()));
        expect(document.querySelector(".ss-stage-note")?.textContent).toBe("");
        rerender(
            <StageScreen
                model={model(
                    facts({
                        members: [
                            member("Jamie", Side.Blue, {
                                isLeader: true,
                                isYou: true,
                            }),
                            member("Alex", Side.Orange),
                            member("Sam", Side.Orange),
                        ],
                    }),
                )}
                strip={null}
                invite={null}
                notice={null}
                onCancelSearch={vi.fn()}
                onInvite={vi.fn()}
                onSettings={vi.fn()}
            />,
        );
        expect(document.querySelector(".ss-stage-note")?.textContent).toBe("");
    });

    it("names a friend who lands in the setup with the side they took", () => {
        const shown = model(facts());
        draw({
            ...shown,
            arrivals: [{ id: "Alex", name: "Alex", side: Side.Blue }],
        });
        expect(
            screen.getByText(stageWords.joinedSide("Alex", "Blue")),
        ).toBeTruthy();
    });
});

/** One press the test answers by hand. */
interface SentPress {
    what: string;
    answer: (result: PressResult) => Promise<void>;
}

/** Senders that record each press and wait for the test's answer. */
function makeSenders() {
    const sent: SentPress[] = [];
    const record = (what: string) =>
        new Promise<PressResult>((resolve) => {
            sent.push({
                what,
                answer: async (result) => {
                    await act(async () => {
                        resolve(result);
                        await Promise.resolve();
                    });
                },
            });
        });
    const senders: StagePressSenders = {
        side: (side) => record(`side ${side}`),
        start: (skill) => record(`start ${skill}`),
        back: () => record("back"),
        pick: (skill) => record(`pick ${skill}`),
    };
    return { sent, senders };
}

interface GatedStageProps {
    senders: StagePressSenders;
    onSettings: () => void;
    /** The leader alone in the lobby, whose Leave asks nothing. */
    isAlone?: boolean;
}

/** The leader's stage over the page's real press gate. */
function GatedStage({ senders, onSettings, isAlone }: GatedStageProps) {
    const presses = useStagePresses({
        senders,
        mySide: Side.Orange,
        roomSkill: PrivateBotSkill.Standard,
    });
    const gated: PrivateStage = {
        stage: readStage(
            facts({
                botSkill: presses.pickedSkill,
                pending: presses.pending,
                refusal: presses.refusal,
                ...(isAlone
                    ? {
                          members: [
                              member("Jamie", Side.Orange, {
                                  isLeader: true,
                                  isYou: true,
                              }),
                          ],
                      }
                    : {}),
            }),
        ),
        cars: new Map(),
        arrivals: [],
        isPressOpen: presses.isGateOpen,
        switchSide: () => presses.chooseSide(Side.Blue),
        chooseSkill: presses.chooseSkill,
        start: presses.start,
        back: presses.back,
    };
    return (
        <StageScreen
            model={gated}
            strip={null}
            invite={null}
            notice={null}
            onCancelSearch={vi.fn()}
            onInvite={vi.fn()}
            onSettings={onSettings}
        />
    );
}

describe("StageScreen over the real press gate", () => {
    it("offers S on the focused skill picker as soon as the pick settles", async () => {
        const { sent, senders } = makeSenders();
        render(<GatedStage senders={senders} onSettings={vi.fn()} />);
        const pressS = () => {
            act(() => {
                held.onKey?.(new KeyboardEvent("keydown", { code: "KeyS" }));
            });
        };
        choice("Casual").focus();
        act(() => {
            choice("Casual").dispatchEvent(
                new KeyboardEvent("keydown", { key: "ArrowRight" }),
            );
        });
        expect(choice("Pro")).toHaveFocus();
        expect(hintRow()).not.toContain(privateWords.switchSide);
        pressS();
        expect(sent.map((each) => each.what)).toEqual(["pick pro"]);

        await sent[0].answer({ status: CommandStatus.Accepted });
        expect(choice("Pro")).toHaveFocus();
        expect(hintRow()).toContain(privateWords.switchSide);
        pressS();
        expect(sent.map((each) => each.what)).toEqual([
            "pick pro",
            "side blue",
        ]);
        expect(hintRow()).not.toContain(privateWords.switchSide);
    });

    it("sends nothing from click, X, S or B while a switch waits, keeps the focus, and sends a fresh Start after the refusal", async () => {
        const { sent, senders } = makeSenders();
        const settings = vi.fn();
        render(<GatedStage senders={senders} onSettings={settings} />);
        expect(button(privateWords.start)).toHaveFocus();
        act(() => {
            held.onGamepad?.(GamepadButton.West);
        });
        expect(sent.map((each) => each.what)).toEqual(["side blue"]);
        act(() => {
            button(privateWords.start).click();
            choice("Pro").click();
            held.onKey?.(new KeyboardEvent("keydown", { code: "KeyS" }));
            held.onGamepad?.(GamepadButton.West);
            held.cancel.at(-1)?.();
        });
        expect(sent).toHaveLength(1);
        expect(useMenu.getState().open).toBe(false);
        expect(button(privateWords.start)).toHaveFocus();
        expect(button(privateWords.start)).toBeEnabled();
        //  Settings keeps its own press.
        act(() => {
            button(stageWords.settings).click();
        });
        expect(settings).toHaveBeenCalled();
        button(privateWords.start).focus();
        await sent[0].answer({
            status: CommandStatus.Refused,
            reason: PrivateMatchRefusal.SideFull,
        });
        const taken = stageWords.refusals[PrivateMatchRefusal.SideFull];
        expect(screen.getByText(taken)).toBeTruthy();
        expect(button(privateWords.start)).toHaveFocus();
        act(() => {
            button(privateWords.start).click();
        });
        expect(sent.map((each) => each.what)).toEqual([
            "side blue",
            "start standard",
        ]);
        expect(screen.getByText(taken)).toBeTruthy();
    });

    it("takes B and drops A on the focused control while a switch waits", () => {
        const { sent, senders } = makeSenders();
        render(<GatedStage senders={senders} onSettings={vi.fn()} />);
        act(() => {
            held.onGamepad?.(GamepadButton.West);
        });
        act(() => held.cancel.at(-1)?.());
        //  A presses the focused control, Start, which the gate drops.
        expect(document.activeElement).toBe(button(privateWords.start));
        act(() => {
            button(privateWords.start).click();
        });
        expect(sent.map((each) => each.what)).toEqual(["side blue"]);
        expect(useMenu.getState().open).toBe(false);
    });

    it("drops a click of Back while a switch waits, and opens no ask the gate would drop", () => {
        const { sent, senders } = makeSenders();
        render(<GatedStage senders={senders} onSettings={vi.fn()} />);
        act(() => {
            held.onGamepad?.(GamepadButton.West);
        });
        act(() => button(stageWords.back).click());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(sent.map((each) => each.what)).toEqual(["side blue"]);
    });

    it("leaves once for B and Back pressed together while Leave waits, and keeps Escape free", () => {
        const { sent, senders } = makeSenders();
        render(<GatedStage senders={senders} onSettings={vi.fn()} isAlone />);
        act(() => {
            held.cancel.at(-1)?.();
        });
        act(() => button(stageWords.back).click());
        act(() => {
            held.cancel.at(-1)?.();
        });
        expect(sent.map((each) => each.what)).toEqual(["back"]);
        expect(useMenu.getState().open).toBe(false);
        expect(held.cancel).toHaveLength(1);
    });
});
