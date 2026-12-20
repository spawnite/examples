// @vitest-environment node
import { expect } from "vitest";
import {
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import { readHeldEvents } from "@spawnite/engine/testing";
import { WorkshopMachine } from "../../src/kits/diorama-village";
import { FarmCrop } from "../../src/farm/crops";
import { FarmItem } from "../../src/farm/items";
import { JobHeldTrait } from "../../src/farm/jobs";
import { PlotHarvestedEvent, PlotTrait } from "../../src/farm/plot";
import { mill } from "../../src/farm/workshops";
import { spawnPosition } from "../../src/scenes/Farm";
import {
    findMeadow,
    findWorkshop,
    harvestCount,
    it,
    meadowPosition,
    pressFromPath,
    readPlot,
    standAt,
    writePatchOpen,
} from "./farmyard";
import { keepPlayerWheat, openAfternoonJob, requireHand } from "./jobYard";

it("leaves a plot of carrots, as a save from before the village keeps one on the farm, to the player", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    setTrait(requireAuthority(yard.farm.world), yard.plot, PlotTrait, {
        state: "ripe",
        crop: FarmCrop.Carrot,
        planted: harvestCount,
        waitStartAtSeconds: null,
    });
    const hand = requireHand(yard);
    stepSeconds(yard.farm, 2);
    expect(hand.get(OrderTrait)?.station).not.toBe(yard.plot);

    expect(readPlot(yard)).toMatchObject({
        state: "ripe",
        crop: FarmCrop.Carrot,
    });
    expect(countItem(hand, FarmItem.Carrot)).toBe(0);
}, 120_000);

it("leaves wheat the player sowed to the player, and takes the plot once the player cuts it", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const hand = requireHand(yard);
    keepPlayerWheat(yard);
    stepSeconds(yard.farm, 2);
    expect(hand.get(OrderTrait)?.station).not.toBe(yard.plot);

    expect(readPlot(yard).state).toBe("ripe");
    expect(yard.plot.has(JobHeldTrait)).toBe(false);
    expect(countItem(hand, FarmItem.Wheat)).toBe(0);

    //  The player cuts it, and the plot is the job's.
    await pressFromPath(yard, yard.plot);
    stepSeconds(yard.farm, 0.1);
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(harvestCount);
    await standAt(yard, spawnPosition);
    stepUntil(yard.farm, () => yard.plot.has(JobHeldTrait), { maxSeconds: 60 });
}, 120_000);

it("works a plot the player opens while the job runs, into the mill", async ({
    scene,
}) => {
    const yard = await openAfternoonJob(scene);
    const hand = requireHand(yard);
    keepPlayerWheat(yard);

    await writePatchOpen(yard, meadowPosition);
    const { plot: meadow } = findMeadow(yard);

    stepUntil(yard.farm, () => meadow.has(JobHeldTrait), { maxSeconds: 120 });
    setTrait(requireAuthority(yard.farm.world), meadow, PlotTrait, {
        state: "ripe",
        waitStartAtSeconds: null,
    });
    //  She cuts her own crop, then takes its wheat to the mill.
    stepUntil(
        yard.farm,
        () =>
            readHeldEvents(yard.farm.world, PlotHarvestedEvent, {
                entity: meadow,
            }).length > 0,
        { maxSeconds: 120 },
    );
    expect(
        readHeldEvents(yard.farm.world, PlotHarvestedEvent, { entity: meadow }),
    ).toEqual([{ item: FarmItem.Wheat, count: harvestCount, by: hand }]);
    const theMill = findWorkshop(yard, mill.name);
    stepUntil(yard.farm, () => theMill.has(JobHeldTrait), { maxSeconds: 120 });
    expect(WorkshopMachine.read(theMill).context.units).toBe(mill.most);
}, 180_000);
