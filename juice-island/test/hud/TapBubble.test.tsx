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
import { setUnixSeconds } from "@spawnite/engine/testing";
import { addTrait, editList, removeTrait } from "@spawnite/engine/core";
import { addCargo, removeCargo } from "@spawnite/engine/carrying";
import { spawnWorker, wait } from "../island";
import { findHopper } from "../../src/juice/hoppers";
import { basketCapacity, lime, limeJuice } from "../../src/juice/cargo";
import { OrderQueueTrait } from "@spawnite/engine/orders";
import { PerspectiveCamera, Vector3 } from "three";
import { useFrame } from "@react-three/fiber";
import {
    skipTutorials,
    TutorialsTrait,
    type Tutorial,
} from "@spawnite/engine/tutorials";
import {
    findIslandCrate,
    IslandCrateTrait,
    PressTrait,
    findJuicery,
    findPressPart,
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { IslandUpgrade, Recipe } from "../../src/juice/recipes";
import { JuiceryTrait, type Juicery } from "../../src/juice/upgrades";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { findStand, StandTrait } from "../../src/juice/stand";
import { boardIndex } from "../../src/workers/trailStops";
import { findTreasury } from "../../src/juice/treasury";
import { saleSites } from "../../src/land/forSale";
import {
    HopperSide,
    OrderKind,
    type TeachableChore,
} from "../../src/workers/helpers";
import { choreTutorials, plantTutorial } from "../../src/controls/tutorials";
import { useHud } from "../../src/hud/hudStore";
import { TapBubbleAt } from "../../src/hud/TapBubble";
import { MarkerTag } from "../../src/hud/ArrivalPointers";
import { QueueFullLine } from "../../src/hud/QueuedBadge";
import { PlantTutorialTarget } from "../../src/hud/PlantTutorialTarget";
import { findNearestEmptySocket } from "../../src/juice/chain";
import {
    handleSpot,
    plateau,
    PlotCrop,
    plotsMiddle,
    sockets,
} from "../../src/land/layout";
import { TapKind, type TapTarget } from "../../src/controls/tap";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<typeof import("@react-three/fiber")>()),
    useFrame: vi.fn(),
}));
vi.mock("@spawnite/engine/tutorials", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/tutorials")>()),
    TutorialTarget: () => null,
    useActiveTutorial: () => activeTutorial,
}));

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

let activeTutorial: Tutorial | null = null;

afterEach(async () => {
    activeTutorial = null;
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
    expect(screen.queryByRole("button", { name: "Buy Lime tree" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.getByRole("button", { name: "Buy Lime tree" })).toBeDefined();
});

it("waits for a moving plot to settle before showing its price", async () => {
    useHud.setState({ isFramingPlant: true });
    await openBubble(30, { kind: TapKind.Socket, index: limeSocket });
    const button = { name: "Buy Lime tree" };
    expect(screen.queryByRole("button", button)).toBeNull();
    act(() => useHud.setState({ isFramingPlant: false }));
    expect(screen.getByRole("button", button)).toBeDefined();
});

it("keeps the price out of the tutorial until the room answers Buy", async () => {
    const { world } = await openBubble(30, {
        kind: TapKind.Socket,
        index: limeSocket,
    });
    fireEvent.click(screen.getByRole("button", { name: "Buy Lime tree" }));
    fireEvent.click(
        within(screen.getByTestId("actions")).getByRole("button", {
            name: "Buy",
        }),
    );
    expect(screen.queryByRole("button", { name: "Buy Lime tree" })).toBeNull();
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });
    expect(useHud.getState().isConfirming).toBe(false);
});

it("gives the tap's line way to a buy in the bubble, whose refusal stands there next", async () => {
    useHud.setState({ orderLine: "Busy" });
    await openBubble(30, { kind: TapKind.Socket, index: limeSocket });
    expect(screen.getByText("Busy")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Buy Lime tree" }));

    expect(useHud.getState().orderLine).toBeNull();
    expect(screen.queryByText("Busy")).toBeNull();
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

it("keeps the tree price above the missing coins", async () => {
    await openBubble(10, { kind: TapKind.Socket, index: limeSocket });
    const buy = screen.getByRole("button", { name: "Buy Lime tree" });

    expect(buy.hasAttribute("disabled")).toBe(true);
    expect(buy.textContent).toBe("30");
    expect(screen.getByText("20 more coins").className).not.toContain(
        "sr-only",
    );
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

it("shows the first tree's harvest value and counts down to ripe fruit without a second tap", async () => {
    const { world } = await mountIsland(undefined, 1);
    const writer = requireAuthority(world);
    const tree = findSocket(world, limeSocket)!;
    setUnixSeconds(world, 101);
    setTrait(writer, findJuicery(world)!, JuiceryTrait, { rampHarvests: 0 });
    setTrait(writer, tree, SocketTrait, {
        planted: true,
        growStartedAtSeconds: 100,
    });
    const target = { kind: TapKind.Socket, index: limeSocket };
    useHud.getState().selectWork(target);
    render(
        <WorldProvider world={world}>
            <TapBubbleAt {...target} />
        </WorldProvider>,
    );
    expect(screen.getByText("Ripe in 7s")).toBeTruthy();
    expect(screen.getByText("2 limes")).toBeTruthy();
    expect(screen.getByText("10")).toBeTruthy();
    act(() => {
        setUnixSeconds(world, 104);
        stepWorld(world);
    });
    expect(screen.getByText("Ripe in 4s")).toBeTruthy();
    act(() => {
        addCargo(writer, tree, [{ cargo: lime }]);
        stepWorld(world);
    });
    expect(screen.queryByText(/Ripe in/)).toBeNull();
    expect(screen.getByText("1 lime")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
});

it.each([true, false])(
    "explains a blocked pick and clears the reason when the press can take fruit (full %s)",
    async (full) => {
        const { world } = await mountIsland(undefined, 2);
        const writer = requireAuthority(world);
        const tree = findSocket(world, limeSocket)!;
        setTrait(writer, tree, SocketTrait, { planted: true });
        addCargo(writer, tree, [{ cargo: lime }]);
        const west = findHopper(world, { press: 0, side: HopperSide.West })!;
        if (full) {
            for (const side of [HopperSide.West, HopperSide.East]) {
                const hopper = findHopper(world, { press: 0, side })!;
                addCargo(
                    writer,
                    hopper,
                    Array.from({ length: basketCapacity }, () => ({
                        cargo: lime,
                    })),
                );
            }
        } else
            setTrait(writer, west, PressTrait, { recipe: Recipe.MangoTango });
        const target = { kind: TapKind.Socket, index: limeSocket };
        useHud.getState().selectWork(target);
        render(
            <WorldProvider world={world}>
                <TapBubbleAt {...target} />
            </WorldProvider>,
        );
        expect(
            screen.getByText(
                full
                    ? "Ripe · Make room at the press"
                    : "Ripe · Switch to plain juice",
            ),
        ).toBeTruthy();
        act(() => {
            if (full) removeCargo(writer, west, { count: 1 });
            else setTrait(writer, west, PressTrait, { recipe: Recipe.Plain });
            stepWorld(world);
        });
        expect(screen.getByText("Ripe")).toBeTruthy();
    },
);

it("explains the price at the fruit stand before a pick", async () => {
    await openBubble(0, { kind: TapKind.FruitStand, index: 0 });
    expect(screen.getByText("From 5 coins per lime")).toBeTruthy();
});

it("gives the bottle counter a use before its book opens", async () => {
    await openBubble(0, { kind: TapKind.Counter, index: 0 });
    expect(screen.getByText("Sells juice")).toBeTruthy();
});

it("keeps the recovery count current as the crate empties", async () => {
    const { world } = await mountIsland();
    const target = { kind: TapKind.Crate, index: 0 };
    setTrait(
        requireAuthority(world),
        findIslandCrate(world)!,
        IslandCrateTrait,
        {
            count: 3,
        },
    );
    useHud.getState().selectWork(target);
    render(
        <WorldProvider world={world}>
            <TapBubbleAt {...target} />
        </WorldProvider>,
    );
    expect(screen.getByText("3 to collect")).toBeTruthy();
    act(() => stepWorld(world));
    expect(screen.getByText("Crate empty")).toBeTruthy();
});

it("names an empty trail board", async () => {
    await openBubble(0, { kind: TapKind.Trail, index: boardIndex });
    expect(screen.getByText("Trail board")).toBeTruthy();
});

it("shows the time to the next bell while the tasting stand rests", async () => {
    const { world } = await openBubble(0, { kind: TapKind.Stand, index: 0 });
    act(() => {
        setUnixSeconds(world, 100);
        setTrait(requireAuthority(world), findStand(world)!, StandTrait, {
            readyAtSeconds: 132,
        });
        stepWorld(world);
    });
    expect(screen.getByText("Bell in 32s")).toBeTruthy();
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

it("keeps an affordable arrow clear of the lesson as the camera moves", async () => {
    const { world, ada } = await openBubble(5000, westPress);
    act(() => useHud.getState().select(null));
    const arrow = screen.getByRole("button", { name: "Upgrade" });
    // The arrow starts clear of the plot at the centre of this canvas.
    const box = vi
        .spyOn(arrow, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(40, 40, 42, 42));
    const socket = findNearestEmptySocket(world, {
        from: plotsMiddle,
        fruit: PlotCrop.Lime,
    })!;
    const [x, z] = sockets[socket].spot;
    const camera = new PerspectiveCamera(40, 1, 0.1, 1000);
    camera.position.set(x, plateau + 40, z + 40);
    camera.lookAt(new Vector3(x, plateau, z));
    camera.updateMatrixWorld();
    const frame = () => {
        const draw = vi.mocked(useFrame).mock.lastCall?.[0];
        // Only the camera and canvas bounds come from the renderer.
        if (draw)
            draw(
                {
                    camera,
                    size: { left: 0, top: 0, width: 600, height: 600 },
                } as Parameters<typeof draw>[0],
                0,
            );
    };
    render(
        <WorldProvider world={world}>
            <PlantTutorialTarget />
        </WorldProvider>,
    );
    const setDue = (due: boolean) =>
        act(async () => {
            const eligible = editList(
                requireAuthority(world),
                ada,
                TutorialsTrait.fields.eligible,
            );
            if (due) eligible.push(plantTutorial.name);
            else eligible.remove(eligible.items.indexOf(plantTutorial.name));
            await Promise.resolve();
        });
    await setDue(true);
    frame();
    expect(screen.queryByRole("button", { name: "Upgrade" })).toBe(arrow);
    box.mockReturnValue(new DOMRect(279, 279, 42, 42));
    frame();
    expect(screen.queryByRole("button", { name: "Upgrade" })).toBeNull();
    // Offscreen, the edge hand checks the canvas centre each frame.
    // Include the button's shift when measuring its next frame.
    box.mockImplementation(
        () =>
            new DOMRect(
                279 + (parseFloat(arrow.style.translate) || 0),
                279,
                42,
                42,
            ),
    );
    camera.position.x += 100;
    camera.updateMatrixWorld();
    for (let index = 0; index < 4; index++) {
        frame();
        expect(screen.queryByRole("button", { name: "Upgrade" })).toBe(arrow);
        expect(arrow.getBoundingClientRect().left).toBeGreaterThan(300);
    }
    camera.position.x -= 100;
    camera.updateMatrixWorld();
    frame();
    expect(arrow.getBoundingClientRect().left).toBe(279);
    expect(screen.queryByRole("button", { name: "Upgrade" })).toBeNull();
    box.mockReturnValue(new DOMRect(40, 40, 42, 42));
    frame();
    expect(screen.queryByRole("button", { name: "Upgrade" })).toBe(arrow);
    box.mockReturnValue(new DOMRect(279, 279, 42, 42));
    await setDue(false);
    frame();
    expect(screen.queryByRole("button", { name: "Upgrade" })).toBe(arrow);

    // Panning to the dock puts the upgrade beside the goal's left edge.
    const goal = document.createElement("div");
    vi.spyOn(goal, "getBoundingClientRect").mockReturnValue(
        new DOMRect(300, 230, 220, 100),
    );
    act(() => useHud.getState().setGoalPanel(goal));
    box.mockImplementation(
        () =>
            new DOMRect(
                279,
                279 + (parseFloat(arrow.style.translate.split(" ")[1]) || 0),
                42,
                42,
            ),
    );
    frame();
    frame();
    expect(arrow.getBoundingClientRect().top).toBeGreaterThan(330);

    const sailing = render(<MarkerTag picture="boat" label="Sailing in" />);
    vi.spyOn(
        screen.getByText("Sailing in"),
        "getBoundingClientRect",
    ).mockReturnValue(new DOMRect(50, 400, 100, 42));
    const marker = render(<MarkerTag picture="lime-tree" label="Buy" />);
    vi.spyOn(screen.getByText("Buy"), "getBoundingClientRect").mockReturnValue(
        new DOMRect(240, 362, 96, 42),
    );
    frame();
    frame();
    expect(arrow.getBoundingClientRect().top).toBeGreaterThan(404);
    marker.container.after(sailing.container);
    frame();
    expect(arrow.getBoundingClientRect().top).toBeGreaterThan(404);
    sailing.unmount();
    marker.unmount();
    act(() => useHud.getState().setGoalPanel(null));
    frame();
    expect(arrow.getBoundingClientRect().top).toBe(279);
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

it("clears the locked upgrade and order from the sail while the hand teaches loading", async () => {
    const { world } = await mountIsland(undefined, 3);
    const target = { kind: TapKind.Boat, index: 0 };
    useHud.getState().selectTrade(target);
    const berth = () => (
        <WorldProvider world={world}>
            <TapBubbleAt {...target} />
        </WorldProvider>
    );
    const { rerender } = render(berth());
    const upgrade = { name: "Buy Upgrade island" };
    expect(screen.queryByRole("button", upgrade)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Upgrade" }));
    expect(screen.getByRole("button", upgrade)).toBeDefined();
    activeTutorial = choreTutorials[OrderKind.Load];
    rerender(berth());
    expect(screen.queryByRole("button", upgrade)).toBeNull();
    activeTutorial = null;
    rerender(berth());
    expect(screen.getByRole("button", upgrade)).toBeDefined();
});

it("keeps a selected berth live through arrival, loading and cast-off without a second tap", async () => {
    const { world } = await openBubble(30, { kind: TapKind.Boat, index: 0 });
    const boat = findBoat(world)!;
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Arriving,
            asks: [4],
            loaded: [0],
        }),
    );
    expect(screen.getByText("Sailing in")).toBeTruthy();
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Moored,
            loaded: [1],
        }),
    );
    expect(
        screen.getByRole("status", { name: /1 of 4 Lime juice/ }),
    ).toBeTruthy();
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, { loaded: [4] }),
    );
    expect(await screen.findByText(/Loaded.*\+12 on departure/)).toBeTruthy();
    await act(async () =>
        setTrait(requireAuthority(world), boat, BoatTrait, {
            state: BoatState.Away,
            sailed: 1,
        }),
    );
    expect(screen.queryByText(/Loaded.*\+12 on departure/)).toBeNull();
    expect(await screen.findByText("Next soon")).toBeTruthy();
});

it("points at the boat only while it wants the selected press's bottles", async () => {
    const { world, ada } = await openBubble(30, westPress);
    const authority = requireAuthority(world);
    const boat = findBoat(world)!;
    act(() => {
        skipTutorials(requireAuthority(world), ada);
        spawnWorker(world, 0, handleSpot(0));
        addCargo(
            authority,
            findPressPart(world, { part: "spout", press: 0 })!,
            [{ cargo: limeJuice }],
        );
        setTrait(authority, boat, BoatTrait, {
            state: BoatState.Moored,
            asks: [4],
            loaded: [0],
        });
        stepWorld(world);
    });
    expect(await screen.findByText("Tap the boat to load")).toBeTruthy();
    act(() => {
        addTrait(requireAuthority(world), ada, OrderQueueTrait, {
            orders: [
                {
                    kind: OrderKind.Load,
                    station: findPressPart(world, { part: "spout", press: 0 })!,
                    hasStation: true,
                    id: 2,
                },
            ],
        });
    });
    expect(await screen.findByText("For the boat")).toBeTruthy();
    expect(screen.queryByText("Tap the boat to load")).toBeNull();
    expect(screen.queryByText("Tap the press to sell")).toBeNull();
    act(() => {
        removeTrait(requireAuthority(world), ada, OrderQueueTrait);
    });
    expect(await screen.findByText("Tap the boat to load")).toBeTruthy();
    act(() => {
        setTrait(authority, boat, BoatTrait, { loaded: [4] });
        stepWorld(world);
    });
    expect(screen.queryByText("Tap the boat to load")).toBeNull();
    expect(screen.getByText("1 ready")).toBeTruthy();
    expect(screen.getByText("Tap the press to sell")).toBeTruthy();
    act(() => {
        addTrait(requireAuthority(world), ada, OrderQueueTrait, {
            orders: [
                {
                    kind: OrderKind.Carry,
                    station: findPressPart(world, { part: "spout", press: 0 })!,
                    hasStation: true,
                    id: 3,
                },
            ],
        });
    });
    expect(
        await screen.findByRole("status", { name: "Number 1 in your queue" }),
    ).toBeTruthy();
    expect(screen.queryByText("Tap the press to sell")).toBeNull();
});

it("keeps the selected batch counting through a refused order", async () => {
    const { world, ada } = await openBubble(30, westPress);
    act(() => {
        skipTutorials(requireAuthority(world), ada);
        spawnWorker(world, 0, handleSpot(0));
        const hopper = findHopper(world, { press: 0, side: HopperSide.West })!;
        addCargo(requireAuthority(world), hopper, [{ cargo: lime }]);
        stepWorld(world);
        useHud.setState({ orderLine: <QueueFullLine kind={OrderKind.Hold} /> });
    });
    expect(
        screen.getByRole("status", { name: "Your queue is full" }),
    ).toBeTruthy();
    expect(screen.getByText("1 fruit left")).toBeTruthy();
    act(() => wait(world, 16));
    expect(
        screen.getByRole("status", { name: "Your queue is full" }),
    ).toBeTruthy();
    expect(screen.getByText("1 ready")).toBeTruthy();
    expect(screen.getByText("Tap the press to sell")).toBeTruthy();
});

it.each([false, true])(
    "offers a visitor work only when someone can go, with boat demand %s",
    async (isWanted) => {
        const { world } = await openBubble(30, westPress, { isPublic: false });
        expect(screen.getByText("Press empty")).toBeTruthy();
        act(() => {
            const authority = requireAuthority(world);
            addCargo(
                authority,
                findPressPart(world, { part: "spout", press: 0 })!,
                [{ cargo: limeJuice }],
            );
            if (isWanted)
                setTrait(authority, findBoat(world)!, BoatTrait, {
                    state: BoatState.Moored,
                    asks: [4],
                    loaded: [0],
                });
            stepWorld(world);
        });
        expect(screen.getByText("1 ready")).toBeTruthy();
        expect(screen.queryByText(/Tap the (boat|press)/)).toBeNull();
        if (isWanted) expect(screen.getByText("For the boat")).toBeTruthy();
        await act(async () => {
            spawnWorker(world, 0, handleSpot(0));
        });
        expect(
            screen.getByText(
                isWanted ? "Tap the boat to load" : "Tap the press to sell",
            ),
        ).toBeTruthy();
    },
);
