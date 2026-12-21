// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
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
    vi.useRealTimers();
    vi.restoreAllMocks();
    useLobby.setState(useLobby.getInitialState(), true);
    useHud.setState(useHud.getInitialState(), true);
    useRoom.setState(useRoom.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

async function drawTreasury(isWelcomed = true) {
    const { world } = await mountIsland();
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
    expect(screen.getByText("4 Lime juice × 6 = 24")).toBeTruthy();
    expect(screen.getByText("Last sale +24")).toBeTruthy();
    act(() => {
        vi.advanceTimersByTime(59500);
    });
    expect(screen.queryByText("4 Lime juice × 6 = 24")).toBeNull();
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
    expect(screen.getByText("≈48/min")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    const details = within(screen.getByTestId("pane"));
    expect(details.getByText("2 Lime juice × 6 = 12")).toBeTruthy();
    expect(details.getByText("+36")).toBeTruthy();
    expect(details.getByText("+12")).toBeTruthy();
    expect(details.getByText("+15")).toBeTruthy();
    expect(details.getByText("−50")).toBeTruthy();
    act(() => {
        vi.advanceTimersByTime(241000);
    });
    expect(screen.getByText("≈5/min")).toBeTruthy();
    act(() => {
        vi.advanceTimersByTime(60000);
    });
    expect(screen.getByText("≈0/min")).toBeTruthy();
});

it("starts a new sample after a rejoin to the same island", async () => {
    const world = await drawTreasury();
    act(() => {
        sell(world, 1);
        drainEvents(world);
    });
    expect(screen.getByText("Last sale +6")).toBeTruthy();
    act(() => useRoom.setState({ status: RoomStatus.Reconnecting }));
    act(() => useRoom.setState({ status: RoomStatus.Joined }));
    await act(async () => {
        setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
            coins: 70,
        });
        world.set(WelcomesTrait, { count: 2 });
        stepWorld(world);
    });
    expect(screen.queryByText("Last sale +6")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Treasury/ }));
    expect(screen.queryByText("1 Lime juice · +6")).toBeNull();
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
    expect(screen.getByText("1 Lime juice · +6")).toBeTruthy();
    act(() => useLobby.getState().open());
    act(() => {
        vi.advanceTimersByTime(30000);
        sell(world, 2);
        drainEvents(world);
    });
    act(() => useLobby.getState().close());
    expect(screen.getByText("≈36/min")).toBeTruthy();
    expect(screen.getByText("2 Lime juice × 6 = 12")).toBeTruthy();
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
    expect(details.queryByText(/coins\/min/)).toBeNull();
});

it("labels the last sale when the boat bonus lands before the rate", async () => {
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
    expect(screen.getByText("Last sale +24")).toBeTruthy();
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
