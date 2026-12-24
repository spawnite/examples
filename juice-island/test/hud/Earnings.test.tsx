// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    emitEvent,
    requireWorldId,
    requireAuthority,
    setTrait,
    stepWorld,
    WelcomesTrait,
    WorldProvider,
    RoomStatus,
    useRoom,
} from "@spawnite/engine";
import { drainEvents, setHeldWorld } from "@spawnite/engine/testing";
import { CoinPill } from "../../src/hud/CoinPill";
import { useLobby } from "../../src/lobby/lobbyStore";
import { useHud } from "../../src/hud/hudStore";
import { findTreasury } from "../../src/juice/treasury";
import {
    OpeningStep,
    OpeningStepPaidEvent,
    TreasuryReceiptEvent,
    TreasuryTrait,
} from "../../src/juice/stations";
import { mountIsland, unmountIslands } from "./islandWorld";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    useLobby.setState(useLobby.getInitialState(), true);
    useHud.setState(useHud.getInitialState(), true);
    useRoom.setState(useRoom.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

async function drawTreasury(isWelcomed = true, level?: number) {
    const { world } = await mountIsland(undefined, level);
    useRoom.setState({ status: RoomStatus.Joined });
    if (isWelcomed) {
        world.add(WelcomesTrait({ count: 1 }));
        setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
            coins: 100,
        });
    } else {
        world.query(TreasuryTrait)[0].destroy();
    }
    vi.useFakeTimers({
        toFake: [
            "Date",
            "setInterval",
            "clearInterval",
            "setTimeout",
            "clearTimeout",
        ],
    });
    render(
        <WorldProvider world={world}>
            <CoinPill />
        </WorldProvider>,
    );
    return world;
}

const sell = (world: Awaited<ReturnType<typeof drawTreasury>>, count: number) =>
    emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
        cargo: "lime-juice",
        unit: 6,
        count,
        coins: count * 6,
    });

it("shows zero from arrival and counts the first sale without projecting it", async () => {
    const world = await drawTreasury(true, 1);
    expect(screen.getByText("0/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(details.getByText("0 coins/min")).toBeTruthy();
    expect(details.getByText("0 coins/sec")).toBeTruthy();
    act(() => {
        emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
            cargo: "lime",
            unit: 5,
            count: 2,
            coins: 10,
        });
        drainEvents(world);
    });
    expect(screen.getByText("+10/min")).toBeTruthy();
    expect(details.getByText("10 coins/min")).toBeTruthy();
    expect(details.getByText("0.17 coins/sec")).toBeTruthy();
});

it("groups close sales and separates gifts and spending from the rolling gross rate", async () => {
    const world = await drawTreasury();
    act(() => {
        sell(world, 1);
        emitEvent(requireAuthority(world), OpeningStepPaidEvent, {
            opening: OpeningStep.BottleSold,
            coins: 15,
        });
        drainEvents(world);
        vi.advanceTimersByTime(500);
        sell(world, 3);
        drainEvents(world);
    });
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    expect(
        screen.getByText("Lime juice · 4 bottles × 6 = 24 coins"),
    ).toBeTruthy();
    act(() => useHud.getState().close());
    expect(screen.getByText("+24/min")).toBeTruthy();
    act(() => {
        vi.advanceTimersByTime(58500);
    });
    await act(async () => {
        sell(world, 2);
        emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
            coins: 12,
            count: 0,
            cargo: "",
            unit: 0,
        });
        setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
            coins: 113,
        });
        drainEvents(world);
    });
    expect(screen.getByText("+48/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(
        details.getByText("Lime juice · 2 bottles × 6 = 12 coins"),
    ).toBeTruthy();
    expect(details.getByText("+36")).toBeTruthy();
    expect(details.getByText("+12")).toBeTruthy();
    expect(details.getByText("+15")).toBeTruthy();
    expect(details.getByText("−50")).toBeTruthy();
    expect(details.getByText("0.8 coins/sec")).toBeTruthy();
    act(() => {
        vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("+42/min")).toBeTruthy();
    act(() => {
        vi.advanceTimersByTime(59000);
    });
    expect(screen.getByText("0/min")).toBeTruthy();
    expect(details.getByText("0 coins/sec")).toBeTruthy();
    expect(details.getByText("+36")).toBeTruthy();
});

it("starts a new sample after a rejoin to the same island", async () => {
    const world = await drawTreasury();
    act(() => {
        sell(world, 1);
        drainEvents(world);
    });
    expect(screen.getByText("+6/min")).toBeTruthy();
    act(() => useRoom.setState({ status: RoomStatus.Reconnecting }));
    act(() => useRoom.setState({ status: RoomStatus.Joined }));
    await act(async () => {
        setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
            coins: 70,
        });
        world.set(WelcomesTrait, { count: 2 });
        stepWorld(world);
    });
    expect(screen.getByText("0/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    expect(screen.queryByText("Lime juice · 1 bottle · 6 coins")).toBeNull();
    const details = within(screen.getByTestId("pane"));
    expect(details.queryByText("−30")).toBeNull();
    await act(async () => {
        setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
            coins: 65,
        });
        stepWorld(world);
    });
    expect(details.getByText("−5")).toBeTruthy();
});

it("keeps the same visit when browsing other islands without sailing", async () => {
    const world = await drawTreasury();
    act(() => {
        sell(world, 1);
        drainEvents(world);
    });
    act(() => useLobby.getState().open());
    expect(screen.queryByRole("button", { name: /Treasury/ })).toBeNull();
    act(() => useLobby.getState().close());
    expect(screen.getByText("+6/min")).toBeTruthy();
    act(() => useLobby.getState().open());
    act(() => {
        vi.advanceTimersByTime(30000);
        sell(world, 2);
        drainEvents(world);
    });
    act(() => useLobby.getState().close());
    expect(screen.getByText("+18/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    expect(
        screen.getByText("Lime juice · 2 bottles × 6 = 12 coins"),
    ).toBeTruthy();
});

it("starts at the settled balance after the hidden frame's queued payments", async () => {
    const world = await drawTreasury();
    const hidden = vi.spyOn(document, "hidden", "get");
    const visibility = (value: boolean) => {
        hidden.mockReturnValue(value);
        act(() => {
            document.dispatchEvent(new Event("visibilitychange"));
        });
    };
    visibility(true);
    visibility(false);
    await act(async () => {
        const writer = requireAuthority(world);
        stepWorld(world);
        sell(world, 20);
        emitEvent(writer, TreasuryReceiptEvent, {
            coins: 12,
            count: 0,
            cargo: "",
            unit: 0,
        });
        emitEvent(writer, OpeningStepPaidEvent, {
            opening: OpeningStep.BottleSold,
            coins: 15,
        });
        setTrait(writer, findTreasury(world)!, TreasuryTrait, { coins: 247 });
        drainEvents(world);
    });
    await act(async () => {
        vi.advanceTimersByTime(5000);
        setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
            coins: 246,
        });
        sell(world, 1);
        drainEvents(world);
        vi.advanceTimersByTime(25000);
    });
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(details.getByText("+6")).toBeTruthy();
    expect(details.getByText("−7")).toBeTruthy();
    expect(details.getAllByText("0")).toHaveLength(2);
    expect(details.getByText("6 coins/min")).toBeTruthy();
});

it("includes the boat bonus in earnings without inflating the last sale", async () => {
    const world = await drawTreasury();
    act(() => {
        sell(world, 4);
        emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
            coins: 12,
            count: 0,
            cargo: "",
            unit: 0,
        });
        drainEvents(world);
    });
    expect(screen.getByText("+36/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    expect(
        screen.getByText("Lime juice · 4 bottles × 6 = 24 coins"),
    ).toBeTruthy();
});

it("counts payments after a new snapshot even when they share its frame", async () => {
    const world = await drawTreasury();
    const writer = requireAuthority(world);
    const treasury = findTreasury(world)!;
    const balance = (coins: number) =>
        setTrait(writer, treasury, TreasuryTrait, { coins });
    act(() => {
        sell(world, 4);
        drainEvents(world);
    });
    await act(async () => {
        balance(70);
        world.set(WelcomesTrait, { count: 2 });
        balance(71);
        stepWorld(world);
        sell(world, 1);
        drainEvents(world);
    });
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(details.getByText("+6")).toBeTruthy();
    expect(details.getByText("−5")).toBeTruthy();
    await act(async () => {
        balance(150);
        world.set(WelcomesTrait, { count: 3 });
        balance(177);
        stepWorld(world);
        emitEvent(writer, TreasuryReceiptEvent, {
            coins: 12,
            count: 0,
            cargo: "",
            unit: 0,
        });
        emitEvent(writer, OpeningStepPaidEvent, {
            opening: OpeningStep.BottleSold,
            coins: 15,
        });
        drainEvents(world);
    });
    const resynced = within(screen.getByTestId("pane"));
    expect(resynced.getByText("+12")).toBeTruthy();
    expect(resynced.getByText("+15")).toBeTruthy();
    expect(resynced.getAllByText("0")).toHaveLength(2);
    expect(resynced.queryByText("Last sale")).toBeNull();
});

it.each([
    { visit: "first welcome", islands: ["home"], late: false },
    { visit: "rejoin", islands: ["home", "home"], late: false },
    {
        visit: "sail away and back",
        islands: ["home", "away", "home"],
        late: false,
    },
    { visit: "late HUD", islands: ["home"], late: true },
])(
    "keeps only this visit’s receipts through $visit",
    async ({ islands, late }) => {
        if (late) useLobby.getState().open();
        const world = await drawTreasury(false);
        expect(screen.queryByRole("button", { name: /Treasury/ })).toBeNull();
        const writer = requireAuthority(world);
        for (const [index, id] of islands.entries()) {
            const batch = index + 1;
            const price = batch * 6;
            const spend = batch * 5;
            const opening = 70 + index * 100;
            await act(async () => {
                setHeldWorld(world, { id: requireWorldId(id) });
                const treasury =
                    findTreasury(world) ?? world.spawn(TreasuryTrait);
                setTrait(writer, treasury, TreasuryTrait, { coins: opening });
                if (index === 0) world.add(WelcomesTrait({ count: 1 }));
                else world.set(WelcomesTrait, { count: batch });
                setTrait(writer, treasury, TreasuryTrait, {
                    coins: opening + price - spend,
                });
                stepWorld(world);
                sell(world, batch);
                drainEvents(world);
            });
            if (late) {
                expect(
                    screen.queryByRole("button", { name: /Treasury/ }),
                ).toBeNull();
                act(() => useLobby.getState().close());
            }
            fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
            const pane = within(screen.getByTestId("pane"));
            expect(pane.getByText(`+${price}`)).toBeTruthy();
            expect(pane.getByText(`−${spend}`)).toBeTruthy();
            act(() => useHud.getState().close());
        }
    },
);

it("shows the repeatable value of a lime harvest before the first sale", async () => {
    await drawTreasury(true, 1);
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(details.getByText("2 limes × 5 = 10 coins")).toBeTruthy();
    expect(details.queryByText("Last sale")).toBeNull();
});

it("explains the actual price per lime and never makes one up for mixed prices", async () => {
    const world = await drawTreasury();
    const sellLimes = (count: number, unit: number) => {
        emitEvent(requireAuthority(world), TreasuryReceiptEvent, {
            cargo: "lime",
            unit,
            count,
            coins: count * unit,
        });
        drainEvents(world);
    };
    act(() => sellLimes(2, 5));
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(details.getByText("2 limes × 5 = 10 coins")).toBeTruthy();
    act(() => sellLimes(1, 50));
    expect(details.getByText("3 limes · 60 coins")).toBeTruthy();
});
