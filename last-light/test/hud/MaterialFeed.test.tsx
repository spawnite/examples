// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EmbersBankedEvent } from "../../src/gathering/banking";
import { ItemsTakenEvent, TakeSource } from "../../src/gathering/gather";
import { Material } from "../../src/gathering/resources";
import { feedSeconds, MaterialFeed } from "../../src/hud/MaterialFeed";
import { LootCollectedEvent } from "@spawnite/engine/inventory";
import { ChestAnsweredEvent } from "../../src/landmarks/chest";
import {
    chestMoment,
    listChestStackTimes,
} from "../../src/landmarks/chestMoment";
import { HealItem } from "../../src/deep/heals";
import { PayTier } from "../../src/landmarks/pay";
import { ChestRefusal } from "../../src/landmarks/record";

//  The HUD's feed of takes: one line per take the local player's own
//  character made, from the room's take event, never from a count that
//  changed. The engine's hooks are spies here, as in TakeResponses' test.

const own = { id: "own" };
const other = { id: "other" };
const hooks = vi.hoisted(() => ({
    heard: new Map<unknown, (event: { record: unknown }) => void>(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useCharacter: () => own,
    useEvent: (
        event: unknown,
        listener: (event: { record: unknown }) => void,
    ) => {
        hooks.heard.set(event, listener);
    },
    //  The purse's embers.
    useWorldRead: () => 120,
}));
vi.mock("@spawnite/engine/inventory", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/inventory")>()),
    useItemCount: () => 14,
    readItem: (name: string) => ({ displayName: `${name} name` }),
    ItemIcon: ({ item }: { item: string }) => <i>{`${item} icon`}</i>,
}));

afterEach(() => {
    hooks.heard.clear();
});

function hear(record: { item: string; count: number; by: unknown }) {
    const listener = hooks.heard.get(ItemsTakenEvent);
    if (!listener) throw new Error("The feed listens for no take.");
    act(() =>
        listener({
            record: { ...record, source: TakeSource.Coal, x: 0, y: 0, z: 0 },
        }),
    );
}

it("adds a line for each of the player's own takes, with the bag's count", () => {
    const page = render(<MaterialFeed />);
    expect(page.queryByText("Wood")).toBeNull();

    hear({ item: Material.Wood, count: 4, by: own });

    expect(page.queryByText("+4")).not.toBeNull();
    expect(page.queryByText("Wood")).not.toBeNull();
    expect(page.queryByText("14")).not.toBeNull();
    page.unmount();
});

it("shows nothing for another player's take or an item that is no material", () => {
    const page = render(<MaterialFeed />);

    hear({ item: Material.Ore, count: 2, by: other });
    hear({ item: "revolver-charcoal-rounds", count: 6, by: own });

    expect(page.queryByText("Ore")).toBeNull();
    expect(page.queryByText("+6")).toBeNull();
    page.unmount();
});

it("adds a line for loot the player's character picked up, such as a felled tree's chunks", () => {
    const page = render(<MaterialFeed />);
    const listener = hooks.heard.get(LootCollectedEvent);
    if (!listener) throw new Error("The feed listens for no pickup.");

    act(() => listener({ record: { item: Material.Wood, count: 3 } }));

    expect(page.queryByText("+3")).not.toBeNull();
    page.unmount();
});

it("sums quick takes of one material into its line while it shows, and keeps it the feed's time from the last", () => {
    vi.useFakeTimers();
    try {
        const page = render(<MaterialFeed />);
        hear({ item: Material.Wood, count: 1, by: own });
        act(() => {
            vi.advanceTimersByTime(1200);
        });
        hear({ item: Material.Wood, count: 1, by: own });
        hear({ item: Material.Ore, count: 3, by: own });
        expect(page.queryByText("+2")).not.toBeNull();
        expect(page.queryByText("+3")).not.toBeNull();
        expect(page.queryAllByText("Wood")).toHaveLength(1);
        expect(page.queryByText("Ore")).not.toBeNull();
        //  The first take's time has run out, the second's has not.
        act(() => {
            vi.advanceTimersByTime(feedSeconds * 1000 - 600);
        });
        expect(page.queryByText("Wood")).not.toBeNull();
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(page.queryByText("Wood")).toBeNull();
        page.unmount();
    } finally {
        vi.useRealTimers();
    }
});

it("gives way, when full, to the line taken longest ago, so a line a take just added to stays", () => {
    vi.useFakeTimers();
    try {
        const page = render(<MaterialFeed />);
        for (const item of [
            Material.Wood,
            Material.Ore,
            Material.Sulfur,
            Material.Ember,
        ]) {
            hear({ item, count: 1, by: own });
            act(() => {
                vi.advanceTimersByTime(500);
            });
        }
        hear({ item: Material.Wood, count: 2, by: own });
        act(() => {
            vi.advanceTimersByTime(500);
        });
        hear({ item: Material.Blackwood, count: 1, by: own });

        expect(page.queryByText("Wood")).not.toBeNull();
        expect(page.queryByText("+3")).not.toBeNull();
        expect(page.queryByText("Ore")).toBeNull();
        expect(page.queryByText("Sulfur")).not.toBeNull();
        expect(page.queryByText("Ember")).not.toBeNull();
        expect(page.queryByText("Blackwood")).not.toBeNull();
        page.unmount();
    } finally {
        vi.useRealTimers();
    }
});

it("lets each line go 4 s after its own last take, one that took an evicted line's place included", () => {
    vi.useFakeTimers();
    try {
        const page = render(<MaterialFeed />);
        //  Four lines, half a second apart, and a fifth at 2 s that takes
        //  the place of the first.
        for (const item of [
            Material.Wood,
            Material.Ore,
            Material.Sulfur,
            Material.Ember,
        ]) {
            hear({ item, count: 1, by: own });
            act(() => {
                vi.advanceTimersByTime(500);
            });
        }
        hear({ item: Material.Blackwood, count: 1, by: own });
        expect(page.queryByText("Wood")).toBeNull();
        const shown = () =>
            ["Ore", "Sulfur", "Ember", "Blackwood"].filter(
                (name) => page.queryByText(name) !== null,
            );
        expect(shown()).toEqual(["Ore", "Sulfur", "Ember", "Blackwood"]);
        //  At 4 s the evicted line's time runs out, and takes no other.
        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(shown()).toEqual(["Ore", "Sulfur", "Ember", "Blackwood"]);
        //  At 4.5 s the second line's runs out.
        act(() => {
            vi.advanceTimersByTime(500);
        });
        expect(shown()).toEqual(["Sulfur", "Ember", "Blackwood"]);
        //  At 6 s the fifth's, the last, and not a moment before.
        act(() => {
            vi.advanceTimersByTime(1499);
        });
        expect(shown()).toEqual(["Blackwood"]);
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(shown()).toEqual([]);
        page.unmount();
    } finally {
        vi.useRealTimers();
    }
});

it("shows a haul that banks as a line of its own, with the purse's count and not the bag's", () => {
    const page = render(<MaterialFeed />);
    hear({ item: Material.Ember, count: 3, by: own });
    expect(page.queryByText("Ember")).not.toBeNull();
    expect(page.queryByText("14")).not.toBeNull();
    act(() =>
        hooks.heard.get(EmbersBankedEvent)?.({
            record: { count: 12, isFirst: false },
        }),
    );
    expect(page.queryByText("Banked")).not.toBeNull();
    expect(page.queryByText("+12")).not.toBeNull();
    expect(page.queryByText("120")).not.toBeNull();
    //  The take's line stays as it was.
    expect(page.queryByText("+3")).not.toBeNull();
    page.unmount();
});

it("lands each stack a chest paid as its line once the stack reaches the feed, and none for a refusal", () => {
    vi.useFakeTimers();
    try {
        const page = render(<MaterialFeed />);
        const listener = hooks.heard.get(ChestAnsweredEvent);
        if (!listener) throw new Error("The feed listens for no chest.");
        act(() =>
            listener({
                record: {
                    tier: "",
                    refusal: ChestRefusal.BagFull,
                    stacks: [{ item: Material.Ore, count: 9 }],
                    opensAtSeconds: 0,
                },
            }),
        );
        act(() =>
            listener({
                record: {
                    tier: PayTier.Floor,
                    refusal: "",
                    stacks: [
                        { item: Material.Wood, count: 6 },
                        { item: Material.Ore, count: 2 },
                    ],
                    opensAtSeconds: 0,
                },
            }),
        );
        const [first, second] = listChestStackTimes(2);
        //  Nothing lands while the stacks stand under the screen's middle.
        act(() => {
            vi.advanceTimersByTime(first.bagAtMs);
        });
        expect(page.queryByText("Wood")).toBeNull();
        act(() => {
            vi.advanceTimersByTime(chestMoment.toBagMs);
        });
        expect(page.queryByText("+6")).not.toBeNull();
        expect(page.queryByText("Ore")).toBeNull();
        act(() => {
            vi.advanceTimersByTime(second.bagAtMs - first.bagAtMs);
        });
        expect(page.queryByText("+2")).not.toBeNull();
        expect(page.queryByText("+9")).toBeNull();
        page.unmount();
    } finally {
        vi.useRealTimers();
    }
});

it("lands a chest's other bag items as lines of their own, as a fort's bandage and a cache's rounds", () => {
    vi.useFakeTimers();
    try {
        const page = render(<MaterialFeed />);
        const listener = hooks.heard.get(ChestAnsweredEvent);
        if (!listener) throw new Error("The feed listens for no chest.");
        act(() =>
            listener({
                record: {
                    tier: PayTier.Floor,
                    refusal: "",
                    stacks: [
                        { item: Material.Ember, count: 8 },
                        { item: HealItem.Bandage, count: 1 },
                        { item: "revolver-charcoal-rounds", count: 12 },
                    ],
                    opensAtSeconds: 0,
                },
            }),
        );
        const last = listChestStackTimes(3).at(-1);
        if (!last) throw new Error("Three stacks have no times.");
        act(() => {
            vi.advanceTimersByTime(last.bagAtMs + chestMoment.toBagMs);
        });
        expect(page.queryByText("+8")).not.toBeNull();
        expect(page.queryByText("Ember")).not.toBeNull();
        expect(page.queryByText("+1")).not.toBeNull();
        expect(page.queryByText("bandage name")).not.toBeNull();
        expect(page.queryByText("bandage icon")).not.toBeNull();
        expect(page.queryByText("+12")).not.toBeNull();
        expect(
            page.queryByText("revolver-charcoal-rounds name"),
        ).not.toBeNull();
        page.unmount();
    } finally {
        vi.useRealTimers();
    }
});

it("shows a take or a pickup of a thing that is no material nowhere", () => {
    const page = render(<MaterialFeed />);
    hear({ item: HealItem.Bandage, count: 1, by: own });
    expect(page.queryByText("+1")).toBeNull();
    page.unmount();
});
