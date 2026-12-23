// @vitest-environment jsdom
import { act, cleanup, render, within } from "@testing-library/react";
import { MatchReturnState, MatchSearchState } from "@spawnite/engine/matches";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EndActions } from "../../../src/hud/results/EndActions";
import {
    EndButton,
    PrivateEndRole,
    readEndFooter,
} from "../../../src/hud/endFooter";
import { PartyReturn } from "../../../src/lobby/partyLeader";

function action<State extends string>(
    state: State,
    reason: string | null = null,
    { isPending = false, isEnabled = true, isCancelling = false } = {},
) {
    return {
        state,
        reason,
        isPending,
        isEnabled,
        isCancelling,
        press: vi.fn(),
    };
}

/** The clocks a case steps by hand: the timers and the press guard's own.
 *  The page's frames stay real, since Motion waits for good on one a fake
 *  clock never sends. */
const heldClocks = ["setTimeout", "clearTimeout", "performance"] as const;
afterEach(() => {
    vi.useRealTimers();
});

function ResultsRoot({ children }: { children: ReactNode }) {
    return <div className="ss-res">{children}</div>;
}

type FooterProps = Omit<Parameters<typeof EndActions>[0], "side">;
type Button = readonly [label: string, isEnabled: boolean];

interface FooterView {
    search?: { line: string; cancel: Button | null } | null;
    countdown: string | null;
    status: string | null;
    buttons: readonly Button[];
}

function readButtons(root: Element | null): Button[] {
    return root
        ? within(root as HTMLElement)
              .queryAllByRole("button")
              .map((button) => [
                  button.querySelector(".ss-k-label, .ss-k-main-label")
                      ?.textContent ?? "",
                  !button.hasAttribute("disabled"),
              ])
        : [];
}

function readView(container: HTMLElement): FooterView {
    const search = container.querySelector(".ss-strip");
    return {
        search: search
            ? {
                  line:
                      search.querySelector(".ss-strip-head")?.textContent ?? "",
                  cancel: readButtons(search)[0] ?? null,
              }
            : null,
        countdown:
            container.querySelector(".ss-res-countdown")?.textContent || null,
        status: container.querySelector(".ss-res-note")?.textContent || null,
        buttons: readButtons(container.querySelector(".ss-res-buttons")),
    };
}

function checkFooter(props: FooterProps, expected: FooterView) {
    const { container } = render(<EndActions {...props} side={null} />);
    expect(readView(container)).toEqual({ search: null, ...expected });
}

const goingHome = "Heading back to your lobby…";

const returns = [
    {
        name: "idle",
        backToLobby: action(MatchReturnState.Idle),
        countdownBefore: "Back to the lobby in 2 s",
        statusBefore: null,
        statusAfter: goingHome,
        canSearchBefore: true,
        canReturnBefore: true,
        canReturnAfter: false,
    },
    {
        name: "returning",
        backToLobby: action(
            MatchReturnState.Returning,
            "Taking you back to the lobby.",
            { isPending: true, isEnabled: false },
        ),
        countdownBefore: null,
        statusBefore: "Taking you back to the lobby.",
        statusAfter: "Taking you back to the lobby.",
        canSearchBefore: false,
        canReturnBefore: false,
        canReturnAfter: false,
    },
    {
        name: "refused",
        backToLobby: action(
            MatchReturnState.Refused,
            "Couldn't return to the lobby.",
        ),
        countdownBefore: null,
        statusBefore: "Couldn't return to the lobby. Try again.",
        statusAfter: "Couldn't return to the lobby. Try again.",
        canSearchBefore: true,
        canReturnBefore: true,
        canReturnAfter: true,
    },
    {
        name: "unconfirmed",
        backToLobby: action(
            MatchReturnState.Unconfirmed,
            "Couldn't confirm the return.",
        ),
        countdownBefore: null,
        statusBefore: "Couldn't confirm the return. Try again.",
        statusAfter: "Couldn't confirm the return. Try again.",
        canSearchBefore: true,
        canReturnBefore: true,
        canReturnAfter: true,
    },
] as const;

const times = [
    { when: "before", secondsLeft: 2 },
    { when: "after", secondsLeft: 0 },
] as const;

const searchAvailability = [
    { choice: "offered", isOffered: true },
    { choice: "absent", isOffered: false },
] as const;

it.each(
    returns.flatMap((row) =>
        times.flatMap((time) =>
            searchAvailability.map((choice) => ({
                ...row,
                ...time,
                ...choice,
            })),
        ),
    ),
)(
    "shows the $name queue return $when the deadline with Play again $choice",
    (row) => {
        const before = row.when === "before";
        //  A queue match keeps Play again in its place, closed, where the
        //  hook withdraws it.
        const buttons: Button[] = [
            ["Play again", row.isOffered && before && row.canSearchBefore],
        ];
        buttons.push([
            "Back to lobby",
            before ? row.canReturnBefore : row.canReturnAfter,
        ]);
        checkFooter(
            {
                isInPlace: false,
                secondsLeft: row.secondsLeft,
                backToLobby: row.backToLobby,
                playAgain: row.isOffered
                    ? action(MatchSearchState.NotSearching, null, {
                          isEnabled: row.canSearchBefore,
                      })
                    : null,
            },
            {
                countdown: before ? row.countdownBefore : null,
                status: before ? row.statusBefore : row.statusAfter,
                buttons,
            },
        );
    },
);

const liveSearches = [
    {
        search: "searching",
        playAgain: action(MatchSearchState.Searching),
        line: "Searching · Quick Play 0:08",
        cancel: ["Cancel search", true],
        canReturn: true,
    },
    {
        search: "cancelling",
        playAgain: action(MatchSearchState.Searching, null, {
            isPending: true,
            isCancelling: true,
        }),
        line: "Cancelling…",
        cancel: ["Cancel search", false],
        canReturn: true,
    },
    {
        //  The engine's hook reads a start on its way as searching,
        //  pending and not cancelling.
        search: "starting",
        playAgain: action(MatchSearchState.Searching, null, {
            isPending: true,
        }),
        line: "Starting search…",
        cancel: ["Cancel search", false],
        canReturn: true,
    },
    {
        search: "found",
        playAgain: action(MatchSearchState.Found, null, { isEnabled: false }),
        line: "Match found",
        cancel: null,
        canReturn: false,
    },
] as const;

it.each(
    liveSearches.flatMap((search) =>
        returns.flatMap((row) =>
            times.map((time) => ({ ...search, ...row, ...time })),
        ),
    ),
)("shows $search with a $name queue return $when the deadline", (row) => {
    const canReturn = row.canReturn && row.canReturnBefore;
    checkFooter(
        {
            isInPlace: false,
            secondsLeft: row.secondsLeft,
            playAgain: row.playAgain,
            backToLobby: { ...row.backToLobby, isEnabled: canReturn },
            modeName: "Quick Play",
            searchSeconds: 8,
        },
        {
            search: { line: row.line, cancel: row.cancel },
            countdown: null,
            status: row.statusBefore,
            buttons: [
                ["Play again", false],
                ["Back to lobby", canReturn],
            ],
        },
    );
});

it("shows a refused cancel's line under the buttons, Cancel still at the top", () => {
    checkFooter(
        {
            isInPlace: false,
            secondsLeft: 0,
            playAgain: action(
                MatchSearchState.Searching,
                "Couldn't cancel the search. Try again.",
            ),
            backToLobby: action(MatchReturnState.Idle),
            modeName: "Ranked",
            searchSeconds: 75,
        },
        {
            search: {
                line: "Searching · Ranked 1:15",
                cancel: ["Cancel search", true],
            },
            countdown: null,
            status: "Couldn't cancel the search. Try again.",
            buttons: [
                ["Play again", false],
                ["Back to lobby", true],
            ],
        },
    );
});

it.each([
    {
        when: "before",
        secondsLeft: 2,
        countdown: "Back to the lobby in 2 s",
        status: "Search cancelled.",
        enabled: true,
    },
    {
        when: "after",
        secondsLeft: 0,
        countdown: null,
        status: goingHome,
        enabled: false,
    },
])("shows a settled cancel $when the queue deadline", (row) => {
    checkFooter(
        {
            isInPlace: false,
            secondsLeft: row.secondsLeft,
            playAgain: action(MatchSearchState.Cancelled, "Search cancelled."),
            backToLobby: action(MatchReturnState.Idle),
        },
        {
            countdown: row.countdown,
            status: row.status,
            buttons: [
                ["Play again", row.enabled],
                ["Back to lobby", row.enabled],
            ],
        },
    );
});

it("keeps Play again in its place, closed, when a late cancel withdraws it", () => {
    const props = {
        isInPlace: false,
        secondsLeft: 0,
        side: null,
        backToLobby: action(MatchReturnState.Idle),
        modeName: "Quick Play",
    };
    const { container, rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, null, {
                isPending: true,
                isEnabled: false,
                isCancelling: true,
            })}
        />,
    );
    expect(readView(container)).toEqual({
        search: { line: "Cancelling…", cancel: ["Cancel search", false] },
        countdown: null,
        status: null,
        buttons: [
            ["Play again", false],
            ["Back to lobby", true],
        ],
    });
    rerender(<EndActions {...props} playAgain={null} />);
    expect(readView(container)).toEqual({
        search: null,
        countdown: null,
        status: goingHome,
        buttons: [
            ["Play again", false],
            ["Back to lobby", false],
        ],
    });
});

it.each([
    {
        when: "before",
        secondsLeft: 2,
        countdown: "Back to the lobby in 2 s",
        enabled: true,
    },
    { when: "after", secondsLeft: 0, countdown: null, enabled: false },
])("uses queue timing $when expiry with Back to lobby absent", (row) => {
    checkFooter(
        {
            isInPlace: false,
            secondsLeft: row.secondsLeft,
            playAgain: action(MatchSearchState.NotSearching),
            backToLobby: null,
        },
        {
            countdown: row.countdown,
            status: null,
            buttons: [["Play again", row.enabled]],
        },
    );
});

const inPlacePlayers = [
    {
        player: "the leader",
        isInPlace: true,
        backToLobby: action(MatchReturnState.Idle),
        countdown: "Back to the lobby in 2 s",
        status: null,
        buttons: [["Back to lobby", true]],
    },
    {
        player: "the leader leaving",
        isInPlace: true,
        backToLobby: action(MatchReturnState.Idle, null, { isPending: true }),
        countdown: "Back to the lobby in 2 s",
        status: null,
        buttons: [["Back to lobby", false]],
    },
    {
        player: "a player returning to free practice",
        isInPlace: undefined,
        backToLobby: null,
        countdown: "Free play in 2 s",
        status: null,
        buttons: [],
    },
] as const;

it.each([
    ...inPlacePlayers.flatMap((player) =>
        times.map((time) => ({ ...player, ...time })),
    ),
    {
        player: "a private match member",
        when: "without",
        isInPlace: true,
        secondsLeft: null,
        backToLobby: action(MatchReturnState.Idle),
        countdown: null,
        status: null,
        buttons: [["Back to lobby", true]] as const,
    },
])("shows in-place results to $player $when the deadline", (row) => {
    checkFooter(
        {
            isInPlace: row.isInPlace,
            secondsLeft: row.secondsLeft,
            playAgain: null,
            backToLobby: row.backToLobby,
        },
        {
            countdown: row.when === "before" ? row.countdown : null,
            status: row.status,
            buttons: row.buttons,
        },
    );
});

it.each([
    {
        leader: "Alice",
        before: "Alice takes the party back to the lobby in 2 s",
        after: "Alice takes the party back to the lobby.",
    },
    {
        leader: "",
        before: "The leader takes the party back to the lobby in 2 s",
        after: "The leader takes the party back to the lobby.",
    },
])(
    "tells a member on the lobby's own court who takes the party back, with no button that does nothing ($leader)",
    (row) => {
        checkFooter(
            {
                isInPlace: true,
                secondsLeft: 2,
                playAgain: null,
                backToLobby: null,
                takenBackBy: row.leader,
            },
            { countdown: row.before, status: null, buttons: [] },
        );
        cleanup();
        checkFooter(
            {
                isInPlace: true,
                secondsLeft: 0,
                playAgain: null,
                backToLobby: null,
                takenBackBy: row.leader,
            },
            { countdown: null, status: row.after, buttons: [] },
        );
    },
);

const privateRoles = [
    {
        role: PrivateEndRole.Leader,
        countdown: null,
        status: null,
        buttons: [
            ["Play again", true],
            ["Back to setup", true],
            ["Back to lobby", true],
        ],
    },
    {
        role: PrivateEndRole.LeaderWhoLeft,
        countdown: "You left. Play again is for the players who stayed.",
        status: null,
        buttons: [
            ["Play again", true],
            ["Back to setup", true],
            ["Back to lobby", true],
        ],
    },
    {
        role: PrivateEndRole.Member,
        countdown: "Waiting for Jamie to play again or leave",
        status: null,
        buttons: [
            ["Play again", false],
            ["Back to party lobby", true],
        ],
    },
] as const;

it.each(privateRoles)(
    "shows the private match's untimed results to the $role",
    (row) => {
        checkFooter(
            {
                isInPlace: true,
                secondsLeft: null,
                playAgain: null,
                backToLobby: null,
                privateMatch: {
                    role: row.role,
                    leaderName: "Jamie",
                    rematch: action("rematch"),
                    backToLobby: action("back-to-lobby"),
                    leave: action("leave"),
                    leaveAsk: null,
                },
            },
            {
                countdown: row.countdown,
                status: row.status,
                buttons: row.buttons,
            },
        );
    },
);

it("focuses Back to party lobby for a member, with Leave party beside it", () => {
    vi.useFakeTimers({ toFake: [...heldClocks] });
    const leaveResult = action("leave");
    const { container } = render(
        <EndActions
            isInPlace
            secondsLeft={null}
            playAgain={null}
            backToLobby={null}
            side={null}
            privateMatch={{
                role: PrivateEndRole.Member,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: leaveResult,
                leaveParty: action("leave-party"),
                leaveAsk: null,
            }}
        />,
        { wrapper: ResultsRoot },
    );
    expect(readView(container)).toEqual({
        search: null,
        countdown: "Waiting for Jamie to play again or leave",
        status: null,
        buttons: [
            ["Play again", false],
            ["Back to party lobby", true],
            ["Leave party", true],
        ],
    });
    const back = within(container).getByRole("button", {
        name: "Back to party lobby",
    });
    expect(document.activeElement).toBe(back);
    // A last jump or boost must not opt a member out of the rematch.
    act(() => back.click());
    expect(leaveResult.press).not.toHaveBeenCalled();
    act(() => {
        vi.advanceTimersByTime(500);
    });
    act(() => back.click());
    expect(leaveResult.press).toHaveBeenCalledTimes(1);
    for (const code of ["Enter", "NumpadEnter", "Space"]) {
        // A repeat from the rally must not click Back or arm it for Space up.
        const key = { code, bubbles: true, cancelable: true };
        expect(
            back.dispatchEvent(
                new KeyboardEvent("keydown", { ...key, repeat: true }),
            ),
        ).toBe(false);
        back.dispatchEvent(new KeyboardEvent("keyup", key));
        expect(back.dispatchEvent(new KeyboardEvent("keydown", key))).toBe(
            true,
        );
        back.dispatchEvent(new KeyboardEvent("keyup", key));
    }
    const leave = within(container).getByRole("button", {
        name: "Leave party",
    });
    act(() => {
        leave.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    expect(document.activeElement).toBe(leave);
});

it("moves a leader's focus to the results button under the pointer", () => {
    const { container } = render(
        <EndActions
            isInPlace
            secondsLeft={null}
            playAgain={null}
            backToLobby={null}
            side={null}
            privateMatch={{
                role: PrivateEndRole.Leader,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: action("leave"),
                leaveAsk: null,
            }}
        />,
    );
    const back = within(container).getByRole("button", {
        name: "Back to setup",
    });
    act(() => {
        back.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });
    expect(document.activeElement).toBe(back);
});

it.each([
    {
        role: PrivateEndRole.Leader,
        labels: ["Play again", "Back to setup", "Back to lobby"],
    },
    {
        role: PrivateEndRole.Member,
        labels: ["Play again", "Back to party lobby", "Leave party"],
    },
])(
    "names each of the $role's results buttons alone, with no line under it",
    ({ role, labels }) => {
        const { container } = render(
            <EndActions
                isInPlace
                secondsLeft={null}
                playAgain={null}
                backToLobby={null}
                side={null}
                privateMatch={{
                    role,
                    leaderName: "Jamie",
                    rematch: action("rematch"),
                    backToLobby: action("back-to-lobby"),
                    leave: action("leave"),
                    leaveParty: action("leave-party"),
                    leaveAsk: null,
                }}
            />,
        );
        const shown = Array.from(
            container.querySelectorAll(".ss-res-buttons .ss-res-button"),
        );
        expect(
            shown.map(
                (button) =>
                    button.querySelector(".ss-k-label, .ss-k-main-label")
                        ?.textContent,
            ),
        ).toEqual(labels);
        expect(
            container.querySelector(".ss-res-buttons .ss-k-line"),
        ).toBeNull();
        for (const label of labels)
            expect(
                within(container).getByRole("button", { name: label }),
            ).toBeTruthy();
    },
);

it("never offers the leader Leave party on the results", () => {
    for (const role of [PrivateEndRole.Leader, PrivateEndRole.LeaderWhoLeft])
        expect(
            readEndFooter({
                isInPlace: true,
                secondsLeft: null,
                playAgain: null,
                backToLobby: null,
                privateMatch: {
                    role,
                    leaderName: "Jamie",
                    rematch: action("rematch"),
                    backToLobby: action("back-to-lobby"),
                    leave: action("leave"),
                    leaveParty: action("leave-party"),
                    leaveAsk: null,
                },
            }).buttons.map((button) => button.key),
        ).not.toContain(EndButton.LeaveParty);
});

it("closes the leader's buttons in place while one is on its way", () => {
    checkFooter(
        {
            isInPlace: true,
            secondsLeft: null,
            playAgain: null,
            backToLobby: null,
            privateMatch: {
                role: PrivateEndRole.Leader,
                leaderName: "Jamie",
                rematch: action("rematch", null, { isPending: true }),
                backToLobby: action("back-to-lobby", null, {
                    isEnabled: false,
                }),
                leave: action("leave", null, { isEnabled: false }),
                leaveAsk: null,
            },
        },
        {
            countdown: null,
            status: null,
            buttons: [
                ["Play again", false],
                ["Back to setup", false],
                ["Back to lobby", false],
            ],
        },
    );
});

it.each([
    {
        name: "a running search before the deadline shows its status alone",
        playAgain: action(MatchSearchState.Searching),
        backToLobby: action(MatchReturnState.Idle),
        secondsLeft: 4,
        detail: "",
    },
    {
        name: "a running search past the deadline shows its status alone",
        playAgain: action(MatchSearchState.Searching),
        backToLobby: action(MatchReturnState.Idle),
        secondsLeft: 0,
        detail: "",
    },
    ...[
        action(MatchReturnState.Refused, "Couldn't return to the lobby."),
        action(MatchReturnState.Unconfirmed, "Couldn't confirm the return."),
        action(MatchReturnState.Idle, null, { isPending: true }),
    ].map((backToLobby) => ({
        name: `a running search past the deadline after a ${backToLobby.state}${backToLobby.isPending ? " pending" : ""} return shows its status alone`,
        playAgain: action(MatchSearchState.Searching),
        backToLobby,
        secondsLeft: 0,
        detail: "",
    })),
    {
        name: "a cancel on its way says nothing under its verb",
        playAgain: action(MatchSearchState.Searching, null, {
            isPending: true,
            isCancelling: true,
        }),
        backToLobby: action(MatchReturnState.Idle),
        secondsLeft: 4,
        detail: "",
    },
    {
        name: "a start on its way says nothing under its verb",
        playAgain: action(MatchSearchState.Searching, null, {
            isPending: true,
        }),
        backToLobby: action(MatchReturnState.Idle),
        secondsLeft: 4,
        detail: "",
    },
])("$name", ({ playAgain, backToLobby, secondsLeft, detail }) => {
    const { container } = render(
        <EndActions
            isInPlace={false}
            secondsLeft={secondsLeft}
            playAgain={playAgain}
            backToLobby={backToLobby}
            modeName="Quick Play"
            searchSeconds={8}
            side={null}
        />,
    );
    expect(container.querySelector(".ss-strip-line")?.textContent ?? "").toBe(
        detail,
    );
});

it.each([
    {
        name: "the leader's Back to lobby says it takes the party",
        partyReturn: PartyReturn.Offered,
        backToLobby: action(MatchReturnState.Idle),
        label: "Take party to lobby",
        status: null,
    },
    {
        name: "the leader reads the party on its way after the press",
        partyReturn: PartyReturn.Taking,
        backToLobby: returns[1].backToLobby,
        label: "Take party to lobby",
        status: "Taking the party back to the lobby.",
    },
    {
        name: "the leader the timer returns reads that they go alone",
        partyReturn: PartyReturn.Offered,
        backToLobby: returns[1].backToLobby,
        label: "Take party to lobby",
        status: "Taking you back to the lobby.",
    },
    {
        name: "a leader whose return is refused can press again for the party",
        partyReturn: PartyReturn.Offered,
        backToLobby: returns[2].backToLobby,
        label: "Take party to lobby",
        status: "Couldn't return to the lobby. Try again.",
    },
    {
        name: "a member taken along reads who takes them",
        partyReturn: PartyReturn.TakenAlong,
        backToLobby: returns[1].backToLobby,
        label: "Back to lobby",
        status: "Ada is taking the party back to the lobby.",
    },
    {
        name: "a member the platform refused keeps their own Back to lobby",
        partyReturn: PartyReturn.TakenAlong,
        backToLobby: returns[2].backToLobby,
        label: "Back to lobby",
        status: "Couldn't return to the lobby. Try again.",
    },
    {
        name: "a member's own press reads as their own",
        partyReturn: PartyReturn.None,
        backToLobby: returns[1].backToLobby,
        label: "Back to lobby",
        status: "Taking you back to the lobby.",
    },
])("$name", ({ partyReturn, backToLobby, label, status }) => {
    const footer = readEndFooter({
        isInPlace: false,
        secondsLeft: 12,
        playAgain: action(MatchSearchState.NotSearching),
        backToLobby,
        partyReturn,
        partyLeaderName: "Ada",
    });
    expect(footer.buttons[1]?.label).toBe(label);
    expect(footer.status).toBe(status);
});

it.each([
    {
        name: "the lobby court's lone Back to lobby is the main plate",
        props: {
            isInPlace: true,
            secondsLeft: 21,
            playAgain: null,
            backToLobby: action(MatchReturnState.Idle),
        },
        main: [["Back to lobby", true]],
    },
    {
        name: "Play again is the way on",
        props: {
            isInPlace: false,
            secondsLeft: 4,
            playAgain: action(MatchSearchState.NotSearching),
            backToLobby: action(MatchReturnState.Idle),
        },
        main: [["Play again", true]],
    },
    {
        name: "a live search keeps Play again as the locked main button",
        props: {
            isInPlace: false,
            secondsLeft: 4,
            playAgain: action(MatchSearchState.Searching),
            backToLobby: action(MatchReturnState.Idle),
        },
        main: [["Play again", false]],
    },
    {
        name: "a private member's Back is never the main button",
        props: {
            isInPlace: true,
            secondsLeft: null,
            playAgain: null,
            backToLobby: null,
            privateMatch: {
                role: PrivateEndRole.Member,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: action("leave"),
                leaveAsk: null,
            },
        },
        main: [["Play again", false]],
    },
    {
        name: "a private leader's Play again is the way on",
        props: {
            isInPlace: true,
            secondsLeft: null,
            playAgain: null,
            backToLobby: null,
            privateMatch: {
                role: PrivateEndRole.Leader,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: action("leave"),
                leaveAsk: null,
            },
        },
        main: [["Play again", true]],
    },
] as const)("$name", ({ props, main }) => {
    const { container } = render(<EndActions {...props} side={null} />);
    //  The way on keeps one main button in place, busy while it cannot be
    //  pressed, and every way back beside it is a quiet one.
    expect(
        Array.from(
            container.querySelectorAll<HTMLButtonElement>(
                ".ss-res-buttons .ss-k-main",
            ),
            (button) => [
                button.querySelector(".ss-k-main-label")?.textContent,
                !button.disabled,
            ],
        ),
    ).toEqual(main);
});

it("keeps the focus off Back to lobby while a pressed Play again starts", () => {
    vi.useFakeTimers({ toFake: [...heldClocks] });
    const props = {
        isInPlace: false,
        secondsLeft: 4,
        backToLobby: action(MatchReturnState.Idle),
        modeName: "Quick Play",
        searchSeconds: 0,
    };
    //  The focus hook finds its buttons under the results' root.
    const { container, rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.NotSearching)}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    expect(
        document.activeElement?.querySelector(".ss-k-label, .ss-k-main-label")
            ?.textContent,
    ).toBe("Play again");
    const back = container.querySelector(".ss-res-buttons .is-back-to-lobby");
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, null, {
                isPending: true,
            })}
            side={null}
        />,
    );
    expect(document.activeElement).not.toBe(back);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
            side={null}
        />,
    );
    expect(document.activeElement).not.toBe(back);
    act(() => {
        vi.advanceTimersByTime(600);
    });
    expect(document.activeElement).toBe(
        container.querySelector(".ss-strip button"),
    );
});

it("offers no Select hint when nothing can be selected", () => {
    const { container } = render(
        <EndActions
            isInPlace={false}
            secondsLeft={4}
            playAgain={action(MatchSearchState.Found, null, {
                isEnabled: false,
            })}
            backToLobby={{ ...action(MatchReturnState.Idle), isEnabled: false }}
            side={null}
        />,
    );
    expect(container.querySelector(".ss-strip button")).toBeNull();
});

it("keeps the ring on a pressed Play again while its start is on its way, then hands it to Cancel", () => {
    vi.useFakeTimers({ toFake: [...heldClocks] });
    const props = {
        isInPlace: false,
        secondsLeft: 4,
        backToLobby: action(MatchReturnState.Idle),
        modeName: "Quick Play",
        searchSeconds: 0,
    };
    const { container, rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.NotSearching)}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    const parked = () =>
        Array.from(
            container.querySelectorAll(".is-parked"),
            (button) =>
                button.querySelector(".ss-k-label, .ss-k-main-label")
                    ?.textContent,
        );
    expect(parked()).toEqual([]);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, null, {
                isPending: true,
            })}
            side={null}
        />,
    );
    //  Closed, it holds the ring: a pad player sees where the focus waits.
    expect(parked()).toEqual(["Play again"]);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
            side={null}
        />,
    );
    //  It keeps the ring a moment after the search opens, then hands it on.
    expect(parked()).toEqual(["Play again"]);
    act(() => {
        vi.advanceTimersByTime(600);
    });
    expect(parked()).toEqual([]);
    expect(document.activeElement).toBe(
        container.querySelector(".ss-strip button"),
    );
});

it("keeps the ring on Cancel while the cancel is on its way", () => {
    const props = {
        isInPlace: false,
        secondsLeft: 4,
        backToLobby: action(MatchReturnState.Idle),
        modeName: "Quick Play",
        searchSeconds: 12,
    };
    const { container, rerender } = render(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching)}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    const cancel = container.querySelector(".ss-strip button");
    expect(document.activeElement).toBe(cancel);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, null, {
                isPending: true,
                isCancelling: true,
            })}
            side={null}
        />,
    );
    expect(cancel?.classList.contains("is-parked")).toBe(true);
    expect(container.querySelectorAll(".is-parked")).toHaveLength(1);
});

it("keeps Select on the main action and centers quiet labels without a cap", () => {
    const { container } = render(
        <EndActions
            isInPlace={false}
            secondsLeft={4}
            playAgain={action(MatchSearchState.NotSearching)}
            backToLobby={action(MatchReturnState.Idle)}
            modeName="Quick Play"
            searchSeconds={0}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    const buttons = Array.from(
        container.querySelectorAll<HTMLButtonElement>(".ss-res-buttons button"),
    );
    expect(
        buttons.map(
            (button) =>
                button.querySelector(".ss-k-label, .ss-k-main-label")
                    ?.textContent,
        ),
    ).toEqual(["Play again", "Back to lobby"]);
    expect(
        buttons.map(
            (button) =>
                button.querySelector(".ss-k-confirm .ss-glyph") !== null,
        ),
    ).toEqual([true, false]);
    expect(document.activeElement).toBe(buttons[0]);
    act(() => buttons[1]?.focus());
    expect(document.activeElement).toBe(buttons[1]);
});

it("puts the shortcut on the only Cancel and locks Play again", () => {
    const { container } = render(
        <EndActions
            isInPlace={false}
            secondsLeft={4}
            playAgain={action(MatchSearchState.Searching)}
            backToLobby={action(MatchReturnState.Idle)}
            side={null}
        />,
        { wrapper: ResultsRoot },
    );
    expect(document.activeElement?.textContent).toContain("Cancel");
    expect(document.activeElement?.querySelector("kbd")?.textContent).toBe("X");
    expect(container.querySelector(".is-play-again .ss-k-lock")).toBeTruthy();
    expect(container.querySelectorAll(".ss-strip button")).toHaveLength(1);
});

it("gives Match found the status slot's own look", () => {
    const { container } = render(
        <EndActions
            isInPlace={false}
            secondsLeft={4}
            playAgain={action(MatchSearchState.Found, null, {
                isEnabled: false,
            })}
            backToLobby={{ ...action(MatchReturnState.Idle), isEnabled: false }}
            side={null}
        />,
    );
    expect(container.querySelector(".ss-strip.is-found")).not.toBeNull();
});

it("rests the focus on a pressed Play again a moment before Cancel, so a fast second Select starts nothing and cancels nothing", () => {
    vi.useFakeTimers({ toFake: [...heldClocks] });
    const props = {
        isInPlace: false,
        secondsLeft: 4,
        backToLobby: action(MatchReturnState.Idle),
        modeName: "Quick Play",
        searchSeconds: 0,
        side: null,
    };
    const idle = action(MatchSearchState.NotSearching);
    const { container, rerender } = render(
        <EndActions {...props} playAgain={idle} />,
        { wrapper: ResultsRoot },
    );
    const playAgain = container.querySelector<HTMLButtonElement>(
        ".ss-res-buttons .is-play-again",
    );
    expect(document.activeElement).toBe(playAgain);
    act(() => {
        vi.advanceTimersByTime(500);
    });
    act(() => playAgain?.click());
    expect(idle.press).toHaveBeenCalledTimes(1);
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, null, {
                isPending: true,
            })}
        />,
    );
    const searching = action(MatchSearchState.Searching);
    rerender(<EndActions {...props} playAgain={searching} />);
    const cancel =
        container.querySelector<HTMLButtonElement>(".ss-strip button");
    //  The second press of a double Enter finds no open control.
    const active = document.activeElement;
    expect(active).not.toBe(cancel);
    expect(active instanceof HTMLButtonElement && !active.disabled).toBe(false);
    //  A deliberate click on Cancel works meanwhile.
    act(() => cancel?.click());
    expect(searching.press).toHaveBeenCalledTimes(1);
    act(() => {
        vi.advanceTimersByTime(600);
    });
    expect(document.activeElement).toBe(cancel);
    //  A Cancel that closes under the focus and reopens takes it back
    //  at once.
    rerender(
        <EndActions
            {...props}
            playAgain={action(MatchSearchState.Searching, null, {
                isPending: true,
                isCancelling: true,
            })}
        />,
    );
    const reopened = action(MatchSearchState.Searching);
    rerender(<EndActions {...props} playAgain={reopened} />);
    expect(document.activeElement).toBe(cancel);
    act(() => cancel?.click());
    expect(reopened.press).toHaveBeenCalledTimes(1);
});

it.each([
    {
        name: "a member's wait on the leader",
        props: {
            isInPlace: true,
            secondsLeft: null,
            playAgain: null,
            backToLobby: null,
            privateMatch: {
                role: PrivateEndRole.Member,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: action("leave"),
                leaveAsk: null,
            },
        },
        status: "Waiting for Jamie to play again or leave",
        hasRing: true,
    },
    {
        name: "a queue match's timed return",
        props: {
            isInPlace: false,
            secondsLeft: 4,
            playAgain: action(MatchSearchState.NotSearching),
            backToLobby: action(MatchReturnState.Idle),
        },
        status: "Back to the lobby in 4 s",
        hasRing: true,
    },
    {
        name: "the note to a leader who left, which waits on nothing",
        props: {
            isInPlace: true,
            secondsLeft: null,
            playAgain: null,
            backToLobby: null,
            privateMatch: {
                role: PrivateEndRole.LeaderWhoLeft,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: action("leave"),
                leaveAsk: null,
            },
        },
        status: "You left. Play again is for the players who stayed.",
        hasRing: false,
    },
] as const)(
    "draws the waiting ring before $name only where it waits",
    ({ props, status, hasRing }) => {
        const { container } = render(<EndActions {...props} side={null} />);
        const countdown = container.querySelector(".ss-res-countdown");
        if (!countdown) throw new Error("The results drew no status.");
        expect(countdown.textContent).toBe(status);
        expect(countdown.querySelector(".ss-res-ring") !== null).toBe(hasRing);
    },
);

it.each([
    {
        name: "a queue match's Play again",
        props: {
            isInPlace: false,
            secondsLeft: 4,
            playAgain: action(MatchSearchState.NotSearching),
            backToLobby: action(MatchReturnState.Idle),
        },
        isCompact: false,
    },
    {
        name: "the lobby court's lone Back to lobby",
        props: {
            isInPlace: true,
            secondsLeft: 21,
            playAgain: null,
            backToLobby: action(MatchReturnState.Idle),
        },
        isCompact: false,
    },
    {
        name: "a queue match's Play again the room withdrew",
        props: {
            isInPlace: false,
            secondsLeft: 0,
            playAgain: null,
            backToLobby: action(MatchReturnState.Idle),
        },
        isCompact: false,
    },
    {
        name: "a private member's closed slot for the leader's Play again",
        props: {
            isInPlace: true,
            secondsLeft: null,
            playAgain: null,
            backToLobby: null,
            privateMatch: {
                role: PrivateEndRole.Member,
                leaderName: "Jamie",
                rematch: action("rematch"),
                backToLobby: action("back-to-lobby"),
                leave: action("leave"),
                leaveAsk: null,
            },
        },
        isCompact: true,
    },
] as const)("draws $name at its size", ({ props, isCompact }) => {
    //  The way on is the kit's full plate, and keeps its size while the
    //  room withdraws it. A member's slot for the leader's press stays
    //  compact, so it never outweighs the member's own way back.
    const { container } = render(<EndActions {...props} side={null} />);
    const main = container.querySelector(".ss-res-buttons .ss-k-main");
    expect(main?.classList.contains("is-compact")).toBe(isCompact);
});
