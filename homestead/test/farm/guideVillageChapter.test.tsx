// @vitest-environment node
import { type Position } from "@spawnite/engine";
import { expect } from "vitest";
import { findGuideWaypoint, GuideStep, houseSteps } from "../../src/farm/guide";
import { HouseRepairTrait, VillageHouse } from "../../src/farm/houses";
import { villageBakery } from "../../src/farm/workshops";
import { CarterTrait } from "../../src/farm/cart";
import { woodlotPosition } from "../../src/farm/woodlot";
import { hireTobin, keepHazelWorking } from "./cartYard";
import {
    findWorkshop,
    it,
    openVillage,
    repairHouse,
    shakeWith,
    standWorkshopBuilt,
    writePatchOpen,
} from "./farmyard";
import {
    readStep,
    settle,
    standGuideAt,
    requireTarget,
    standAtElder,
    hearGreeting,
    holdBuildCosts,
} from "./guideYard";

/** The repair step of `house`. */
const houseStepOf = (house: VillageHouse) =>
    (Object.keys(houseSteps) as (keyof typeof houseSteps)[]).find(
        (step) => houseSteps[step] === house,
    );

it("leads through the village's chapter in order after the elder's line: each house, then its villager's hire, and the bakery before Elsie's house", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    holdBuildCosts(yard);
    await standGuideAt(yard, GuideStep.MeetElder);
    await standAtElder(yard);
    await settle(yard);
    await hearGreeting(yard);
    //  Alder's job needs the woodlot open to take.
    await writePatchOpen(yard, woodlotPosition);
    const away: Position = [20, 1.5, -10];

    const houses = [
        [VillageHouse.Farmhand, GuideStep.HireFarmhand],
        [VillageHouse.Woodcutter, GuideStep.HireWoodcutter],
    ] as const;
    for (const [house, hire] of houses) {
        expect(readStep(yard)).toBe(houseStepOf(house));
        expect(requireTarget(yard).get(HouseRepairTrait)?.house).toBe(house);
        //  The village sells nothing, so an empty wallet still points at
        //  the house, whose tag shows what its repair takes.
        expect(findGuideWaypoint(yard.farm.world)?.entity).toBe(
            requireTarget(yard),
        );
        const villager =
            (await repairHouse(yard, house)) ??
            expect.unreachable(`${house} did not move in`);
        await settle(yard);
        expect(readStep(yard)).toBe(hire);
        expect(requireTarget(yard)).toBe(villager);
        await shakeWith(yard, villager, away);
        await settle(yard);
    }

    expect(readStep(yard)).toBe(GuideStep.BuildVillageBakery);
    expect(requireTarget(yard)).toBe(findWorkshop(yard, villageBakery.name));
    standWorkshopBuilt(yard, villageBakery.name);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.RepairBaker);
    const baker =
        (await repairHouse(yard, VillageHouse.Baker)) ??
        expect.unreachable("Elsie did not move in");
    await settle(yard);
    expect(readStep(yard)).toBe(GuideStep.HireBaker);
    expect(requireTarget(yard)).toBe(baker);
    await shakeWith(yard, baker, away);
    await settle(yard);

    expect(readStep(yard)).toBe(GuideStep.RepairCartDriver);
    //  The cart carries Hazel's bread, so his hire waits on her job.
    keepHazelWorking(yard);
    await repairHouse(yard, VillageHouse.CartDriver);
    await settle(yard);
    expect(readStep(yard)).toBe(GuideStep.HireCartDriver);
    expect(requireTarget(yard).has(CarterTrait)).toBe(true);
    hireTobin(yard);
    await settle(yard);
    expect(readStep(yard)).toBe(GuideStep.CartRun);
}, 120_000);
