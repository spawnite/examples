// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type PanelProps } from "@spawnite/engine";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { ArrivalReportTrait, countArrivalRun } from "../../src/farm/arrival";
import { ArrivalCard } from "../../src/farm/ArrivalReport";
import { BakeryCustomersTrait } from "../../src/farm/customers";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { createEmptyNightRun } from "../../src/farm/tally";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import {
    GuideMoment,
    guideMoments,
    MomentsTrait,
    readPlateMoment,
} from "../../src/farm/moments";
import { Village } from "../../src/scenes/Village";
import { it, openFarm, type Farmyard } from "./farmyard";

//  A panel lives in the HUD layer, in the canvas; here it draws in place.
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Panel: ({ children }: Pick<PanelProps, "children">) => (
        <div>{children}</div>
    ),
}));

const lessonLine = /Each map grows and works on without you/;

/** Stands the arrival's card up with carrots ripened, or down. */
async function writeCard({ farm }: Farmyard, isUp: boolean) {
    const { world } = farm;
    const run = world.get(ArrivalReportTrait)?.run;
    setTrait(requireAuthority(world), world, ArrivalReportTrait, {
        map: isUp ? FarmMap.Village : null,
        run: run && { ...run, ripened: { [FarmItem.Carrot]: 4 } },
    });
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

it("says the arrival's lesson on the first card of work done away while the customers' cue holds the step row, and never on a later card", async ({
    scene,
}) => {
    const yard = await openFarm(scene, Village);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [],
        done: guideMoments.filter(
            (moment) =>
                moment !== GuideMoment.Arrival &&
                moment !== GuideMoment.Customers,
        ),
        crop: null,
    });
    setTrait(requireAuthority(world), world, BakeryCustomersTrait, {
        setOut: { [VillagerJob.Fields]: { day: 0, stopIndex: 1 } },
    });
    const view = render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);

    await writeCard(yard, true);
    expect(readPlateMoment(world)).toBe(GuideMoment.Customers);
    expect(view.queryByText(lessonLine)).not.toBeNull();
    //  The heading says the time away once; the lesson adds what maps do.
    expect(view.container.textContent).not.toMatch(/The land ran/);

    await writeCard(yard, false);
    expect(view.queryByText(lessonLine)).toBeNull();
    await writeCard(yard, true);
    expect(view.queryByText(lessonLine)).toBeNull();
}, 60_000);

//  The village bakery's customers buy from a crate already stocked, so a
//  walk back can bring coins and no goods.
it("shows the coins a walk back brings with no goods beside them", async ({
    scene,
}) => {
    const yard = await openFarm(scene, Village);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { from: FarmMap.Farm });
    countArrivalRun(authority, world, {
        place: "jobs",
        run: createEmptyNightRun(),
        coins: 30,
    });
    const view = render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);

    expect(world.get(ArrivalReportTrait)?.coins).toBe(30);
    expect(view.container.textContent).toContain("+30");
    //  The card says what it is in words, over the counts.
    expect(view.getByText("While you were away")).toBeDefined();
}, 60_000);

it.for([FarmMap.Mine, FarmMap.MineInside])(
    "counts a load's settle on the welcome-back card though the load finishes a crossing from the %s",
    { timeout: 60_000 },
    async (from, { scene }) => {
        const yard = await openFarm(scene, Village);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        setTrait(authority, world, WelcomeBackTrait, { movedSeconds: 3600 });
        setTrait(authority, world, FarmMapTrait, { from });
        countArrivalRun(authority, world, {
            place: "settled-village-3600",
            run: createEmptyNightRun(),
            coins: 30,
            isLoad: true,
        });

        expect(world.get(WelcomeBackTrait)?.coins).toBe(30);
        expect(world.get(ArrivalReportTrait)?.coins ?? 0).toBe(0);
    },
);

//  The card leads with every coin, as the night report does, and Posy's
//  row says her part of it.
it("leads with every coin the map made, and a selling villager's part on their row", async ({
    scene,
}) => {
    const yard = await openFarm(scene, Village);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, FarmMapTrait, { from: FarmMap.Farm });
    const run = createEmptyNightRun();
    run.stacked[VillagerJob.Stall] = { [FarmItem.Bread]: 2 };
    run.earned[VillagerJob.Stall] = 40;
    countArrivalRun(authority, world, { place: "jobs", run, coins: 55 });
    const view = render(
        <WorldProvider world={world}>
            <ArrivalCard />
        </WorldProvider>,
    );
    onTestFinished(view.unmount);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);

    const words = view.container.textContent ?? "";
    expect(words).toContain("+55");
    expect(words.split("40")).toHaveLength(2);
    const label = "Coins Posy earned";
    const posy = view.queryByAltText(label) ?? view.getByText(label);
    expect(posy.parentElement?.textContent?.replace(label, "")).toBe("40");
}, 60_000);
