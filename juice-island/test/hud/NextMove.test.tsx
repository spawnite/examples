// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { LevelGoal, topLevel } from "../../src/land/levels";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
    addTrait,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    setTrait,
    stepWorld,
    useWorld,
    WorldProvider,
    type PlayerEntity,
} from "@spawnite/engine";
import type { WritableWorld } from "@spawnite/engine/testing";
import {
    isTutorialCompleted,
    resetTutorials,
    tutorials,
    type Tutorial,
} from "@spawnite/engine/tutorials";
import { isSocketOpen } from "../../src/juice/chain";
import {
    findJuicery,
    findPressPart,
    findSocket,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { calculateTreePrice, JuiceryTrait } from "../../src/juice/upgrades";
import { findTreasury, readTreasury } from "../../src/juice/treasury";
import { findBestMove, IncomeLimit } from "../../src/hud/bestMove";
import { useHud } from "../../src/hud/hudStore";
import {
    MoveButton,
    NextMove,
    type MoveButtonProps,
} from "../../src/hud/NextMove";
import { useSpendHold, useSpendRecordRetry } from "../../src/hud/OpeningGuide";
import { Shop } from "../../src/hud/Shop";
import { ShopItemKind, shopItems, ShopTab } from "../../src/hud/shopCatalog";
import { sockets } from "../../src/land/layout";
import { HelpersTrait, OrderKind, OrderStage } from "../../src/workers/helpers";
import { OrderTrait } from "@spawnite/engine/orders";
import { spawnWorker } from "../island";
import { BoatState, BoatTrait, findBoat } from "../../src/dock/boat";
import { TapKind } from "../../src/controls/tap";
import {
    SpendStep,
    findPlantHole,
    plantTutorial,
    spendTutorials,
    walkTutorial,
} from "../../src/controls/tutorials";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

//  The HUD's one button for the next move: its tap selects the move's
//  place, which the camera brings into view and whose bubble holds the
//  buy button, and it spends nothing itself.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));
vi.mock("@spawnite/engine/tutorials", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/tutorials")>()),
    //  The step the overlay draws, which a test sets and reads on a
    //  rerender.
    useActiveTutorial: () => activeTutorial,
}));

let activeTutorial: Tutorial | null = null;

afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    activeTutorial = null;
    useHud.setState(useHud.getInitialState(), true);
    useSpendHold.setState(useSpendHold.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

// jsdom has no ResizeObserver for scrolling the recommended card into view.
function stubCardObserver() {
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe = vi.fn();
            disconnect = vi.fn();
        },
    );
}

async function renderMove(coins: number, visiting?: Visiting) {
    const { world } = await mountIsland(visiting);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    return world;
}

/** The island's HUD as it stands over the next move, the lobby too: the
 *  retry of a refused record is its own, so it outlives the button. */
function RecordRetry({ children }: { children?: ReactNode }) {
    useSpendRecordRetry(useWorld());
    return children;
}

/** Spends the page's credit for the tutorials' command, so the next one
 *  is refused as too fast until the world steps on. */
function spendCommandCredit(world: WritableWorld) {
    const hire = spendTutorials[SpendStep.Hire].name;
    for (let count = 0; count < 20; count++)
        void sendCommand(world, tutorials.commands.complete, {
            tutorial: hire,
            run: 0,
        });
}

/** Runs one retry and lets its result land. */
async function runRetry(world: WritableWorld) {
    act(() => {
        vi.advanceTimersByTime(1_000);
    });
    settle(world);
    await act(() => Promise.resolve());
    settle(world);
}

it("opens the lit plot from the goal without spending while the planting hand teaches", async () => {
    const { world } = await mountIsland(undefined, 1);
    activeTutorial = plantTutorial;
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    const goal = screen.getByRole("button", {
        name: /Plant a lime tree.*2 limes/,
    });
    fireEvent.click(goal);
    expect(useHud.getState().selection).toEqual({
        kind: TapKind.Socket,
        index: findPlantHole(world)!.index,
    });
    settle(world);
    expect(readTreasury(world)?.coins).toBe(105);
});

it.each([
    { level: 1, place: TapKind.FruitStand, goal: /Build the press/, price: 20 },
    { level: 2, place: TapKind.Counter, goal: /Open the dock/, price: 25 },
])(
    "shows the unlock at level $level and takes the player to its purchase",
    async ({ level, place, goal, price }) => {
        const { world } = await mountIsland(undefined, level);
        const authority = requireAuthority(world);
        setTrait(authority, findSocket(world, 0)!, SocketTrait, {
            planted: true,
        });
        setTrait(authority, findJuicery(world)!, JuiceryTrait, {
            goalCount: 2,
        });
        setTrait(authority, findTreasury(world)!, TreasuryTrait, {
            coins: price,
        });
        render(
            <WorldProvider world={world}>
                <NextMove />
            </WorldProvider>,
        );
        const buy = screen.getByRole("button", { name: goal });
        expect(buy.textContent).toContain(String(price));
        fireEvent.click(buy);
        expect(useHud.getState().selection).toEqual({ kind: place, index: 0 });
        expect(readTreasury(world)?.coins).toBe(price);
    },
);

it("shows what the dock costs while the player is earning it", async () => {
    const { world } = await mountIsland(undefined, 2);
    const authority = requireAuthority(world);
    setTrait(authority, findSocket(world, 0)!, SocketTrait, { planted: true });
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    expect(screen.getByText("0/2 bottles sold")).toBeTruthy();
    expect(screen.getByText(/dock.*25 coins/i)).toBeTruthy();
});

it("shows a worker at the handle while the first order needs bottles", async () => {
    const { world } = await mountIsland(undefined, 3);
    const writer = requireAuthority(world);
    setTrait(writer, findSocket(world, 0)!, SocketTrait, { planted: true });
    setTrait(writer, findJuicery(world)!, JuiceryTrait, { fasterHandle: true });
    setTrait(writer, world.query(HelpersTrait)[0], HelpersTrait, {
        workers: 1,
    });
    setCoins(world, 31);
    setTrait(writer, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [1],
    });
    const worker = spawnWorker(world, 0, [0, 0, 0]);
    addTrait(writer, worker, OrderTrait, {
        kind: OrderKind.Hold,
        station: findPressPart(world, { part: "handle", press: 0 })!,
        stage: OrderStage.Fetch,
    });
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    const button = screen.getByRole("button");
    expect(button.textContent).toMatch(/Worker 1.*press.*1\/4 loaded/i);
    fireEvent.click(button);
    expect(useHud.getState().selection?.kind).toBe(TapKind.Press);
});

it("follows the worker finishing the order instead of switching to another purchase", async () => {
    const { world } = await mountIsland(undefined, 3);
    const writer = requireAuthority(world);
    setTrait(writer, findSocket(world, 0)!, SocketTrait, { planted: true });
    setTrait(writer, findJuicery(world)!, JuiceryTrait, { fasterHandle: true });
    setTrait(writer, world.query(HelpersTrait)[0], HelpersTrait, {
        workers: 1,
    });
    setTrait(writer, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4],
        loaded: [3],
    });
    const worker = spawnWorker(world, 0, [0, 0, 0]);
    addTrait(writer, worker, OrderTrait, {
        kind: OrderKind.Load,
        station: findPressPart(world, { part: "spout", press: 0 })!,
        stage: OrderStage.Fetch,
    });
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    const button = screen.getByRole("button", {
        name: /Worker 1.*loading.*3\/4 loaded/i,
    });
    fireEvent.click(button);
    expect(useHud.getState().selection?.kind).toBe(TapKind.Boat);
});

it("shows the full order and the pending bonus before suggesting a hire", async () => {
    const { world } = await mountIsland(undefined, 3);
    const writer = requireAuthority(world);
    setTrait(writer, findSocket(world, 0)!, SocketTrait, { planted: true });
    setTrait(writer, findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4, 0],
        loaded: [4, 0],
    });
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    const loaded = screen.getByRole("button", { name: /4\/4 loaded/ });
    expect(loaded.textContent).toMatch(/12 coins on departure/);
    fireEvent.click(loaded);
    expect(useHud.getState().selection?.kind).toBe(TapKind.Boat);
});

it.each([false, true])(
    "withdraws the first hire recommendation when a crewmate hires (confirming %s)",
    async (confirming) => {
        stubCardObserver();
        const { world } = await mountIsland(undefined, 3);
        const authority = requireAuthority(world);
        setTrait(authority, findSocket(world, 0)!, SocketTrait, {
            planted: true,
        });
        setTrait(authority, findTreasury(world)!, TreasuryTrait, {
            coins: 100,
        });
        render(
            <WorldProvider world={world}>
                <NextMove />
                <Shop />
            </WorldProvider>,
        );
        fireEvent.click(screen.getByRole("button", { name: /Hire a worker/ }));
        expect(useHud.getState().tab).toBe(ShopTab.Helpers);
        expect(useHud.getState().recommended?.kind).toBe(ShopItemKind.Worker);
        expect(screen.getByText("Best move")).toBeTruthy();
        if (confirming) {
            fireEvent.click(
                screen.getByRole("button", { name: "Buy Island worker" }),
            );
            expect(screen.getByText("70 coins left")).toBeTruthy();
        }
        act(() => {
            setTrait(authority, world.query(HelpersTrait)[0], HelpersTrait, {
                workers: 1,
            });
            stepWorld(world);
        });
        const worker = within(screen.getByText("Island worker").parentElement!);
        expect(worker.getByText("200 more coins")).toBeTruthy();
        expect(screen.queryByText("Best move")).toBeNull();
    },
);

it("selects the move's place on a tap and leaves the treasury as it was", async () => {
    const world = await renderMove(30);

    fireEvent.click(
        screen.getByRole("button", {
            name: "Lime tree: 30 coins, 30 held, Trees short, up to 12 more coins per minute",
        }),
    );

    expect(useHud.getState().selection?.kind).toBe(TapKind.Socket);
    expect(readTreasury(world)?.coins).toBe(30);
});

it("selects the place afresh on each press, so a second press after a pan brings it back", async () => {
    await renderMove(30);
    const button = screen.getByRole("button", {
        name: "Lime tree: 30 coins, 30 held, Trees short, up to 12 more coins per minute",
    });

    fireEvent.click(button);
    const first = useHud.getState().selection;
    fireEvent.click(button);
    const second = useHud.getState().selection;

    expect(second).toEqual(first);
    expect(second).not.toBe(first);
});

it("opens the shop's Helpers tab for a hire, which no bubble sells", async () => {
    const world = await renderMove(2_000);
    const authority = requireAuthority(world);
    //  Every press and its upgrades bought, every open lime spot planted
    //  and a worker on the island, so a presser is the move that pays
    //  back soonest.
    const juicery = {
        level: topLevel,
        fasterHandle: true,
        betterGearing: true,
        limeLabels: true,
        premiumBottles: true,
        secondPress: true,
        thirdPress: true,
    };
    act(() => {
        setTrait(authority, findJuicery(world)!, JuiceryTrait, juicery);
        setTrait(authority, world.query(HelpersTrait)[0], HelpersTrait, {
            workers: 1,
        });
        sockets.forEach(({ fruit }, socket) => {
            if (
                fruit === "lime" &&
                isSocketOpen({ ...JuiceryTrait.schema, ...juicery }, socket)
            )
                setTrait(authority, findSocket(world, socket)!, SocketTrait, {
                    planted: true,
                });
        });
    });

    stubCardObserver();
    //  A press's bubble is open as the player taps the button.
    act(() => useHud.getState().select({ kind: TapKind.Press, index: 0 }));
    render(
        <WorldProvider world={world}>
            <Shop />
        </WorldProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /^Presser: / }));

    expect(useHud.getState().tab).toBe(ShopTab.Helpers);
    expect(useHud.getState().recommended?.name).toBe("Presser");
    expect(useHud.getState().selection).toBeNull();
    //  The shop's own Presser card, whose buy is open to the player.
    const card = screen.getByText("west press twice as fast").parentElement
        ?.parentElement;
    expect(
        within(card!)
            .getByRole("button", { name: /^Buy / })
            .hasAttribute("disabled"),
    ).toBe(false);
    expect(readTreasury(world)?.coins).toBe(2_000);
});

it("shows the coins held toward the price, with the price, not the coins it lacks", async () => {
    await renderMove(12);

    const button = screen.getByRole("button", {
        name: "Lime tree: 12 of 30 coins, Trees short, up to 12 more coins per minute",
    });
    expect(button.textContent).toContain("30");
    expect(button.textContent).not.toContain("more");
});

it("names the price and the coins held once the treasury holds more than the price", async () => {
    await renderMove(40);

    expect(
        screen.getByRole("button", {
            name: "Lime tree: 30 coins, 40 held, Trees short, up to 12 more coins per minute",
        }),
    ).toBeTruthy();
});

it("shows a visitor on a player's island no button", async () => {
    await renderMove(30, { isPublic: false });

    expect(screen.queryByRole("button")).toBeNull();
});

const anotherTree = "Plant at the lime plot";

/** The island with its first lime tree planted, growing, and `coins` in the
 *  treasury, its HUD's button mounted. */
async function renderPlanted(coins: number) {
    const { world, ada } = await mountIsland();
    const authority = requireAuthority(world);
    setTrait(authority, findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    setCoins(world, coins);
    const view = render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    return { world, ada, view };
}

function setCoins(world: WritableWorld, coins: number) {
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
}

/** Steps the island twice: the page reads the island once a step, so a
 *  line goes on the first, and the record it sends lands on the second. */
function settle(world: WritableWorld) {
    act(() => stepWorld(world));
    act(() => stepWorld(world));
}

const isTreeStepSeen = (ada: PlayerEntity) =>
    isTutorialCompleted(ada, spendTutorials[SpendStep.Tree]);

it("says where to tap under a move the treasury can pay for the first time, counts it seen as it shows, and shows it once", async () => {
    const { world, ada } = await renderPlanted(calculateTreePrice(1));

    const line = await screen.findByText(anotherTree);
    settle(world);
    const isSeen = isTreeStepSeen(ada);
    const stays = screen.queryByText(anotherTree);
    act(() => setCoins(world, 0));
    settle(world);
    const gone = screen.queryByText(anotherTree);
    act(() => setCoins(world, calculateTreePrice(1)));
    settle(world);

    expect(line).not.toBeNull();
    expect(isSeen).toBe(true);
    expect(stays).not.toBeNull();
    expect(gone).toBeNull();
    //  Seen once, it never comes back.
    expect(screen.queryByText(anotherTree)).toBeNull();
});

it("hides the line while the walk step shows, unseen, and shows it once the step ends", async () => {
    activeTutorial = walkTutorial;
    const { world, ada, view } = await renderPlanted(calculateTreePrice(1));
    settle(world);
    const hidden = screen.queryByText(anotherTree);
    const isSeenHidden = isTreeStepSeen(ada);

    activeTutorial = null;
    view.rerender(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    settle(world);

    expect(hidden).toBeNull();
    expect(isSeenHidden).toBe(false);
    expect(screen.getByText(anotherTree)).not.toBeNull();
    expect(isTreeStepSeen(ada)).toBe(true);
});

it("ends the step once the player buys the thing, though the next of its kind is in reach", async () => {
    const both = calculateTreePrice(1) + calculateTreePrice(2);
    const { world, ada } = await renderPlanted(both);
    //  A faster press, so a third tree still adds coins a minute and the
    //  next tree stays the move once the second is bought.
    act(() =>
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            fasterHandle: true,
            betterGearing: true,
        }),
    );
    act(() => stepWorld(world));
    await screen.findByText(anotherTree);
    const bought = findBestMove(world, ada);

    act(() => {
        if (bought?.target && typeof bought.target !== "string")
            setTrait(
                requireAuthority(world),
                findSocket(world, bought.target.index)!,
                SocketTrait,
                { planted: true, growStartedAtSeconds: readUnixSeconds(world) },
            );
        setCoins(world, both - calculateTreePrice(1));
    });
    settle(world);

    expect(findBestMove(world, ada)?.item.name).toBe("Lime tree");
    expect(screen.queryByText(anotherTree)).toBeNull();
});

it("keeps showing the step across a HUD remount, and never shows it to a page that rejoins", async () => {
    const { world, view } = await renderPlanted(calculateTreePrice(1));
    await screen.findByText(anotherTree);
    settle(world);

    view.unmount();
    const remount = render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    act(() => stepWorld(world));
    const kept = screen.queryByText(anotherTree);
    //  A rejoined page holds nothing.
    remount.unmount();
    act(() => useSpendHold.setState({ held: null }));
    render(
        <WorldProvider world={world}>
            <NextMove />
        </WorldProvider>,
    );
    settle(world);

    expect(kept).not.toBeNull();
    expect(screen.queryByText(anotherTree)).toBeNull();
});

it("sends the step's record again for as long as the room refuses it", async () => {
    const { world, ada } = await mountIsland();
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    setCoins(world, calculateTreePrice(1));
    spendCommandCredit(world);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
        render(
            <WorldProvider world={world}>
                <RecordRetry>
                    <NextMove />
                </RecordRetry>
            </WorldProvider>,
        );
        settle(world);
        //  The refusal's result lands.
        await act(() => Promise.resolve());
        settle(world);
        //  The line goes before the record is sent again.
        act(() => setCoins(world, 0));
        settle(world);
        //  The credit spent again before each retry, so each is refused.
        for (let retry = 0; retry < 6; retry++) {
            spendCommandCredit(world);
            await runRetry(world);
        }
        const isSeenRefused = isTreeStepSeen(ada);
        //  The credit comes back over the steps, and the record goes again.
        for (let tick = 0; tick < 60; tick++) act(() => stepWorld(world));
        await runRetry(world);
        const isSeenAfter = isTreeStepSeen(ada);
        act(() => setCoins(world, calculateTreePrice(1)));
        settle(world);

        expect(isSeenRefused).toBe(false);
        expect(isSeenAfter).toBe(true);
        expect(screen.queryByText(anotherTree)).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

it("keeps sending a refused record while the lobby stands over the live room", async () => {
    const { world, ada } = await mountIsland();
    setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    setCoins(world, calculateTreePrice(1));
    spendCommandCredit(world);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
        const view = render(
            <WorldProvider world={world}>
                <RecordRetry>
                    <NextMove />
                </RecordRetry>
            </WorldProvider>,
        );
        settle(world);
        await act(() => Promise.resolve());
        settle(world);
        //  The lobby opens: the HUD draws its buttons alone, with no next
        //  move.
        view.rerender(
            <WorldProvider world={world}>
                <RecordRetry />
            </WorldProvider>,
        );
        for (let tick = 0; tick < 60; tick++) act(() => stepWorld(world));
        await runRetry(world);

        expect(isTreeStepSeen(ada)).toBe(true);
        expect(useSpendHold.getState().pending).toEqual([]);
    } finally {
        vi.useRealTimers();
    }
});

it("stops sending a refused record once the HUD goes with its world", async () => {
    const { world } = await mountIsland();
    const authority = requireAuthority(world);
    setTrait(authority, findSocket(world, 0)!, SocketTrait, {
        planted: true,
        growStartedAtSeconds: readUnixSeconds(world),
    });
    setCoins(world, calculateTreePrice(1));
    spendCommandCredit(world);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
        const view = render(
            <WorldProvider world={world}>
                <RecordRetry>
                    <NextMove />
                </RecordRetry>
            </WorldProvider>,
        );
        settle(world);
        await act(() => Promise.resolve());
        const pending = useSpendHold.getState().pending.length;

        view.unmount();
        await unmountIslands();

        expect(pending).toBe(1);
        expect(() => vi.advanceTimersByTime(3_000)).not.toThrow();
    } finally {
        vi.useRealTimers();
    }
});

it("shows the step again after a reset of the tutorials, once", async () => {
    const { world, ada } = await renderPlanted(calculateTreePrice(1));
    await screen.findByText(anotherTree);
    settle(world);

    act(() => resetTutorials(requireAuthority(world), ada));
    settle(world);
    const again = screen.queryByText(anotherTree);
    const isSeen = isTreeStepSeen(ada);
    act(() => setCoins(world, 0));
    settle(world);
    act(() => setCoins(world, calculateTreePrice(1)));
    settle(world);

    expect(again).not.toBeNull();
    expect(isSeen).toBe(true);
    expect(screen.queryByText(anotherTree)).toBeNull();
});

it("shows waiting work under a move the treasury can pay for, before its spend step", async () => {
    const { world } = await renderPlanted(calculateTreePrice(1));
    await screen.findByText(anotherTree);

    act(() =>
        setTrait(requireAuthority(world), findSocket(world, 0)!, SocketTrait, {
            growStartedAtSeconds: readUnixSeconds(world) - 120,
        }),
    );
    act(() => stepWorld(world));

    expect(screen.getByText("Pick the ripe limes")).not.toBeNull();
});

const limeTree = shopItems[ShopTab.Orchard].find(
    (item) => item.kind === ShopItemKind.Tree && item.fruit === "lime",
)!;
const betterGearing = shopItems[ShopTab.Juicery].find(
    (item) => item.name === "Better gearing",
)!;
const upgradeIsland = shopItems[ShopTab.Island].find(
    (item) => item.kind === ShopItemKind.IslandLevel,
)!;

function renderButton(move: Partial<MoveButtonProps["move"]>, coins = 40) {
    render(
        <MoveButton
            move={{
                item: limeTree,
                price: 46,
                gain: 14,
                missing: 6,
                pairedWith: null,
                goal: null,
                limit: null,
                ...move,
            }}
            coins={coins}
            isCentred={false}
            onPress={() => undefined}
        />,
    );
    return screen.getByRole("button");
}

it("names a planned pair with its partner's picture and the pair's gain", () => {
    const button = renderButton({ pairedWith: betterGearing });

    expect(button.getAttribute("aria-label")).toBe(
        "Lime tree with Better gearing: 40 of 46 coins, up to 14 more coins per minute",
    );
    expect(
        button.querySelector('img[alt="with Better gearing"]'),
    ).not.toBeNull();
    expect(button.textContent).toContain("Up to +14/min");
});

it("stands the gain small under the name, its /min smaller still, so the button stays narrow", () => {
    const button = renderButton({});
    const name = within(button).getByText("Lime tree");
    const gain = within(button).getByText("/min");

    //  The name and the gain share one column, the gain second.
    expect(name.parentElement).toBe(gain.parentElement?.parentElement);
    expect(name.nextElementSibling).toBe(gain.parentElement);
});

it("marks what caps the island's income with a picture, in no words but the name it speaks", () => {
    const press = renderButton({ limit: IncomeLimit.Press });

    expect(press.querySelector('img[alt="Press full"]')).not.toBeNull();
    expect(press.textContent).not.toMatch(/full|short/);
    expect(press.getAttribute("aria-label")).toBe(
        "Lime tree: 40 of 46 coins, Press full, up to 14 more coins per minute",
    );
    cleanup();
    expect(
        renderButton({ limit: IncomeLimit.Trees }).getAttribute("aria-label"),
    ).toBe(
        "Lime tree: 40 of 46 coins, Trees short, up to 14 more coins per minute",
    );
});

it("names the level's goal with its count in place of a price", () => {
    const button = renderButton(
        {
            item: upgradeIsland,
            price: 300,
            gain: 0,
            missing: 0,
            goal: { kind: LevelGoal.BoatsLoaded, done: 1, count: 3 },
        },
        500,
    );

    expect(button.getAttribute("aria-label")).toBe(
        "Upgrade island: 1 of 3 boats",
    );
    expect(button.textContent).toContain("1/3");
    expect(button.textContent).not.toContain("300");
});
