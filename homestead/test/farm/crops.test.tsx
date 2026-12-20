// @vitest-environment node
import { expect } from "vitest";
import {
    stepSeconds,
    TransformTrait,
    WalletTrait,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { act } from "react";
import {
    cropsOnMap,
    FarmCrop,
    farmCrops,
    readSownCrop,
} from "../../src/farm/crops";
import { FarmMap } from "../../src/farm/maps";
import { FarmItem, itemPrices } from "../../src/farm/items";
import {
    ItemsSoldEvent,
    PlotMachine,
    PlotPartTrait,
    PlotTrait,
    StallTrait,
} from "../../src/farm/plot";
import { counterSidePosition } from "../../src/scenes/Farm";
import { Village, villagePlots } from "../../src/scenes/Village";
import { fieldsRules } from "../../src/farm/fieldsJob";
import {
    chooseCrop,
    findNearest,
    give,
    growRipe,
    it,
    openFarm,
    openSavedFarm,
    openVillage,
    press,
    pressFromPath,
    readPlot,
    readRecord,
    sow,
    standAt,
    type Farmyard,
    harvestCount,
} from "./farmyard";

/** The village's plot `index`, north to south. */
function requireVillagePlot(yard: Farmyard, index: number) {
    const [x, , z] = villagePlots[index]?.position ?? [];
    const plot = [...yard.farm.world.query(PlotTrait)].find((entity) => {
        const at = entity.get(TransformTrait)?.position;
        return at?.x === x && at?.z === z;
    });
    if (!plot) throw new Error(`no village plot ${index}`);
    return plot;
}

/** Sets the yard's plot's sign to `crop`. */
const choose = (yard: Farmyard, crop: FarmCrop) =>
    chooseCrop(yard, yard.plot, crop);

it("plants the most needed crop on a village plot until its sign is set, then each plot its own sign's", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const next = requireVillagePlot(yard, 1);

    await sow(yard);
    expect(readPlot(yard)).toMatchObject({
        state: "seeded",
        crop: fieldsRules.autoCrop,
    });

    chooseCrop(yard, next, FarmCrop.Carrot);
    await pressFromPath(yard, next);
    expect(next.get(PlotTrait)).toMatchObject({
        state: "seeded",
        crop: "carrot",
        planted: harvestCount,
    });
}, 30_000);

it("plants wheat on the farm whatever its plot's sign says, the village's crops waiting there", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    choose(yard, FarmCrop.Corn);

    await sow(yard);

    expect(readPlot(yard)).toMatchObject({ state: "seeded", crop: "wheat" });
    expect(cropsOnMap[FarmMap.Farm]).toEqual([FarmCrop.Wheat]);
    expect(readSownCrop(FarmMap.Village, FarmCrop.Corn)).toBe(FarmCrop.Corn);
}, 30_000);

it("grows a carrot plot through each stage on carrot's seconds and cuts it into carrots", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    choose(yard, FarmCrop.Carrot);
    await sow(yard);

    const { growSeconds } = farmCrops[FarmCrop.Carrot];
    expect(growSeconds).not.toEqual(farmCrops[FarmCrop.Wheat].growSeconds);
    for (const [state, seconds, next] of [
        ["seeded", growSeconds.seeded, "sprouts"],
        ["sprouts", growSeconds.sprouts, "growing"],
        ["growing", growSeconds.growing, "ripe"],
    ] as const) {
        stepSeconds(yard.farm, seconds - 0.2);
        expect(readPlot(yard).state).toBe(state);
        stepSeconds(yard.farm, 0.2);
        expect(readPlot(yard).state).toBe(next);
    }
    await act(async () => undefined);
    press(yard, findNearest(yard, PlotPartTrait));

    expect(readPlot(yard)).toMatchObject({ state: "stubble", planted: 0 });
    expect(countItem(yard.character, "carrot")).toBe(harvestCount);
    expect(countItem(yard.character, "wheat")).toBe(0);
}, 40_000);

it("keeps a sown plot's crop when its sign moves on, and sows the sign's at the next sowing", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    choose(yard, FarmCrop.Corn);
    await sow(yard);

    choose(yard, FarmCrop.Carrot);
    expect(readPlot(yard).crop).toBe("corn");
    growRipe(yard, yard.plot);
    await pressFromPath(yard, yard.plot);
    await pressFromPath(yard, yard.plot);
    await pressFromPath(yard, yard.plot);
    expect(readPlot(yard)).toMatchObject({ state: "seeded", crop: "carrot" });
}, 40_000);

it("pays the crop's own price at the stall", async ({ scene }) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Corn]: 24 });

    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    const price = itemPrices.corn ?? 0;
    expect(price).toBeGreaterThan(itemPrices.wheat ?? 0);
    expect(yard.player.get(WalletTrait)?.coins).toBe(24 * price);
    expect(readHeldEvents(yard.farm.world, ItemsSoldEvent)).toContainEqual(
        expect.objectContaining({
            item: "corn",
            count: 24,
            coins: 24 * price,
        }),
    );
}, 40_000);

it("brings back a plot's crop mid-growth after a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null, Village);
    choose(first, FarmCrop.Carrot);
    await sow(first);
    stepSeconds(first.farm, farmCrops[FarmCrop.Carrot].growSeconds.seeded + 1);
    const kept = PlotMachine.read(first.plot);
    expect(kept).toMatchObject({ value: "sprouts" });

    const next = await openSavedFarm(scene, readRecord(first.session), Village);

    expect(readPlot(next)).toMatchObject({
        state: "sprouts",
        crop: "carrot",
        planted: harvestCount,
    });
    const waited = PlotMachine.read(next.plot).waitedSeconds ?? -1;
    expect(waited).toBeGreaterThanOrEqual(kept.waitedSeconds ?? 0);
    stepSeconds(
        next.farm,
        farmCrops[FarmCrop.Carrot].growSeconds.sprouts - waited + 0.2,
    );
    expect(readPlot(next).state).toBe("growing");
}, 40_000);
