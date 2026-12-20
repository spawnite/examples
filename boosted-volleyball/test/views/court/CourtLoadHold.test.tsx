// @vitest-environment jsdom
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { act, render } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";
import { ArenaTrait } from "../../../src/arena/arena";
import { CourtLoadHold } from "../../../src/views/court/CourtLoadHold";

//  A page can be welcomed into a room before the room's first step stands
//  the arena's record, so the court's views draw nothing yet and the
//  loaders sit idle: the loading screen holds until the record arrives,
//  and the court's models then hold it as files in flight. With no limit,
//  a record that never comes leaves the screen up, where the engine's
//  stall offers Retry after 20 s with no progress; the engine's own test
//  keeps an unlimited hold held past any timer.

/** Each call the court makes to the engine's hold, which still runs. */
const calls = vi.hoisted(
    () => [] as { isHolding: boolean; limitSeconds: number | undefined }[],
);
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        useLoadingHold: (
            ...[name, isHolding, options]: Parameters<
                typeof engine.useLoadingHold
            >
        ) => {
            calls.push({ isHolding, limitSeconds: options?.limitSeconds });
            engine.useLoadingHold(name, isHolding, options);
        },
    };
});

afterEach(() => {
    calls.length = 0;
});

function mount(world: Parameters<typeof WorldProvider>[0]["world"]) {
    return render(
        <WorldProvider world={world}>
            <CourtLoadHold />
        </WorldProvider>,
    );
}

it("holds the load while the room has stood no arena, and lets go as its record arrives", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const page = mount(world);
    const held = calls.at(-1)?.isHolding;
    act(() => {
        world.spawn(ArenaTrait({ version: 1, length: 40, width: 24 }));
    });
    const after = calls.at(-1)?.isHolding;
    page.unmount();
    expect({ held, after }).toEqual({ held: true, after: false });
});

it("holds nothing where the arena already stands, as in a welcome after the room's first step", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    world.spawn(ArenaTrait({ version: 1, length: 40, width: 24 }));
    const page = mount(world);
    page.unmount();
    expect(calls.every(({ isHolding }) => !isHolding)).toBe(true);
});

it("gives the hold no limit, so the screen never lifts onto an empty court", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const page = mount(world);
    page.unmount();
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.map(({ limitSeconds }) => limitSeconds)).toEqual(
        calls.map(() => undefined),
    );
});
