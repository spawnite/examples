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
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
} from "@spawnite/engine";
import { setUnixSeconds } from "@spawnite/engine/testing";
import {
    drawWeather,
    findWeather,
    IslandWeatherTrait,
    readWindow,
    Weather,
} from "../../src/weather/weather";
import {
    openingStepReward,
    countPlantedTrees,
    findHelpers,
    findJuicery,
    SocketTrait,
    TreasuryTrait,
} from "../../src/juice/stations";
import { IslandUpgrade } from "../../src/juice/recipes";
import {
    calculateTreePrice,
    JuiceryTrait,
    islandUpgrades,
    startingCoins,
} from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { spawn } from "@spawnite/engine/core";
import { PieceTrait, StoredPieceTrait } from "@spawnite/engine/building";
import { palm } from "../../src/land/building";
import {
    HelpersTrait,
    HelperTraining,
    readChoreBit,
    OrderKind,
    mostWorkers,
    pickerPlots,
    readPlotName,
    readWorkerPrice,
} from "../../src/workers/helpers";
import { PlotCrop } from "../../src/land/layout";
import { islandLevels } from "../../src/land/levels";
import { Placing, Sheet, useHud } from "../../src/hud/hudStore";
import { Shop } from "../../src/hud/Shop";
import { shopItems, ShopTab } from "../../src/hud/shopCatalog";
import { plantOpening } from "../island";
import { mountIsland, unmountIslands, type Visiting } from "./islandWorld";

//  The shop over an island with no room: a purchase above a tenth of the
//  treasury asks first, and a visitor on a player's island sees every
//  price but buys nothing.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

afterEach(async () => {
    vi.unstubAllGlobals();
    cleanup();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
    document.body.replaceChildren();
});

/** The island with `coins` in the treasury and the shop open on its
 *  orchard, with Ada a visitor where `visiting` names the island. */
async function openShop(coins: number, visiting?: Visiting) {
    const { world } = await mountIsland(visiting);
    setTrait(requireAuthority(world), findTreasury(world)!, TreasuryTrait, {
        coins,
    });
    useHud.setState({ sheet: Sheet.Shop });
    render(
        <WorldProvider world={world}>
            <Shop />
        </WorldProvider>,
    );
    return world;
}

/** The open tab's Picker card whose plot reads `effect`. */
function findPickerCard(effect: string) {
    const card = screen.getByText(effect).parentElement?.parentElement;
    if (!card) throw new Error(`No Picker card that ${effect}.`);
    return within(card);
}

/** The open tab's card named `name`. */
function findCard(name: string) {
    const card = screen.getByText(name).parentElement;
    if (!card) throw new Error(`No card named ${name}.`);
    return within(card);
}

it("shows the first planting's net balance without a spending warning", async () => {
    const world = await openShop(startingCoins);
    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            level: 1,
        });
        stepWorld(world);
    });
    fireEvent.click(screen.getByRole("button", { name: "Buy Lime tree" }));
    expect(screen.getByText("30")).toBeTruthy();
    expect(screen.getByText("+2 limes/min normally · holds 6")).toBeTruthy();
    expect(screen.getByText("90 coins left")).toBeTruthy();
    expect(screen.queryByText(/of the treasury/)).toBeNull();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
});

it("asks before a lime tree that costs above a tenth of the treasury", async () => {
    await openShop(100);
    expect(screen.queryByText(/of the treasury/)).toBeNull();

    fireEvent.click(
        findCard("Lime tree").getByRole("button", { name: "Buy Lime tree" }),
    );

    expect(screen.getByText("Spends 30% of the treasury")).not.toBeNull();
    expect(screen.getByText("85 coins left")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).not.toBeNull();
});

it("buys a lime tree with no question below a tenth of the treasury", async () => {
    const world = await openShop(1000);

    fireEvent.click(
        findCard("Lime tree").getByRole("button", { name: "Buy Lime tree" }),
    );
    expect(screen.queryByText(/of the treasury/)).toBeNull();
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });

    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(
        1000 - calculateTreePrice(0) + openingStepReward,
    );
    expect(countPlantedTrees(world)).toBe(1);
});

it("shows the orange tree locked until the island buys the Orange orchard", async () => {
    const world = await openShop(1000);
    expect(
        findCard("Orange tree").getByText("+2 oranges/min normally · holds 12"),
    ).toBeTruthy();
    expect(
        findCard("Orange tree")
            .getByText("Needs Orange orchard")
            .closest("button"),
    ).toBeNull();
    expect(
        findCard("Orange orchard").getByRole("button", {
            name: "Buy Orange orchard",
        }),
    ).not.toBeNull();

    await act(async () => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            orangeOrchard: true,
        });
        await Promise.resolve();
    });
    expect(
        findCard("Orange tree").getByRole("button", {
            name: "Buy Orange tree",
        }),
    ).not.toBeNull();
});

it("plants an orange tree the Orange tree card buys in an orange orchard's empty spot", async () => {
    const world = await openShop(1000);
    await act(async () => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            orangeOrchard: true,
        });
        await Promise.resolve();
    });

    fireEvent.click(
        findCard("Orange tree").getByRole("button", {
            name: "Buy Orange tree",
        }),
    );
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });

    const planted = world
        .query(SocketTrait)
        .map((entity) => readTrait(entity, SocketTrait)!)
        .filter(({ planted }) => planted);
    expect(planted.map(({ fruit }) => fruit)).toEqual([PlotCrop.Orange]);
});

it("shows a visitor on a player's island every price, and Members buy on each button", async () => {
    await openShop(1000, { isPublic: false });

    const button = findCard("Lime tree").getByRole("button", {
        name: "Buy Lime tree",
    });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(findCard("Lime tree").getByText("Members buy")).not.toBeNull();
    expect(findCard("Lime tree").getByText("30")).not.toBeNull();
    for (const each of screen.getAllByRole("button", { name: /^Buy / }))
        expect(each.hasAttribute("disabled")).toBe(true);
});

it("shows a member Move decor and Store decor on the Decor tab, and Take out with the stored palms' count once one is stored", async () => {
    const world = await openShop(1000);
    act(() => useHud.getState().setTab(ShopTab.Decor));
    expect(screen.getByRole("button", { name: "Store decor" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Take out/ })).toBeNull();

    act(() => {
        for (const _ of [1, 2])
            spawn(requireAuthority(world), palm, {
                traits: [
                    PieceTrait({ piece: "palm", isStored: true }),
                    StoredPieceTrait(),
                ],
            });
        stepWorld(world);
    });
    fireEvent.click(screen.getByRole("button", { name: "Take out (2)" }));
    expect(useHud.getState().placing).toBe(Placing.Retrieve);
});

it("shows a visitor on a public island Buy on each card, and the Decor tab's Place but no Move decor", async () => {
    await openShop(1000, { isPublic: true });

    expect(
        findCard("Lime tree").getByRole("button", { name: "Buy Lime tree" }),
    ).not.toBeNull();
    expect(screen.queryByText("Members buy")).toBeNull();
    act(() => useHud.getState().setTab(ShopTab.Decor));
    expect(
        screen
            .getByRole("button", { name: "Place Palm" })
            .hasAttribute("disabled"),
    ).toBe(false);
    expect(screen.queryByRole("button", { name: "Move decor" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Store decor" })).toBeNull();
});

it("shows Members place on the palm where a public island keeps visitors from building, and still sells its trees", async () => {
    await openShop(1000, {
        isPublic: true,
        settings: { visitorsBuild: false },
    });

    expect(
        findCard("Lime tree").getByRole("button", { name: "Buy Lime tree" }),
    ).not.toBeNull();
    act(() => useHud.getState().setTab(ShopTab.Decor));
    expect(
        screen
            .getByRole("button", { name: "Place Palm" })
            .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByText("Members place")).toBeTruthy();
});

it("buys the faster handle on the Juicery tab and shows its card owned", async () => {
    const world = await openShop(1000);
    act(() => useHud.getState().setTab(ShopTab.Juicery));
    expect(
        findCard("Faster handle").getByText("15s → 10s per bottle"),
    ).not.toBeNull();

    fireEvent.click(
        findCard("Faster handle").getByRole("button", {
            name: "Buy Faster handle",
        }),
    );
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });
    act(() => useHud.getState().openShop(ShopTab.Juicery));

    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(
        1000 - islandUpgrades[IslandUpgrade.FasterHandle].price,
    );
    expect(findCard("Faster handle").getByText("Owned")).not.toBeNull();
    expect(findCard("Faster handle").queryByRole("button")).toBeNull();
});

it("shows the price and missing coins on a worker the treasury cannot afford", async () => {
    await openShop(readWorkerPrice(0) - 10);
    act(() => useHud.getState().setTab(ShopTab.Helpers));

    const button = findCard("Island worker").getByRole("button", {
        name: "Buy Island worker",
    });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.textContent).not.toContain("Not enough coins");
    expect(
        findCard("Island worker").getByText("10 more coins").className,
    ).not.toContain("sr-only");
});

it("locks better gearing until the faster handle, naming it", async () => {
    await openShop(1000);
    act(() => useHud.getState().setTab(ShopTab.Juicery));

    const button = findCard("Better gearing").getByRole("button", {
        name: "Buy Better gearing",
    });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(
        findCard("Better gearing").getByText("Needs Faster handle"),
    ).not.toBeNull();
    expect(
        findCard("Lime labels").getByText("6 → 7 coins per bottle"),
    ).not.toBeNull();
});

it("compares a stocked press running alone and with a held handle before payment", async () => {
    await openShop(100);
    act(() => useHud.getState().setTab(ShopTab.Juicery));
    const handle = findCard("Faster handle");
    const handleRate = "With fruit, up to 6 bottles/min or 12 while held";
    expect(handle.getByText(handleRate)).toBeTruthy();
    expect(
        findCard("Better gearing").getByText(
            "With fruit, up to 8 bottles/min or 16 while held",
        ),
    ).toBeTruthy();
    fireEvent.click(handle.getByRole("button", { name: "Buy Faster handle" }));
    expect(screen.getByText("15s → 10s per bottle")).toBeTruthy();
    expect(screen.getByText(handleRate)).toBeTruthy();
    expect(screen.getByText("64 coins left")).toBeTruthy();
});

it("hires a picker for the plot its card names, one card for each plot with a tree and no picker", async () => {
    const world = await openShop(1000);
    act(() => {
        plantOpening(world);
        useHud.getState().setTab(ShopTab.Helpers);
    });
    const limes = findPickerCard("picks the west limes");
    expect(limes.getByText("400")).not.toBeNull();

    //  The second card, not the first plot in order.
    fireEvent.click(
        screen.getByRole("button", { name: "Buy North-west oranges picker" }),
    );
    //  400 of 1,000 asks first.
    fireEvent.click(
        within(screen.getByTestId("actions")).getByRole("button", {
            name: "Buy",
        }),
    );
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });
    act(() => useHud.getState().openShop(ShopTab.Helpers));

    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(600);
    expect(screen.queryByText("picks the north-west oranges")).toBeNull();
    expect(
        findPickerCard("picks the west limes").getByText("600"),
    ).not.toBeNull();
});

it("names each refused card's button by its item and reads the refusal beside it", async () => {
    const world = await openShop(10);
    act(() => {
        plantOpening(world);
        useHud.getState().setTab(ShopTab.Helpers);
    });

    for (const name of ["West limes picker", "North-west oranges picker"]) {
        const button = screen.getByRole("button", { name: `Buy ${name}` });
        expect(button.hasAttribute("disabled")).toBe(true);
        expect(findCard(name).getByText(/more coins$/)).not.toBeNull();
    }
});

it("names each Picker card's plot on its face, so two offers never read alike", async () => {
    const world = await openShop(1000);
    act(() => {
        plantOpening(world);
        useHud.getState().setTab(ShopTab.Helpers);
    });

    expect(screen.getByText("West limes picker")).not.toBeNull();
    expect(screen.getByText("North-west oranges picker")).not.toBeNull();
});

it("says the place was taken when a crewmate staffs the plot before the confirm", async () => {
    const world = await openShop(1000);
    act(() => {
        plantOpening(world);
        useHud.getState().setTab(ShopTab.Helpers);
    });
    fireEvent.click(
        screen.getByRole("button", { name: "Buy North-west oranges picker" }),
    );
    //  A crewmate's picker takes the north-west oranges meanwhile, while
    //  the west limes still want one.
    const oranges = pickerPlots.findIndex(
        (plot) => readPlotName(plot) === "north-west oranges",
    );
    act(() =>
        setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
            pickedPlots: 1 << oranges,
        }),
    );
    fireEvent.click(
        within(screen.getByTestId("actions")).getByRole("button", {
            name: "Buy",
        }),
    );
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });

    expect(screen.getByText("Another islander took that place")).not.toBeNull();
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(1000);
});

it("requires a fresh choice at the next worker price after a crewmate hires", async () => {
    const world = await openShop(100);
    const authority = requireAuthority(world);
    act(() => useHud.getState().setTab(ShopTab.Helpers));
    fireEvent.click(screen.getByRole("button", { name: "Buy Island worker" }));
    expect(screen.getByText("70 coins left")).toBeTruthy();
    act(() => {
        setTrait(authority, findHelpers(world)!, HelpersTrait, { workers: 1 });
        stepWorld(world);
    });
    expect(screen.queryByRole("button", { name: "Buy" })).toBeNull();
    const worker = findCard("Island worker");
    expect(worker.getByText("300")).toBeTruthy();
    expect(worker.getByText("200 more coins")).toBeTruthy();
    act(() => {
        setTrait(authority, findTreasury(world)!, TreasuryTrait, {
            coins: 500,
        });
        stepWorld(world);
    });
    expect(readTrait(findHelpers(world)!, HelpersTrait)?.workers).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Buy Island worker" }));
    expect(screen.getByText("200 coins left")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Buy" })).toBeTruthy();
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(500);
});

it("withdraws the offer when a crewmate hires the last worker", async () => {
    const world = await openShop(1000);
    const helpers = findHelpers(world)!;
    const authority = requireAuthority(world);
    act(() => {
        setTrait(authority, helpers, HelpersTrait, {
            workers: mostWorkers - 1,
        });
        useHud.getState().setTab(ShopTab.Helpers);
    });
    fireEvent.click(screen.getByRole("button", { name: "Buy Island worker" }));
    expect(screen.getByText("400 coins left")).toBeTruthy();
    act(() => {
        setTrait(authority, helpers, HelpersTrait, { workers: mostWorkers });
        stepWorld(world);
    });
    expect(screen.queryByRole("button", { name: "Buy" })).toBeNull();
    const worker = findCard("Island worker");
    expect(worker.getByText("All workers hired")).toBeTruthy();
    expect(worker.queryByRole("button")).toBeNull();
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(1000);
});

it("sells every hire and every training on the Helpers tab, which the bubbles no longer offer", async () => {
    await openShop(1000);
    act(() => useHud.getState().setTab(ShopTab.Helpers));

    for (const name of [
        "Picker",
        "Presser",
        "Bottler",
        "Big basket",
        "Pack frame",
        "Batch prep",
    ])
        expect(screen.getByText(name)).not.toBeNull();
    //  The picker's and the bottler's two trainings share their names.
    expect(screen.getAllByText("Quick feet")).toHaveLength(2);
});

it("scrolls to the card the top button recommends and tags it, until the player changes tab", async () => {
    //  jsdom lays nothing out, so the test reports the outline's box as a
    //  browser would: none while the dialog is closed, one as it opens,
    //  another on a resize.
    let report: (width: number) => void = () => undefined;
    vi.stubGlobal(
        "ResizeObserver",
        class {
            private target: Element | null = null;
            constructor(callback: ResizeObserverCallback) {
                report = (width) => {
                    if (this.target)
                        callback(
                            [
                                {
                                    target: this.target,
                                    contentRect: { width },
                                } as ResizeObserverEntry,
                            ],
                            this as unknown as ResizeObserver,
                        );
                };
            }
            observe(target: Element) {
                this.target = target;
            }
            disconnect() {
                this.target = null;
            }
        },
    );
    const scrolls: string[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
        scrolls.push(this.parentElement?.textContent ?? "");
    };
    await openShop(2_000);
    const presser = shopItems[ShopTab.Helpers].find(
        (item) => item.name === "Presser",
    );
    act(() => useHud.getState().openRecommended(ShopTab.Helpers, presser!));

    expect(findCard("Presser").getByText("Best move")).toBeTruthy();
    expect(screen.getAllByText("Best move")).toHaveLength(1);
    report(0);
    expect(scrolls).toHaveLength(0);
    report(120);
    expect(scrolls).toHaveLength(1);
    expect(scrolls[0]).toContain("Presser");
    report(124);
    expect(scrolls).toHaveLength(1);

    //  A tap on the tab already open keeps the mark.
    fireEvent.click(screen.getByRole("button", { name: "Helpers" }));
    expect(screen.getAllByText("Best move")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Orchard" }));
    fireEvent.click(screen.getByRole("button", { name: "Helpers" }));
    expect(screen.queryByText("Best move")).toBeNull();
});

it("buys the level its Upgrade island card offered, never the one after it a crewmate's purchase leaves next", async () => {
    const { world } = await mountIsland(undefined, 1);
    const authority = requireAuthority(world);
    setTrait(authority, findJuicery(world)!, JuiceryTrait, {
        goalCount: islandLevels[1].goal!.count,
    });
    setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins: 100 });
    useHud.setState({ sheet: Sheet.Shop, tab: ShopTab.Island });
    render(
        <WorldProvider world={world}>
            <Shop />
        </WorldProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Buy Upgrade island" }));
    //  A crewmate buys level 2 meanwhile, and level 3's goal and price are
    //  met before the question is answered.
    act(() => {
        setTrait(authority, findJuicery(world)!, JuiceryTrait, {
            level: 2,
            goalCount: islandLevels[2].goal!.count,
        });
        stepWorld(world);
    });
    fireEvent.click(
        within(screen.getByTestId("actions")).getByRole("button", {
            name: "Buy",
        }),
    );
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
        await Promise.resolve();
    });

    expect(readTrait(findJuicery(world)!, JuiceryTrait)?.level).toBe(2);
    expect(readTrait(findTreasury(world)!, TreasuryTrait)?.coins).toBe(100);
});

it("shows the harvest and its sale value as the stand gives way to the press", async () => {
    const { world } = await mountIsland(undefined, 1);
    useHud.setState({ sheet: Sheet.Shop, tab: ShopTab.Orchard });
    render(
        <WorldProvider world={world}>
            <Shop />
        </WorldProvider>,
    );
    expect(findCard("Lime tree").getByText("2 limes per harvest")).toBeTruthy();
    expect(
        findCard("Lime tree").getByText("Base price 5 coins per lime"),
    ).toBeTruthy();

    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            level: 2,
        });
        stepWorld(world);
    });
    expect(findCard("Lime tree").getByText("6 coins per bottle")).toBeTruthy();
    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            premiumBottles: true,
        });
        stepWorld(world);
    });
    expect(findCard("Lime tree").getByText("7 coins per bottle")).toBeTruthy();
    act(() => useHud.getState().setTab(ShopTab.Juicery));
    expect(
        findCard("Lime labels").getByText("7 → 8 coins per bottle"),
    ).toBeTruthy();
});

it("prices new labels at the current sale price and press speed while the offer is open", async () => {
    const world = await openShop(100);
    const authority = requireAuthority(world);
    const seed = 7;
    let day = 1_500_000;
    while (drawWeather(seed, day) !== Weather.Heat) day++;
    const heat = readWindow(seed, day)!;
    act(() => {
        setTrait(authority, findWeather(world)!, IslandWeatherTrait, {
            seed,
            settledDay: day,
            hotDay: day,
            hotFruit: PlotCrop.Lime,
        });
        setUnixSeconds(world, heat.startsAtSeconds + 10);
        stepWorld(world);
        useHud.getState().setTab(ShopTab.Juicery);
    });
    const labels = findCard("Lime labels");
    expect(labels.getByText("9 → 11 coins per bottle")).toBeTruthy();
    expect(
        labels.getByText("Sell 4 new lime bottles/min for +8 coins/min"),
    ).toBeTruthy();
    fireEvent.click(labels.getByRole("button", { name: "Buy Lime labels" }));
    act(() => {
        setTrait(authority, findJuicery(world)!, JuiceryTrait, {
            fasterHandle: true,
        });
        setUnixSeconds(world, heat.endsAtSeconds + 1);
        stepWorld(world);
    });
    expect(screen.getByText("6 → 7 coins per bottle")).toBeTruthy();
    expect(
        screen.getByText("Sell 6 new lime bottles/min for +6 coins/min"),
    ).toBeTruthy();
});

it("quotes the press a worker can hold as the crew upgrades it", async () => {
    const world = await openShop(100);
    act(() => useHud.getState().setTab(ShopTab.Helpers));
    const worker = findCard("Island worker");
    expect(
        worker.getByText("Up to 8 bottles/min while holding a stocked press"),
    ).toBeTruthy();
    fireEvent.click(worker.getByRole("button", { name: "Buy Island worker" }));
    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            fasterHandle: true,
        });
        stepWorld(world);
    });
    expect(
        screen.getByText("Up to 12 bottles/min while holding a stocked press"),
    ).toBeTruthy();
    expect(screen.getByText("70 coins left")).toBeTruthy();
});

it("uses a newly labelled bottle to show what premium glass adds to a sale", async () => {
    const world = await openShop(1000);
    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            limeLabels: true,
            fasterHandle: true,
        });
        stepWorld(world);
        useHud.getState().setTab(ShopTab.Juicery);
    });
    const premium = findCard("Premium bottles");
    expect(
        premium.getByText("Lime juice · 7 → 8 coins per bottle"),
    ).toBeTruthy();
    expect(
        premium.getByText("Sell 6 new lime bottles/min for +6 coins/min"),
    ).toBeTruthy();
});

it("shows the load per trip for carriers and the stocked rate for a presser", async () => {
    const world = await openShop(1000);
    act(() => {
        plantOpening(world);
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            fasterHandle: true,
        });
        setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
            pickerTraining: HelperTraining.Capacity,
        });
        stepWorld(world);
        useHud.getState().setTab(ShopTab.Helpers);
    });
    expect(
        findCard("West limes picker").getByText("Up to 18 fruit per trip"),
    ).toBeTruthy();
    expect(
        findCard("Bottler").getByText("Up to 12 bottles per trip"),
    ).toBeTruthy();
    const presser = findCard("Presser");
    expect(presser.getByText("Up to 12 bottles/min with fruit")).toBeTruthy();
    fireEvent.click(presser.getByRole("button", { name: "Buy Presser" }));
    expect(screen.getByText("Up to 12 bottles/min with fruit")).toBeTruthy();
});

it("previews what each opening level buys before the goal is met", async () => {
    const world = await openShop(0);
    function showLevel(level: number) {
        act(() => {
            setTrait(
                requireAuthority(world),
                findJuicery(world)!,
                JuiceryTrait,
                { level },
            );
            stepWorld(world);
            useHud.getState().setTab(ShopTab.Island);
        });
        return findCard("Upgrade island");
    }
    const press = showLevel(1);
    expect(
        press.getByText(`Fruit sold 0/${islandLevels[1].goal!.count}`),
    ).toBeTruthy();
    expect(press.getByText(/Press and counter/)).toBeTruthy();
    expect(
        press.getByText(/Base prices · 5 coins per lime → 6 per bottle/),
    ).toBeTruthy();
    expect(
        press.getByText("With fruit, up to 4 bottles/min or 8 while held"),
    ).toBeTruthy();
    const dock = showLevel(2);
    expect(
        dock.getByText(`Bottles sold 0/${islandLevels[2].goal!.count}`),
    ).toBeTruthy();
    expect(dock.getByText(/Dock, boats and workers/)).toBeTruthy();
    expect(
        dock.getByText("Load 4 lime bottles for a 12 coin bonus"),
    ).toBeTruthy();
    expect(
        dock.getByText(`Hire a worker for ${readWorkerPrice(0)} coins`),
    ).toBeTruthy();
});

it("shows the balance after a purchase as the shared treasury changes", async () => {
    const world = await openShop(100);
    act(() => {
        setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
            isFirstTreePaid: true,
        });
        stepWorld(world);
    });
    fireEvent.click(
        findCard("Lime tree").getByRole("button", { name: "Buy Lime tree" }),
    );
    const buy = within(screen.getByTestId("actions")).getByRole("button", {
        name: "Buy",
    });
    expect(screen.getByText("70 coins left")).toBeTruthy();
    const setCoins = (coins: number) =>
        act(() => {
            setTrait(
                requireAuthority(world),
                findTreasury(world)!,
                TreasuryTrait,
                { coins },
            );
            stepWorld(world);
        });
    setCoins(26);
    expect(screen.getByText("4 more coins")).toBeTruthy();
    expect(buy.hasAttribute("disabled")).toBe(true);
    setCoins(30);
    expect(screen.getByText("0 coins left")).toBeTruthy();
    expect(buy.hasAttribute("disabled")).toBe(false);
});

it("shows learned jobs on a worker card even when the price skips confirmation", async () => {
    const world = await openShop(readWorkerPrice(0) * 10);
    act(() => {
        setTrait(requireAuthority(world), findHelpers(world)!, HelpersTrait, {
            taughtChores: readChoreBit(OrderKind.Pick),
        });
        useHud.getState().setTab(ShopTab.Helpers);
    });
    const worker = findCard("Island worker");
    expect(
        worker.getByRole("status", { name: "Pick fruit, learned" }),
    ).toBeTruthy();
    expect(
        worker.getByRole("status", { name: "Sell bottles, teach" }),
    ).toBeTruthy();
    fireEvent.click(worker.getByRole("button", { name: "Buy Island worker" }));
    expect(screen.queryByText(/of the treasury/)).toBeNull();
    await act(async () => {
        stepWorld(world);
        stepWorld(world);
    });
    expect(readTrait(findHelpers(world)!, HelpersTrait)?.workers).toBe(1);
});

it("shows what the first worker knows before the island pays", async () => {
    const world = await openShop(readWorkerPrice(0) + 50);
    const authority = requireAuthority(world);
    const helpers = findHelpers(world)!;
    act(() => {
        setTrait(authority, helpers, HelpersTrait, {
            taughtChores:
                readChoreBit(OrderKind.Pick) | readChoreBit(OrderKind.Carry),
        });
        useHud.getState().setTab(ShopTab.Helpers);
    });
    fireEvent.click(
        findCard("Island worker").getByRole("button", {
            name: "Buy Island worker",
        }),
    );
    expect(
        screen.getByRole("status", { name: "Pick fruit, learned" }),
    ).toBeTruthy();
    expect(
        screen.getByRole("status", { name: "Sell bottles, learned" }),
    ).toBeTruthy();
    expect(
        screen.getByRole("status", { name: "Hold handle, teach" }),
    ).toBeTruthy();
    expect(
        screen.getByRole("status", { name: "Load boat, teach" }),
    ).toBeTruthy();
    expect(screen.getByText("50 coins left")).toBeTruthy();
    expect(screen.getByText(/rest when everyone leaves/)).toBeTruthy();
});

it("keeps shortfalls on purchases still for sale when the crew already owns an upgrade and training", async () => {
    const world = await openShop(0);
    const authority = requireAuthority(world);
    act(() => {
        setTrait(authority, findJuicery(world)!, JuiceryTrait, {
            fasterHandle: true,
        });
        setTrait(authority, findHelpers(world)!, HelpersTrait, {
            pressers: 1,
            presserTraining: HelperTraining.BatchPrep,
        });
        useHud.getState().setTab(ShopTab.Juicery);
    });
    expect(findCard("Faster handle").getByText("Owned")).toBeTruthy();
    expect(findCard("Faster handle").queryByText(/more coins/)).toBeNull();
    act(() => useHud.getState().setTab(ShopTab.Helpers));
    expect(findCard("Batch prep").getByText("Owned")).toBeTruthy();
    expect(findCard("Batch prep").queryByText(/more coins/)).toBeNull();
    expect(
        findCard("Island worker").getByText(`${readWorkerPrice(0)} more coins`),
    ).toBeTruthy();
});
