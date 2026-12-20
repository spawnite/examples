// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { useMenu } from "@spawnite/engine";
import { MatchReturnState, MatchSearchState } from "@spawnite/engine/matches";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EndActions } from "../../../src/hud/results/EndActions";
import { PrivateEndRole } from "../../../src/hud/endFooter";

//  The keyboard's arrows move the results' focus as the pad's d-pad does,
//  so a player who reached the board by keys never needs Tab.

function action<State extends string>(
    state: State,
    { isPending = false, isEnabled = true } = {},
) {
    return {
        state,
        reason: null,
        isPending,
        isEnabled,
        isCancelling: false,
        press: vi.fn(),
    };
}

function press() {
    return { isPending: false, isEnabled: true, reason: null, press: vi.fn() };
}

function ResultsRoot({ children }: { children: ReactNode }) {
    return <div className="ss-res">{children}</div>;
}

afterEach(() => {
    vi.useRealTimers();
    useMenu.setState(useMenu.getInitialState(), true);
});

function arrow(code: string, modifiers: { altKey?: boolean } = {}) {
    const target = document.activeElement ?? document.body;
    act(() => {
        fireEvent.keyDown(target, { code, key: code, ...modifiers });
        fireEvent.keyUp(target, { code, key: code, ...modifiers });
    });
}

function QueueEnd() {
    return (
        <EndActions
            isInPlace={false}
            secondsLeft={20}
            playAgain={action(MatchSearchState.NotSearching)}
            backToLobby={action(MatchReturnState.Idle)}
            side={null}
        />
    );
}

function focusedLabel() {
    return (
        document.activeElement?.querySelector(".ss-k-label, .ss-k-main-label")
            ?.textContent ?? document.activeElement?.textContent
    );
}

it("walks a queue result's row with Left and Right and stops at its ends", () => {
    render(
        <EndActions
            isInPlace={false}
            secondsLeft={20}
            playAgain={action(MatchSearchState.NotSearching)}
            backToLobby={action(MatchReturnState.Idle)}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    expect(focusedLabel()).toBe("Play again");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to lobby");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to lobby");
    arrow("ArrowLeft");
    expect(focusedLabel()).toBe("Play again");
    arrow("ArrowLeft");
    expect(focusedLabel()).toBe("Play again");
});

it("walks a private leader's three buttons in order", () => {
    render(
        <EndActions
            isInPlace
            secondsLeft={null}
            playAgain={null}
            backToLobby={null}
            privateMatch={{
                role: PrivateEndRole.Leader,
                leaderName: "Jamie",
                rematch: press(),
                backToLobby: press(),
                leave: press(),
                leaveParty: null,
                leaveAsk: null,
            }}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    expect(focusedLabel()).toBe("Play again");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to setup");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to lobby");
});

it("walks the first bot match's two buttons, from Rematch", () => {
    render(
        <EndActions
            isInPlace
            secondsLeft={null}
            playAgain={null}
            backToLobby={null}
            privateMatch={{
                role: PrivateEndRole.Leader,
                leaderName: "Jamie",
                rematch: press(),
                backToLobby: null,
                leave: press(),
                leaveParty: null,
                leaveAsk: null,
            }}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    expect(focusedLabel()).toBe("Rematch");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to lobby");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to lobby");
    arrow("ArrowLeft");
    expect(focusedLabel()).toBe("Rematch");
});

it("goes up to a live search's Cancel and back down to the row", () => {
    render(
        <EndActions
            isInPlace={false}
            secondsLeft={20}
            playAgain={action(MatchSearchState.Searching)}
            backToLobby={action(MatchReturnState.Idle)}
            modeName="Quick Play"
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    expect(focusedLabel()).toContain("Cancel");
    //  Play again is closed while the search runs, so Down lands on the
    //  row's one open button.
    arrow("ArrowDown");
    expect(focusedLabel()).toBe("Back to lobby");
    arrow("ArrowLeft");
    expect(focusedLabel()).toBe("Back to lobby");
    arrow("ArrowUp");
    expect(focusedLabel()).toContain("Cancel");
});

//  The engine passes a key typed into a field to the page before any
//  panel hears it; this guards the outcome.
it("leaves an arrow typed into a field alone", () => {
    render(
        <>
            <input aria-label="chat" />
            <EndActions
                isInPlace={false}
                secondsLeft={20}
                playAgain={action(MatchSearchState.NotSearching)}
                backToLobby={action(MatchReturnState.Idle)}
                side={null}
            />
        </>,
        { wrapper: ResultsRoot },
    );
    const field = document.querySelector("input");
    act(() => field?.focus());
    arrow("ArrowRight");
    expect(document.activeElement).toBe(field);
});

it("walks its own results where another results layer stands before it", () => {
    //  The verdict's layer shares the class and holds no buttons.
    render(
        <>
            <div className="ss-res is-verdict" />
            <ResultsRoot>
                <QueueEnd />
            </ResultsRoot>
        </>,
    );
    expect(focusedLabel()).toBe("Play again");
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Back to lobby");
});

it("leaves the focus on a control outside the results where it stands", () => {
    render(
        <>
            <button type="button">Chat</button>
            <ResultsRoot>
                <QueueEnd />
            </ResultsRoot>
        </>,
    );
    const chat = document.querySelector<HTMLButtonElement>("button");
    act(() => chat?.focus());
    arrow("ArrowRight");
    expect(document.activeElement).toBe(chat);
});

it("leaves an arrow held with a modifier, or under the menu, alone", () => {
    render(<QueueEnd />, { wrapper: ResultsRoot });
    arrow("ArrowRight", { altKey: true });
    expect(focusedLabel()).toBe("Play again");
    act(() => useMenu.setState({ open: true }));
    arrow("ArrowRight");
    expect(focusedLabel()).toBe("Play again");
});
