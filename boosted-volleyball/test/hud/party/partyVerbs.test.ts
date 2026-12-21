// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { menuWords } from "../../../src/lobby/menuContent";

//  The strip's Party button opens the app's invite sheet, which holds the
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

const { usePartySheets } = await import("../../../src/hud/party/partyVerbs");

afterEach(() => {
    held.openParty.mockClear();
    held.openInvites.mockClear();
});

it("opens the app's invite sheet, not the Party sheet, and says nothing once open", async () => {
    const { result } = renderHook(() => usePartySheets());
    expect(await result.current.friends()).toBeNull();
    expect(held.openInvites).toHaveBeenCalledOnce();
    expect(held.openParty).not.toHaveBeenCalled();
});

it.each([
    ["no-press", null, "Click or tap Party to open invites."],
    ["busy", null, "Couldn't open invites. Try again."],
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
    const { result } = renderHook(() => usePartySheets());
    expect(await result.current.friends()).toBe(line);
});

it("opens Party during the press and ignores a second request until the app answers", async () => {
    const { result } = renderHook(() => usePartySheets());
    held.openParty.mockResolvedValue({
        outcome: "done",
        refusal: null,
        message: null,
    });
    const opening = result.current.party();
    expect(held.openParty).toHaveBeenCalledOnce();
    const second = result.current.party();
    expect(held.openParty).toHaveBeenCalledOnce();
    expect(held.openInvites).not.toHaveBeenCalled();
    expect(await opening).toBeNull();
    await second;
    await result.current.party();
    expect(held.openParty).toHaveBeenCalledTimes(2);
});

it.each([
    ["no-press", "A press is required.", menuWords.partyByPress],
    ["busy", "Close the open sheet.", "Close the open sheet."],
    ["unavailable", "Join a room first.", "Join a room first."],
    ["unavailable", null, menuWords.partyFailed],
])(
    "explains a Party refusal of %s without opening invites",
    async (refusal, message, line) => {
        const { result } = renderHook(() => usePartySheets());
        held.openParty.mockResolvedValueOnce({
            outcome: "refused",
            refusal,
            message,
        });
        expect(await result.current.party()).toBe(line);
        expect(held.openInvites).not.toHaveBeenCalled();
    },
);

it("releases a failed Party request so invites can open", async () => {
    const { result } = renderHook(() => usePartySheets());
    held.openParty.mockRejectedValueOnce(new Error("Disconnected"));
    expect(await result.current.party()).toBe(menuWords.partyFailed);
    expect(await result.current.friends()).toBeNull();
    expect(held.openInvites).toHaveBeenCalledOnce();
});
