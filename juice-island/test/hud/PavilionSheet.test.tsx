// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    readTrait,
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { BoatTrait, findBoat } from "../../src/dock/boat";
import { TreasuryTrait } from "../../src/juice/stations";
import { findTreasury } from "../../src/juice/treasury";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { PavilionSheet } from "../../src/hud/PavilionSheet";
import { addContribution } from "../../src/records/islandRecord";
import {
    findPavilion,
    PavilionTrait,
    readPavilion,
} from "../../src/juice/pavilion";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

//  The beach pavilion's sheet over an island with no room: it waits for
//  the second boat, counts a bottle stage's lines, pays a coin stage
//  through the confirm, and ranks the crew by the bottles each gave; a
//  visitor reads it and pays nothing.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

type World = Awaited<ReturnType<typeof mountIsland>>["world"];

afterEach(async () => {
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

interface SheetOptions {
    coins: number;
    visiting?: Visiting;
    built?: number;
    delivered?: number[];
    sailed?: number;
}

/** The island with `coins` in the treasury, the pavilion as `built` and
 *  `delivered` say, `sailed` boats gone, Ada visiting where `visiting`
 *  names the island, and the sheet shown. */
async function openSheet({
    coins,
    built = 0,
    delivered = [],
    sailed = 2,
    visiting,
}: SheetOptions) {
    const { world, ada } = await mountIsland(visiting);
    const authority = requireAuthority(world);
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins });
    setTrait(authority, findBoat(world)!, BoatTrait, {
        sailed,
        arrivesAtSeconds: Number.MAX_SAFE_INTEGER,
    });
    setTrait(authority, findPavilion(world)!, PavilionTrait, {
        built,
        delivered,
    });
    useHud.setState({ sheet: Sheet.Pavilion });
    render(
        <WorldProvider world={world}>
            <PavilionSheet />
        </WorldProvider>,
    );
    await settle(world);
    return { world, ada };
}

async function settle(world: World) {
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });
}

it("waits for the second boat before the crew can work on it", async () => {
    await openSheet({ coins: 0, sailed: 1 });
    expect(screen.getByText(/once the second boat sails/)).toBeTruthy();
    expect(screen.queryByText("Clear the wreck")).toBeNull();
});

it("counts each line of a bottle stage, and ranks the crew by bottles given", async () => {
    const { world, ada } = await openSheet({
        coins: 0,
        built: 2,
        delivered: [5, 12],
    });
    await act(async () => {
        addContribution(requireAuthority(world), world, ada, { given: 9 });
    });
    await settle(world);

    expect(screen.getByText("Thatch the roof")).toBeTruthy();
    expect(screen.getByText("5 / 16")).toBeTruthy();
    expect(screen.getByText("12 / 16")).toBeTruthy();
    const crew = within(screen.getByText("Bottles given").parentElement!);
    expect(crew.getByText("Ada")).toBeTruthy();
    expect(crew.getByText("9")).toBeTruthy();
});

it("pays a coin stage above a tenth of the treasury through the confirm, and builds it", async () => {
    const { world } = await openSheet({ coins: 1500, built: 1 });

    fireEvent.click(screen.getByRole("button", { name: "Pay" }));
    const confirm = within(screen.getByTestId("actions"));
    fireEvent.click(confirm.getByRole("button", { name: "Pay" }));
    await settle(world);

    expect(readPavilion(world)?.built).toBe(2);
    expect(screen.getByText("Thatch the roof")).toBeTruthy();
});

it("greys Pay short of coins with its price alone, and writes no refusal", async () => {
    await openSheet({ coins: 10, built: 1 });

    const button = screen.getByRole("button", { name: "Not enough coins" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.textContent).toMatch(/^[\d,]+$/);
    expect(screen.queryByText("Not enough coins")).toBeNull();
});

it("shows a visitor on a player's island the price and no Pay", async () => {
    await openSheet({ coins: 5000, built: 3, visiting: { isPublic: false } });
    expect(screen.getByText("Members pay")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay" })).toBeNull();
});

it("refuses the stage a confirm was opened for once a crewmate built it, and pays nothing more", async () => {
    const { world } = await openSheet({ coins: 5000, built: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Pay" }));
    await act(async () => {
        setTrait(requireAuthority(world), findPavilion(world)!, PavilionTrait, {
            built: 3,
        });
    });
    const confirm = within(screen.getByTestId("actions"));
    fireEvent.click(confirm.getByRole("button", { name: "Pay" }));
    await settle(world);

    expect(readPavilion(world)?.built).toBe(3);
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(5000);
    expect(screen.getByText("A crewmate built it first")).toBeTruthy();
});
