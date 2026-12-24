// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { findJuicery } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { StatusLine } from "../../src/hud/StatusLine";
import { BoatOrderCard, BoatOrderLine } from "../../src/hud/BoatOrderCard";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { TapKind } from "../../src/controls/tap";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The boat order's chips wait for the island's first pick, which brings
//  juice within reach, and an island whose boats have sailed shows them as
//  before. A press on the boat's chip shows the moored boat.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

async function drawCard() {
    const { world } = await mountIsland();
    render(
        <WorldProvider world={world}>
            <BoatOrderCard />
        </WorldProvider>,
    );
    return world;
}

it("shows no boat order on a fresh island before its first pick", async () => {
    await drawCard();

    expect(screen.queryByRole("button", { name: /^Boat order/ })).toBeNull();
});

it("shows the boat order once the island has picked its first fruit", async () => {
    const world = await drawCard();

    await act(async () =>
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            isFirstFruitPicked: true,
        }),
    );

    expect(screen.getByRole("button", { name: /^Boat order/ })).not.toBeNull();
});

it("shows the boat order on an island whose boat has sailed, saved before the first pick was kept", async () => {
    const world = await drawCard();

    await act(async () =>
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            sailed: 1,
        }),
    );

    expect(screen.getByRole("button", { name: /^Boat order/ })).not.toBeNull();
});

it("shows the moored boat on a press of the boat's chip", async () => {
    const world = await drawCard();
    await act(async () => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            isFirstFruitPicked: true,
        });
        setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
            state: BoatState.Moored,
            asks: [4],
            loaded: [2],
        });
    });

    fireEvent.click(
        //  The opening boat waits with no clock, so the name holds the bonus.
        screen.getByRole("button", { name: "Boat order +12" }),
    );

    expect(useHud.getState().selection).toEqual({
        kind: TapKind.Boat,
        index: 0,
    });
    //  The camera answers the card's press with the whole trade.
    expect(useHud.getState().isTradeView).toBe(true);
    expect(screen.getByText("2/4")).not.toBeNull();
});

it("replaces the frozen deadline with the crew's work when fully loaded", async () => {
    const world = await drawCard();
    const boat = findBoat(world)!;
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Moored,
            sailed: 1,
            asks: [12],
            loaded: [11],
            waitLeftSeconds: 220,
        }),
    );
    expect(screen.getByText("Sails in 3:40")).toBeTruthy();
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, { loaded: [12] }),
    );
    expect(screen.queryByText("Sails in 3:40")).toBeNull();
    expect(screen.getByText("Crew stacking crates")).toBeTruthy();
    expect(
        screen.getByRole("button", { name: /\+36 on departure/ }),
    ).toBeTruthy();
});

it("leaves a load to the active goal but still announces departure", async () => {
    const { world } = await mountIsland(undefined, 3);
    const boat = findBoat(world)!;
    const writer = requireAuthority(world);
    setTrait(writer, boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [2],
    });
    render(
        <WorldProvider world={world}>
            <StatusLine isLoadShown />
        </WorldProvider>,
    );
    await act(async () => setTrait(writer, boat, BoatTrait, { loaded: [3] }));
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => setTrait(writer, boat, BoatTrait, { loaded: [4] }));
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => {
        setTrait(writer, boat, BoatTrait, { state: BoatState.Away, sailed: 1 });
        setTrait(writer, findJuicery(world)!, JuiceryTrait, { goalCount: 1 });
    });
    expect(screen.getByRole("status").textContent).toBe("1/3 boats · +12");
});

it("names the pending bonus when loaded and credits only the actual departure", async () => {
    const { world } = await mountIsland(undefined, 3);
    const boat = findBoat(world)!;
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [3],
    });
    render(
        <WorldProvider world={world}>
            <StatusLine />
        </WorldProvider>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, { loaded: [4] }),
    );
    expect(screen.getByRole("status").textContent).toBe(
        "Loaded · +12 on departure",
    );
    await act(async () => {
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Away,
            sailed: 1,
        });
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            goalCount: 1,
        });
    });
    expect(screen.getByRole("status").textContent).toBe("1/3 boats · +12");
});

it("offers the next order as the second boat casts off without counting a partial load", async () => {
    const { world } = await mountIsland(undefined, 3);
    const boat = findBoat(world)!;
    setTrait(requireAuthority(world), boat, BoatTrait, {
        state: BoatState.Moored,
        sailed: 1,
        asks: [12],
        loaded: [7],
        waitLeftSeconds: 0,
    });
    render(
        <WorldProvider world={world}>
            <StatusLine />
        </WorldProvider>,
    );
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Away,
            sailed: 2,
        }),
    );
    expect(screen.getByRole("status").textContent).not.toContain("+");
    fireEvent.click(
        screen.getByRole("button", { name: "Choose the next boat" }),
    );
    expect(useHud.getState().sheet).toBe(Sheet.Offers);
});

it("previews the first order at the empty berth until the last bottle earns its bonus", async () => {
    const { world } = await mountIsland(undefined, 3);
    const boat = findBoat(world)!;
    const authority = requireAuthority(world);
    render(
        <WorldProvider world={world}>
            <BoatOrderLine />
        </WorldProvider>,
    );
    expect(screen.getByText("4 lime bottles")).toBeTruthy();
    expect(screen.getByText("+12 for a full boat")).toBeTruthy();
    await act(async () =>
        setTrait(authority, boat, BoatTrait, {
            state: BoatState.Moored,
            asks: [4],
            loaded: [3],
        }),
    );
    expect(
        screen.getByRole("status", { name: /3 of 4 Lime juice/ }),
    ).toBeTruthy();
    expect(screen.getByText("+12 for a full boat")).toBeTruthy();
    act(() => {
        setTrait(authority, boat, BoatTrait, { loaded: [4] });
        stepWorld(world);
    });
    expect(await screen.findByText("Next in 3:00")).toBeTruthy();
    expect(screen.queryByText("+12 for a full boat")).toBeNull();
});
