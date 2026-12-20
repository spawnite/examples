import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CoalSound } from "../../src/deep/coalSounds";
import { coalPop } from "../../src/effects/coalPop";
import { ItemsTakenEvent, TakeSource } from "../../src/gathering/gather";
import {
    showStrokeGain,
    TakeResponses,
} from "../../src/gathering/TakeResponses";
import { Material } from "../../src/gathering/resources";
import { noteShownGain } from "../../src/gathering/ownGain";
import { readItem } from "@spawnite/engine/inventory";

//  What a page shows of the room's accepted take: the coal's pop and sound,
//  and the amount that went in, on the taker's own page
//  alone. The engine's hooks are spies here, so the event the room sends
//  is handed to the view as a call, and what it asks the engine to show
//  reads as calls.

const own = { id: "own" };
const other = { id: "other" };
const world = {};
vi.hoisted(() => {
    window.history.replaceState(null, "", "/?gameMap=valley");
});
const hooks = vi.hoisted(() => ({
    show: vi.fn((_line: unknown) => ({
        update: () => true,
        dismiss: () => undefined,
        isShowing: () => true,
    })),
    spawn: vi.fn(),
    sound: vi.fn(),
    heard: new Map<unknown, (event: { record: unknown }) => void>(),
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCharacter: () => own,
    useWorld: () => world,
    useFloatingText: () => ({ show: hooks.show }),
    useParticles: () => ({ spawn: hooks.spawn }),
    useEvent: (
        event: unknown,
        listener: (event: { record: unknown }) => void,
    ) => {
        hooks.heard.set(event, listener);
    },
}));
vi.mock("../../src/deep/coalSounds", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/deep/coalSounds")>()),
    playCoalSound: hooks.sound,
}));

afterEach(() => {
    hooks.show.mockClear();
    hooks.spawn.mockReset();
    hooks.sound.mockReset();
    hooks.heard.clear();
});

it("places a gain at the bite and names it by the item's own name, as the bag does", () => {
    const floating = { show: hooks.show };
    const at = { x: 0, y: 2, z: 600.2 };
    showStrokeGain(floating, { at, item: Material.Wood, count: 2 });
    expect(hooks.show.mock.calls.map(([line]) => line)).toEqual([
        expect.objectContaining({
            at,
            text: `+2 ${readItem(Material.Wood).displayName}`,
        }),
    ]);
});

/** The room's take of `count` of `item` by `by`, as the page hears it,
 *  from the node `from`. */
function hear(
    record: {
        item: string;
        count: number;
        by: unknown;
        source: TakeSource;
        swingStartAtSeconds?: number;
    },
    from?: unknown,
) {
    //  Only a listener on the take's own event hears it.
    const listener = hooks.heard.get(ItemsTakenEvent);
    if (!listener) throw new Error("TakeResponses listens for no take.");
    listener({
        entity: from,
        record: { swingStartAtSeconds: -1, ...record, x: 4, y: 1, z: -2 },
    } as {
        record: unknown;
    });
}

it("pops a coal's take with its sparks and sound, and shows the taker the share that went in", () => {
    const page = render(<TakeResponses />);
    //  A partial take: two of a coal's five went into a nearly full bag.
    hear({ item: Material.Ember, count: 2, by: own, source: TakeSource.Coal });
    expect(hooks.spawn).toHaveBeenCalledWith(
        coalPop,
        expect.objectContaining({ at: { x: 4, y: 1, z: -2 } }),
    );
    expect(hooks.sound).toHaveBeenCalledWith(CoalSound.Take, {
        x: 4,
        y: 1,
        z: -2,
    });
    expect(hooks.show).toHaveBeenCalledTimes(1);
    expect(hooks.show.mock.calls[0][0]).toMatchObject({ text: "+2 Ember" });
    page.unmount();
});

it("pops another player's coal on this page with no amount", () => {
    const page = render(<TakeResponses />);
    hear({
        item: Material.Ember,
        count: 3,
        by: other,
        source: TakeSource.Coal,
    });
    expect(hooks.spawn).toHaveBeenCalledTimes(1);
    expect(hooks.sound).toHaveBeenCalledTimes(1);
    expect(hooks.show).not.toHaveBeenCalled();

    page.unmount();
});

it("shows the striker a stroke's gain line in green over the bite, with no flecks, which the hit's own chips stand for", () => {
    const page = render(<TakeResponses />);
    hear({
        item: Material.Wood,
        count: 3,
        by: own,
        source: TakeSource.Stroke,
    });
    expect(hooks.spawn).not.toHaveBeenCalled();
    expect(hooks.sound).not.toHaveBeenCalled();
    expect(hooks.show).toHaveBeenCalledTimes(1);
    const line = hooks.show.mock.calls[0][0] as {
        text: string;
        color: string;
        at: { y: number };
    };
    expect(line.text).toBe("+3 Wood");
    //  Green: its green channel well over its red and its blue.
    const [red, green, blue] = [1, 3, 5].map((at) =>
        parseInt(line.color.slice(at, at + 2), 16),
    );
    expect(green).toBeGreaterThan(red + 40);
    expect(green).toBeGreaterThan(blue + 40);
    //  Over the node's foot at about the chop's height, where the blade
    //  bit.
    expect(line.at.y).toBeGreaterThan(1 + 1);

    hear({
        item: Material.Wood,
        count: 2,
        by: other,
        source: TakeSource.Stroke,
    });
    expect(hooks.show).toHaveBeenCalledTimes(1);
    page.unmount();
});

it("starts each gain line clear of every line still rising, heard together or apart", () => {
    const clock = vi.spyOn(performance, "now");
    const page = render(<TakeResponses />);
    /** Each line's height over where it was taken at `seconds`. */
    const heightsAt = (seconds: number) =>
        hooks.show.mock.calls.map(([line], index) => {
            const { at, rise } = line as { at: { y: number }; rise: number };
            return at.y + (seconds - startedAt[index]) * rise;
        });
    const startedAt: number[] = [];
    for (const [seconds, count] of [
        [0, 1],
        [0, 2],
        [0.43, 3],
        [0.43, 4],
    ]) {
        clock.mockReturnValue(1000 + seconds * 1000);
        startedAt.push(seconds);
        hear({
            item: Material.Wood,
            count,
            by: own,
            source: TakeSource.Stroke,
        });
    }
    expect(hooks.show).toHaveBeenCalledTimes(4);
    const heights = heightsAt(0.43).sort((a, b) => a - b);
    for (let at = 1; at < heights.length; at++)
        expect(heights[at] - heights[at - 1]).toBeGreaterThan(0.29);
    page.unmount();
    clock.mockRestore();
});

it("draws the stroke's gain line in the number role with the material's picture", () => {
    const page = render(<TakeResponses />);
    hear({
        item: Material.Wood,
        count: 1,
        by: own,
        source: TakeSource.Stroke,
    });
    expect(hooks.show.mock.calls[0]?.[0]).toMatchObject({
        text: "+1 Wood",
        className: "ll-gain",
        iconUrl: "/assets/ui/items/wood.webp",
    });
    page.unmount();
});

it("draws no second line for the take a line shown at the strike stands for, and gives that line the room's count", () => {
    const page = render(<TakeResponses />);
    const tree = { id: "tree" };
    const line = {
        setCount: vi.fn(() => true),
        withdraw: vi.fn(),
        remove: vi.fn(),
        isShowing: () => true,
    };
    noteShownGain(world as never, {
        node: tree as never,
        swingStartAtSeconds: 4,
        count: 1,
        isStrikePending: () => true,
        line,
    });
    hear(
        {
            item: Material.Wood,
            count: 2,
            by: own,
            source: TakeSource.Stroke,
            swingStartAtSeconds: 4,
        },
        tree,
    );
    expect(hooks.show).not.toHaveBeenCalled();
    expect(line.setCount).toHaveBeenCalledWith(2);
    //  The tree's next take, with no line shown for it, draws its own.
    hear(
        {
            item: Material.Wood,
            count: 1,
            by: own,
            source: TakeSource.Stroke,
            swingStartAtSeconds: 5.2,
        },
        tree,
    );
    expect(hooks.show).toHaveBeenCalledTimes(1);
    page.unmount();
});

it("edges a take-down's refund line in dark, so it reads over sunlit grass", () => {
    render(<TakeResponses />);
    hear({
        item: Material.Wood,
        count: 16,
        by: own,
        source: TakeSource.Refund,
    });
    expect(hooks.show).toHaveBeenCalledWith(
        expect.objectContaining({
            text: `+16 ${readItem(Material.Wood).displayName}`,
            className: "text-base ll-refund",
        }),
    );
});
