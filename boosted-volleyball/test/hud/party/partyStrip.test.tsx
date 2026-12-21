// @vitest-environment jsdom
import * as engine from "@spawnite/engine";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PartyAskKind, usePartyAsk } from "../../../src/hud/party/partyAsk";
import { PartyRole } from "../../../src/lobby/partyRole";
import { cardWords } from "../../../src/lobby/homeContent";
import {
    HomeAction,
    readAbsentMember,
    type HomeMember,
} from "../../../src/lobby/useHome";

//  The party strip at the bottom right of the home: the count, a mark for
//  each member, and Party, which a player alone sees too.
const held = vi.hoisted(() => ({ speaking: new Set<string>() }));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useSpeaking: (player: string | null) =>
        player !== null && held.speaking.has(player),
}));

//  A party of two with a leader, so each member's tag opens a card.
vi.mock("../../../src/lobby/partyRole", async (importOriginal) => {
    const role =
        await importOriginal<typeof import("../../../src/lobby/partyRole")>();
    return { ...role, usePartyRole: () => role.PartyRole.Leader };
});

const { PartyStrip } = await import("../../../src/hud/party/PartyStrip");
const { useMemberCard } =
    await import("../../../src/hud/party/memberCardStore");

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    held.speaking.clear();
    usePartyAsk.getState().publish(null);
    useMemberCard.setState({ openId: null });
});

/** A member as the home reads it, with `id` standing in for the player. */
function member(id: string, name: string, isLeader = false): HomeMember {
    return {
        id,
        //  The engine's hooks are the test's, so an id stands in.
        player: id as unknown as HomeMember["player"],
        //  A parked car, so the member's tag stands on the sand.
        car: id as unknown as HomeMember["car"],
        isArriving: false,
        isYou: id === "me",
        plate: { name, isLeader, line: "", emblem: null, isMarked: false },
        card: {
            name,
            tier: null,
            emblem: null,
            state: cardWords.inLobby,
            isAway: false,
        },
    };
}

const party = [member("me", "Ada", true), member("bo", "Bo")];

it("offers Party to a player alone, with no count", () => {
    const press = vi.fn();
    render(<PartyStrip home={{ members: [party[0]], press }} />);
    expect(screen.queryByText("1 of 4")).toBeNull();
    expect(document.querySelector(".ss-party-mark")).toBeNull();
    act(() => screen.getByRole("button", { name: "Party" }).click());
    expect(press.mock.calls).toEqual([[HomeAction.Friends]]);
});

it("counts the party, marks each member, and offers Party", () => {
    const press = vi.fn();
    render(<PartyStrip home={{ members: party, press }} />);
    expect(screen.getByText("2 of 4")).toBeVisible();
    expect(screen.getAllByText(/Party/)).toHaveLength(1);
    expect(
        screen.getByRole("button", { name: cardWords.open("Ada") }),
    ).toBeTruthy();
    expect(screen.getByLabelText(cardWords.leader)).toBeTruthy();
    act(() => screen.getByRole("button", { name: "Party" }).click());
    expect(press.mock.calls).toEqual([[HomeAction.Friends]]);
});

it("opens a member's card from their mark", () => {
    render(<PartyStrip home={{ members: party, press: vi.fn() }} />);
    act(() =>
        screen.getByRole("button", { name: cardWords.open("Bo") }).click(),
    );
    expect(useMemberCard.getState().openId).toBe("bo");
});

it("rings a member's mark while they speak", () => {
    held.speaking.add("bo");
    render(<PartyStrip home={{ members: party, press: vi.fn() }} />);
    expect(
        screen.getByRole("button", { name: cardWords.open("Bo") }),
    ).toHaveClass("is-speaking");
    expect(
        screen.getByRole("button", { name: cardWords.open("Ada") }),
    ).not.toHaveClass("is-speaking");
});

it("leaves the mark of a member with no tag on the sand as text", () => {
    const arriving = { ...member("bo", "Bo"), car: null, isPracticing: false };
    render(
        <PartyStrip home={{ members: [party[0], arriving], press: vi.fn() }} />,
    );
    expect(
        screen.queryByRole("button", { name: cardWords.open("Bo") }),
    ).toBeNull();
    expect(screen.getByLabelText("Bo")).toBeTruthy();
});

it("opens the mark with a name's whole first character, a flag included", () => {
    render(
        <PartyStrip
            home={{
                press: vi.fn(),
                members: [party[0], member("bo", "\u{1F1E8}\u{1F1E6}Bo")],
            }}
        />,
    );
    expect(screen.getByText("\u{1F1E8}\u{1F1E6}")).toBeTruthy();
});

it("counts and marks two friends in another room, faded and opening nothing", () => {
    render(
        <PartyStrip
            home={{
                press: vi.fn(),
                members: [
                    party[0],
                    readAbsentMember("bo", "Bo", false),
                    readAbsentMember("cy", "Cy", false),
                ],
            }}
        />,
    );
    expect(screen.getByText("3 of 4")).toBeTruthy();
    for (const name of ["Bo", "Cy"]) {
        const mark = screen.getByLabelText(name);
        expect(mark.tagName).not.toBe("BUTTON");
        expect(mark).toHaveClass("is-away");
    }
});

it("opens the visible shortcut once as friends join or leave", () => {
    const press = vi.fn();
    const solo = <PartyStrip home={{ members: [party[0]], press }} />;
    const { rerender } = render(solo);
    const invites = screen.getByRole("button", { name: "Party" });
    expect(invites.querySelector("kbd")).toHaveTextContent("P");
    fireEvent.keyDown(window, { code: "KeyP" });
    rerender(<PartyStrip home={{ members: party, press }} />);
    const count = screen.getByRole("button", { name: "Manage party, 2 of 4" });
    expect(count.querySelector("kbd")).toHaveTextContent("P");
    expect(invites.querySelector("kbd")).toBeNull();
    invites.focus();
    fireEvent.keyDown(invites, { code: "KeyP" });
    expect(invites).toHaveFocus();
    fireEvent.click(count);
    fireEvent.click(invites);
    rerender(solo);
    fireEvent.keyDown(window, { code: "KeyP" });
    expect(press.mock.calls).toEqual([
        [HomeAction.Friends],
        [HomeAction.Party],
        [HomeAction.Party],
        [HomeAction.Friends],
        [HomeAction.Friends],
    ]);
});

it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
])(
    "restores the initiating mark after Stay only if focus fell to the page (lost %s, local %s)",
    (lostFocus, local) => {
        const ask = usePartyAsk.getState();
        ask.publish({
            screen: "home",
            role: PartyRole.Leader,
            playerId: "me",
            memberIds: ["me", "bo"],
        });
        render(<PartyStrip home={{ members: party, press: vi.fn() }} />);
        const mark = screen.getByRole("button", {
            name: cardWords.open(local ? "Ada" : "Bo"),
        });
        const invites = screen.getByRole("button", { name: "Party" });
        act(() => {
            mark.focus();
            ask.openAsk(
                local
                    ? { kind: PartyAskKind.LeaveParty }
                    : {
                          kind: PartyAskKind.Remove,
                          targetId: "bo",
                          targetName: "Bo",
                      },
            );
        });
        const opening = usePartyAsk.getState().open?.opening;
        if (opening === undefined)
            throw new Error("Missing party confirmation");
        act(() => {
            if (lostFocus) mark.blur();
            else invites.focus();
            ask.stay(opening);
        });
        expect(lostFocus ? mark : invites).toHaveFocus();
    },
);

it("cycles View through each available mark and Party without pressing the count", () => {
    const input = vi.spyOn(engine, "takeInput");
    const press = vi.fn();
    render(
        <PartyStrip
            home={{
                members: [...party, readAbsentMember("cy", "Cy", false)],
                press,
            }}
        />,
    );
    const pad = input.mock.calls.at(-1)?.[0]?.onGamepad;
    for (const name of [
        cardWords.open("Ada"),
        cardWords.open("Bo"),
        "Party",
        cardWords.open("Ada"),
    ]) {
        act(() => {
            pad?.(engine.GamepadButton.Select);
        });
        expect(screen.getByRole("button", { name })).toHaveFocus();
    }
    expect(press).not.toHaveBeenCalled();
});

it.each(["Manage party, 2 of 4", "Party"])(
    "keeps Chat typing when the pointer crosses %s",
    (name) => {
        const press = vi.fn();
        render(
            <>
                <input aria-label="Chat" />
                <PartyStrip home={{ members: party, press }} />
            </>,
        );
        const chat = screen.getByRole("textbox");
        const button = screen.getByRole("button", { name });
        chat.focus();
        fireEvent.pointerOver(button, { pointerType: "mouse" });
        fireEvent.keyDown(document.activeElement ?? document.body, {
            code: "KeyP",
        });
        expect(press).not.toHaveBeenCalled();
        expect(chat).toHaveFocus();
        fireEvent.click(button);
        expect(press).toHaveBeenCalledOnce();
    },
);

it.each(["Manage party, 2 of 4", cardWords.open("Bo")])(
    "moves focus to Party if %s leaves with the other player",
    async (name) => {
        const press = vi.fn();
        const { rerender } = render(
            <PartyStrip home={{ members: party, press }} />,
        );
        screen.getByRole("button", { name }).focus();
        rerender(<PartyStrip home={{ members: [party[0]], press }} />);
        await Promise.resolve();
        expect(screen.getByRole("button", { name: "Party" })).toHaveFocus();
        expect(press).not.toHaveBeenCalled();
    },
);

it("returns to Party if another member takes the original mark's place during Remove", () => {
    const ask = usePartyAsk.getState();
    ask.publish({
        screen: "home",
        role: PartyRole.Leader,
        playerId: "me",
        memberIds: ["me", "bo"],
    });
    const press = vi.fn();
    const { rerender } = render(
        <PartyStrip home={{ members: party, press }} />,
    );
    const mark = screen.getByRole("button", { name: cardWords.open("Bo") });
    mark.focus();
    act(() =>
        ask.openAsk({
            kind: PartyAskKind.Remove,
            targetId: "bo",
            targetName: "Bo",
        }),
    );
    mark.blur();
    rerender(
        <PartyStrip
            home={{ members: [party[0], member("cy", "Cy")], press }}
        />,
    );
    act(() =>
        ask.publish({
            screen: "home",
            role: PartyRole.Leader,
            playerId: "me",
            memberIds: ["me", "cy"],
        }),
    );
    expect(screen.getByRole("button", { name: "Party" })).toHaveFocus();
    expect(press).not.toHaveBeenCalled();
});

it("clears the touch highlight without selecting a button on cancel or drag away", () => {
    const press = vi.fn();
    render(<PartyStrip home={{ members: party, press }} />);
    const touch = { pointerType: "touch", isPrimary: true };
    for (const button of screen.getAllByRole("button")) {
        fireEvent.pointerDown(button, touch);
        expect(button).toHaveAttribute("data-ss-held");
        fireEvent.pointerCancel(button, touch);
        expect(button).not.toHaveAttribute("data-ss-held");
        fireEvent.pointerDown(button, touch);
        fireEvent.pointerMove(button, { ...touch, clientX: -1 });
        expect(button).not.toHaveAttribute("data-ss-held");
        fireEvent.pointerUp(button, touch);
    }
    expect(press).not.toHaveBeenCalled();
});
