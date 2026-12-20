// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { menuWords } from "../../../src/lobby/menuContent";

//  The strip's Friends opens the app's invite sheet, which holds the
//  player's friends, and says why where the app did not.
const held = vi.hoisted(() => ({
    openInvites: vi.fn(() =>
        Promise.resolve({
            outcome: "done",
            refusal: null as string | null,
            message: null as string | null,
        }),
    ),
    openParty: vi.fn(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    openParty: held.openParty,
    openInvites: held.openInvites,
}));

const { useOpenFriends } = await import("../../../src/hud/party/partyVerbs");

afterEach(() => {
    held.openParty.mockClear();
    held.openInvites.mockClear();
});

it("opens the app's invite sheet, not the Party sheet, and says nothing once open", async () => {
    const { result } = renderHook(() => useOpenFriends());
    expect(await result.current()).toBeNull();
    expect(held.openInvites).toHaveBeenCalledOnce();
    expect(held.openParty).not.toHaveBeenCalled();
});

it.each([
    ["no-press", null, menuWords.friendsByPress],
    ["busy", null, menuWords.friendsFailed],
    [
        "unavailable",
        "The invite sheet needs a player seated in a room.",
        "The invite sheet needs a player seated in a room.",
    ],
])("answers a refusal %s with its sentence", async (refusal, message, line) => {
    held.openInvites.mockResolvedValueOnce({
        outcome: "refused",
        refusal,
        message,
    });
    const { result } = renderHook(() => useOpenFriends());
    expect(await result.current()).toBe(line);
});
