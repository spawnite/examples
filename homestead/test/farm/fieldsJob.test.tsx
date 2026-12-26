// @vitest-environment node
import { DayTallyTrait } from "../../src/farm/tally";
import { act } from "react";
import { readStandingLand } from "../../src/farm/jobLand";
import { expect } from "vitest";
import {
    addOrSetTrait,
    DayClockTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    type Entity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import type { Scene } from "@spawnite/engine/testing";
import { CropChoice, FarmCrop } from "../../src/farm/crops";
import { brookPlaces, jobHours } from "../../src/farm/days";
import {
    fieldsRules,
    readAutoCrop,
    readSignCrop,
} from "../../src/farm/fieldsJob";
import { FarmItem } from "../../src/farm/items";
import {
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    measureWalkSeconds,
    readWage,
    VillagerJob,
    villagerWalkSpeed,
} from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import {
    PlotCropChoiceTrait,
    PlotMachine,
    PlotTrait,
    isPlanted,
    WateredTrait,
} from "../../src/farm/plot";
import type { SavedLand } from "../../src/farm/save";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { Village } from "../../src/scenes/Village";
import {
    closeSaveFor,
    findLandOwner,
    harvestCount,
    holdToWait,
    it,
    openResumedFarm,
    openSavedFarm,
    openVillage,
    readRecord,
    farmRoadPosition,
    leaveEarlier,
    compareFirstLanding,
    openPaceWait,
    readPaceAway,
    spendAwayFrom,
    travel,
    villageRoadPosition,
} from "./farmyard";
import {
    countHarvested,
    chooseEvery,
    fieldsPace,
    openCornFields,
    findCrate,
    findFarmhand,
    findPlots,
    growToHarvest,
    openFieldsVillage,
    openVillageAsking,
    standHisPlots,
    readCrate,
} from "./fieldsYard";
import { setTrait } from "../writes";

it("works the village's plots to their sign's crop and stacks each harvest less his wage, with no other input", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    expect(findFarmhand(yard)).toBeUndefined();
    chooseEvery(yard, CropChoice.Carrot);
    const farmhand = await openFieldsVillage(yard);
    expect(farmhand.has(JobTrait)).toBe(true);

    //  His first plot sown grows by its stages' timers written a second
    //  short, as plot.test steps them; the harvest and the crate are his.
    const isSownByHim = (plot: Entity) =>
        plot.get(JobHeldTrait)?.job === VillagerJob.Fields && isPlanted(plot);
    stepUntil(yard.farm, () => findPlots(yard).some(isSownByHim), {
        maxSeconds: 60,
    });
    const sown = findPlots(yard).find(isSownByHim);
    expect(sown?.get(PlotTrait)?.crop).toBe(FarmCrop.Carrot);
    if (sown) growToHarvest(yard, sown);
    stepUntil(yard.farm, () => Object.keys(readCrate(yard)).length > 0, {
        maxSeconds: 120,
    });

    //  A plot's 35 carrots, less one in six for his wage.
    expect(readCrate(yard)).toEqual({
        [FarmItem.Carrot]: harvestCount - readWage(harvestCount),
    });
    //  The day's tally counts it under his job, for the morning's row.
    expect(
        yard.farm.world.get(DayTallyTrait)?.jobGoods[VillagerJob.Fields],
    ).toEqual(readCrate(yard));
}, 120_000);

it("waits while the fields' crate is full", async ({ scene }) => {
    const yard = await openVillage(scene);
    const farmhand = await openFieldsVillage(yard);
    setTrait(
        requireAuthority(yard.farm.world),
        findCrate(yard),
        JobCrateTrait,
        {
            goods: { [FarmItem.Corn]: fieldsRules.crateRoom },
        },
    );
    stepSeconds(yard.farm, 3);

    expect(farmhand.get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
}, 60_000);

it("sows by Auto what the pinned requests need most, less the crate's, else corn", async ({
    scene,
}) => {
    const fresh = await openVillage(scene);
    expect(readAutoCrop(readStandingLand(fresh.farm.world))).toBe(
        fieldsRules.autoCrop,
    );
    expect(fieldsRules.autoCrop).toBe(FarmCrop.Corn);
    await fresh.farm.unmount();

    const yard = await openVillageAsking(scene, "inn-cakes");
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    expect(readAutoCrop(readStandingLand(world))).toBe(FarmCrop.Carrot);

    //  The crate already holds the ten carrots the request asks.
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: { [FarmItem.Carrot]: 10 },
    });
    expect(readAutoCrop(readStandingLand(world))).toBe(FarmCrop.Corn);
}, 60_000);

it("runs the fields on while the player is on the farm, the arrival's card counting his harvest by his job", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    chooseEvery(first, CropChoice.Wheat);
    const farmhand = await openFieldsVillage(first);
    addItem(requireAuthority(first.farm.world), farmhand, {
        item: FarmItem.Corn,
        count: 4,
    });
    const farm = await travel(scene, first, villageRoadPosition);
    //  Long enough for many rounds: the crate's room bounds it.
    leaveEarlier(farm, FarmMap.Village, 900);

    const back = await travel(scene, farm, farmRoadPosition);
    stepSeconds(back.farm, 0.5);

    expect(findFarmhand(back)?.has(JobTrait)).toBe(true);
    const goods = readCrate(back);
    expect(goods[FarmItem.Corn]).toBe(4);
    expect(goods[FarmItem.Wheat]).toBe(fieldsRules.crateRoom - 4);
    expect(
        back.farm.world.get(ArrivalReportTrait)?.run.stacked[
            VillagerJob.Fields
        ],
    ).toEqual(goods);
}, 180_000);

it("keeps each plot's crop choice and the fields' crate through a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openFieldsVillage(first);
    chooseEvery(first, CropChoice.Corn);
    setTrait(
        requireAuthority(first.farm.world),
        findCrate(first),
        JobCrateTrait,
        {
            goods: { [FarmItem.Wheat]: 9 },
        },
    );
    stepSeconds(first.farm, 0.5);
    const record = readRecord(first.session);
    const land = findLandOwner(record)?.state as SavedLand;
    expect(
        land.maps[FarmMap.Village]?.plots.map(({ choice }) => choice),
    ).toEqual(findPlots(first).map(() => CropChoice.Corn));
    await first.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);
    stepSeconds(next.farm, 0.5);
    await act(async () => undefined);

    for (const plot of findPlots(next))
        expect(plot.get(PlotCropChoiceTrait)?.choice).toBe(CropChoice.Corn);
    expect(readCrate(next)[FarmItem.Wheat]).toBeGreaterThanOrEqual(9);
    expect(findFarmhand(next)?.has(JobTrait)).toBe(true);
}, 120_000);

it("sows by Auto the crop the harbour's board asks for, as he works", async ({
    scene,
}) => {
    const yard = await openVillageAsking(scene, "inn-cakes");
    chooseEvery(yard, CropChoice.Auto);
    await openFieldsVillage(yard);

    const isSownByHim = (plot: Entity) =>
        plot.get(JobHeldTrait)?.job === VillagerJob.Fields;
    stepUntil(yard.farm, () => findPlots(yard).some(isSownByHim), {
        maxSeconds: 120,
    });

    expect(
        findPlots(yard)
            .filter(isSownByHim)
            .map((plot) => plot.get(PlotTrait)?.crop),
    ).toContain(FarmCrop.Carrot);
}, 120_000);

/** The stage `plot` stands at, and the seconds it has waited there. */
function readStage(plot: Entity | undefined) {
    if (!plot) throw new Error("no plot");
    const { value, context, waitedSeconds } = PlotMachine.read(plot);
    return { state: value, crop: context.crop, waitedSeconds };
}

//  Soil watered this long ago is still wet after one short time away,
//  and dry after the same time spent twice: it dries at 60 s.
const wateredSecondsAgo = 40;
const shortAwaySeconds = 15;

it("ages a crop of his and its soil through the time away by the land's own timers, once, as the player's", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openFieldsVillage(first);
    const { world } = first.farm;
    const authority = requireAuthority(world);
    const [his] = standHisPlots(first, [
        { crop: FarmCrop.Corn, state: "seeded", waitedSeconds: 0 },
    ]);
    const players = findPlots(first)[1];
    if (!his || !players) throw new Error("no plots");
    setTrait(authority, players, PlotTrait, {
        state: "seeded",
        planted: harvestCount,
        crop: FarmCrop.Corn,
        waitStartAtSeconds: readGameSeconds(world),
        waitHeldAtSeconds: null,
    });
    for (const plot of [his, players])
        addOrSetTrait(authority, plot, WateredTrait, {
            state: null,
            atSeconds: readGameSeconds(world) - wateredSecondsAgo,
        });

    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: shortAwaySeconds,
    });

    const now = readGameSeconds(back.farm.world);
    const [hisBack, playersBack] = findPlots(back);
    const soilAge = now - (hisBack?.get(WateredTrait)?.atSeconds ?? now);
    //  Corn's seed stage is 5 s and its sprouts' 8 s, unwatered: past both
    //  in the seconds away and the walks either side.
    expect(readStage(hisBack).state).toBe("growing");
    expect(readStage(playersBack).state).toBe("growing");
    expect(soilAge).toBeGreaterThanOrEqual(
        wateredSecondsAgo + shortAwaySeconds,
    );
    expect(soilAge).toBeLessThan(60);
    expect(hisBack?.get(WateredTrait)?.atSeconds).toBeCloseTo(
        playersBack?.get(WateredTrait)?.atSeconds ?? 0,
        1,
    );
}, 180_000);

it("sows by Auto through the time away what the crate still lacks, so one harvest that meets a request turns him to corn", async ({
    scene,
}) => {
    const first = await openVillageAsking(scene, "inn-cakes");
    //  One plot of his, the others the player's, so a batch is one harvest.
    const [his] = standHisPlots(first, [null]);
    if (!his) throw new Error("no village plot");
    setTrait(requireAuthority(first.farm.world), his, PlotCropChoiceTrait, {
        choice: CropChoice.Auto,
    });
    await openFieldsVillage(first);
    const size =
        (his.get(PlotTrait)?.columns ?? 0) * (his.get(PlotTrait)?.rows ?? 0);

    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 900,
    });

    const goods = readCrate(back);
    expect(goods[FarmItem.Carrot]).toBe(size - readWage(size));
    expect(goods[FarmItem.Corn] ?? 0).toBeGreaterThan(0);
}, 180_000);

it("sows by Auto through time closed on the village what the requests pinned at the save ask for", async ({
    scene,
}) => {
    const first = await openVillageAsking(scene, "inn-cakes");
    //  One plot of his, the others the player's, so a batch is one harvest.
    const [his] = standHisPlots(first, [null]);
    if (!his) throw new Error("no village plot");
    const authority = requireAuthority(first.farm.world);
    setTrait(authority, his, PlotCropChoiceTrait, { choice: CropChoice.Auto });
    await openFieldsVillage(first);
    setTimeOfDay(authority, jobHours.start);
    const size =
        (his.get(PlotTrait)?.columns ?? 0) * (his.get(PlotTrait)?.rows ?? 0);
    const record = readRecord(first.session);
    await first.farm.unmount();
    closeSaveFor(record, 120);

    const back = await openResumedFarm(scene, record);
    expect(back.map).toBe(FarmMap.Village);

    const goods = readCrate(back);
    expect(goods[FarmItem.Carrot]).toBe(size - readWage(size));
    expect(goods[FarmItem.Corn] ?? 0).toBeGreaterThan(0);
}, 180_000);

//  70 s of his work hold his first batch away, short of the crate's room.
//  The time away walks him from home as his shift opens, as live play
//  does, while the wait starts him on his fields, so the time away adds
//  his walk to the 70 s.
it("gives no more through a time away than through the same time waited on the village, within a harvest", async ({
    scene,
}) => {
    const waitedSeconds = 70;
    const away = await readPaceAway(scene, {
        ...fieldsPace,
        seconds:
            waitedSeconds +
            measureWalkSeconds({
                speed: villagerWalkSpeed,
                from:
                    brookPlaces.rowanHome.door?.step ??
                    brookPlaces.rowanHome.at,
                to: brookPlaces.fields.at,
            }),
    });

    expect(away).toBeGreaterThan(0);
    expect(away).toBeLessThan(fieldsRules.crateRoom);

    const stayed = await openPaceWait(scene, fieldsPace.open);
    holdToWait({
        farm: stayed.farm,
        count: () => countHarvested(stayed),
        rows: [
            {
                name: "the time away, less a harvest",
                atLeast: away - (harvestCount - readWage(harvestCount)),
                bySeconds: waitedSeconds,
            },
        ],
    });
}, 180_000);

/** The village under corn signs at the start of his afternoon, as he
 *  stands at his post; `isSown`, once a plot of his holds corn. */
async function openAfternoonFields(scene: Scene, isSown: boolean) {
    const yard = await openCornFields(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.afterNoon);
    if (isSown)
        stepUntil(
            yard.farm,
            () =>
                findPlots(yard).some(
                    (plot) =>
                        plot.get(JobHeldTrait)?.job === VillagerJob.Fields &&
                        isPlanted(plot),
                ),
            { maxSeconds: 60 },
        );
    return yard;
}

it.for([false, true])(
    "lands his first harvest through the time away no sooner than waiting does, a plot of his sown at the start: %s",
    { timeout: 300_000 },
    async (isSown, { scene }) => {
        const { held, away } = await compareFirstLanding(scene, {
            map: FarmMap.Village,
            open: (each) => openAfternoonFields(each, isSown),
            job: VillagerJob.Fields,
        });

        expect(away).toBe(held);
    },
);

it("leaves a plot he harvested through a time away in stubble, not ripe for a second harvest", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openFieldsVillage(first);
    standHisPlots(first, [
        { crop: FarmCrop.Corn, state: "seeded", waitedSeconds: 0 },
    ]);

    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds: 900,
    });

    const [his] = findPlots(back);
    if (!his) throw new Error("no plots");
    expect(readCrate(back)[FarmItem.Corn] ?? 0).toBeGreaterThan(0);
    expect(his.get(PlotTrait)?.state).toBe("stubble");
    expect(his.get(JobHeldTrait)).toBeUndefined();
}, 180_000);

it("cuts a crop of his nearly ripe at the leaving within its growth left and his walk, after a short time away", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await openFieldsVillage(first);
    //  A second left of carrots under a corn sign: the first batch is the
    //  carrots in the ground, not a round of corn from empty soil.
    standHisPlots(first, [
        { crop: FarmCrop.Carrot, state: "growing", waitedSeconds: 5 },
    ]);
    const { world } = first.farm;
    const day = world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    const seconds = 40;
    setTimeOfDay(
        requireAuthority(world),
        jobHours.start + 1 + (seconds * 24) / day.dayLengthSeconds,
    );

    const back = await spendAwayFrom(scene, first, {
        map: FarmMap.Village,
        seconds,
    });

    const [his] = findPlots(back);
    if (!his) throw new Error("no plots");
    expect(readCrate(back)[FarmItem.Carrot]).toBe(
        harvestCount - readWage(harvestCount),
    );
    expect(his.get(PlotTrait)?.state).toBe("stubble");
}, 180_000);

it.each([
    [
        "Auto, where Auto reads corn",
        CropChoice.Auto,
        FarmCrop.Corn,
        FarmCrop.Corn,
    ],
    [
        "Auto, where Auto reads wheat",
        CropChoice.Auto,
        FarmCrop.Wheat,
        FarmCrop.Wheat,
    ],
    ["a wheat sign", CropChoice.Wheat, FarmCrop.Corn, FarmCrop.Wheat],
    ["a corn sign", CropChoice.Corn, FarmCrop.Wheat, FarmCrop.Corn],
])(
    "sows on a village plot with %s the crop of the one rule a standing and a kept plot share",
    (_, choice, auto, sown) => {
        expect(readSignCrop(FarmMap.Village, choice, () => auto)).toBe(sown);
    },
);
