// @vitest-environment jsdom
import {
    act,
    fireEvent,
    render,
    waitFor,
    within,
} from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import {
    trackMovementKeys,
    WorldProvider,
    type ModalProps,
} from "@spawnite/engine";
import {
    addTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    SleepPhase,
    SleepTrait,
    sleepBeats,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { FarmItem, itemPrices } from "../../src/farm/items";
import {
    listCoinShares,
    NightGoodsCounters,
    NightReport,
    readWorked,
    VillagerRows,
} from "../../src/farm/NightReport";
import { VillageHouse } from "../../src/farm/houses";
import { jobHours } from "../../src/farm/days";
import { jobRules } from "../../src/farm/farmJob";
import {
    JobCrateTrait,
    JobHeldTrait,
    readWage,
    VillagerJob,
} from "../../src/farm/jobs";
import { bakery, mill } from "../../src/farm/workshops";
import { innNightPrice } from "../../src/farm/sleep";
import {
    createEmptyDayTally,
    createEmptyNightRun,
    DayTallyTrait,
} from "../../src/farm/tally";
import { StallTrait } from "../../src/farm/plot";
import { counterSidePosition } from "../../src/scenes/Farm";
import {
    findDoor,
    findNearest,
    give,
    it,
    openFarm,
    openVillage,
    repairHouse,
    press,
    pressFromPath,
    ripen,
    sow,
    standAt,
    standAtDoorAt,
    findWorkshop,
    type Farmyard,
    firstSaleCount,
} from "./farmyard";
import { openHiredFarm } from "./cartYard";
import { findCrate, setOven } from "./farmJobYard";

//  jsdom opens no dialog of its own; here the modal draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Modal: ({ open, title, children, actions }: ModalProps) =>
        open ? (
            <section role="dialog" aria-label={title}>
                {children}
                {actions}
            </section>
        ) : null,
}));

//  The farm mounted in jsdom takes up to ten seconds on a cold worker.
const timeout = 60_000;

const readPhase = ({ farm }: Farmyard) => farm.world.get(SleepTrait)?.phase;

/** Harvests and sells the home plot, sows it again, and sleeps from the
 *  evening to the report over the morning, the card drawn. */
async function openReport(yard: Farmyard) {
    await ripen(yard);
    await pressFromPath(yard, yard.plot);
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    await sow(yard);
    await sow(yard);
    await standAtDoorAt(yard, 21);
    onTestFinished(trackMovementKeys(window, yard.farm.world));
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <NightReport />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    expect(view.queryByRole("button")).toBeNull();
    expect(readSky()).toBeNull();
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
    await act(async () => undefined);
    return view;
}

/** The night sky behind the card, where it stands. */
const readSky = () => document.querySelector("[data-night-sky]");

/** The count beside the picture a reader hears as `label`. */
function readCounter(card: HTMLElement, label: string) {
    const picture =
        within(card).queryByAltText(label) ?? within(card).getByText(label);
    return picture.parentElement?.textContent?.replace(label, "");
}

it(
    "shows the day's sale and the night's crop on the card",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = await openReport(yard);

        const card = view.getByRole("dialog");
        const coins = String(
            firstSaleCount * (itemPrices[FarmItem.Wheat] ?? 0),
        );
        expect(readCounter(card, "Coins earned")).toBe(coins);
        expect(readCounter(card, "Coins from Wheat")).toBe(coins);
        //  The night's ripe plot; the bag's wheat is in the player's hands.
        expect(readCounter(card, "Wheat ripe")).toBe("×1");
        expect(within(card).queryByAltText("Wheat taken")).toBeNull();
        expect(within(card).getByText("Spring 2")).toBeDefined();
        expect(
            within(card).queryByAltText("Coins for the night") ??
                within(card).queryByText("Coins for the night"),
        ).toBeNull();
    },
);

it(
    "shows the night's price at the inn beside the day's takings at the stall and the ship",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        give(yard, {}, innNightPrice);
        const { world } = yard.farm;
        setTrait(requireAuthority(world), world, DayTallyTrait, {
            ...createEmptyDayTally(),
            sold: { [FarmItem.Corn]: 10 },
            saleCoins: 50,
            shipped: { [FarmItem.Bread]: 12 },
            shipCoins: 480,
            goodsCoins: { [FarmItem.Corn]: 50, [FarmItem.Bread]: 480 },
            carted: { [FarmItem.Bread]: 6 },
        });
        await standAtDoorAt(yard, 21);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <NightReport />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);
        press(yard, findDoor(yard));
        stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
        await act(async () => undefined);

        const card = view.getByRole("dialog");
        expect(readCounter(card, "Coins for the night")).toBe(
            `-${innNightPrice}`,
        );
        expect(readCounter(card, "Coins from Corn")).toBe("50");
        expect(readCounter(card, "Coins from Bread")).toBe("480");
        expect(readCounter(card, "Coins earned")).toBe("530");
        //  Tobin's day of carting, in the quiet row.
        expect(readCounter(card, "Bread carted to the larder")).toBe("×6");
    },
);

it.for([
    { case: "the day stacked none", dayLoaves: 0 },
    { case: "the day stacked loaves of hers", dayLoaves: 7 },
])(
    "says Hazel's hours and her batch at the mill when a night past them stacked none and $case",
    { timeout },
    async ({ dayLoaves }, { scene }) => {
        const yard = await openHiredFarm(scene);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        setTrait(authority, world, DayTallyTrait, {
            ...createEmptyDayTally(),
            jobGoods: { [VillagerJob.Farm]: { [FarmItem.Bread]: dayLoaves } },
        });
        await standAtDoorAt(yard, jobHours.end + 1);
        const theMill = findWorkshop(yard, mill.name);
        setTrait(authority, theMill, WorkshopTrait, {
            state: "ready",
            units: mill.most,
        });
        addTrait(authority, theMill, JobHeldTrait, { job: VillagerJob.Farm });
        stepSeconds(yard.farm, 0.1);
        const view = await openSleptReport(yard);

        const card = view.getByRole("dialog");
        expect(
            within(card).getByText(
                "Hazel: Works 6:30 to 21:00. Her batch waits in the mill.",
            ),
        ).toBeDefined();
    },
);

it(
    "shows a bake of Hazel's done in a night past her hours once, as the loaves she stacked",
    { timeout },
    async ({ scene }) => {
        const yard = await openHiredFarm(scene);
        await standAtDoorAt(yard, jobHours.end + 1);
        setOven(yard, { state: "working", waitedSeconds: bakery.seconds - 5 });
        stepSeconds(yard.farm, 0.1);
        const view = await openSleptReport(yard);

        const card = view.getByRole("dialog");
        expect(readCounter(card, "Bread Hazel stacked")).toBe(
            `×${bakery.most - readWage(bakery.most)}`,
        );
        expect(
            within(card).queryByAltText("Bread made") ??
                within(card).queryByText("Bread made"),
        ).toBeNull();
        expect(within(card).queryByText(/Works 6:30/)).toBeNull();
    },
);

it(
    "counts a bake of Hazel's her full crate leaves in the oven as made, and says where it waits",
    { timeout },
    async ({ scene }) => {
        const yard = await openHiredFarm(scene);
        await standAtDoorAt(yard, jobHours.end + 1);
        setTrait(
            requireAuthority(yard.farm.world),
            findCrate(yard),
            JobCrateTrait,
            { goods: { [FarmItem.Bread]: jobRules.crateLoaves } },
        );
        setOven(yard, { state: "working", waitedSeconds: bakery.seconds - 5 });
        stepSeconds(yard.farm, 0.1);
        const view = await openSleptReport(yard);

        const card = view.getByRole("dialog");
        expect(readCounter(card, "Bread made")).toBe(`×${bakery.most}`);
        expect(
            within(card).getByText(/Her batch waits in the bakery\.$/),
        ).toBeDefined();
    },
);

/** Renders the night's card and sleeps `yard` at its door through the
 *  fall and the dark. */
async function openSleptReport(yard: Farmyard) {
    const view = render(
        <WorldProvider world={yard.farm.world}>
            <NightReport />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
    await act(async () => undefined);
    return view;
}

it("wakes on a tap on the card", { timeout }, async ({ scene }) => {
    const yard = await openFarm(scene);
    const view = await openReport(yard);

    fireEvent.click(view.getByRole("button", { name: "Wake up" }));
    stepSeconds(yard.farm, 0.05);

    expect(readPhase(yard)).toBe(SleepPhase.Waking);
});

it(
    "draws the night sky behind the card while the report stands, and clears it on waking",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = await openReport(yard);
        expect(readSky()).not.toBeNull();

        fireEvent.click(view.getByRole("button", { name: "Wake up" }));
        stepSeconds(yard.farm, 0.05);
        await act(async () => undefined);

        await waitFor(() => expect(readSky()).toBeNull());
    },
);

it("wakes on the interact key", { timeout }, async ({ scene }) => {
    const yard = await openFarm(scene);
    await openReport(yard);

    act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
    });
    stepSeconds(yard.farm, 0.05);

    expect(readPhase(yard)).toBe(SleepPhase.Waking);
});

it(
    "counts each villager's goods and coins beside the villager's face",
    { timeout },
    async ({ scene }) => {
        const yard = await openVillage(scene);
        await repairHouse(yard, VillageHouse.Farmhand);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <VillagerRows
                    run={{
                        ...createEmptyNightRun(),
                        stacked: {
                            [VillagerJob.Fields]: { [FarmItem.Wheat]: 30 },
                            [VillagerJob.Stall]: { [FarmItem.Corn]: 4 },
                        },
                        earned: { [VillagerJob.Stall]: 20 },
                    }}
                />
            </WorldProvider>,
        );

        onTestFinished(view.unmount);

        expect(view.getByAltText("Rowan")).toBeDefined();
        expect(readCounter(view.container, "Wheat Rowan stacked")).toBe("×30");
        expect(readCounter(view.container, "Corn Posy sold")).toBe("×4");
        expect(readCounter(view.container, "Coins Posy earned")).toBe("20");
        expect(view.queryByText("Coins Rowan earned")).toBeNull();
    },
);

it(
    "lists the night's goods together, group by group, whatever brought each",
    { timeout },
    async ({ scene }) => {
        const yard = await openFarm(scene);
        const view = render(
            <WorldProvider world={yard.farm.world}>
                <NightGoodsCounters
                    run={{
                        ...createEmptyNightRun(),
                        made: {
                            [FarmItem.ApplePie]: 3,
                            [FarmItem.Bread]: 2,
                        },
                        laid: { [FarmItem.Milk]: 1, [FarmItem.Egg]: 4 },
                        fruit: { [FarmItem.Apple]: 6 },
                        ripened: { [FarmItem.Wheat]: 30 },
                        carted: {
                            [FarmItem.Bread]: 5,
                            [FarmItem.Carrot]: 8,
                        },
                    }}
                />
            </WorldProvider>,
        );
        onTestFinished(view.unmount);

        //  Each counter shows its label where jsdom paints no picture.
        //  Carted goods take their places among the rest, and a good
        //  that comes two ways shows each, side by side.
        const labels = [
            "Wheat ripe",
            "Carrots carted to the larder",
            "Apples on the trees",
            "Eggs at the barn",
            "Milk at the barn",
            "Bread made",
            "Bread carted to the larder",
            "Apple pies made",
        ];
        const text = view.container.textContent ?? "";
        const places = labels.map((label) => text.indexOf(label));
        expect(places).not.toContain(-1);
        expect(places).toEqual([...places].sort((a, b) => a - b));
    },
);

it("splits the morning's coins by the goods that earned them, whoever sold them, the dearest first, to the number the card leads with", () => {
    const shares = listCoinShares(
        {
            ...createEmptyDayTally(),
            saleCoins: 50,
            //  The ship paid 480 for its bread and a full ship's 50 more.
            shipCoins: 530,
            fillCoins: 20,
            goodsCoins: { [FarmItem.Corn]: 50, [FarmItem.Bread]: 480 },
        },
        {
            ...createEmptyNightRun(),
            stacked: { [VillagerJob.Stall]: { [FarmItem.Corn]: 4 } },
            earned: { [VillagerJob.Stall]: 30 },
        },
    );

    expect(shares.map(({ key, coins }) => [key, coins])).toEqual([
        [FarmItem.Bread, 480],
        [FarmItem.Corn, 80],
        ["requests", 20],
        ["rest", 50],
    ]);
    expect(new Set(shares.map(({ color }) => color)).size).toBe(4);
});

it("counts a villager's goods while the player played in their row, and calls coins a save kept no source for coins earned", () => {
    const day = {
        ...createEmptyDayTally(),
        saleCoins: 70,
        goodsCoins: { [FarmItem.Corn]: 70 },
        jobGoods: {
            [VillagerJob.Stall]: { [FarmItem.Corn]: 4 },
            [VillagerJob.Fields]: { [FarmItem.Wheat]: 12 },
        },
        jobCoins: { [VillagerJob.Stall]: 20 },
    };
    const night = {
        ...createEmptyNightRun(),
        stacked: { [VillagerJob.Stall]: { [FarmItem.Corn]: 2 } },
        earned: { [VillagerJob.Stall]: 10 },
    };
    const worked = readWorked(day, night);

    expect(worked.stacked).toEqual({
        [VillagerJob.Stall]: { [FarmItem.Corn]: 6 },
        [VillagerJob.Fields]: { [FarmItem.Wheat]: 12 },
    });
    expect(worked.earned[VillagerJob.Stall]).toBe(30);
    expect(
        listCoinShares(day, night).map(({ key, coins }) => [key, coins]),
    ).toEqual([[FarmItem.Corn, 80]]);
    //  A tally from before each good's coins: all of it, as coins earned.
    const [old] = listCoinShares(
        { ...createEmptyDayTally(), saleCoins: 50, shipCoins: 480 },
        createEmptyNightRun(),
    );
    expect(old?.coins).toBe(530);
    expect(old?.picture).toMatchObject({ label: "Coins earned" });
});
