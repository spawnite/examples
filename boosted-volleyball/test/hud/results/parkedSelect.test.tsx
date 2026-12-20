// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
    readBoundKeys,
    GamepadButton,
    type TakeInputOptions,
} from "@spawnite/engine";
import { MatchReturnState, MatchSearchState } from "@spawnite/engine/matches";
import { useLayoutEffect, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EndActions } from "../../../src/hud/results/EndActions";
import { driving } from "../../../src/car/inputs";
import { balls } from "../../../src/ball/balls";
import {
    EndControl,
    EndPressAction,
    EndPressPhase,
    listenEndPress,
    readEndPress,
} from "../../../src/hud/results/endPress";
import { footerPressCounts } from "../../../src/hud/results/footerPress";
import { PrivateEndRole } from "../../../src/hud/endFooter";

//  The panels the results hand the input to, as the pad's route reads
//  them: a press a panel takes moves no focus.
const takers = new Set<TakeInputOptions>();

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        readBoundKeys: vi.fn(engine.readBoundKeys),
        takeInput: (options: TakeInputOptions = {}) => {
            takers.add(options);
            const release = engine.takeInput(options);
            return () => {
                release();
                takers.delete(options);
            };
        },
    };
});

afterEach(() => {
    takers.clear();
    vi.useRealTimers();
});

/** Whether a panel takes the pad's `button`, so the engine's route
 *  never presses or focuses the page's first control with it. */
function isTaken(button: GamepadButton) {
    return [...takers].some((taker) => taker.onGamepad?.(button) === true);
}

function action<State extends string>(
    state: State,
    { isPending = false, isCancelling = false } = {},
) {
    return {
        state,
        reason: null,
        isPending,
        isEnabled: true,
        isCancelling,
        press: vi.fn(),
    };
}

function ResultsRoot({ children }: { children: ReactNode }) {
    return <div className="ss-res">{children}</div>;
}

const props = {
    isInPlace: false,
    secondsLeft: 4,
    backToLobby: action(MatchReturnState.Idle),
    modeName: "Quick Play",
    searchSeconds: 0,
    side: null,
};

it("takes a second Select while a pressed Play again starts", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.NotSearching)}
        />,
        { wrapper: ResultsRoot },
    );
    advance(500);
    expect(isTaken(GamepadButton.South)).toBe(false);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, { isPending: true })}
        />,
    );
    expect(container.querySelector(".is-parked")).not.toBeNull();
    expect(isTaken(GamepadButton.South)).toBe(true);
    //  A d-pad move is the player's, and leaves the closed button.
    expect(isTaken(GamepadButton.DpadDown)).toBe(false);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
        />,
    );
    //  The focus rests on the closed Play again a moment before Cancel,
    //  so a fast second Select is still taken.
    expect(isTaken(GamepadButton.South)).toBe(true);
    act(() => {
        vi.advanceTimersByTime(600);
    });
    expect(isTaken(GamepadButton.South)).toBe(false);
});

it("takes a second Select while a pressed Cancel is on its way", () => {
    const { rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
        />,
        { wrapper: ResultsRoot },
    );
    expect(isTaken(GamepadButton.South)).toBe(false);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, {
                isPending: true,
                isCancelling: true,
            })}
        />,
    );
    expect(isTaken(GamepadButton.South)).toBe(true);
});

it("places the focus on Cancel, with the X shortcut", () => {
    const { container } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
        />,
        { wrapper: ResultsRoot },
    );
    const cancel = container.querySelector(".ss-strip button");
    expect(document.activeElement).toBe(cancel);
    expect(cancel?.querySelector("kbd")?.textContent).toBe("X");
});

it("keeps each action's name as the glyph follows the focus", () => {
    render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.NotSearching)}
        />,
        { wrapper: ResultsRoot },
    );
    const playAgain = screen.getByRole("button", { name: "Play again" });
    const back = screen.getByRole("button", { name: "Back to lobby" });
    expect(document.activeElement).toBe(playAgain);
    act(() => back.focus());
    expect(screen.getByRole("button", { name: "Play again" })).toBe(playAgain);
    expect(screen.getByRole("button", { name: "Back to lobby" })).toBe(back);
});

it("keeps the Cancel hint while a pressed Back to lobby waits beside a live search", () => {
    const { container, rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
        />,
        { wrapper: ResultsRoot },
    );
    const back = screen.getByRole("button", { name: "Back to lobby" });
    act(() => back.focus());
    rerender(
        <EndActions
            {...props}
            backToLobby={action(MatchReturnState.Idle, { isPending: true })}
            playAgain={action(MatchSearchState.Searching)}
        />,
    );
    expect(container.querySelector(".is-parked")).toBe(back);
    expect(container.querySelector(".ss-strip button kbd")?.textContent).toBe(
        "X",
    );
});

const starts = [
    // Input, down and up relative to the board opening, accepted.
    ["Enter", -100, 800, false],
    ["Space", -100, 800, false],
    ["Space", 200, 800, false],
    ["Space", 200, 300, false],
    ["Enter", 200, 800, false],
    ["NumpadEnter", 499, 550, false],
    ["South", -100, 800, false],
    ["South", 200, 800, false],
    ["pointer", 200, 800, false],
    ["pointer", 200, 300, false],
    ["Space", 500, 800, true],
    ["South", 500, 800, true],
    ["pointer", 500, 800, true],
    ["Enter", 700, 800, true],
] as const;

it.each(starts)(
    "judges %s down at %i regardless of release at %i",
    (_, down, _up, counts) => {
        expect(footerPressCounts(1234, 1234 + down)).toBe(counts);
    },
);

function results(label: string) {
    const offered = action(MatchSearchState.NotSearching);
    const page =
        label === "Play again" ? (
            <EndActions {...props} playAgain={offered} />
        ) : (
            <EndActions
                {...props}
                isInPlace
                secondsLeft={null}
                playAgain={null}
                privateMatch={{
                    role:
                        label === "Rematch"
                            ? PrivateEndRole.Leader
                            : PrivateEndRole.Member,
                    leaderName: "Jamie",
                    rematch: offered,
                    //  The lesson's first bot match keeps Rematch.
                    backToLobby: label === "Rematch" ? null : action("back"),
                    leave: offered,
                    leaveAsk: null,
                }}
            />
        );
    return { page, press: offered.press };
}

function advance(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

// jsdom dispatches the events but leaves the browser's default click to
// the test. Enter clicks on down, Space on up, and the pad on a new edge.
for (const label of ["Back to party lobby", "Rematch", "Play again"]) {
    it.each(starts)(
        label + " with %s down at %i and up at %i",
        (input, down, up, counts) => {
            vi.useFakeTimers();
            const { page, press } = results(label);
            if (down < 0) {
                if (input === "South") isTaken(GamepadButton.South);
                else fireEvent.keyDown(document.body, { code: input });
                advance(-down);
            }
            render(page, { wrapper: ResultsRoot });
            const button = screen.getByRole("button", { name: label });
            expect(document.activeElement).toBe(button);
            advance(Math.max(0, down));
            if (input === "pointer") {
                fireEvent.pointerDown(button, { pointerId: 1 });
                advance(up - down);
                fireEvent.pointerUp(button, { pointerId: 1 });
                fireEvent.click(button, { detail: 1 });
            } else if (input === "South") {
                if (down >= 0) {
                    const taken = isTaken(GamepadButton.South);
                    if (!taken) fireEvent.click(button);
                    expect(taken).toBe(!counts);
                }
                advance(up - Math.max(0, down));
            } else {
                if (down < 0) advance(600);
                const armed = fireEvent.keyDown(button, {
                    code: input,
                    repeat: down < 0,
                });
                if (armed && input !== "Space") fireEvent.click(button);
                advance(up - (down < 0 ? 600 : down));
                fireEvent.keyUp(button, { code: input });
                if (armed && input === "Space") fireEvent.click(button);
                expect(armed).toBe(counts);
            }
            expect(press).toHaveBeenCalledTimes(counts ? 1 : 0);
        },
    );
}

it("rejects a press before effects and starts a new wait only on remount", () => {
    vi.useFakeTimers();
    const { page, press } = results("Play again");
    function EarlyPress() {
        useLayoutEffect(() => {
            screen.getByRole("button", { name: "Play again" }).click();
        }, []);
        return null;
    }
    function BeforeEffects() {
        // Sibling layout effects run in tree order, before the row's own.
        return (
            <>
                <EarlyPress />
                {page}
            </>
        );
    }
    const { rerender } = render(<BeforeEffects />, { wrapper: ResultsRoot });
    expect(press).not.toHaveBeenCalled();
    advance(500);
    rerender(<BeforeEffects />);
    const tap = () =>
        fireEvent.keyDown(screen.getByRole("button", { name: "Play again" }), {
            code: "Space",
        });
    expect(tap()).toBe(true);
    rerender(<BeforeEffects key="new" />);
    expect(tap()).toBe(false);
    expect(press).not.toHaveBeenCalled();
    advance(500);
    expect(tap()).toBe(true);
});

it.each(["button", "X", "West"])(
    "keeps Cancel live by %s while the board opens",
    (input) => {
        vi.useFakeTimers();
        const search = action(MatchSearchState.Searching);
        render(<EndActions {...props} playAgain={search} />, {
            wrapper: ResultsRoot,
        });
        const cancel = screen.getByRole("button", { name: "Cancel search" });
        if (input === "button") {
            expect(fireEvent.keyDown(cancel, { code: "Space" })).toBe(true);
            fireEvent.keyUp(cancel, { code: "Space" });
            fireEvent.click(cancel);
        } else if (input === "X") fireEvent.keyDown(cancel, { code: "KeyX" });
        else expect(isTaken(GamepadButton.West)).toBe(true);
        expect(search.press).toHaveBeenCalledTimes(1);
    },
);

it("keeps an early pointer blocked through a later pad press and accepts its next down", () => {
    vi.useFakeTimers();
    const { page, press } = results("Rematch");
    render(page, { wrapper: ResultsRoot });
    const button = screen.getByRole("button", { name: "Rematch" });
    const pointer = {
        pointerId: 7,
        pointerType: "mouse",
        bubbles: true,
        detail: 1,
    };
    const release = () => {
        fireEvent.pointerUp(button, pointer);
        fireEvent(button, new PointerEvent("click", pointer));
    };
    fireEvent.pointerDown(button, pointer);
    advance(800);
    expect(isTaken(GamepadButton.South)).toBe(false);
    fireEvent.click(button);
    release();
    expect(press).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(button, pointer);
    release();
    expect(press).toHaveBeenCalledTimes(2);
});

it.each([
    { right: -100, left: 200, count: 0 },
    { right: 200, left: 700, count: 1 },
])(
    "judges left at $left ms independently of right held since $right ms",
    ({ right, left, count }) => {
        vi.useFakeTimers();
        const { page, press } = results("Back to party lobby");
        const mouse = { pointerId: 1, pointerType: "mouse", bubbles: true };
        const jump = { ...mouse, button: 2, buttons: 2 };
        if (right < 0) fireEvent.pointerDown(document.body, jump);
        render(page, { wrapper: ResultsRoot });
        const button = screen.getByRole("button", {
            name: "Back to party lobby",
        });
        if (right >= 0) {
            advance(right);
            fireEvent.pointerDown(button, jump);
        }
        advance(left - Math.max(0, right));
        fireEvent.pointerMove(button, { ...mouse, button: 0, buttons: 3 });
        advance(800 - left);
        fireEvent.pointerMove(button, { ...mouse, button: 0, buttons: 2 });
        fireEvent(button, new PointerEvent("click", { ...mouse, detail: 1 }));
        expect(press).toHaveBeenCalledTimes(count);
    },
);

const carControls = [
    ...Object.values(driving.inputs),
    driving.actions.ballCam, // C or Y
    driving.actions.look, // middle mouse
    balls.actions.set, // F or left shoulder
];

it("keeps the car through the score, and only skips on a fresh non-driving press", () => {
    const skip = vi.fn();
    let sinceVerdict = -3300;
    const release = listenEndPress(
        true,
        () => ({ phase: EndPressPhase.LineUp, milliseconds: sinceVerdict }),
        skip,
    );
    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    const press = (
        button: number,
        pointerType = "mouse",
        target: Element = canvas,
    ) =>
        target.dispatchEvent(
            Object.assign(new Event("pointerdown", { bubbles: true }), {
                button,
                pointerType,
            }),
        );
    try {
        // The engine routes these keys, triggers and sticks past the panel.
        expect([...takers].at(-1)?.keepInputs).toEqual(carControls);
        press(0); // boost 200 ms after landing
        sinceVerdict = 1299;
        fireEvent.keyDown(window, { code: "KeyP" });
        expect(isTaken(GamepadButton.DpadDown)).toBe(false);
        sinceVerdict = 1300;
        fireEvent.keyDown(window, { code: "KeyP", repeat: true });
        fireEvent.keyUp(window, { code: "KeyP" });
        fireEvent.click(canvas);
        press(0);
        press(2);
        press(1); // middle mouse looks around
        press(0, "touch", document.body);
        expect(skip).not.toHaveBeenCalled();
        vi.mocked(readBoundKeys).mockImplementation(({ name }) =>
            name === driving.inputs.steer.name ? ["MouseBack"] : [],
        );
        press(3);
        expect(skip).not.toHaveBeenCalled();
        press(0);
        press(0, "touch");
        fireEvent.keyDown(window, { code: "KeyP" });
        expect(isTaken(GamepadButton.DpadDown)).toBe(true);
        expect(skip).toHaveBeenCalledTimes(4);
    } finally {
        vi.mocked(readBoundKeys).mockReset();
        release();
        canvas.remove();
    }
});

const { Ignore, Skip, Settle } = EndPressAction;
const { LineUp, Pending, Counting, Settled } = EndPressPhase;

// Each row runs before and after the score, during the board hand-off,
// while pending, during the count, and once it has finished.
const fresh = [Ignore, Skip, Ignore, Ignore, Settle, Ignore];
const boardOnly = [Ignore, Ignore, Ignore, Ignore, Settle, Ignore];
const ignored = [Ignore, Ignore, Ignore, Ignore, Ignore, Ignore];
it.each([
    ...carControls.map((control) => ({
        name: control.name,
        control,
        expected: boardOnly,
    })),
    ...[EndControl.Key, EndControl.Pad, EndControl.Mouse, EndControl.Touch].map(
        (control) => ({ name: control, control, expected: fresh }),
    ),
    { name: "Play again", control: EndControl.Footer, expected: boardOnly },
    ...[EndControl.Menu, EndControl.Held].map((control) => ({
        name: control,
        control,
        expected: ignored,
    })),
])("routes $name through the match ending", ({ control, expected }) => {
    const phases = [
        { phase: LineUp, milliseconds: 1299 },
        { phase: LineUp, milliseconds: 1300 }, // 4800 ms after landing
        { phase: Counting, milliseconds: 100 },
        { phase: Pending, milliseconds: 700 },
        { phase: Counting, milliseconds: 500 },
        { phase: Settled, milliseconds: 3000 },
    ] as const;
    expect(
        phases.map((time) =>
            readEndPress(time, control, time.phase === LineUp),
        ),
    ).toEqual(expected);
    if (typeof control !== "string") {
        expect(readEndPress(phases[1], control, false)).toBe(Skip);
        expect(readEndPress(phases[4], control, true)).toBe(Ignore);
    }
});

it("ignores a steer, boost or trigger eased past half travel during the board hand-off", () => {
    const settle = vi.fn();
    let milliseconds = 100;
    const release = listenEndPress(
        false,
        () => ({ phase: Counting, milliseconds }),
        settle,
    );
    try {
        fireEvent.keyDown(window, { code: "KeyD" });
        fireEvent.keyDown(window, { code: "KeyJ" });
        expect(isTaken(GamepadButton.RightTrigger)).toBe(false);
        fireEvent.pointerDown(document.body, {
            button: 0,
            pointerType: "mouse",
        });
        milliseconds = 499;
        fireEvent.keyDown(window, { code: "Space" });
        milliseconds = 500;
        fireEvent.keyDown(window, { code: "Space", repeat: true });
        fireEvent.keyUp(window, { code: "Space" });
        expect(settle).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { code: "Space" });
        expect(isTaken(GamepadButton.South)).toBe(false);
        expect(settle.mock.calls).toEqual([[Settle], [Settle]]);
    } finally {
        release();
    }
});

it("leaves the late reveal intact when Play again starts during a pending report", () => {
    vi.useFakeTimers();
    const { page, press } = results("Play again");
    render(page, { wrapper: ResultsRoot });
    const button = screen.getByRole("button", { name: "Play again" });
    let phase: EndPressPhase = Pending;
    const settle = vi.fn();
    const release = listenEndPress(
        false,
        () => ({ phase, milliseconds: 900 }),
        settle,
    );
    try {
        advance(900);
        fireEvent.pointerDown(button, { button: 0, pointerType: "mouse" });
        fireEvent.click(button);
        expect(press).toHaveBeenCalledOnce();
        phase = Counting;
        fireEvent.pointerUp(button);
        expect(settle).not.toHaveBeenCalled();
        fireEvent.pointerDown(button, { button: 0, pointerType: "mouse" });
        expect(settle).toHaveBeenCalledWith(Settle);
    } finally {
        release();
    }
});

it("lets a losing player skip with a car control after the score", () => {
    const skip = vi.fn();
    const release = listenEndPress(
        false,
        () => ({ phase: LineUp, milliseconds: 1300 }),
        skip,
    );
    try {
        expect([...takers].at(-1)?.keepInputs).toEqual([]);
        fireEvent.keyDown(window, { code: "Space" });
        expect(isTaken(GamepadButton.South)).toBe(true);
        expect(skip.mock.calls).toEqual([[Skip], [Skip]]);
    } finally {
        release();
    }
});
