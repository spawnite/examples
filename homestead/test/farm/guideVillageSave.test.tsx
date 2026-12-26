// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority } from "@spawnite/engine/core";
import { BuildStageTrait } from "../../src/kits/diorama-village";
import { GuideStep } from "../../src/farm/guide";
import { VillageHouse } from "../../src/farm/houses";
import { villageBakery } from "../../src/farm/workshops";
import { woodlotPosition } from "../../src/farm/woodlot";
import { hireTobin } from "./cartYard";
import { Village } from "../../src/scenes/Village";
import {
    findWorkshop,
    it,
    villageRoadPosition,
    openSavedFarm,
    openVillage,
    repairHouse,
    shakeWith,
    standWorkshopBuilt,
    travel,
    writePatchOpen,
    readRecord,
} from "./farmyard";
import { readStep, settle, standGuideAt } from "./guideYard";
import { setTrait } from "../writes";

it("closes a hire and a repair from the village's kept land on the farm, and keeps a hire open for a villager moved in with no job", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const rowan =
        (await repairHouse(yard, VillageHouse.Farmhand)) ??
        expect.unreachable("Rowan did not move in");
    await repairHouse(yard, VillageHouse.Woodcutter);
    await shakeWith(yard, rowan, [20, 1.5, -10]);
    const farm = await travel(scene, yard, villageRoadPosition);

    //  Rowan's hire, and Alder's house whole, read from the village's
    //  kept land; Alder moved in, his job not given.
    await standGuideAt(farm, GuideStep.HireFarmhand);
    expect(readStep(farm)).toBe(GuideStep.HireWoodcutter);
    await standGuideAt(farm, GuideStep.HireWoodcutter);
    expect(readStep(farm)).toBe(GuideStep.HireWoodcutter);
}, 120_000);

it("reads Rowan's, Alder's and Tobin's hires and the village bakery from a village save loaded again", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Village);
    const rowan =
        (await repairHouse(yard, VillageHouse.Farmhand)) ??
        expect.unreachable("Rowan did not move in");
    await shakeWith(yard, rowan, [20, 1.5, -10]);
    await writePatchOpen(yard, woodlotPosition);
    const alder =
        (await repairHouse(yard, VillageHouse.Woodcutter)) ??
        expect.unreachable("Alder did not move in");
    await shakeWith(yard, alder, [20, 1.5, -10]);
    hireTobin(yard);
    const site = findWorkshop(yard, villageBakery.name);
    const stages = villageBakery.buildStages ?? 1;
    setTrait(requireAuthority(yard.farm.world), site, BuildStageTrait, {
        stage: stages - 1,
    });
    await settle(yard);
    const reload = async () => {
        const record = readRecord(yard.session);
        await yard.farm.unmount();
        return openSavedFarm(scene, record, Village);
    };
    const next = await reload();

    //  Each job restored, with no second handshake: from Alder's hire,
    //  and from Rowan's through Alder's whole house and his hire.
    await standGuideAt(next, GuideStep.HireWoodcutter);
    expect(readStep(next)).toBe(GuideStep.BuildVillageBakery);
    await standGuideAt(next, GuideStep.HireFarmhand);
    expect(readStep(next)).toBe(GuideStep.BuildVillageBakery);
    await standGuideAt(next, GuideStep.HireCartDriver);
    expect(readStep(next)).toBe(GuideStep.CartRun);
    //  One stage short of standing.
    await standGuideAt(next, GuideStep.BuildVillageBakery);
    expect(readStep(next)).toBe(GuideStep.BuildVillageBakery);

    standWorkshopBuilt(next, villageBakery.name);
    await settle(next);
    const record = readRecord(next.session);
    await next.farm.unmount();
    const last = await openSavedFarm(scene, record, Village);
    await standGuideAt(last, GuideStep.BuildVillageBakery);
    expect(readStep(last)).toBe(GuideStep.RepairBaker);
}, 120_000);
