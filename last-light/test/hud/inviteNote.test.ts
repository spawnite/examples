// @vitest-environment node
import { expect, it } from "vitest";
import { isInviteNoteShown } from "../../src/hud/inviteNote";

//  Whether the first card tells a player to invite friends before planting,
//  by each way the page knows the group planted.

const none = {
    isPlanted: false,
    wasSeenPlanted: false,
    isPacked: false,
    waiting: null,
};

it.each([
    ["a newcomer or a party that never planted", none, true],
    ["a standing home", { ...none, isPlanted: true }, false],
    [
        "a home gone before the view says so",
        { ...none, wasSeenPlanted: true },
        false,
    ],
    ["the group's packed home", { ...none, isPacked: true }, false],
    [
        "an old home a plant goes back to",
        { ...none, waiting: { isInGroup: false } },
        false,
    ],
    [
        "an old home, in a party that never planted",
        { ...none, waiting: { isInGroup: true } },
        true,
    ],
    [
        "an old home, in a party whose home is packed",
        { ...none, isPacked: true, waiting: { isInGroup: true } },
        false,
    ],
] as const)("%s", (_name, state, isShown) => {
    expect(isInviteNoteShown(state)).toBe(isShown);
});
