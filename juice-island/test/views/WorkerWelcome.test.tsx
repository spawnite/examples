// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { type PropsWithChildren } from "react";
import {
    type Entity,
    WorldProvider,
    requireAuthority,
    setTrait,
    emitEvent,
} from "@spawnite/engine";
import { CargoMovedEvent } from "@spawnite/engine/carrying";
import { drainEvents } from "@spawnite/engine/testing";
import { findHelpers, findSocket } from "../../src/juice/stations";
import { HelpersTrait, IslandWorkerTrait } from "../../src/workers/helpers";
import { IslandAction, writeIslandLog } from "../../src/records/islandRecord";
import { useNewWorker } from "../../src/views/WorkerWelcome";
import { mountIsland, unmountIslands } from "../hud/islandWorld";

afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    await unmountIslands();
});

it("marks the new worker until that worker picks the fruit", async () => {
    const { world, ada } = await mountIsland();
    const writer = requireAuthority(world);
    const worker = world.spawn(IslandWorkerTrait({ index: 0 }));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = renderHook(useNewWorker, {
        wrapper: ({ children }: PropsWithChildren) => (
            <WorldProvider world={world}>{children}</WorldProvider>
        ),
    });
    expect(result.current).toBeUndefined();
    await act(async () => {
        setTrait(writer, findHelpers(world)!, HelpersTrait, { workers: 1 });
        writeIslandLog(writer, world, {
            player: ada,
            action: IslandAction.Hired,
            thing: "worker",
        });
    });
    expect(result.current).toBe(worker);
    const pick = (to: Entity) =>
        act(() => {
            emitEvent(writer, CargoMovedEvent, {
                from: findSocket(world, 0),
                to,
                cargo: "lime",
                data: null,
            });
            drainEvents(world);
        });
    pick(ada);
    act(() => {
        vi.advanceTimersByTime(4500);
    });
    expect(result.current).toBe(worker);
    pick(worker);
    act(() => {
        vi.advanceTimersByTime(1250);
    });
    expect(result.current).toBeUndefined();
});
