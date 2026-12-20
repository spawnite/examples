// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { cardWords } from "../../../src/lobby/homeContent";
import { partyWords } from "../../../src/lobby/menuContent";
import { readAbsentMember, type HomeMember } from "../../../src/lobby/useHome";

//  The party strip at the bottom right of the home: the count, a mark for
//  each member, and Friends, which a player alone sees too.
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
const { usePartyFocusKey } = await import("../../../src/hud/party/partyFocus");
const { useMemberCard } =
    await import("../../../src/hud/party/memberCardStore");

afterEach(() => {
    cleanup();
    held.speaking.clear();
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

it("offers Friends to a player alone, with no count", () => {
    const onFriends = vi.fn();
    render(<PartyStrip home={{ members: [party[0]] }} onFriends={onFriends} />);
    expect(screen.queryByText(partyWords.count(1, 4))).toBeNull();
    expect(document.querySelector(".ss-party-mark")).toBeNull();
    act(() => screen.getByRole("button", { name: partyWords.friends }).click());
    expect(onFriends).toHaveBeenCalledOnce();
});

it("counts the party, marks each member, and offers Friends", () => {
    const onFriends = vi.fn();
    render(<PartyStrip home={{ members: party }} onFriends={onFriends} />);
    expect(screen.getByText(partyWords.count(2, 4))).toBeTruthy();
    expect(partyWords.count(2, 4)).toBe("Party 2 of 4");
    expect(
        screen.getByRole("button", { name: cardWords.open("Ada") }),
    ).toBeTruthy();
    expect(screen.getByLabelText(cardWords.leader)).toBeTruthy();
    act(() => screen.getByRole("button", { name: partyWords.friends }).click());
    expect(onFriends).toHaveBeenCalledOnce();
});

it("opens a member's card from their mark", () => {
    render(<PartyStrip home={{ members: party }} onFriends={vi.fn()} />);
    act(() =>
        screen.getByRole("button", { name: cardWords.open("Bo") }).click(),
    );
    expect(useMemberCard.getState().openId).toBe("bo");
});

it("rings a member's mark while they speak", () => {
    held.speaking.add("bo");
    render(<PartyStrip home={{ members: party }} onFriends={vi.fn()} />);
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
        <PartyStrip
            home={{ members: [party[0], arriving] }}
            onFriends={vi.fn()}
        />,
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
                members: [party[0], member("bo", "\u{1F1E8}\u{1F1E6}Bo")],
            }}
            onFriends={vi.fn()}
        />,
    );
    expect(screen.getByText("\u{1F1E8}\u{1F1E6}")).toBeTruthy();
});

it("takes the party key to Friends for a player alone", () => {
    function Corner() {
        usePartyFocusKey();
        return (
            <PartyStrip home={{ members: [party[0]] }} onFriends={vi.fn()} />
        );
    }
    render(<Corner />);
    act(() => {
        window.dispatchEvent(
            new KeyboardEvent("keydown", { code: "KeyP", key: "p" }),
        );
    });
    expect(
        screen.getByRole("button", { name: partyWords.friends }),
    ).toHaveFocus();
});

it("counts and marks two friends in another room, faded and opening nothing", () => {
    render(
        <PartyStrip
            home={{
                members: [
                    party[0],
                    readAbsentMember("bo", "Bo", false),
                    readAbsentMember("cy", "Cy", false),
                ],
            }}
            onFriends={vi.fn()}
        />,
    );
    expect(screen.getByText(partyWords.count(3, 4))).toBeTruthy();
    for (const name of ["Bo", "Cy"]) {
        const mark = screen.getByLabelText(name);
        expect(mark.tagName).not.toBe("BUTTON");
        expect(mark).toHaveClass("is-away");
    }
});
