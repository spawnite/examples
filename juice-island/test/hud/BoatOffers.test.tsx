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
    readTrait,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import {
    BoatOffer,
    BoatState,
    BoatTrait,
    trustForRush,
} from "../../src/dock/boat";
import { BoatOffers } from "../../src/hud/BoatOffers";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { plantOpening } from "../island";
import { mountIsland, unmountIslands } from "./islandWorld";

//  The boat's offers over an island with no room: a member chooses the
//  next boat's order, the rush shows locked until Rosa's trust, and a
//  visitor reads the offers and chooses nothing.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

//  No public verb seats a player as a visitor outside a room, as the
//  shop's test says.
const standing = vi.hoisted(() => ({ isVisitor: false }));
vi.mock("../../src/hud/crew", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/hud/crew")>()),
    useIsVisitor: () => standing.isVisitor,
}));

type World = Awaited<ReturnType<typeof mountIsland>>["world"];

afterEach(async () => {
    cleanup();
    standing.isVisitor = false;
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** The island with its second boat sailed, its dock empty, Rosa's
 *  `trust`, and the offers' sheet shown. */
async function openOffers(trust = 0) {
    const { world } = await mountIsland();
    const boat = world.query(BoatTrait)[0];
    act(() => {
        plantOpening(world);
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Away,
            sailed: 2,
            arrivesAtSeconds: readUnixSeconds(world) + 120,
            trust,
        });
    });
    useHud.setState({ sheet: Sheet.Offers });
    render(
        <WorldProvider world={world}>
            <BoatOffers />
        </WorldProvider>,
    );
    await settle(world);
    return { world, boat };
}

async function settle(world: World) {
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });
}

/** The offer card named `name`. */
function findCard(name: string) {
    const card = screen.getAllByText(name).at(-1)?.parentElement;
    if (!card) throw new Error(`No card named ${name}.`);
    return within(card);
}

it("chooses Rosa's contract for the next boat, and marks it chosen", async () => {
    const { world, boat } = await openOffers();
    expect(findCard("The island trader").getByText("Chosen")).not.toBeNull();

    fireEvent.click(
        findCard("Captain Rosa's contract").getByRole("button", {
            name: "Choose Captain Rosa's contract",
        }),
    );
    await settle(world);

    expect(readTrait(boat, BoatTrait)?.chosen).toBe(BoatOffer.Contract);
    expect(
        findCard("Captain Rosa's contract").getByText("Chosen"),
    ).not.toBeNull();
});

it("shows each offer's bottles, wait and bonus before the choice", async () => {
    await openOffers();
    //  Two presses at 15 s: a standard order of 16, a third of it lime.
    const previews = {
        "The island trader": ["×3", "×7", "Waits 6:00", "+61"],
        "Captain Rosa's contract": ["×8", "×16", "Waits 9:00", "+144"],
        "Captain Rosa's rush order": ["×8", "Waits 3:00", "+54"],
    };
    for (const [name, texts] of Object.entries(previews))
        for (const text of texts)
            expect(findCard(name).getByText(text)).not.toBeNull();
});

it("closes the offers once the boat sails in", async () => {
    const { world, boat } = await openOffers();
    act(() => {
        setTrait(requireAuthority(world), boat, BoatTrait, {
            arrivesAtSeconds: readUnixSeconds(world),
        });
    });
    await settle(world);
    expect(readTrait(boat, BoatTrait)?.state).toBe(BoatState.Arriving);
    expect(screen.queryByText("Next boat")).toBeNull();
    expect(useHud.getState().sheet).toBe(Sheet.None);
});

it("shows the rush locked with Rosa's trust so far, and open once it reaches three", async () => {
    await openOffers(1);
    expect(
        findCard("Captain Rosa's rush order").getByText(
            `Fill ${trustForRush} of Rosa's contracts: 1 of ${trustForRush}`,
        ),
    ).not.toBeNull();
    cleanup();
    await unmountIslands();

    await openOffers(trustForRush);
    expect(
        findCard("Captain Rosa's rush order").getByRole("button", {
            name: /^Choose/,
        }),
    ).not.toBeNull();
});

it("shows a visitor every offer, and Members choose on each", async () => {
    standing.isVisitor = true;
    await openOffers();
    expect(screen.getAllByText("Members choose")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^Choose/ })).toBeNull();
});
