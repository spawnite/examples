// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { BoatPointer } from "../../src/hud/BoatPointer";
import { markerHandSeconds } from "../../src/hud/MarkerHand";
import { useHud } from "../../src/hud/hudStore";
import { mountIsland, unmountIslands } from "./islandWorld";

afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
});

//  drei's Html needs a canvas; its children stand in for it here.
vi.mock("@react-three/drei", async (original) => ({
    ...(await original<typeof import("@react-three/drei")>()),
    Html: ({ children }: { children: ReactNode }) => children,
}));

// The canvas normally sets visibility from the camera each frame.
vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<typeof import("@react-three/fiber")>()),
    useFrame: () => undefined,
}));

it("keeps the boat shortcut tappable without a second hand during another goal", async () => {
    const { world } = await mountIsland(undefined, 3);
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [0],
    });
    act(() => useHud.getState().setBoatOutOfSight(true));
    vi.useFakeTimers();
    const pointer = (showHand: boolean) => (
        <WorldProvider world={world}>
            <BoatPointer showHand={showHand} />
        </WorldProvider>
    );
    const { container, rerender } = render(pointer(false));
    act(() => {
        vi.advanceTimersByTime(markerHandSeconds * 1000);
    });
    expect(container.querySelector("[data-marker-hand]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the boat" }));
    expect(useHud.getState().isTradeView).toBe(true);
    rerender(pointer(true));
    act(() => {
        vi.advanceTimersByTime(markerHandSeconds * 1000);
    });
    expect(container.querySelector("[data-marker-hand]")).not.toBeNull();
});

it("marks the first approach from the dock upgrade until the boat is visible in its berth", async () => {
    const { world } = await mountIsland(undefined, 3);
    const boat = findBoat(world)!;
    const authority = requireAuthority(world);
    setTrait(authority, boat, BoatTrait, { arrivesAtSeconds: 0 });
    render(
        <WorldProvider world={world}>
            <BoatPointer />
        </WorldProvider>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    act(() => {
        setTrait(authority, boat, BoatTrait, {
            arrivesAtSeconds: readUnixSeconds(world) + 8,
        });
        stepWorld(world);
    });
    expect(await screen.findByText("First sail in 8s")).toBeTruthy();
    act(() => useHud.getState().setBoatOutOfSight(true));
    act(() => {
        setTrait(authority, boat, BoatTrait, { state: BoatState.Arriving });
        stepWorld(world);
    });
    const marker = await screen.findByRole("button", { name: /Sailing in/ });
    fireEvent.click(marker);
    expect(useHud.getState().isTradeView).toBe(true);
    act(() => useHud.getState().setBoatOutOfSight(false));
    expect(screen.queryByRole("button")).toBeNull();
    act(() => useHud.getState().select(null));
    act(() => {
        setTrait(authority, boat, BoatTrait, {
            state: BoatState.Moored,
            asks: [4],
            loaded: [0],
        });
        stepWorld(world);
    });
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
    act(() => useHud.getState().setBoatOutOfSight(true));
    expect(screen.getByRole("button").textContent).toBe("Boat");
    act(() => {
        setTrait(authority, boat, BoatTrait, {
            state: BoatState.Away,
            sailed: 1,
        });
        stepWorld(world);
    });
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
});
