// @vitest-environment node
import { expect } from "vitest";
import { readStandingLand } from "../../src/farm/jobLand";
import {
    InteractChoiceTrait,
    InteractTrait,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    stepUntil,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { OrderTrait } from "@spawnite/engine/orders";
import type { Scene } from "@spawnite/engine/testing";
import {
    FieldAct,
    measureFieldAct,
    RequestBoardTrait,
    WorkshopMachine,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { villagerJobs } from "../../src/farm/villagerJobs";
import { runInStep } from "./jobLandYard";
import { Village } from "../../src/scenes/Village";
import { addBakeryCropNeeds, bakeryRules } from "../../src/farm/bakeryJob";
import { FarmCrop } from "../../src/farm/crops";
import { readAutoCrop } from "../../src/farm/fieldsJob";
import { FarmItem } from "../../src/farm/items";
import {
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    JobStage,
    JobTrait,
    measureWalkSeconds,
    VillagerJob,
} from "../../src/farm/jobs";
import { VillageHouse } from "../../src/farm/houses";
import { LarderKind, larderRules, readLarderFill } from "../../src/farm/larder";
import { villagePlaces } from "../../src/maps/villagePlaces";
import {
    breadPudding,
    carrotCake,
    cornMuffin,
    villageBakery,
} from "../../src/farm/workshops";
import { openVillageAsking } from "./fieldsYard";
import {
    findJobCrate,
    findWorkshop,
    it,
    openVillage,
    press,
    repairHouse,
    shakeWith,
    standAt,
    standWorkshopBuilt,
    findBoard,
    openSavedFarm,
    travel,
    farmRoadPosition,
    villageRoadPosition,
    type Farmyard,
} from "./farmyard";
import {
    awayPosition,
    bakerySide,
    crossBake,
    findLarder,
    openBakeryVillage,
    puddingLarder,
    readBakerCrate,
    readLarder,
    stockCrate,
    stockLarder,
    stepUntilBaking,
    stepUntilStacked,
} from "./bakeryYard";
import { setHour } from "./customersYard";
import { stepAtStations, stepSecondsAtStations } from "./workerYard";
import { jobHours } from "../../src/farm/days";
import { setTrait } from "../writes";

/** Hires the baker in the small hours, when she is home, so she gathers
 *  nothing from the larder at her stop before a test reads her pace. */
async function openBakeryAtNight(yard: Farmyard) {
    setHour(yard, jobHours.start - 3);
    return openBakeryVillage(yard);
}

/** The village from a fresh save with its bakery built, back from the
 *  farm, whose board asks for `requests` alone, which the baker reads as
 *  the farm was left. */
async function openBakeryAsking(scene: Scene, ...requests: string[]) {
    const village = await openSavedFarm(scene, null, Village);
    standWorkshopBuilt(village, villageBakery.name);
    const farm = await travel(scene, village, villageRoadPosition);
    //  The board's other slots wait out their next request's wait from
    //  now, longer than the walk back.
    const now = readGameSeconds(farm.farm.world);
    setTrait(
        requireAuthority(farm.farm.world),
        findBoard(farm),
        RequestBoardTrait,
        {
            slots: [0, 1, 2].map((slot) => {
                const request = requests[slot] ?? null;
                return {
                    request,
                    waitStartAtSeconds: request === null ? now : null,
                };
            }),
        },
    );
    return travel(scene, farm, farmRoadPosition);
}

/** Before the larder, within reach of it. */
const larderSide = [
    villagePlaces.larder[0],
    villagePlaces.larder[1] + 0.5,
    villagePlaces.larder[2] + 0.9,
] as const;

it("fills the larder at a press with the bread, flour, eggs, milk and apples the bag holds, up to its room and each good's share", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const authority = requireAuthority(yard.farm.world);
    for (const [item, count] of [
        [FarmItem.Flour, 40],
        [FarmItem.Egg, 30],
        [FarmItem.Milk, 30],
        [FarmItem.Carrot, 5],
    ] as const)
        addItem(authority, yard.character, { item, count });
    await standAt(yard, [...larderSide]);
    press(yard, findLarder(yard));

    expect(readLarder(yard)).toEqual({
        [FarmItem.Flour]: larderRules.goodRoom,
        [FarmItem.Egg]: larderRules.goodRoom,
        [FarmItem.Milk]: larderRules.room - 2 * larderRules.goodRoom,
    });
    expect(countItem(yard.character, FarmItem.Flour)).toBe(
        40 - larderRules.goodRoom,
    );
    //  Carrots come from the farmhand's crate, never the bag.
    expect(countItem(yard.character, FarmItem.Carrot)).toBe(5);
}, 60_000);

it("lets the player bake a pastry by hand before the baker moves in", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    standWorkshopBuilt(yard, villageBakery.name);
    const authority = requireAuthority(yard.farm.world);
    for (const item of [FarmItem.Bread, FarmItem.Milk, FarmItem.Egg])
        addItem(authority, yard.character, { item, count: 2 });
    await standAt(yard, [...bakerySide]);
    const oven = findWorkshop(yard, villageBakery.name);
    const pressedAt = readGameSeconds(yard.farm.world);
    press(yard, oven);
    crossBake(yard, pressedAt);
    press(yard, oven);
    expect(countItem(yard.character, FarmItem.BreadPudding)).toBe(2);
}, 60_000);

it("bakes the dearest pastry the larder holds and stacks it in her crate, keeping one in six", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stockLarder(yard, {
        ...puddingLarder,
        [FarmItem.Flour]: 6,
        [FarmItem.Apple]: 12,
    });
    await openBakeryVillage(yard);
    crossBake(yard, stepUntilBaking(yard).before);
    stepUntilStacked(yard, FarmItem.BreadPudding);

    //  A full batch of six keeps one for her wage.
    expect(readBakerCrate(yard)).toEqual({ [FarmItem.BreadPudding]: 5 });
    expect(readLarder(yard)[FarmItem.Bread]).toBeLessThanOrEqual(12);
    //  The pie's flour and apples wait for a batch of their own.
    expect(readLarder(yard)[FarmItem.Apple]).toBe(12);
}, 120_000);

//  Walked live, every walk of hers: to the larder, the farmhand's crate,
//  the oven and her own crate. The file's other cases stand her at each
//  station her orders name.
it("takes the carrots a carrot cake needs from the farmhand's crate, walking to each of her stations", async ({
    scene,
}) => {
    //  The crate stands with no farmhand at work, so only the baker
    //  takes from it.
    const yard = await openVillage(scene);
    stockLarder(yard, { [FarmItem.Flour]: 6, [FarmItem.Egg]: 6 });
    stockCrate(yard, VillagerJob.Fields, { [FarmItem.Carrot]: 20 });
    await openBakeryVillage(yard);
    crossBake(yard, stepUntilBaking(yard, true).before);
    stepUntil(
        yard.farm,
        () => (readBakerCrate(yard)[FarmItem.CarrotCake] ?? 0) > 0,
        { maxSeconds: 120 },
    );

    expect(readBakerCrate(yard)).toEqual({ [FarmItem.CarrotCake]: 5 });
    expect(
        findJobCrate(yard, VillagerJob.Fields).get(JobCrateTrait)?.goods[
            FarmItem.Carrot
        ] ?? 0,
    ).toBe(8);
}, 300_000);

it("waits on an empty larder, and says so", async ({ scene }) => {
    const yard = await openVillage(scene);
    const baker = await openBakeryVillage(yard);
    stepSeconds(yard.farm, 2);
    expect(baker.get(JobTrait)?.blocked).toBe(JobBlock.LarderEmpty);
    expect(readBakerCrate(yard)).toEqual({});
}, 60_000);

it("leaves a press at the bakery's door to the bakery while she works beside it", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const baker = await openBakeryVillage(yard);
    const oven = findWorkshop(yard, villageBakery.name);
    const { world } = yard.farm;
    const door =
        oven.get(TransformTrait)?.position ?? expect.unreachable("no oven");
    //  The farmer at the edge of the oven's reach, and she a step beside
    //  the farmer, far nearer than the oven.
    await standAt(yard, [door.x, door.y + 0.5, door.z + 1.4]);
    teleport(requireAuthority(world), baker, {
        position: { x: door.x, y: door.y, z: door.z + 2 },
        keepVelocity: false,
    });
    stepSeconds(yard.farm, 0.2);

    expect(baker.has(JobTrait)).toBe(true);
    expect(baker.has(InteractTrait)).toBe(false);
    expect(yard.player.get(InteractChoiceTrait)?.interactable).toBe(oven);
}, 60_000);

it("waits while her crate is full", async ({ scene }) => {
    const yard = await openVillage(scene);
    stockLarder(yard, puddingLarder);
    stockCrate(yard, VillagerJob.Bakery, {
        [FarmItem.BreadPudding]: bakeryRules.crateRoom,
    });
    const baker = await openBakeryVillage(yard);
    stepSecondsAtStations(yard, baker, 2);
    expect(baker.get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
    expect(readLarder(yard)).toEqual(puddingLarder);
}, 60_000);

it("leaves a batch of the player's in the oven to the player", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stockLarder(yard, puddingLarder);
    standWorkshopBuilt(yard, villageBakery.name);
    const oven = findWorkshop(yard, villageBakery.name);
    const authority = requireAuthority(yard.farm.world);
    for (const item of [FarmItem.Flour, FarmItem.Apple])
        addItem(authority, yard.character, { item, count: 2 });
    await standAt(yard, [...bakerySide]);
    const pressedAt = readGameSeconds(yard.farm.world);
    press(yard, oven);
    expect(oven.has(WorkshopMachine.is.working)).toBe(true);
    const baker = await openBakeryVillage(yard);
    crossBake(yard, pressedAt);
    stepSecondsAtStations(yard, baker, 3);

    expect(oven.has(WorkshopMachine.is.ready)).toBe(true);
    expect(oven.has(JobHeldTrait)).toBe(false);
    expect(baker.get(JobTrait)?.blocked).toBe(JobBlock.BakeryBusy);
    expect(readBakerCrate(yard)).toEqual({});
}, 120_000);

it("bakes a batch whose goods she carries with no walk to the larder for them", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stockLarder(yard, puddingLarder);
    const baker = await openBakeryAtNight(yard);
    const { world } = yard.farm;
    const readLabour = () =>
        villagerJobs[VillagerJob.Bakery].readRate(readStandingLand(world))
            ?.labourSeconds ?? NaN;
    const fetched = readLabour();
    const batch = breadPudding.most;
    stockLarder(yard, {
        [FarmItem.Bread]: (puddingLarder[FarmItem.Bread] ?? 0) - batch,
        [FarmItem.Milk]: (puddingLarder[FarmItem.Milk] ?? 0) - batch,
        [FarmItem.Egg]: (puddingLarder[FarmItem.Egg] ?? 0) - batch,
    });
    const authority = requireAuthority(world);
    for (const item of [FarmItem.Bread, FarmItem.Milk, FarmItem.Egg])
        addItem(authority, baker, { item, count: batch });

    const land = readStandingLand(world);
    const oven = land.readWorkshop(villageBakery.name)?.place;
    const larder = land.findLarderPlace(LarderKind.Bakery);
    if (!oven || !larder) throw new Error("no oven or larder");
    const larderLeg = measureWalkSeconds({
        speed: land.readVillager(VillagerJob.Bakery)?.speed ?? 0,
        from: oven,
        to: larder,
    });
    expect(fetched - readLabour()).toBeCloseTo(
        2 * larderLeg + measureFieldAct(FieldAct.HandOver).seconds,
        6,
    );
}, 120_000);

it.for([
    { carried: "flour and eggs", skipped: LarderKind.Bakery },
    { carried: "carrots", skipped: VillagerJob.Fields },
] as const)(
    "fetches a carrot cake's goods only from where it still lacks them, carrying its $carried",
    { timeout: 120_000 },
    async ({ skipped }, { scene }) => {
        const yard = await openVillage(scene);
        const batch = carrotCake.most;
        stockLarder(yard, {
            [FarmItem.Flour]: batch,
            [FarmItem.Egg]: batch,
        });
        stockCrate(yard, VillagerJob.Fields, { [FarmItem.Carrot]: 2 * batch });
        const baker = await openBakeryAtNight(yard);
        const { world } = yard.farm;
        const land = readStandingLand(world);
        const readLabour = () =>
            villagerJobs[VillagerJob.Bakery].readRate(land)?.labourSeconds ??
            NaN;
        const fetched = readLabour();
        const authority = requireAuthority(world);
        if (skipped === LarderKind.Bakery) {
            stockLarder(yard, {});
            addItem(authority, baker, { item: FarmItem.Flour, count: batch });
            addItem(authority, baker, { item: FarmItem.Egg, count: batch });
        } else {
            stockCrate(yard, VillagerJob.Fields, {});
            addItem(authority, baker, {
                item: FarmItem.Carrot,
                count: 2 * batch,
            });
        }

        const oven = land.readWorkshop(villageBakery.name)?.place;
        const source =
            skipped === LarderKind.Bakery
                ? land.findLarderPlace(LarderKind.Bakery)
                : land.findCratePlace(VillagerJob.Fields);
        if (!oven || !source) throw new Error("no oven or source");
        const leg = measureWalkSeconds({
            speed: land.readVillager(VillagerJob.Bakery)?.speed ?? 0,
            from: oven,
            to: source,
        });
        expect(fetched - readLabour()).toBeCloseTo(
            2 * leg + measureFieldAct(FieldAct.HandOver).seconds,
            6,
        );
    },
);

it.for([
    {
        stand: "a crop in both stores",
        bag: { [FarmItem.Flour]: 6, [FarmItem.Egg]: 6 },
        larder: { [FarmItem.Carrot]: 12 },
        fields: 12,
        visits: [VillagerJob.Fields],
        left: { larder: { [FarmItem.Carrot]: 12 }, fields: 0 },
    },
    {
        stand: "a crop split across both stores",
        bag: { [FarmItem.Flour]: 6, [FarmItem.Egg]: 6 },
        larder: { [FarmItem.Carrot]: 6 },
        fields: 6,
        visits: [VillagerJob.Fields, LarderKind.Bakery],
        left: { larder: {}, fields: 0 },
    },
    {
        stand: "the flour missing too",
        bag: {},
        larder: {
            [FarmItem.Flour]: 6,
            [FarmItem.Egg]: 6,
            [FarmItem.Carrot]: 12,
        },
        fields: 12,
        visits: [LarderKind.Bakery],
        left: { larder: {}, fields: 12 },
    },
    {
        stand: "a spare the full larder cannot take",
        bag: {
            [FarmItem.Flour]: 6,
            [FarmItem.Egg]: 6,
            [FarmItem.Carrot]: 12,
            [FarmItem.Milk]: 3,
        },
        larder: { [FarmItem.Flour]: larderRules.room },
        fields: 0,
        visits: [],
        left: { larder: { [FarmItem.Flour]: larderRules.room }, fields: 0 },
    },
] as const)(
    "walks to and takes from the stores a carrot cake sends her to, with $stand",
    { timeout: 120_000 },
    async ({ bag, larder, fields, visits, left }, { scene }) => {
        const yard = await openVillage(scene);
        stockLarder(yard, larder);
        stockCrate(yard, VillagerJob.Fields, { [FarmItem.Carrot]: fields });
        const baker = await openBakeryAtNight(yard);
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        for (const [item, count] of Object.entries(bag))
            addItem(authority, baker, { item, count });
        const kind = villagerJobs[VillagerJob.Bakery];
        const land = readStandingLand(world);
        const labour = kind.readRate(land)?.labourSeconds ?? NaN;
        runInStep(yard, (step) => kind.claimBatch?.(step, land));

        const oven = land.readWorkshop(villageBakery.name)?.place;
        const crate = land.findCratePlace(VillagerJob.Bakery);
        if (!oven || !crate) throw new Error("no oven or crate");
        const speed = land.readVillager(VillagerJob.Bakery)?.speed ?? 0;
        const handOver = measureFieldAct(FieldAct.HandOver).seconds;
        let walked =
            3 * handOver +
            2 * measureWalkSeconds({ speed, from: oven, to: crate });
        for (const store of visits) {
            const to =
                store === LarderKind.Bakery
                    ? land.findLarderPlace(store)
                    : land.findCratePlace(store);
            if (!to) throw new Error("no store");
            walked +=
                handOver + 2 * measureWalkSeconds({ speed, from: oven, to });
        }
        expect(labour).toBeCloseTo(walked, 6);
        expect(land.readLarderGoods(LarderKind.Bakery)).toEqual(left.larder);
        expect(
            land.readCrateGoods(VillagerJob.Fields)?.[FarmItem.Carrot] ?? 0,
        ).toBe(left.fields);
    },
);

it("sows by Auto the carrots a pinned request's carrot cakes take", async ({
    scene,
}) => {
    const yard = await openVillageAsking(scene, "inn-cakes");
    expect(readAutoCrop(readStandingLand(yard.farm.world))).toBe(
        FarmCrop.Carrot,
    );
}, 60_000);

it("sows by Auto a batch of each crop the baker bakes with while she works, the crate's aside", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const { world } = yard.farm;
    expect(readAutoCrop(readStandingLand(world))).toBe(FarmCrop.Corn);
    await openBakeryVillage(yard);
    //  With nothing in the larder for her crops to go with, Auto grows
    //  none for her.
    stockCrate(yard, VillagerJob.Fields, { [FarmItem.Corn]: 12 });
    expect(readAutoCrop(readStandingLand(world))).toBe(FarmCrop.Corn);
    stockCrate(yard, VillagerJob.Fields, {});
    stockLarder(yard, {
        [FarmItem.Flour]: 2,
        [FarmItem.Egg]: 1,
        [FarmItem.Milk]: 1,
    });
    //  A carrot cake's batch and a corn muffin's each take twelve; the
    //  crop listed first wins the tie.
    expect(readAutoCrop(readStandingLand(world))).toBe(FarmCrop.Carrot);
    stockCrate(yard, VillagerJob.Fields, { [FarmItem.Carrot]: 12 });
    expect(readAutoCrop(readStandingLand(world))).toBe(FarmCrop.Corn);
}, 60_000);

it("gives the larder's goods back at a press that can put none in, so a larder full of one good never stalls the bakery", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stockLarder(yard, { [FarmItem.Bread]: larderRules.room });
    addItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Milk,
        count: 5,
    });
    await standAt(yard, [...larderSide]);
    press(yard, findLarder(yard));

    expect(readLarder(yard)).toEqual({});
    expect(countItem(yard.character, FarmItem.Bread)).toBe(larderRules.room);
    expect(countItem(yard.character, FarmItem.Milk)).toBe(5);

    //  The next press fills it again with no good past its share, so the
    //  milk goes in beside the bread.
    stepSeconds(yard.farm, 1);
    press(yard, findLarder(yard));
    expect(readLarder(yard)).toEqual({
        [FarmItem.Bread]: larderRules.goodRoom,
        [FarmItem.Milk]: 5,
    });

    //  With bread left at its share and room to spare, a press gives
    //  nothing back.
    stepSeconds(yard.farm, 1);
    press(yard, findLarder(yard));
    expect(readLarder(yard)).toEqual({
        [FarmItem.Bread]: larderRules.goodRoom,
        [FarmItem.Milk]: 5,
    });
}, 60_000);

it("reads the same fill for the prompt as a press puts in, each good the room the one before left", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stockLarder(yard, { [FarmItem.Egg]: larderRules.room - 10 });
    const authority = requireAuthority(yard.farm.world);
    for (const item of [FarmItem.Bread, FarmItem.Flour])
        addItem(authority, yard.character, { item, count: 8 });
    expect(
        readLarderFill(yard.farm.world, findLarder(yard), yard.character),
    ).toEqual({
        [FarmItem.Bread]: 8,
        [FarmItem.Flour]: 2,
    });
    await standAt(yard, [...larderSide]);
    press(yard, findLarder(yard));
    expect(readLarder(yard)).toMatchObject({
        [FarmItem.Bread]: 8,
        [FarmItem.Flour]: 2,
    });
}, 60_000);

it("bakes a carrot cake from carrots she put back in the larder", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stockLarder(yard, {
        [FarmItem.Carrot]: 12,
        [FarmItem.Flour]: 6,
        [FarmItem.Egg]: 6,
    });
    await openBakeryVillage(yard);
    crossBake(yard, stepUntilBaking(yard).before);
    stepUntilStacked(yard, FarmItem.CarrotCake);
    expect(readBakerCrate(yard)).toEqual({ [FarmItem.CarrotCake]: 5 });
}, 120_000);

it("bakes the pastry a request asks for, though her bag holds a dearer one's goods she cannot put back", async ({
    scene,
}) => {
    const yard = await openBakeryAsking(scene, "market-muffins");
    //  A larder full of bread takes back none of the pudding's goods.
    stockLarder(yard, { [FarmItem.Bread]: larderRules.room });
    const baker = await repairHouse(yard, VillageHouse.Baker);
    if (!baker) throw new Error("the baker did not move in");
    const authority = requireAuthority(yard.farm.world);
    for (const [item, count] of [
        [FarmItem.Bread, 6],
        [FarmItem.Egg, 6],
        [FarmItem.Milk, 12],
        [FarmItem.Flour, 6],
        [FarmItem.Corn, 12],
    ] as const)
        addItem(authority, baker, { item, count });
    await shakeWith(yard, baker, awayPosition);
    const oven = findWorkshop(yard, villageBakery.name);
    stepAtStations(yard, baker, () => oven.has(WorkshopMachine.is.working));
    expect(oven.get(WorkshopTrait)?.good).toBe(cornMuffin.name);
}, 120_000);

it("bakes the dearest pastry the bag holds at a press, the oven's own apple pie the cheapest", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    standWorkshopBuilt(yard, villageBakery.name);
    const authority = requireAuthority(yard.farm.world);
    for (const [item, count] of [
        [FarmItem.Flour, 2],
        [FarmItem.Apple, 4],
        [FarmItem.Carrot, 4],
        [FarmItem.Egg, 2],
    ] as const)
        addItem(authority, yard.character, { item, count });
    await standAt(yard, [...bakerySide]);
    const oven = findWorkshop(yard, villageBakery.name);
    press(yard, oven);
    expect(oven.get(WorkshopTrait)?.good).toBe(carrotCake.name);
}, 60_000);

it("fetches the rest of a batch that grew while she walked to the oven, then bakes it whole", async ({
    scene,
}) => {
    const yard = await openBakeryAsking(scene, "market-muffins");
    const baker = await repairHouse(yard, VillageHouse.Baker);
    if (!baker) throw new Error("the baker did not move in");
    const authority = requireAuthority(yard.farm.world);
    for (const [item, count] of [
        [FarmItem.Flour, 1],
        [FarmItem.Corn, 2],
        [FarmItem.Milk, 1],
    ] as const)
        addItem(authority, baker, { item, count });
    await shakeWith(yard, baker, awayPosition);
    stepUntil(
        yard.farm,
        () => baker.get(OrderTrait)?.stage === JobStage.Workshop,
        { maxSeconds: 60 },
    );
    stockLarder(yard, { [FarmItem.Flour]: 5, [FarmItem.Milk]: 5 });
    stockCrate(yard, VillagerJob.Fields, { [FarmItem.Corn]: 10 });
    const oven = findWorkshop(yard, villageBakery.name);
    stepAtStations(yard, baker, () => oven.has(WorkshopMachine.is.working));
    expect(oven.get(WorkshopTrait)).toMatchObject({
        good: cornMuffin.name,
        units: villageBakery.most,
    });
}, 180_000);

it("gives a good two pastries share to the dearer when Auto counts the bakery's crops", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await openBakeryVillage(yard);
    //  One flour bakes a muffin or a cake, not both: the muffin's corn is
    //  in the crate, so nothing is needed and Auto sows corn.
    stockLarder(yard, {
        [FarmItem.Flour]: 1,
        [FarmItem.Egg]: 1,
        [FarmItem.Milk]: 1,
    });
    stockCrate(yard, VillagerJob.Fields, { [FarmItem.Corn]: 2 });
    expect(readAutoCrop(readStandingLand(yard.farm.world))).toBe(FarmCrop.Corn);
}, 60_000);

it("sets the goods aside for a pinned request before the dearer pastry when Auto counts the bakery's crops", async ({
    scene,
}) => {
    const yard = await openBakeryAsking(scene, "inn-cakes");
    await openBakeryVillage(yard);
    //  One flour: the request's cake takes it before a muffin would, so
    //  the cake's carrots are needed, five of its six already in the crate,
    //  and the muffin's corn is not.
    stockLarder(yard, {
        [FarmItem.Flour]: 1,
        [FarmItem.Egg]: 1,
        [FarmItem.Milk]: 1,
    });
    stockCrate(yard, VillagerJob.Fields, { [FarmItem.Carrot]: 5 });
    expect(readAutoCrop(readStandingLand(yard.farm.world))).toBe(
        FarmCrop.Carrot,
    );
}, 120_000);

it("serves the larger request first when Auto sets the bakery's shared goods aside, as she bakes them", async ({
    scene,
}) => {
    const yard = await openBakeryAsking(scene, "market-puddings", "inn-cakes");
    await openBakeryVillage(yard);
    //  Three eggs: the three cakes asked take them before the two
    //  puddings, so the cakes' flour leaves three muffins' worth for stock.
    stockLarder(yard, {
        [FarmItem.Bread]: 6,
        [FarmItem.Milk]: 6,
        [FarmItem.Egg]: 3,
        [FarmItem.Flour]: 6,
    });
    const needed = {
        [FarmCrop.Wheat]: 0,
        [FarmCrop.Carrot]: 0,
        [FarmCrop.Corn]: 0,
    };
    addBakeryCropNeeds(readStandingLand(yard.farm.world), needed);
    expect(needed).toEqual({
        [FarmCrop.Wheat]: 0,
        [FarmCrop.Carrot]: 6,
        [FarmCrop.Corn]: 6,
    });
}, 120_000);
