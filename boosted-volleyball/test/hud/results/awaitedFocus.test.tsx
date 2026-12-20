// @vitest-environment jsdom
import {
    GamepadButton,
    useMenu,
    type TakeInputOptions,
} from "@spawnite/engine";
import { MatchReturnState, MatchSearchState } from "@spawnite/engine/matches";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PrivateEndRole } from "../../../src/hud/endFooter";
import { EndActions } from "../../../src/hud/results/EndActions";
import { handOffMilliseconds } from "../../../src/hud/results/footerPress";

//  A friend's connection drops while the leader reads a custom match's
//  results: Play again closes until the friend is back, and the focus
//  waits on it, so a Select meant for it never takes the party away.

//  The panels that hear the pad, as the engine's route reads them.
const takers = new Set<TakeInputOptions>();
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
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

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    takers.clear();
    vi.useRealTimers();
    useMenu.setState(useMenu.getInitialState(), true);
});

const isTaken = (button: GamepadButton) =>
    [...takers].some((taker) => taker.onGamepad?.(button) === true);

const pass = (milliseconds = handOffMilliseconds + 50) =>
    act(() => {
        vi.advanceTimersByTime(milliseconds);
    });

function ResultsRoot({ children }: { children: ReactNode }) {
    return <div className="ss-res">{children}</div>;
}

const presses = { rematch: vi.fn(), setup: vi.fn(), leave: vi.fn() };
afterEach(() => {
    for (const press of Object.values(presses)) press.mockClear();
});

const open = (press: () => void) => ({
    isPending: false,
    isEnabled: true,
    reason: null,
    press,
});

/** The results of a custom match, or of the lesson's first bot match. */
function Results({
    isAway = false,
    isPending = false,
    role = PrivateEndRole.Leader,
    isTutorial = false,
}) {
    const rematch = open(presses.rematch);
    const others = { isEnabled: !isPending };
    return (
        <EndActions
            isInPlace
            secondsLeft={null}
            playAgain={null}
            backToLobby={null}
            side={null}
            privateMatch={{
                role,
                leaderName: "Ada",
                rematch: {
                    ...rematch,
                    isPending,
                    isEnabled: !isPending && !isAway,
                    reason: isAway ? "Waiting for Bo to reconnect" : null,
                },
                backToLobby: isTutorial
                    ? null
                    : { ...open(presses.setup), ...others },
                leave: { ...open(presses.leave), ...others },
                leaveAsk: null,
            }}
        />
    );
}

const button = (name: string) =>
    screen.getByRole<HTMLButtonElement>("button", { name });
const focused = () =>
    document.activeElement instanceof HTMLButtonElement
        ? (document.activeElement.querySelector(".ss-k-label, .ss-k-main-label")
              ?.textContent ?? null)
        : null;
const parked = () =>
    document.querySelector(".is-parked .ss-k-main-label")?.textContent ?? null;

/** Enter or Space on whatever holds the focus, with the browser's click. */
function select(code: "Enter" | "Space") {
    const target = document.activeElement ?? document.body;
    act(() => {
        const isOn = fireEvent.keyDown(target, { code });
        if (isOn && target instanceof HTMLButtonElement) target.click();
        fireEvent.keyUp(target, { code });
    });
}

const expectNoPress = () => {
    for (const press of Object.values(presses))
        expect(press).not.toHaveBeenCalled();
};

it.each([
    { label: "Play again", role: PrivateEndRole.Leader },
    { label: "Play again", role: PrivateEndRole.LeaderWhoLeft },
    { label: "Rematch", role: PrivateEndRole.Leader, isTutorial: true },
])(
    "keeps the $role's focus on $label while a friend is away, presses nothing meanwhile, and takes one press once they are back",
    ({ label, ...props }) => {
        const { rerender } = render(<Results {...props} />, {
            wrapper: ResultsRoot,
        });
        pass();
        expect(focused()).toBe(label);
        rerender(<Results {...props} isAway />);
        expect(button(label).disabled).toBe(true);
        expect(focused()).not.toBe("Back to setup");
        expect(parked()).toBe(label);
        select("Enter");
        select("Space");
        expect(isTaken(GamepadButton.South)).toBe(true);
        pass(2000);
        expectNoPress();
        rerender(<Results {...props} />);
        expect(focused()).toBe(label);
        expect(isTaken(GamepadButton.South)).toBe(false);
        pass(2000);
        expectNoPress();
        select("Enter");
        expect(presses.rematch).toHaveBeenCalledTimes(1);
        expect(presses.setup).not.toHaveBeenCalled();
        expect(presses.leave).not.toHaveBeenCalled();
    },
);

it("opens a board on the closed Play again where a friend is away already, and hands it the focus as they return", () => {
    const { rerender } = render(<Results isAway />, { wrapper: ResultsRoot });
    pass();
    expect(focused()).toBeNull();
    expect(parked()).toBe("Play again");
    select("Enter");
    expect(isTaken(GamepadButton.South)).toBe(true);
    expectNoPress();
    rerender(<Results />);
    expect(focused()).toBe("Play again");
    expectNoPress();
});

it("leaves the focus where the leader moved it, before a friend drops and while they are away", () => {
    const { rerender } = render(<Results />, { wrapper: ResultsRoot });
    pass();
    act(() => button("Back to lobby").focus());
    rerender(<Results isAway />);
    expect(focused()).toBe("Back to lobby");
    rerender(<Results />);
    expect(focused()).toBe("Back to lobby");

    act(() => button("Play again").focus());
    rerender(<Results isAway />);
    expect(parked()).toBe("Play again");
    //  The arrows and the d-pad still leave the closed button.
    expect(isTaken(GamepadButton.DpadRight)).toBe(false);
    act(() => {
        fireEvent.keyDown(document.body, { code: "ArrowRight" });
    });
    expect(focused()).toBe("Back to setup");
    expect(isTaken(GamepadButton.South)).toBe(false);
    rerender(<Results />);
    expect(focused()).toBe("Back to setup");
    select("Enter");
    expect(presses.setup).toHaveBeenCalledTimes(1);
});

it("keeps the place through a press the room refused as a friend dropped", () => {
    const { rerender } = render(<Results />, { wrapper: ResultsRoot });
    pass();
    select("Enter");
    expect(presses.rematch).toHaveBeenCalledTimes(1);
    rerender(<Results isPending />);
    rerender(<Results isAway />);
    expect(parked()).toBe("Play again");
    rerender(<Results />);
    pass(2000);
    expect(focused()).toBe("Play again");
    expect(presses.rematch).toHaveBeenCalledTimes(1);
});

it("gives a member their own way out, whose Play again is the leader's", () => {
    render(<Results role={PrivateEndRole.Member} isAway />, {
        wrapper: ResultsRoot,
    });
    pass();
    expect(focused()).toBe("Back to party lobby");
    expect(parked()).toBeNull();
    select("Enter");
    expect(presses.leave).toHaveBeenCalledTimes(1);
});

it("moves a public result's focus to Back to lobby where Play again is closed for good", () => {
    render(
        <EndActions
            isInPlace={false}
            secondsLeft={0}
            playAgain={{
                ...open(vi.fn()),
                state: MatchSearchState.NotSearching,
                isCancelling: false,
            }}
            backToLobby={{
                ...open(vi.fn()),
                state: MatchReturnState.Refused,
                reason: "Couldn't return to the lobby.",
            }}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    pass();
    expect(focused()).toBe("Back to lobby");
    expect(parked()).toBeNull();
});

it("leaves the leader typing in chat when a friend reconnects", () => {
    const { rerender } = render(<Results isAway />, { wrapper: ResultsRoot });
    pass();
    const { getByRole } = render(<input aria-label="Chat" />);
    const chat = getByRole("textbox", { name: "Chat" });
    act(() => chat.focus());
    rerender(<Results />);
    pass();
    expect(document.activeElement).toBe(chat);
    select("Space");
    select("Enter");
    expectNoPress();
});
