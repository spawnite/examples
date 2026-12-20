// @vitest-environment jsdom
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, vi } from "vitest";
import { useSearchSeconds } from "../../src/lobby/useLobbyMenu";

//  The search's whole seconds on the room's stepped clock.

const clock = vi.hoisted(() => ({ seconds: 0 }));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readGameSeconds: () => clock.seconds,
}));

afterEach(() => {
    clock.seconds = 0;
});

function mount(
    world: Parameters<typeof WorldProvider>[0]["world"],
    since: number,
) {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <WorldProvider world={world}>{children}</WorldProvider>
    );
    return renderHook(() => useSearchSeconds(true, since), { wrapper });
}

it("floors the search's span, not each end of it, so the bots' line turns at 20 s whole", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    clock.seconds = 120.0;
    const hook = mount(world, 100.9);
    expect(hook.result.current).toBe(19);
    clock.seconds = 120.95;
    hook.rerender();
    expect(hook.result.current).toBe(20);
});

it("reads 0 before the room's clock runs", ({ createTestWorld }) => {
    const { world } = createTestWorld();
    clock.seconds = Number.NaN;
    const hook = mount(world, 0);
    expect(hook.result.current).toBe(0);
});
