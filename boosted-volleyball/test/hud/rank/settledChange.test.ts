// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
    keepSettledChange,
    readKeptChange,
    readShownChange,
    type SettledChange,
} from "../../../src/hud/rank/settledChange";

afterEach(() => sessionStorage.clear());

const rank = {
    isRatingAvailable: true,
    ordinal: 15.28,
    matchesPlayed: 23,
    change: null,
};
const kept: SettledChange = {
    playerId: "jamie",
    ordinal: 15.28,
    matchesPlayed: 23,
    change: 0.36,
};

it("shows the room's own change first", () => {
    expect(readShownChange({ ...rank, change: -0.5 }, "jamie", kept)).toBe(
        -0.5,
    );
});

it("shows the change kept from the match while the rating still stands there", () => {
    expect(readShownChange(rank, "jamie", kept)).toBe(0.36);
});

it("keeps a real zero", () => {
    expect(readShownChange(rank, "jamie", { ...kept, change: 0 })).toBe(0);
});

it.each([
    ["a newer rating", { ...rank, ordinal: 15.9 }, "jamie"],
    [
        "a newer match at the same rating",
        { ...rank, matchesPlayed: 24 },
        "jamie",
    ],
    ["another player", rank, "alex"],
    ["no rating", { ...rank, isRatingAvailable: false }, "jamie"],
])("drops a kept change for %s", (_, shown, playerId) => {
    expect(readShownChange(shown, playerId, kept)).toBe(null);
});

it("keeps a settled change for the next page of the tab, and only a settled one", async () => {
    keepSettledChange({ ...rank, change: 0.36 }, "jamie");
    keepSettledChange(rank, "jamie");
    keepSettledChange(
        { ...rank, isRatingAvailable: false, change: 1 },
        "jamie",
    );
    //  The lobby's page is a new document: a fresh module reads the tab's
    //  storage, not the match page's memory.
    vi.resetModules();
    const fresh = await import("../../../src/hud/rank/settledChange");
    expect(fresh.readKeptChange()).toEqual(kept);
});

it("reads nothing from an empty or a foreign entry", () => {
    expect(readKeptChange()).toBe(null);
    sessionStorage.setItem("sandshot.settledRankChange", '{"change":"lots"}');
    expect(readKeptChange()).toBe(null);
});
