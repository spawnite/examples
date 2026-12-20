// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { privateWords } from "../../../src/lobby/homeContent";
import { menuWords } from "../../../src/lobby/menuContent";
import { PartyRole } from "../../../src/lobby/partyRole";
import { MenuScreen } from "../../../src/lobby/useLobbyMenu";

//  The party's controls and the page's one ask, with the room's kick
//  destination taken as in: the engine menu's items and the ask draw in
//  place, and the page's party, the app's and the room's
//  answers are the test's to set.
/** The room's answer the test hands back to each press. */
interface HeldAnswer {
    status: string;
    reason: string | undefined;
}
const held = vi.hoisted(() => ({
    role: "leader" as string,
    members: ["ada", "me", "bo", "cy"],
    answer: { status: "accepted", reason: undefined } as HeldAnswer,
    sent: [] as { name: unknown; payload: unknown }[],
    leaveToHome: vi.fn((): Promise<string> => Promise.resolve("leaving")),
    hasRoster: false,
    isLinked: true,
    isPrivateRoom: true,
}));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    /** Draws its children a commit after the one that renders it, as the
     *  engine's Hud hands them to the page's own React root. */
    const Carried = ({ children }: { children: ReactNode }) => {
        const [drawn, setDrawn] = useState(children);
        useLayoutEffect(() => setDrawn(children), [children]);
        return drawn;
    };
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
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
                <div role="dialog" aria-label={title}>
                    <Carried>{children}</Carried>
                </div>
            ) : null,
        MenuItem: ({
            label,
            onPress,
        }: {
            label: string;
            onPress: () => void;
        }) => (
            <button type="button" role="menuitem" onClick={onPress}>
                {label}
            </button>
        ),
        useWorld: () => ({}),
        usePlayer: () => "me",
        useQueryFirst: () => undefined,
        useTrait: () => undefined,
        useRoom: (select: (state: { status: string }) => unknown) =>
            select({
                status: held.isLinked
                    ? engine.RoomStatus.Joined
                    : engine.RoomStatus.Closed,
            }),
        leaveToHome: held.leaveToHome,
        usePrivateRoom: () =>
            held.isPrivateRoom
                ? {
                      leaderPlayerId: held.role === "leader" ? "me" : "ada",
                      members: held.hasRoster
                          ? held.members.map((playerId) => ({
                                playerId,
                                isAway: false,
                            }))
                          : null,
                  }
                : null,
    };
});
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    isPlayer: () => true,
    readPlayerId: (player: string) => player.replace("seat-", ""),
    readPlayers: () => held.members.map((id) => `seat-${id}`),
    readPartyId: () => "party-1",
    readPartyMemberIds: () => held.members,
    //  Ada leads a member's party, and nobody a page's with no role.
    readPartyLeaderId: () =>
        held.role === "leader" ? "me" : held.role === "member" ? "ada" : null,
    sendCommand: (_world: unknown, name: unknown, payload: unknown) => {
        held.sent.push({ name, payload });
        return Promise.resolve(held.answer);
    },
}));
vi.mock("@spawnite/engine/parties", () => ({
    useParty: () => ({ party: "party" }),
}));

const { LeavePartyItem } =
    await import("../../../src/hud/party/LeavePartyItem");
const { PartyAskHost, refusedAskSeconds } =
    await import("../../../src/hud/party/PartyAskHost");
const { RemoveButton } = await import("../../../src/hud/party/RemoveButton");
const { PartyAskKind, usePartyAsk } =
    await import("../../../src/hud/party/partyAsk");
const { lobbies, LobbyRefusal } = await import("../../../src/lobby/lobby");
const { LeaveAsk } = await import("../../../src/hud/private/LeaveAsk");

afterEach(() => {
    cleanup();
    usePartyAsk.setState({
        open: null,
        lock: null,
        context: null,
        dialogs: [],
    });
    held.role = PartyRole.Leader;
    held.members = ["ada", "me", "bo", "cy"];
    held.answer = { status: "accepted", reason: undefined };
    held.sent.length = 0;
    held.leaveToHome.mockReset();
    held.hasRoster = false;
    held.isLinked = true;
    held.isPrivateRoom = true;
});

/** The lobby's menu's party controls and host on `screen`. */
function Lobby({
    screen = MenuScreen.PrivateSetup,
    isMatchOver = false,
    children,
}: {
    screen?: MenuScreen;
    isMatchOver?: boolean;
    children?: ReactNode;
}) {
    return (
        <>
            <LeavePartyItem />
            <PartyAskHost screen={screen} isMatchOver={isMatchOver} />
            {children}
        </>
    );
}

const removeOf = (name: string) =>
    screen.queryByRole("button", { name: `${menuWords.remove} ${name}` });
const menuItem = (name: string) =>
    act(() => screen.getByRole("menuitem", { name }).click());
const press = (name: string) =>
    act(async () =>
        within(screen.getByRole("dialog"))
            .getByRole("button", { name })
            .click(),
    );

it.each([PartyRole.Leader, PartyRole.Member])(
    "keeps Leave party in the menu for a hosted %s",
    (role) => {
        held.role = role;
        held.hasRoster = true;
        render(<Lobby />);
        expect(
            screen.getByRole("menuitem", { name: privateWords.leaveParty }),
        ).toBeInTheDocument();
    },
);

describe("a member", () => {
    it.each([
        ["setup", MenuScreen.PrivateSetup, false],
        ["results", MenuScreen.None, true],
    ] as const)(
        "can stay on the private %s after the platform refuses a leave",
        async (_, page, isMatchOver) => {
            held.role = PartyRole.Member;
            held.hasRoster = true;
            let refuse: () => void;
            held.leaveToHome.mockReturnValueOnce(
                new Promise<string>((resolve) => {
                    refuse = () => resolve("unavailable");
                }),
            );
            render(<Lobby screen={page} isMatchOver={isMatchOver} />);
            act(() =>
                usePartyAsk
                    .getState()
                    .openAsk({ kind: PartyAskKind.LeaveParty }),
            );
            const leave = screen.getByRole("button", {
                name: privateWords.leaveParty,
            });
            act(() => leave.focus());
            await press(privateWords.leaveParty);
            expect(leave).toBeDisabled();
            expect(held.leaveToHome).toHaveBeenCalledOnce();
            await act(async () => refuse());
            expect(leave).toBeEnabled();
            expect(
                screen.getByRole("button", { name: privateWords.leaveNo }),
            ).toHaveFocus();
            await press(privateWords.leaveNo);
            expect(screen.queryByRole("dialog")).toBeNull();
            expect(held.sent).toEqual([]);
        },
    );

    it("is offered Leave party alone, which asks once with Stay focused", async () => {
        held.role = PartyRole.Member;
        render(
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
            </Lobby>,
        );
        expect(removeOf("Bo")).toBeNull();
        menuItem(privateWords.leaveParty);
        const ask = screen.getByRole("dialog", {
            name: privateWords.leavePartyAsk,
        });
        expect(within(ask).getByRole("button", { name: "Stay" })).toHaveFocus();
        expect(
            within(ask).getByText(privateWords.leavePartyDetail),
        ).toBeTruthy();
        expect(held.leaveToHome).not.toHaveBeenCalled();
        await press(privateWords.leaveParty);
        expect(held.leaveToHome).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["unavailable", privateWords.leavePartyUnavailable],
        ["already-home", privateWords.leavePartyHome],
    ])(
        "keeps the ask open with the reason, and Stay focused, each time the app answers %s",
        async (answer, line) => {
            held.role = PartyRole.Member;
            held.leaveToHome.mockResolvedValueOnce(answer);
            render(<Lobby />);
            menuItem(privateWords.leaveParty);
            const ask = within(screen.getByRole("dialog"));
            const leave = ask.getByRole("button", {
                name: privateWords.leaveParty,
            });
            const stay = ask.getByRole("button", {
                name: privateWords.leaveNo,
            });
            act(() => leave.focus());
            await press(privateWords.leaveParty);
            expect(screen.getByRole("dialog")).toBeTruthy();
            expect(screen.getByText(line)).toBeTruthy();
            expect(stay).toHaveFocus();
            //  The same refusal again, which changes nothing the ask draws.
            held.leaveToHome.mockResolvedValueOnce(answer);
            act(() => leave.focus());
            await press(privateWords.leaveParty);
            expect(stay).toHaveFocus();
        },
    );

    it("says a refused leave did not go through and to try again in a moment", () => {
        expect(privateWords.leavePartyUnavailable).toBe(
            "That didn't go through. Try again in a moment.",
        );
    });

    it.each([
        ["plays", MenuScreen.None, false],
        ["assembles", MenuScreen.Assembling, false],
        ["is over, on its results", MenuScreen.None, true],
        ["is none, on Home", MenuScreen.Menu, false],
    ] as const)(
        "closes a refused ask by itself only while a match runs, here where it %s",
        async (_, page, isMatchOver) => {
            vi.useFakeTimers();
            try {
                held.role = PartyRole.Member;
                held.leaveToHome.mockResolvedValueOnce("unavailable");
                render(<Lobby screen={page} isMatchOver={isMatchOver} />);
                menuItem(privateWords.leaveParty);
                await press(privateWords.leaveParty);
                expect(
                    screen.getByText(privateWords.leavePartyUnavailable),
                ).toBeTruthy();
                act(() => {
                    vi.advanceTimersByTime(refusedAskSeconds * 1000);
                });
                const isRunning = page !== MenuScreen.Menu && !isMatchOver;
                expect(screen.queryByRole("dialog") === null).toBe(isRunning);
            } finally {
                vi.useRealTimers();
            }
        },
    );

    it("keeps one ask however many places open it, as the setup's Leave party under the pad's Start menu", () => {
        held.role = PartyRole.Member;
        render(<Lobby />);
        act(() =>
            usePartyAsk.getState().openAsk({ kind: PartyAskKind.LeaveParty }),
        );
        menuItem(privateWords.leaveParty);
        expect(screen.getAllByRole("dialog")).toHaveLength(1);
    });

    it("closes the ask when the screen that opened it ends, as a Rematch, and opens no old ask later", () => {
        held.role = PartyRole.Member;
        const results = { screen: MenuScreen.None, isMatchOver: true };
        const { rerender } = render(<Lobby {...results} />);
        menuItem(privateWords.leaveParty);
        expect(screen.getByRole("dialog")).toBeTruthy();
        rerender(<Lobby screen={MenuScreen.None} />);
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(<Lobby {...results} />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it.each([
        ["on the same screen", MenuScreen.PrivateSetup],
        ["on another screen", MenuScreen.Menu],
    ])(
        "shows no ask when the lobby's menu mounts again %s: the player presses again",
        (_, next) => {
            held.role = PartyRole.Member;
            const { unmount } = render(<Lobby />);
            menuItem(privateWords.leaveParty);
            unmount();
            render(<Lobby screen={next} />);
            expect(screen.queryByRole("dialog")).toBeNull();
        },
    );
});

describe("a page that lost its link", () => {
    it("closes a member's open ask and hides Leave party until the link is back, such as a removed member's with no app", () => {
        held.role = PartyRole.Member;
        const { rerender } = render(<Lobby />);
        menuItem(privateWords.leaveParty);
        expect(screen.getByRole("dialog")).toBeTruthy();
        held.isLinked = false;
        rerender(<Lobby />);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(
            screen.queryByRole("menuitem", { name: privateWords.leaveParty }),
        ).toBeNull();
        held.isLinked = true;
        rerender(<Lobby />);
        expect(screen.queryByRole("dialog")).toBeNull();
        menuItem(privateWords.leaveParty);
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("closes the leader's Remove ask and hides Remove until the link is back", () => {
        //  A new element each time, so the rerender draws the page again.
        const lobby = () => (
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
            </Lobby>
        );
        const { rerender } = render(lobby());
        act(() => removeOf("Bo")?.click());
        expect(screen.getByRole("dialog")).toBeTruthy();
        held.isLinked = false;
        rerender(lobby());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(removeOf("Bo")).toBeNull();
        held.isLinked = true;
        rerender(lobby());
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(removeOf("Bo")).not.toBeNull();
    });
});

describe("the leader", () => {
    it("has no Leave party when alone", () => {
        held.members = ["me"];
        render(<Lobby />);
        expect(
            screen.queryByRole("menuitem", { name: privateWords.leaveParty }),
        ).toBeNull();
    });

    it("can leave the group from the menu after one ask", async () => {
        render(<Lobby />);
        menuItem(privateWords.leaveParty);
        expect(
            screen.getByRole("dialog", { name: privateWords.leavePartyAsk }),
        ).toBeTruthy();
        await press(privateWords.leaveParty);
        expect(held.leaveToHome).toHaveBeenCalledTimes(1);
        expect(held.sent).toEqual([]);
    });

    it("closes Leave party when alone and keeps it closed as a friend returns", () => {
        held.members = ["ada", "me"];
        held.role = PartyRole.Member;
        const { rerender } = render(<Lobby />);
        menuItem(privateWords.leaveParty);
        expect(screen.getByText(privateWords.leavePartyDetail)).toBeTruthy();
        //  Ada's seat ends: this page's player leads a party of one.
        held.members = ["me"];
        held.role = PartyRole.Leader;
        rerender(<Lobby />);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(
            screen.queryByRole("menuitem", { name: privateWords.leaveParty }),
        ).toBeNull();
        expect(held.leaveToHome).not.toHaveBeenCalled();
        held.members = ["me", "ada"];
        rerender(<Lobby />);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(
            screen.getByRole("menuitem", { name: privateWords.leaveParty }),
        ).toBeTruthy();
    });

    it("keeps a member's open ask as the lead passes to them", () => {
        held.role = PartyRole.Member;
        const { rerender } = render(<Lobby />);
        menuItem(privateWords.leaveParty);
        held.role = PartyRole.Leader;
        rerender(<Lobby />);
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("removes the member the row names after one ask, Stay focused", async () => {
        render(
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
            </Lobby>,
        );
        act(() => removeOf("Bo")?.click());
        const ask = screen.getByRole("dialog", {
            name: menuWords.removeAsk("Bo"),
        });
        expect(within(ask).getByRole("button", { name: "Stay" })).toHaveFocus();
        expect(
            within(ask).getByText(menuWords.removeDetail("Bo")),
        ).toBeTruthy();
        expect(held.sent).toEqual([]);
        await press(menuWords.remove);
        expect(held.sent).toEqual([
            {
                name: lobbies.commands.removePartyMember,
                payload: { player: "seat-bo" },
            },
        ]);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("says where the member lands only in a private room, which sends them to their own lobby", () => {
        held.isPrivateRoom = false;
        render(
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
            </Lobby>,
        );
        act(() => removeOf("Bo")?.click());
        const ask = screen.getByRole("dialog", {
            name: menuWords.removeAsk("Bo"),
        });
        expect(
            within(ask).queryByText(menuWords.removeDetail("Bo")),
        ).toBeNull();
    });

    it("keeps the ask open with the reason while the room holds the party", async () => {
        held.answer = { status: "refused", reason: LobbyRefusal.Busy };
        render(
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
            </Lobby>,
        );
        act(() => removeOf("Bo")?.click());
        await press(menuWords.remove);
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(screen.getByText(menuWords.partyBusy)).toBeTruthy();
    });

    it("closes Remove's ask when its screen ends, as a Start", () => {
        const row = <RemoveButton playerId="bo" name="Bo" />;
        const { rerender } = render(<Lobby>{row}</Lobby>);
        act(() => removeOf("Bo")?.click());
        expect(screen.getByRole("dialog")).toBeTruthy();
        rerender(<Lobby screen={MenuScreen.None}>{row}</Lobby>);
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(<Lobby>{row}</Lobby>);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("opens no Remove over the setup's End match ask, and opens it once that ask closes", () => {
        const endMatch = (isOpen: boolean) => (
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
                <LeaveAsk
                    isOpen={isOpen}
                    title="End the match?"
                    leaveLabel="End match"
                    onLeave={() => undefined}
                    onStay={() => undefined}
                />
            </Lobby>
        );
        const { rerender } = render(endMatch(true));
        act(() => removeOf("Bo")?.click());
        expect(
            screen
                .getAllByRole("dialog")
                .map((dialog) => dialog.getAttribute("aria-label")),
        ).toEqual(["End the match?"]);
        rerender(endMatch(false));
        act(() => removeOf("Bo")?.click());
        expect(
            screen.getByRole("dialog", { name: menuWords.removeAsk("Bo") }),
        ).toBeTruthy();
    });

    it("closes Remove's ask when its member leaves the party", () => {
        const { rerender } = render(
            <Lobby>
                <RemoveButton playerId="bo" name="Bo" />
            </Lobby>,
        );
        act(() => removeOf("Bo")?.click());
        held.members = ["ada", "me", "cy"];
        rerender(<Lobby />);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("is offered no Remove on the leader's own row", () => {
        render(<RemoveButton playerId="me" name="Me" />);
        expect(removeOf("Me")).toBeNull();
    });
});
