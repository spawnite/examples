// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MotionConfig } from "motion/react";
import { OrthographicCamera } from "three";
import {
    emitEvent,
    requireAuthority,
    WelcomesTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import { CargoMovedEvent } from "@spawnite/engine/carrying";
import { findBoat } from "../../src/dock/boat";
import {
    findCounter,
    findSocket,
    TreasuryReceiptEvent,
} from "../../src/juice/stations";
import { FruitStandTrait } from "../../src/juice/stationUsers";
import { RewardEffects } from "../../src/views/RewardEffects";
import { useHud } from "../../src/hud/hudStore";
import { Treasury } from "../../src/hud/CoinPill";
import { mountIsland, unmountIslands } from "../hud/islandWorld";

const spawn = vi.hoisted(() => vi.fn());

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useParticles: () => ({ spawn }),
}));

const camera = new OrthographicCamera(-20, 20, 40, -40, 0.1, 100);
camera.position.set(0, 50, 20);
camera.rotation.x = -Math.PI / 2;
camera.updateMatrixWorld();
const view = { camera, size: { width: 400, height: 800, top: 0, left: 0 } };
let frame: () => void;
vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<typeof import("@react-three/fiber")>()),
    useFrame: (draw: (state: typeof view) => void) => {
        frame = () => draw(view);
    },
}));

afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
});

it("shows only receipts, groups a delivery and keeps a bonus separate with motion off", async () => {
    const { world } = await mountIsland();
    const writer = requireAuthority(world);
    const boat = findBoat(world);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(
        <WorldProvider world={world}>
            <MotionConfig reducedMotion="always">
                <Treasury coins={100} isVisiting={false} />
                <RewardEffects />
            </MotionConfig>
        </WorldProvider>,
    );
    const unload = () =>
        emitEvent(writer, CargoMovedEvent, {
            cargo: "lime-juice",
            from: null,
            to: boat,
            data: null,
        });
    act(() => {
        unload();
        drainEvents(world);
        frame();
    });
    expect(screen.queryByText(/\+/)).toBeNull();
    act(() => {
        for (let bottle = 0; bottle < 2; bottle++) {
            emitEvent(writer, TreasuryReceiptEvent, {
                cargo: "lime-juice",
                unit: 9,
                count: 1,
                coins: 9,
            });
            unload();
        }
        emitEvent(writer, TreasuryReceiptEvent, {
            cargo: "",
            unit: 0,
            count: 0,
            coins: 12,
        });
        drainEvents(world);
        frame();
    });
    expect(screen.getByText("+18")).toBeTruthy();
    expect(screen.getByText("2 bottles × 9")).toBeTruthy();
    expect(screen.getByText("+12")).toBeTruthy();
    expect(screen.getByText("Boat bonus")).toBeTruthy();
    expect(document.querySelectorAll("[data-coin-burst] svg")).toHaveLength(2);
    act(() => {
        vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByText(/\+/)).toBeNull();
});

it("puts only the unlocated amount by the treasury when a cargo move is lost", async () => {
    const { world } = await mountIsland();
    const writer = requireAuthority(world);
    render(
        <WorldProvider world={world}>
            <Treasury coins={100} isVisiting={false} />
            <RewardEffects />
        </WorldProvider>,
    );
    const coin = document.querySelector(".island-treasury-coin")!;
    vi.spyOn(coin, "getBoundingClientRect").mockReturnValue(
        new DOMRect(260, 18, 32, 32),
    );
    const sale = (count: number) =>
        emitEvent(writer, TreasuryReceiptEvent, {
            cargo: "lime-juice",
            unit: 6,
            count,
            coins: count * 6,
        });
    act(() => {
        sale(1);
        sale(2);
        emitEvent(writer, CargoMovedEvent, {
            from: null,
            to: findCounter(world),
            cargo: "lime-juice",
            data: null,
        });
        sale(3);
        emitEvent(writer, CargoMovedEvent, {
            from: null,
            to: findBoat(world),
            cargo: "lime-juice",
            data: null,
        });
        drainEvents(world);
        frame();
    });
    const burst = (amount: string) =>
        screen.getByText(amount).closest<HTMLElement>("[data-coin-burst]")!;
    const unknown = burst("+6");
    expect(unknown.textContent).toBe("+6");
    expect(unknown.querySelector("svg")).toBeNull();
    expect(unknown.style.top).toBe("34px");
    expect(parseFloat(unknown.style.left)).toBeLessThanOrEqual(260);
    expect(parseFloat(unknown.style.left)).toBeGreaterThan(220);
    expect(burst("+12").textContent).toContain("2 bottles × 6");
    expect(burst("+18").textContent).toContain("3 bottles × 6");
    expect(parseFloat(burst("+12").style.left)).toBeLessThan(200);
    expect(parseFloat(burst("+18").style.left)).toBeGreaterThan(200);
});

it("clears a sale under a sheet and never replays the sales it covered", async () => {
    const { world } = await mountIsland(undefined, 1);
    render(
        <WorldProvider world={world}>
            <RewardEffects />
        </WorldProvider>,
    );
    const sell = () =>
        act(() => {
            emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
                cargo: "lime",
                unit: 5,
                count: 2,
                coins: 10,
            });
            emitEvent(requireAuthority(world), CargoMovedEvent, {
                from: null,
                to: world.query(FruitStandTrait)[0],
                cargo: "lime",
                data: null,
            });
            drainEvents(world);
            frame();
        });
    sell();
    expect(screen.getByText("+10")).toBeTruthy();
    expect(screen.getByText("2 limes × 5")).toBeTruthy();
    act(() => useHud.getState().openTreasury());
    expect(screen.queryByText("+10")).toBeNull();
    sell();
    act(() => useHud.getState().close());
    act(() => frame());
    expect(screen.queryByText(/\+/)).toBeNull();
});

it("puffs only once as a pick of several fruit lands", async () => {
    const { world, ada } = await mountIsland();
    const tree = findSocket(world, 0);
    render(
        <WorldProvider world={world}>
            <RewardEffects />
        </WorldProvider>,
    );
    act(() => {
        for (let fruit = 0; fruit < 3; fruit++) {
            emitEvent(requireAuthority(world), CargoMovedEvent, {
                from: tree,
                to: ada,
                cargo: "lime",
                data: null,
            });
        }
        drainEvents(world);
    });
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/\+/)).toBeNull();
});

it("keeps a sale after a new snapshot separate from the previous island", async () => {
    const { world } = await mountIsland();
    world.add(WelcomesTrait({ count: 1 }));
    render(
        <WorldProvider world={world}>
            <RewardEffects />
        </WorldProvider>,
    );
    const sell = () => {
        emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
            cargo: "lime",
            unit: 5,
            count: 2,
            coins: 10,
        });
        drainEvents(world);
        frame();
    };
    act(sell);
    expect(screen.getByText("+10")).toBeTruthy();
    await act(async () => {
        world.set(WelcomesTrait, { count: 2 });
        stepWorld(world);
        sell();
    });
    expect(screen.getByText("+10")).toBeTruthy();
    expect(screen.queryByText("+20")).toBeNull();
});
