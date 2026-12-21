// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
    type WorldId,
} from "@spawnite/engine";
import { setUnixSeconds } from "@spawnite/engine/testing";
import { DockBoardTrait, findDockBoard } from "../../src/dock/dockBoard";
import { HelpersTrait } from "../../src/workers/helpers";
import { ArrivalCard, arrivalCardSeconds } from "../../src/hud/ArrivalCard";
import { CoinPill } from "../../src/hud/CoinPill";
import { Placing, Sheet, useHud } from "../../src/hud/hudStore";
import type { Island } from "../../src/hud/islandIdentity";
import { useLobby } from "../../src/lobby/lobbyStore";
import {
    drawWeather,
    findWeather,
    readWindow,
    Weather,
    IslandWeatherTrait,
} from "../../src/weather/weather";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The treasury's Visiting word and the arrival card on a visitor's island
//  and on the player's own: whose island it is. The way home stands in the
//  More sheet's rows, which MoreSheet.test.tsx covers.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

const held = vi.hoisted(() => ({
    island: null as Island | null,
    pointing: false,
}));
vi.mock("@spawnite/engine/tutorials", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/tutorials")>()),
    useActiveTutorial: () => (held.pointing ? {} : null),
}));
vi.mock("../../src/hud/islandIdentity", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/islandIdentity")>()),
    useIsland: () => held.island,
}));
vi.mock("../../src/hud/crew", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/crew")>()),
    useSelfId: () => "ada",
}));

const bensIsland: Island = {
    id: "ben-1" as WorldId,
    name: "Ben's Island",
    ownerName: "Ben",
    isOwner: false,
    isPublic: false,
    isVisiting: true,
    home: null,
    isCreationAllowed: true,
};

//  The player stays on the island the lobby opened over, which the card
//  waits for.
beforeEach(() => useLobby.setState({ isOpen: false }));

afterEach(async () => {
    await unmountIslands();
    held.island = null;
    held.pointing = false;
    useHud.setState(useHud.getInitialState(), true);
    useLobby.setState(useLobby.getInitialState(), true);
    document.body.replaceChildren();
});

it("tells a visitor to a friend's island with no worker that nobody is there to send yet, and what to do once one is hired", async () => {
    const { world } = await mountIsland();
    held.island = bensIsland;
    const hire = (workers: number) =>
        setTrait(
            requireAuthority(world),
            world.query(HelpersTrait)[0],
            HelpersTrait,
            { workers },
        );
    //  The first step settles the island with no worker.
    await act(async () => stepWorld(world));
    render(
        <WorldProvider world={world}>
            <CoinPill />
            <ArrivalCard />
        </WorldProvider>,
    );
    expect(
        screen.getByText(/has no workers for you to send yet/),
    ).not.toBeNull();

    await act(async () => {
        hire(1);
        stepWorld(world);
    });
    expect(screen.getByText(/^Pick fruit, press juice/)).not.toBeNull();
});

it("tells a visitor whose island this is", async () => {
    const { world } = await mountIsland();
    held.island = bensIsland;
    render(
        <WorldProvider world={world}>
            <CoinPill />
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(screen.getAllByText("Visiting")).not.toHaveLength(0);
    expect(screen.getByText("Visiting Ben's Island")).not.toBeNull();
    expect(screen.getByText("Ben's island")).not.toBeNull();
});

it("welcomes the owner home with no Visiting tag", async () => {
    const { world } = await mountIsland();
    held.island = {
        ...bensIsland,
        name: "Ada's Island",
        ownerName: "Ada",
        isOwner: true,
        isVisiting: false,
    };
    render(
        <WorldProvider world={world}>
            <CoinPill />
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(screen.queryByText("Visiting")).toBeNull();
    expect(screen.getByText("Welcome home to Ada's Island")).not.toBeNull();
});

it("welcomes a new owner home with no name until the game has named the island Play made", async () => {
    const { world } = await mountIsland();
    const own = { ...bensIsland, isOwner: true, isVisiting: false };
    held.island = { ...own, name: "My world" };
    const card = () => (
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>
    );
    const { rerender } = render(card());
    expect(screen.getByText("Welcome home")).not.toBeNull();

    held.island = { ...own, name: "Ada's Island" };
    rerender(card());
    expect(screen.getByText("Welcome home to Ada's Island")).not.toBeNull();
});

it("welcomes the player home in the development world, whose name is no island's", async () => {
    const { world } = await mountIsland();
    //  The island as `useIsland` reads it in a room `spawnite dev` or a
    //  playtest starts: the creator's world, where nobody has a standing.
    held.island = {
        ...bensIsland,
        id: "dev" as WorldId,
        name: "Development world",
        ownerName: null,
        isPublic: true,
        isVisiting: false,
    };
    render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(screen.getByRole("status").textContent).toBe("Welcome home");
});

it("welcomes a returning member back to the island by its name", async () => {
    const { world } = await mountIsland();
    held.island = { ...bensIsland, isVisiting: false };
    render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(screen.getByText("Welcome back to Ben's Island")).not.toBeNull();
});

it("names the dock's chosen task and the next step on arrival", async () => {
    const { world } = await mountIsland();
    setTrait(requireAuthority(world), findDockBoard(world)!, DockBoardTrait, {
        places: [{ task: "sell-bottles", target: 24, count: 9, draw: 0 }],
        chosen: 0,
        stars: 2,
        earned: ["bunting"],
    });
    held.island = { ...bensIsland, isOwner: true, isVisiting: false };
    render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(
        screen.getByText(
            "At the dock: Sell bottles, 9 of 24. 1 star to the planters",
        ),
    ).not.toBeNull();
});

it("tells a visitor arriving in the rain what it does", async () => {
    held.island = bensIsland;
    const { world } = await mountIsland();
    //  A seed whose first rainy day is found, and the clock inside its window.
    const seed = 7;
    let day = 1_500_000;
    while (drawWeather(seed, day) !== Weather.Rain) day++;
    setTrait(requireAuthority(world), findWeather(world)!, IslandWeatherTrait, {
        seed,
        settledDay: day,
    });
    setUnixSeconds(world, readWindow(seed, day)!.startsAtSeconds + 10);
    render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(
        screen.getByText("Raining: the orchards grow 1.5 times as fast"),
    ).not.toBeNull();
});

it("holds the arrival card while the lobby shows", async () => {
    const { world } = await mountIsland();
    held.island = bensIsland;
    useLobby.setState({ isOpen: true });
    render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );

    expect(screen.queryByText("Visiting Ben's Island")).toBeNull();
    useLobby.getState().close();
    expect(await screen.findByText("Visiting Ben's Island")).not.toBeNull();
});

it("keeps a visitor's Visiting word in the treasury while a piece is placed", async () => {
    const { world } = await mountIsland();
    held.island = { ...bensIsland, home: null };
    render(
        <WorldProvider world={world}>
            <CoinPill />
        </WorldProvider>,
    );

    expect(screen.getByText("Visiting")).not.toBeNull();
    act(() => useHud.getState().place(Placing.Palm));
    expect(screen.getByText("Visiting")).not.toBeNull();
});

it("keeps a welcome already shown to the owner from popping back over Walk", async () => {
    const { world } = await mountIsland();
    held.island = { ...bensIsland, isOwner: true, isVisiting: false };
    const card = () => (
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>
    );
    const { rerender } = render(card());
    expect(screen.getByText(/Welcome home/)).not.toBeNull();
    held.pointing = true;
    rerender(card());
    held.pointing = false;
    rerender(card());
    expect(screen.queryByText(/Welcome home/)).toBeNull();
});

it("does not spend a visitor's greeting behind More", async () => {
    const { world } = await mountIsland();
    held.island = bensIsland;
    useHud.setState({ sheet: Sheet.More });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );
    act(() => void vi.advanceTimersByTime(arrivalCardSeconds * 1000));
    act(() => useHud.getState().close());
    expect(screen.getByText("Visiting Ben's Island")).not.toBeNull();
});

it.each([true, false])(
    "waits to greet while a hand covers the card, pointing at arrival: %s",
    async (pointing) => {
        const { world } = await mountIsland();
        held.island = bensIsland;
        held.pointing = pointing;
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        onTestFinished(() => void vi.useRealTimers());
        const card = () => (
            <WorldProvider world={world}>
                <ArrivalCard />
            </WorldProvider>
        );
        const { rerender } = render(card());
        if (!pointing) {
            expect(screen.getByText("Visiting Ben's Island")).not.toBeNull();
            act(() => void vi.advanceTimersByTime(1000));
            held.pointing = true;
            rerender(card());
        }
        expect(screen.queryByText("Visiting Ben's Island")).toBeNull();
        act(() => void vi.advanceTimersByTime(arrivalCardSeconds * 1000));
        held.pointing = false;
        rerender(card());
        expect(screen.getByText("Visiting Ben's Island")).not.toBeNull();
        act(() => void vi.advanceTimersByTime(arrivalCardSeconds * 1000));
        expect(screen.queryByText("Visiting Ben's Island")).toBeNull();
    },
);

it("greets once, so closing Other islands brings no card back", async () => {
    const { world } = await mountIsland();
    held.island = bensIsland;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const card = (
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>
    );
    const { unmount } = render(card);
    expect(screen.getByText("Visiting Ben's Island")).not.toBeNull();
    act(() => void vi.advanceTimersByTime(arrivalCardSeconds * 1000));
    expect(screen.queryByText("Visiting Ben's Island")).toBeNull();

    //  The lobby takes the island's whole HUD down while it shows.
    unmount();
    render(card);
    expect(screen.queryByText("Visiting Ben's Island")).toBeNull();
});
