// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardWords, privateWords } from "../../../src/lobby/homeContent";
import { PartyRole } from "../../../src/lobby/partyRole";
import { HomeAction, type HomeMember } from "../../../src/lobby/useHome";

//  A member's plate on the home and the card a press on it opens, with
//  the page's party, the voice and the app's answers the test's to set.
const held = vi.hoisted(() => ({
    role: "leader" as string,
    members: ["me", "bo"],
    isLinked: true,
    isVoiceOn: false,
    isMuted: false,
    isSpeaking: false,
    mute: vi.fn(),
    setLeader: vi.fn(() => Promise.resolve(answer("done"))),
    openPlayerCard: vi.fn(() => Promise.resolve(answer("done"))),
}));
/** An answer of the app's, as the engine reads it. */
function answer(outcome: string, refusal: string | null = null) {
    return { outcome, refusal, message: null } as {
        outcome: string;
        refusal: string | null;
        message: string | null;
    };
}
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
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
        usePlayerVoice: () => ({
            isHeard: held.isVoiceOn,
            volume: 100,
            isMuted: held.isMuted,
            channel: null,
            mute: held.mute,
        }),
        useSpeaking: () => held.isSpeaking,
        usePrivateRoomMenu: () => ({ setLeader: held.setLeader }),
        openPlayerCard: held.openPlayerCard,
    };
});
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    isPlayer: () => true,
    readPlayerId: (player: string) => player,
    readPartyId: () => "party-1",
    readPartyMemberIds: () => held.members,
    readPartyLeaderId: () =>
        held.role === "leader" || held.role === "alone"
            ? "me"
            : held.role === "member"
              ? "ada"
              : null,
}));
vi.mock("@spawnite/engine/parties", () => ({
    useParty: () => ({ party: "party" }),
}));

const { MemberPlate } = await import("../../../src/hud/party/MemberPlate");
const { PartyStrip } = await import("../../../src/hud/party/PartyStrip");
const { useMemberCard } =
    await import("../../../src/hud/party/memberCardStore");
const { PartyAskKind, usePartyAsk } =
    await import("../../../src/hud/party/partyAsk");
//  The ask's own store needs its host on the page: the card only opens it.
const openAsk = vi.fn();
usePartyAsk.setState({ openAsk });

afterEach(() => {
    cleanup();
    useMemberCard.setState({ openId: null });
    openAsk.mockReset();
    held.role = PartyRole.Leader;
    held.members = ["me", "bo"];
    held.isLinked = true;
    held.isVoiceOn = false;
    held.isMuted = false;
    held.isSpeaking = false;
    held.mute.mockReset();
    held.setLeader.mockClear();
    held.openPlayerCard.mockClear();
});

/** A member as the home reads it. */
function member(id: string, overrides: Partial<HomeMember> = {}): HomeMember {
    const name = id === "me" ? "Me" : "Bo";
    const isYou = id === "me";
    return {
        id,
        player: null,
        car: null,
        isArriving: false,
        isYou,
        plate: {
            name: isYou ? `${name} (you)` : name,
            isLeader: false,
            line: "Gold II",
            emblem: null,
            isMarked: false,
        },
        card: {
            name,
            tier: "Gold II",
            emblem: null,
            state: cardWords.inLobby,
            isAway: false,
        },
        ...overrides,
    };
}

const plateOf = (name: string) =>
    screen.getByRole("button", { name: cardWords.open(name) });
const card = () => screen.queryByRole("region");
//  Each row by its accessible name, which leaves out the focus's glyph.
const rows = () =>
    within(screen.getByRole("region"))
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label"));

describe("the leader", () => {
    it("opens a member's card with Make leader, Remove, View profile and Close, and no Remove under the plate", () => {
        render(<MemberPlate member={member("bo")} />);
        expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
        act(() => plateOf("Bo").click());
        const open = screen.getByRole("region", { name: "Bo" });
        expect(
            within(open).getByText(`Gold II · ${cardWords.inLobby}`),
        ).toBeTruthy();
        expect(rows()).toEqual([
            cardWords.makeLeader,
            cardWords.remove,
            cardWords.viewProfile,
            cardWords.close,
        ]);
    });

    it("moves the focus to the first row, and Back returns it to the plate", () => {
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        expect(
            screen.getByRole("button", { name: cardWords.makeLeader }),
        ).toHaveFocus();
        act(() => {
            window.dispatchEvent(
                new KeyboardEvent("keydown", {
                    code: "Backspace",
                    key: "Backspace",
                    bubbles: true,
                }),
            );
        });
        expect(card()).toBeNull();
        expect(plateOf("Bo")).toHaveFocus();
    });

    it("closes the card on a press outside it", () => {
        render(
            <>
                <MemberPlate member={member("bo")} />
                <p>sand</p>
            </>,
        );
        act(() => plateOf("Bo").click());
        act(() => {
            screen
                .getByText("sand")
                .dispatchEvent(
                    new PointerEvent("pointerdown", { bubbles: true }),
                );
        });
        expect(card()).toBeNull();
    });

    it("keeps one card open at a time", () => {
        held.members = ["me", "bo", "cy"];
        render(
            <>
                <MemberPlate member={member("bo")} />
                <MemberPlate
                    member={member("cy", {
                        plate: { ...member("bo").plate, name: "Cy" },
                        card: { ...member("bo").card, name: "Cy" },
                    })}
                />
            </>,
        );
        act(() => plateOf("Bo").click());
        act(() => plateOf("Cy").click());
        expect(screen.getAllByRole("region")).toHaveLength(1);
        expect(screen.getByRole("region", { name: "Cy" })).toBeTruthy();
    });

    it("opens the existing Remove ask from the card, and closes the card", () => {
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        act(() =>
            screen.getByRole("button", { name: cardWords.remove }).click(),
        );
        expect(card()).toBeNull();
        expect(openAsk).toHaveBeenCalledWith({
            kind: PartyAskKind.Remove,
            targetId: "bo",
            targetName: "Bo",
        });
    });

    it("passes the lead through the app, which confirms it, and gives the focus back to the plate", async () => {
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        await act(async () =>
            screen.getByRole("button", { name: cardWords.makeLeader }).click(),
        );
        expect(held.setLeader).toHaveBeenCalledWith("bo");
        expect(card()).toBeNull();
        expect(plateOf("Bo")).toHaveFocus();
    });

    it("keeps the card as it was where the leader declines in the app", async () => {
        held.setLeader.mockResolvedValueOnce(answer("cancelled"));
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        const makeLeader = screen.getByRole("button", {
            name: cardWords.makeLeader,
        });
        act(() => makeLeader.focus());
        await act(async () => makeLeader.click());
        expect(card()).not.toBeNull();
        expect(document.querySelector(".ss-member-card-notice")).toBeNull();
        expect(makeLeader).toHaveFocus();
    });

    it("keeps the card open with the reason where the app refuses the press", async () => {
        held.setLeader.mockResolvedValueOnce(answer("refused", "no-press"));
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        await act(async () =>
            screen.getByRole("button", { name: cardWords.makeLeader }).click(),
        );
        expect(card()).not.toBeNull();
        expect(
            within(screen.getByRole("region")).getByText(cardWords.byPress),
        ).toBeTruthy();
    });

    it("opens the app's card on the member, and gives the focus back to the plate", async () => {
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        await act(async () =>
            screen.getByRole("button", { name: cardWords.viewProfile }).click(),
        );
        expect(held.openPlayerCard).toHaveBeenCalledWith("bo");
        expect(card()).toBeNull();
        expect(plateOf("Bo")).toHaveFocus();
    });

    it("keeps the card open where the app's card does not open", async () => {
        held.openPlayerCard.mockResolvedValueOnce(
            answer("refused", "unavailable"),
        );
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        await act(async () =>
            screen.getByRole("button", { name: cardWords.viewProfile }).click(),
        );
        expect(
            within(screen.getByRole("region")).getByText(
                cardWords.profileFailed,
            ),
        ).toBeTruthy();
    });

    it.each([
        ["View profile", "viewProfile", "openPlayerCard", "profileFailed"],
        ["Make leader", "makeLeader", "setLeader", "leaderFailed"],
    ] as const)(
        "says %s failed where the ask to the app throws",
        async (_, row, verb, failed) => {
            held[verb].mockRejectedValueOnce(new Error("lost"));
            render(<MemberPlate member={member("bo")} />);
            act(() => plateOf("Bo").click());
            await act(async () =>
                screen.getByRole("button", { name: cardWords[row] }).click(),
            );
            expect(
                within(screen.getByRole("region")).getByText(cardWords[failed]),
            ).toBeTruthy();
        },
    );

    it("offers no party rows while the page's link is lost", () => {
        held.isLinked = false;
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        expect(rows()).toEqual([cardWords.viewProfile, cardWords.close]);
    });
});

describe("voice", () => {
    it("adds Mute for everyone on another's card, which mutes through the engine", () => {
        held.role = PartyRole.Member;
        held.isVoiceOn = true;
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        expect(rows()).toEqual([
            cardWords.mute,
            cardWords.viewProfile,
            cardWords.close,
        ]);
        act(() => screen.getByRole("button", { name: cardWords.mute }).click());
        expect(held.mute).toHaveBeenCalledOnce();
    });

    it("shows a muted player's row closed, since only Settings unmutes", () => {
        held.isVoiceOn = true;
        held.isMuted = true;
        render(<MemberPlate member={member("bo")} />);
        act(() => plateOf("Bo").click());
        expect(
            screen.getByRole("button", { name: cardWords.muted }),
        ).toBeDisabled();
    });
});

describe("the player's own plate", () => {
    it("holds Leave party for a member, which opens the existing ask", () => {
        held.role = PartyRole.Member;
        render(<MemberPlate member={member("me")} />);
        act(() => plateOf("Me").click());
        const open = screen.getByRole("region", { name: "Me" });
        expect(
            within(open).getByText(`${cardWords.you} · ${cardWords.inLobby}`),
        ).toBeTruthy();
        expect(rows()).toEqual([privateWords.leaveParty, cardWords.close]);
        act(() =>
            screen
                .getByRole("button", { name: privateWords.leaveParty })
                .click(),
        );
        expect(card()).toBeNull();
        expect(openAsk).toHaveBeenCalledWith({
            kind: PartyAskKind.LeaveParty,
        });
    });

    it("is no button for a player alone", () => {
        held.role = PartyRole.Alone;
        held.members = ["me"];
        render(<MemberPlate member={member("me")} />);
        expect(screen.queryByRole("button")).toBeNull();
        expect(screen.getByText("Me (you)")).toBeTruthy();
    });
});

describe("the speaking mark", () => {
    it("marks a member's tag while they speak, and draws nothing otherwise", () => {
        const { rerender } = render(<MemberPlate member={member("bo")} />);
        expect(screen.queryByLabelText(cardWords.speaking)).toBeNull();
        held.isSpeaking = true;
        rerender(<MemberPlate member={member("bo")} />);
        expect(screen.getByLabelText(cardWords.speaking)).toBeTruthy();
    });

    it("marks a lone player's own tag too, which is no button", () => {
        held.role = PartyRole.Alone;
        held.members = ["me"];
        held.isSpeaking = true;
        render(<MemberPlate member={member("me")} />);
        expect(screen.getByLabelText(cardWords.speaking)).toBeTruthy();
    });
});

it("forgets an open card whose tag leaves the page, so it never opens by itself", () => {
    const { unmount } = render(<MemberPlate member={member("bo")} />);
    act(() => plateOf("Bo").click());
    expect(card()).not.toBeNull();
    unmount();
    render(<MemberPlate member={member("bo")} />);
    expect(card()).toBeNull();
});

describe("the party strip's marks", () => {
    /** The two members with their cars parked, so each mark is a button. */
    const parked = () => [
        member("me", { car: "me" as unknown as HomeMember["car"] }),
        member("bo", { car: "bo" as unknown as HomeMember["car"] }),
    ];
    /** The tag and the strip on one page, as the home draws them. */
    function home() {
        const members = parked();
        render(
            <>
                <MemberPlate member={members[1]} />
                <PartyStrip home={{ members, press: vi.fn() }} />
            </>,
        );
    }
    const markOf = (name: string) => {
        const mark = document.querySelector<HTMLElement>(
            `.ss-party-strip [aria-label="${cardWords.open(name)}"]`,
        );
        if (mark === null) throw new Error(`no mark for ${name}`);
        return mark;
    };
    /** A mouse press: the pointer goes down, the page draws, then the
     *  click, as a browser draws between the two. */
    const pressWithPointer = (target: HTMLElement) => {
        act(() => {
            target.dispatchEvent(
                new PointerEvent("pointerdown", { bubbles: true }),
            );
        });
        act(() => target.click());
    };

    it("releases the open card and P when the last teammate leaves", async () => {
        const members = parked();
        const press = vi.fn();
        const page = () => (
            <>
                <MemberPlate member={members[0]} />
                <PartyStrip
                    home={{
                        members: members.slice(0, held.members.length),
                        press,
                    }}
                />
            </>
        );
        const { rerender } = render(page());
        pressWithPointer(markOf("Me"));
        expect(card()).not.toBeNull();
        held.members = ["me"];
        rerender(page());
        expect(card()).toBeNull();
        act(() => {
            window.dispatchEvent(
                new KeyboardEvent("keydown", { code: "KeyP", bubbles: true }),
            );
        });
        expect(press).toHaveBeenCalledExactlyOnceWith(HomeAction.Friends);
        expect(useMemberCard.getState().opener).toBeNull();
        await Promise.resolve();
        expect(screen.getByRole("button", { name: "Party" })).toHaveFocus();
        held.members = ["me", "bo"];
        rerender(page());
        expect(card()).toBeNull();
    });

    it("puts the card away on a second press of its mark", () => {
        home();
        pressWithPointer(markOf("Bo"));
        expect(card()).not.toBeNull();
        pressWithPointer(markOf("Bo"));
        expect(card()).toBeNull();
    });

    it("returns the focus to the mark on Back, though the press gave it none", () => {
        home();
        pressWithPointer(markOf("Bo"));
        act(() => {
            window.dispatchEvent(
                new KeyboardEvent("keydown", {
                    code: "Backspace",
                    key: "Backspace",
                    bubbles: true,
                }),
            );
        });
        expect(card()).toBeNull();
        expect(markOf("Bo")).toHaveFocus();
    });

    it("leaves your own mark as text while your tag opens no card", () => {
        held.role = PartyRole.None;
        home();
        const own = document.querySelector(".ss-party-mark.is-you");
        expect(own).not.toBeNull();
        expect(own?.tagName).not.toBe("BUTTON");
        expect(markOf("Bo").tagName).toBe("BUTTON");
    });

    it("puts the card away on a press of a mark that opens nothing", () => {
        held.role = PartyRole.None;
        home();
        pressWithPointer(markOf("Bo"));
        expect(card()).not.toBeNull();
        const own = document.querySelector<HTMLElement>(
            ".ss-party-mark.is-you",
        );
        if (own === null) throw new Error("no own mark");
        pressWithPointer(own);
        expect(card()).toBeNull();
    });

    it("leaves the focus on the mark whose second press put the card away", () => {
        home();
        pressWithPointer(markOf("Bo"));
        pressWithPointer(markOf("Bo"));
        expect(card()).toBeNull();
        expect(markOf("Bo")).toHaveFocus();
    });
});
