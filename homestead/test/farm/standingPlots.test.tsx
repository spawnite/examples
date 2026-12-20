// @vitest-environment node
import { expect } from "vitest";
import { FarmMap } from "../../src/farm/maps";
import { readStandingLand, readStandingPlots } from "../../src/farm/save";
import { farmRoadPosition, it, openSavedFarm, sow, travel } from "./farmyard";
import { sowVillagePlot } from "./mapsYard";

it("reads each map's plots as the whole land read gives them, the farm's kept once the player leaves", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await sow(yard);
    const { world } = yard.farm;
    for (const map of Object.values(FarmMap))
        expect(readStandingPlots(world, map)).toEqual(
            readStandingLand(world, map).plots,
        );
    const sown = readStandingPlots(world, FarmMap.Farm).find(
        (plot) => plot.state === "seeded",
    );
    if (!sown) throw new Error("no sown plot on the farm");

    const village = await travel(scene, yard, farmRoadPosition);
    await sowVillagePlot(village);

    const farmPlots = readStandingPlots(world, FarmMap.Farm);
    const villagePlots = readStandingPlots(world, FarmMap.Village);
    expect(farmPlots).toContainEqual(
        expect.objectContaining({ at: sown.at, state: "seeded" }),
    );
    const villageSown = villagePlots.find((plot) => plot.state === "seeded");
    expect(villageSown?.at).toBeDefined();
    expect(villageSown?.at).not.toEqual(sown.at);
    expect(farmPlots).not.toContainEqual(
        expect.objectContaining({ at: villageSown?.at }),
    );
}, 60_000);
