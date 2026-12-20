// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    readPlayerId,
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
    WorldStanding,
} from "@spawnite/engine";
import {
    BookSet,
    BottleBookTrait,
    findBottleBook,
    readBottleBook,
} from "../../src/juice/bottleBook";
import { BottleBook } from "../../src/hud/BottleBook";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { setHeldWorld, setWorldStanding } from "@spawnite/engine/testing";
import { findTrail, TrailTrait } from "../../src/trail/trail";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

//  The bottle book panel at the shelf: each set's slots in the shelf's
//  order, who sold each first, and each set's award, then the Trail
//  journal's finds, and a member's clear of a seller's name.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** The book open over the island, with Ada its owner where `isOwner`,
 *  else a member, or a visitor where `visiting` names the island. */
async function openBook({
    isOwner = false,
    visiting,
}: { isOwner?: boolean; visiting?: Visiting } = {}) {
    const { world, ada } = await mountIsland(visiting);
    if (isOwner) {
        setHeldWorld(world, { ownerPlayerId: readPlayerId(ada) });
        setWorldStanding(world, ada, WorldStanding.Owner);
    }
    setTrait(requireAuthority(world), findBottleBook(world)!, BottleBookTrait, {
        filled: [
            {
                slot: "lime-juice",
                playerId: "ada",
                name: "Ada",
                atSeconds: 1_760_000_000,
            },
            {
                slot: "orange-juice",
                playerId: "",
                name: "",
                atSeconds: 1_760_100_000,
            },
        ],
        awarded: [{ set: BookSet.Orchard, atSeconds: 1_760_100_000 }],
    });
    setTrait(requireAuthority(world), findTrail(world)!, TrailTrait, {
        found: [
            {
                discovery: "page-2",
                playerId: "bo",
                name: "Bo",
                atSeconds: 1_760_200_000,
            },
        ],
        journal: [
            {
                entry: "wild-lime-cutting",
                finderId: "ada",
                finderName: "Ada",
                playerId: "bo",
                name: "Bo",
                atSeconds: 1_760_000_000,
                isSpecimen: false,
            },
            {
                entry: "wild-orange-cutting",
                finderId: "ada",
                finderName: "Ada",
                playerId: "ada-from-the-dock",
                name: "Ada",
                atSeconds: 1_760_000_000,
                isSpecimen: true,
            },
            {
                entry: "page-1",
                finderId: "ada",
                finderName: "Ada",
                playerId: "ada",
                name: "Ada",
                atSeconds: 1_760_000_000,
                isSpecimen: false,
            },
        ],
    });
    useHud.setState({ sheet: Sheet.Book });
    render(
        <WorldProvider world={world}>
            <BottleBook />
        </WorldProvider>,
    );
    return world;
}

const readSlots = (set: string) =>
    within(screen.getByRole("list", { name: set }))
        .getAllByRole("listitem")
        .map((slot) => slot.textContent);

it("shows who sold each bottle first, the crew for a hired islander, and the rest unsold", async () => {
    await openBook();

    const orchard = readSlots("Orchard");
    expect(orchard[0]).toContain("Lime Juice");
    expect(orchard[0]).toContain("First sold by Ada");
    expect(orchard[1]).toContain("First sold by the crew");
    expect(readSlots("Blends")[0]).toContain("Not sold yet");
    expect(readSlots("Golden")[0]).toContain("Golden Lime");
    expect(readSlots("Golden")[0]).toContain("Not sold yet");
});

it("shows each set's award, earned or still to earn", async () => {
    await openBook();

    expect(screen.getByText(/The shelf's sign/).textContent).toContain(
        "Earned",
    );
    expect(screen.getByText(/A brass cup/).textContent).toContain(
        "Still to earn",
    );
});

it("shows who found and who brought home each trail find, how a cutting came home, and a found page's text", async () => {
    await openBook();

    const journal = readSlots("Trail journal");
    expect(journal[0]).toContain("Found by Ada, planted by Bo");
    //  Two players both named Ada stay two people.
    expect(journal[1]).toContain("Found by Ada, filed as a specimen by Ada");
    expect(journal[2]).toContain("Found and filed by Ada");
    expect(journal[2]).toContain("look where the heron sleeps");
    expect(journal[3]).toContain("Found by Bo, not home yet");
    expect(journal[3]).toContain("something that floats");
    expect(journal[4]).not.toContain("pressed slow");
    expect(journal[5]).toContain("Mangrove Cooler");
    expect(journal[5]).toContain("Not sold yet");
});

it("clears a seller's name to the crew on the owner's press", async () => {
    const world = await openBook({ isOwner: true });
    const orchard = screen.getByRole("list", { name: "Orchard" });
    expect(
        within(orchard).getAllByRole("button", { name: "Clear name" }),
    ).toHaveLength(1);

    fireEvent.click(
        within(within(orchard).getAllByRole("listitem")[0]).getByRole(
            "button",
            { name: "Clear name" },
        ),
    );
    await act(async () => {
        stepWorld(world);
        await Promise.resolve();
    });

    expect(readBottleBook(world)!.filled[0].name).toBe("");
    expect(readSlots("Orchard")[0]).toContain("First sold by the crew");
    expect(screen.queryByRole("button", { name: "Clear name" })).toBeNull();
});

it("shows a member and a visitor no clear", async () => {
    await openBook();
    expect(screen.queryByRole("button", { name: "Clear name" })).toBeNull();
    document.body.replaceChildren();

    await openBook({ visiting: { isPublic: false } });
    expect(screen.queryByRole("button", { name: "Clear name" })).toBeNull();
});
