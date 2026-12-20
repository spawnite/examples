// @vitest-environment node
import { expect } from "vitest";
import { stepSeconds, stepUntil } from "@spawnite/engine/core";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { FarmItem } from "../../src/farm/items";
import { readWage, VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { WorkshopMachine } from "../../src/kits/diorama-village";
import { villageBakery } from "../../src/farm/workshops";
import { Village } from "../../src/scenes/Village";
import { readBakerCrate } from "./bakeryYard";
import {
    closeSaveFor,
    farmRoadPosition,
    findWorkshop,
    it,
    leaveEarlier,
    openSavedFarm,
    travel,
    villageRoadPosition,
} from "./farmyard";
import { writeBakeInProgress } from "./closedTimeBakeryYard";

const hourSeconds = 60 * 60;

it("finishes the batch the baker had in the oven as the game closed, though her larder holds no other, and counts it only once she stacks it", async ({
    scene,
}) => {
    const most = villageBakery.most;
    const record = writeBakeInProgress();
    closeSaveFor(record, 2 * hourSeconds);

    const back = await openSavedFarm(scene, record, Village);
    stepSeconds(back.farm, 0.5);

    //  The batch baked through the closed time and waits for her to take
    //  it out; the card counts what lands, not what waits at a station.
    const reloaded = findWorkshop(back, villageBakery.name);
    expect(reloaded.has(WorkshopMachine.is.working)).toBe(false);
    expect(
        back.farm.world.get(WelcomeBackTrait)?.run.stacked[VillagerJob.Bakery],
    ).toBeUndefined();
    stepUntil(
        back.farm,
        () => (readBakerCrate(back)[FarmItem.BreadPudding] ?? 0) > 0,
        { maxSeconds: 60 },
    );
    expect(readBakerCrate(back)[FarmItem.BreadPudding]).toBe(
        most - readWage(most),
    );
    await back.farm.unmount();
}, 180_000);

it("counts on the arrival's card the batch the baker's oven finished while the player was on another map", async ({
    scene,
}) => {
    const most = villageBakery.most;
    const yard = await openSavedFarm(scene, writeBakeInProgress(), Village);
    const farm = await travel(scene, yard, villageRoadPosition);
    leaveEarlier(farm, FarmMap.Village, 900);

    const back = await travel(scene, farm, farmRoadPosition);
    stepSeconds(back.farm, 0.5);

    expect(
        back.farm.world.get(ArrivalReportTrait)?.run.made[
            FarmItem.BreadPudding
        ],
    ).toBe(most);
    await back.farm.unmount();
}, 180_000);
