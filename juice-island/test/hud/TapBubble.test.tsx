// @vitest-environment jsdom
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { addTrait, editList } from "@spawnite/engine/core";
import { OrderQueueTrait } from "@spawnite/engine/orders";
import { TutorialsTrait } from "@spawnite/engine/tutorials";
import {
    findJuicery,
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { IslandUpgrade } from "../../src/juice/recipes";
import { JuiceryTrait, type Juicery } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { saleSites } from "../../src/land/forSale";
import { OrderKind, type TeachableChore } from "../../src/workers/helpers";
import { choreTutorials } from "../../src/controls/tutorials";
import { useHud } from "../../src/hud/hudStore";
import { TapBubbleAt } from "../../src/hud/TapBubble";
import { QueueFullLine } from "../../src/hud/QueuedBadge";
import { sockets } from "../../src/land/layout";
import { TapKind, type TapTarget } from "../../src/controls/tap";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

//  The bubble a tap opens over an island with no room: each purchase's
//  coin and price, a refusal under its button, and the
//  shop's question before a large purchase.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        //  Watched, and sent as ever.
        sendCommand: vi.fn(engine.sendCommand),
    };
});

afterEach(async () => {
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** The west lime plot's first socket, empty on a fresh island. */
const limeSocket = sockets.findIndex(({ fruit }) => fruit === "lime");

/** The island with `coins` in the treasury and a tap's bubble open over
 *  `target`, with Ada a visitor where `visiting` names the island. */
async function openBubble(
    coins: number,
    target: TapTarget,
    visiting?: Visiting,
) {
    const { world, ada } = await mountIsland(visiting);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
    useHud.setState({ selection: target });
    render(
        <WorldProvider world={world}>
            <TapBubbleAt {...target} />
        </WorldProvider>,
    );
    return { world, ada };
}

it("offers an empty socket's tree with its coin and price, and asks before a purchase above a tenth of the treasury", async () => {
    await openBubble(30, { kind: TapKind.Socket, index: limeSocket });
    const buy = screen.getByRole("button", { name: "Buy Lime tree" });

    expect(buy.textContent).toBe("30");
    //  At least 48 px tall, Android's touch target.
    expect(buy.className).toContain("min-h-12");
    fireEvent.click(buy);
    expect(screen.getByText("Spends 100% of the treasury")).not.toBeNull();
});

it("gives the tap's line way to a buy in the bubble, whose refusal stands there next", async () => {
    useHud.setState({ orderLine: "Nothing to do" });
    await openBubble(30, { kind: TapKind.Socket, index: limeSocket });
    expect(screen.getByText("Nothing to do")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Buy Lime tree" }));

    expect(useHud.getState().orderLine).toBeNull();
    expect(screen.queryByText("Nothing to do")).toBeNull();
});

it("shows a tap the full queue refused as the queued mark and one word, named in full for a screen reader", async () => {
    useHud.setState({ orderLine: <QueueFullLine kind={OrderKind.Pick} /> });
    await openBubble(30, { kind: TapKind.Socket, index: limeSocket });

    const line = screen.getByRole("status", { name: "Your queue is full" });
    expect(line.querySelector(".sr-only")?.textContent).toBe(
        "Your queue is full",
    );
    expect(line.querySelector("[aria-hidden]")?.textContent).toBe("Full");
    expect(line.querySelector(".island-queued")).not.toBeNull();
});

it("greys the button short of coins with its price alone, and writes no refusal", async () => {
    await openBubble(10, { kind: TapKind.Socket, index: limeSocket });
    const buy = screen.getByRole("button", { name: "Buy Lime tree" });

    expect(buy.hasAttribute("disabled")).toBe(true);
    expect(buy.textContent).toBe("30");
    //  Read to a screen reader alone.
    expect(screen.getByText("Not enough coins").className).toContain("sr-only");
});

it("writes any other refusal under the button, outside it", async () => {
    await openBubble(5000, {
        kind: TapKind.Sale,
        index: saleSites.findIndex(
            ({ purchase }) => purchase === IslandUpgrade.EastOranges,
        ),
    });
    const buy = screen.getByRole("button", { name: "Buy East oranges" });

    expect(buy.textContent).toBe("900");
    expect(
        screen.getByText("Needs Orange orchard").closest("button"),
    ).toBeNull();
});

it("offers a planted tree no hire, which the shop's Helpers tab sells", async () => {
    const { world } = await mountIsland();
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins: 1000,
    });
    setTrait(
        requireAuthority(world),
        findSocket(world, limeSocket)!,
        SocketTrait,
        { planted: true },
    );
    const target = { kind: TapKind.Socket, index: limeSocket };
    useHud.setState({ selection: target });
    render(
        <WorldProvider world={world}>
            <TapBubbleAt {...target} />
        </WorldProvider>,
    );

    expect(screen.queryByRole("button")).toBeNull();
});

it("offers the press's own next upgrade alone, and no hire beside it", async () => {
    await openBubble(5000, { kind: TapKind.Press, index: 0 });

    expect(screen.getAllByRole("button")).toEqual([
        screen.getByRole("button", { name: "Buy Faster handle" }),
    ]);
});

it("shows a visitor every price and buys nothing on a player's island", async () => {
    await openBubble(
        1000,
        { kind: TapKind.Socket, index: limeSocket },
        { isPublic: false },
    );

    expect(
        screen
            .getByRole("button", { name: "Buy Lime tree" })
            .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByText("Members buy")).not.toBeNull();
});

it("leads the press's bubble with the HUD's next move, in the next upgrade's place", async () => {
    const { world } = await openBubble(60, { kind: TapKind.Press, index: 0 });
    //  Three lime trees fill the faster handle's press, so the lime labels
    //  pay back soonest, ahead of better gearing the fixed order names.
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
    });
    for (const socket of sockets
        .map(({ fruit }, index) => (fruit === "lime" ? index : -1))
        .filter((index) => index >= 0)
        .slice(0, 3))
        setTrait(
            requireAuthority(world),
            findSocket(world, socket)!,
            SocketTrait,
            { planted: true },
        );

    expect(
        (await screen.findByRole("button", { name: "Buy Lime labels" }))
            .textContent,
    ).toBe("42");
    expect(
        screen.queryByRole("button", { name: "Buy Second press" }),
    ).toBeNull();
});

/** The island with 5,000 coins, the Juicery owning `owned`, and the west
 *  press's bubble open, with Ada a visitor where `visiting` names it. */
async function openPressBubble(owned: Partial<Juicery>, visiting?: Visiting) {
    const { world } = await mountIsland(visiting);
    const authority = requireAuthority(world);
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins: 5000 });
    setTrait(authority, findJuicery(world)!, JuiceryTrait, owned);
    const target = { kind: TapKind.Press, index: 0 };
    useHud.setState({ selection: target });
    render(
        <WorldProvider world={world}>
            <TapBubbleAt {...target} />
        </WorldProvider>,
    );
}

/** Every press upgrade, the orchards and the recipe board, with no
 *  blend learned. */
const everyPressUpgrade: Partial<Juicery> = {
    secondPress: true,
    fasterHandle: true,
    limeLabels: true,
    betterGearing: true,
    orangeOrchard: true,
    orangeLabels: true,
    thirdPress: true,
    mangoOrchard: true,
    mangoLabels: true,
    premiumBottles: true,
    recipeBoard: true,
};

it("offers a press with every upgrade no row, and still opens its recipes, a blend unlearned", async () => {
    await openPressBubble(everyPressUpgrade);

    expect(screen.getAllByRole("button")).toEqual([
        screen.getByRole("button", { name: "Recipes" }),
    ]);
});

it("offers a visitor's press with every upgrade no row either", async () => {
    await openPressBubble(everyPressUpgrade, { isPublic: false });

    expect(screen.getAllByRole("button")).toEqual([
        screen.getByRole("button", { name: "Recipes" }),
    ]);
});

it("never offers a press site's purchase in a press's bubble, which its For sale sign sells", async () => {
    //  Every press upgrade owned but the third press's site, which is
    //  on sale once the east press stands.
    await openPressBubble({ ...everyPressUpgrade, thirdPress: false });

    expect(
        screen.queryByRole("button", { name: "Buy Third press" }),
    ).toBeNull();
    expect(screen.getAllByRole("button")).toEqual([
        screen.getByRole("button", { name: "Recipes" }),
    ]);
});

type Island = Awaited<ReturnType<typeof mountIsland>>;

/** Lists `chore`'s step as eligible for `player`, or takes it off with
 *  `isListed` false, as the room does. */
async function listStep(
    world: Island["world"],
    player: Island["ada"],
    chore: TeachableChore,
    isListed = true,
) {
    await act(async () => {
        const eligible = editList(
            requireAuthority(world),
            player,
            TutorialsTrait.fields.eligible,
        );
        const name = choreTutorials[chore].name;
        if (isListed) eligible.push(name);
        else eligible.remove(eligible.items.indexOf(name));
        await Promise.resolve();
    });
}

const westPress = { kind: TapKind.Press, index: 0 };

it("closes as a chore's step comes, so it covers no pointer", async () => {
    //  The hold step's tap left the press's bubble open over the press.
    const { world, ada } = await openBubble(1000, westPress);

    await listStep(world, ada, OrderKind.Carry);

    expect(useHud.getState().selection).toBeNull();
    expect(
        screen.queryByRole("button", { name: "Buy Faster handle" }),
    ).toBeNull();
});

it("stays open while its purchase asks first", async () => {
    const { world, ada } = await openBubble(80, westPress);
    fireEvent.click(screen.getByRole("button", { name: "Buy Faster handle" }));

    await listStep(world, ada, OrderKind.Carry);

    expect(useHud.getState().selection).toEqual(westPress);
    expect(screen.getByText(/of the treasury/)).not.toBeNull();
});

it("says the HUD is covered while its purchase's dialog stands", async () => {
    await openBubble(80, westPress);
    expect(useHud.getState().isConfirming).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Buy Faster handle" }));
    expect(useHud.getState().isConfirming).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(useHud.getState().isConfirming).toBe(false);
});

it("closes once its question is put away, a step come meanwhile still listed", async () => {
    const { world, ada } = await openBubble(80, westPress);
    fireEvent.click(screen.getByRole("button", { name: "Buy Faster handle" }));
    await listStep(world, ada, OrderKind.Carry);

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));

    expect(useHud.getState().selection).toBeNull();
});

it("stays open once its question is put away, the step gone meanwhile", async () => {
    const { world, ada } = await openBubble(80, westPress);
    fireEvent.click(screen.getByRole("button", { name: "Buy Faster handle" }));
    await listStep(world, ada, OrderKind.Carry);
    await listStep(world, ada, OrderKind.Carry, false);

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));

    expect(useHud.getState().selection).toEqual(westPress);
});

it("shows the room's refusal of a purchase whose reply a step came before", async () => {
    const { world, ada } = await openBubble(80, westPress);
    fireEvent.click(screen.getByRole("button", { name: "Buy Faster handle" }));
    fireEvent.click(
        within(screen.getByTestId("actions")).getByRole("button", {
            name: "Buy",
        }),
    );
    //  A crewmate's buy lands first, and the carry's step comes before
    //  the room's reply.
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        fasterHandle: true,
    });
    await listStep(world, ada, OrderKind.Carry);
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });

    expect(useHud.getState().selection).toEqual(westPress);
    expect(screen.getByText("The island has it now")).not.toBeNull();
});

it("stays open, opened while the steps stand, as each ends", async () => {
    const { world, ada } = await mountIsland();
    //  The room lists the boat's step before the counter's.
    await listStep(world, ada, OrderKind.Load);
    await listStep(world, ada, OrderKind.Carry);
    useHud.setState({ selection: westPress });
    render(
        <WorldProvider world={world}>
            <TapBubbleAt {...westPress} />
        </WorldProvider>,
    );

    await listStep(world, ada, OrderKind.Load, false);
    expect(useHud.getState().selection).toEqual(westPress);
    await listStep(world, ada, OrderKind.Carry, false);

    expect(useHud.getState().selection).toEqual(westPress);
});

it("names a queued order's place with no take-back button, which a tap on the thing does", async () => {
    const target = { kind: TapKind.Socket, index: limeSocket };
    const { world, ada } = await openBubble(0, target);
    act(() => {
        addTrait(requireAuthority(world), ada, OrderQueueTrait, {
            orders: [
                {
                    kind: OrderKind.Pick,
                    station: findSocket(world, limeSocket)!,
                    hasStation: true,
                    id: 7,
                },
            ],
        });
    });
    expect(
        await screen.findByRole("status", { name: "Number 1 in your queue" }),
    ).not.toBeNull();

    expect(
        screen.queryByRole("button", { name: "Take back queued order 1" }),
    ).toBeNull();
});

it("keeps a tapped press's upgrade behind its arrow, which opens the buy row", async () => {
    const press = { kind: TapKind.Press, index: 0 };
    await openBubble(5000, press);
    act(() => useHud.getState().selectWork(press));

    expect(
        screen.queryByRole("button", { name: "Buy Faster handle" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Upgrade" }));

    expect(
        screen.getByRole("button", { name: "Buy Faster handle" }),
    ).not.toBeNull();
});

it("stands an arrow over a station whose upgrade the treasury can pay, which opens it", async () => {
    const press = { kind: TapKind.Press, index: 0 };
    await openBubble(5000, press);
    act(() => useHud.getState().select(null));

    fireEvent.click(screen.getByRole("button", { name: "Upgrade" }));

    expect(useHud.getState().selection).toEqual(press);
    expect(useHud.getState().isUpgradeHidden).toBe(false);
});

it("stands no arrow over a station whose upgrade the treasury cannot pay", async () => {
    await openBubble(0, { kind: TapKind.Press, index: 0 });
    act(() => useHud.getState().select(null));

    expect(screen.queryByRole("button", { name: "Upgrade" })).toBeNull();
});

it("stands no arrow over the station the next move's marker already names", async () => {
    const { world } = await openBubble(5000, { kind: TapKind.Press, index: 0 });
    act(() => useHud.getState().select(null));
    expect(screen.getByRole("button", { name: "Upgrade" })).not.toBeNull();

    //  Three lime trees fill the faster handle's press, so the next move
    //  names this press's lime labels.
    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            fasterHandle: true,
        });
        for (const socket of sockets
            .map(({ fruit }, index) => (fruit === "lime" ? index : -1))
            .filter((index) => index >= 0)
            .slice(0, 3))
            setTrait(
                requireAuthority(world),
                findSocket(world, socket)!,
                SocketTrait,
                { planted: true },
            );
    });

    await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Upgrade" })).toBeNull(),
    );
});

it("stands no arrow over a station while another thing's bubble is open", async () => {
    await openBubble(5000, { kind: TapKind.Press, index: 0 });
    act(() =>
        useHud.getState().select({ kind: TapKind.Socket, index: limeSocket }),
    );

    expect(screen.queryByRole("button", { name: "Upgrade" })).toBeNull();
});
