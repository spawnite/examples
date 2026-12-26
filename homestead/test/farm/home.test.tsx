// @vitest-environment node
import { act } from "react";
import { expect, onTestFinished } from "vitest";
import {
    createGameWorld,
    createSaveSession,
    findTimeOfDay,
    InteractTrait,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { countItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    BuildStageTrait,
    readStageCost,
    sleepBeats,
} from "../../src/kits/diorama-village";
import {
    homeRules,
    HomeSignTrait,
    HomeTrait,
    isHomeWhole,
} from "../../src/farm/home";
import { FarmItem } from "../../src/farm/items";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { coinsNeed } from "../../src/farm/guide/buildCosts";
import { RoadTrait } from "../../src/farm/maps";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    isMomentDone,
    MomentsTrait,
} from "../../src/farm/moments";
import { PressRefusedEvent, StallTrait } from "../../src/farm/plot";
import {
    innNightPrice,
    readDoorStand,
    reportSeconds,
    SleepDoorTrait,
    wakeHour,
} from "../../src/farm/sleep";
import { NightReportTrait } from "../../src/farm/tally";
import { game } from "../../src/game";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    findSavedLand,
    give,
    it,
    openSavedFarm,
    openVillage,
    press,
    readCoins,
    readPosition,
    readRecord,
    standAt,
    swingSeconds,
    travel,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";

const findHome = ({ farm }: Farmyard): Entity =>
    farm.world.query(HomeTrait)[0] ??
    expect.unreachable("no house of the player's own on the village");

const findSign = ({ farm }: Farmyard): Entity =>
    farm.world.query(HomeSignTrait)[0] ??
    expect.unreachable("no sign before the player's house");

const readStage = (yard: Farmyard) =>
    findHome(yard).get(BuildStageTrait)?.stage ?? 0;

/** The village's doors to sleep at that sell no night. */
const findFreeDoors = ({ farm }: Farmyard) =>
    farm.world
        .query(SleepDoorTrait)
        .filter((door) => door.get(SleepDoorTrait)?.price === 0);

/** Stands south of `entity` and presses it. */
async function pressFromSouth(yard: Farmyard, entity: Entity, metres = 1) {
    const { x, y, z } = readPosition(entity);
    await standAt(yard, [x, y + 0.5, z + metres]);
    press(yard, entity);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
}

/** Presses the house from before its door, once the last swing played. */
async function pressHome(yard: Farmyard) {
    stepSeconds(yard.farm, swingSeconds);
    await pressFromSouth(yard, findHome(yard), homeRules.depth / 2 + 1);
}

/** Buys the house at its sign. */
async function buyHome(yard: Farmyard) {
    give(yard, {}, homeRules.price);
    await pressFromSouth(yard, findSign(yard));
}

/** Repairs the bought house to `stage` with its shares in hand. */
async function repairHomeTo(yard: Farmyard, stage: number) {
    for (let next = readStage(yard); next < stage; next += 1) {
        const share = readStageCost(homeRules, next);
        give(yard, share.items, share.coins);
        await pressHome(yard);
    }
}

/** A press at `door`, slept through to the morning. */
async function sleepAt(yard: Farmyard, door: Entity) {
    const { x, y, z } = readPosition(door);
    await standAt(yard, readDoorStand([x, y, z]));
    press(yard, door);
    stepSeconds(
        yard.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await act(async () => undefined);
}

const atHour = async (yard: Farmyard, hour: number) => {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
};

it("prices the house at seven nights at the inn, a season of the farm's", () => {
    const repair = homeRules.cost.coins;
    expect((homeRules.price + repair) / innNightPrice).toBe(7);
});

it("sells the house at its sign for its price, refuses a short wallet, and takes no repair before it is bought", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    give(
        yard,
        { [FarmItem.Wood]: 2, [FarmItem.Stone]: 1 },
        homeRules.price - 1,
    );
    await pressHome(yard);
    expect(findHome(yard).get(InteractTrait)).toBeUndefined();
    expect(readStage(yard)).toBe(0);

    await pressFromSouth(yard, findSign(yard));
    expect(findHome(yard).get(HomeTrait)?.isBought).toBe(false);
    expect(readCoins(yard)).toBe(homeRules.price - 1);
    expect(readHeldEvents(yard.farm.world, PressRefusedEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character, coins: homeRules.price }),
    );

    give(yard, {}, 1);
    await pressFromSouth(yard, findSign(yard));
    expect(findHome(yard).get(HomeTrait)?.isBought).toBe(true);
    expect(readCoins(yard)).toBe(0);
    expect(yard.farm.world.query(HomeSignTrait)).toHaveLength(0);
}, 60_000);

it("repairs the bought house a stage at each press that pays one, and opens its free door at the last alone", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await buyHome(yard);
    const first = readStageCost(homeRules, 0);
    give(yard, first.items, first.coins - 1);
    await pressHome(yard);
    expect(readStage(yard)).toBe(0);

    give(yard, {}, 1);
    await pressHome(yard);
    expect(readStage(yard)).toBe(1);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);
    await repairHomeTo(yard, homeRules.buildStages - 1);
    await atHour(yard, 21);
    expect(findFreeDoors(yard)).toHaveLength(0);

    await repairHomeTo(yard, homeRules.buildStages);
    expect(isHomeWhole(findHome(yard))).toBe(true);
    expect(readCoins(yard)).toBe(0);
    expect(findFreeDoors(yard)).toHaveLength(1);
}, 120_000);

it("sleeps a night in the repaired house for nothing and wakes the farmer on its step", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await buyHome(yard);
    await repairHomeTo(yard, homeRules.buildStages);
    give(yard, {}, innNightPrice);
    await atHour(yard, 21);
    const [door] = findFreeDoors(yard);
    expect(door?.get(InteractTrait)?.prompt).toBe("Sleep");

    const { x, y, z } = readPosition(door ?? expect.unreachable());
    const stand = readDoorStand([x, y, z]);
    //  Within the press's reach, but off the step.
    await standAt(yard, [stand[0] + 0.7, stand[1], stand[2] + 0.4]);
    press(yard, door ?? expect.unreachable());
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
    expect(findTimeOfDay(yard.farm.world)).toBeLessThan(wakeHour + 0.1);
    expect(readCoins(yard)).toBe(innNightPrice);
    expect(yard.farm.world.get(NightReportTrait)?.bedCoins).toBe(0);
    stepSeconds(yard.farm, reportSeconds + sleepBeats.riseSeconds + 0.2);
    //  On the ground's plane, since the body settles below the stand.
    const woke = readPosition(yard.character);
    expect(Math.hypot(woke.x - stand[0], woke.z - stand[2])).toBeLessThan(0.1);
    //  A character looks down its own -z: out of the house, south.
    const facing = new Vector3(0, 0, -1).applyQuaternion(
        yard.character.get(TransformTrait)?.rotation ??
            expect.unreachable("no rotation"),
    );
    expect(facing.z).toBeGreaterThan(0.9);
}, 120_000);

it("keeps the house bought and its stage through a reload, and loads a save from before it as for sale, refusing a record of an impossible repair", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await buyHome(first);
    await repairHomeTo(first, 2);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);
    expect(findHome(next).get(HomeTrait)?.isBought).toBe(true);
    expect(readStage(next)).toBe(2);
    await next.farm.unmount();

    //  A save written before the house kept none of it.
    const before = readRecord(next.session);
    const land = findSavedLand(before) as {
        maps: Record<string, Record<string, unknown>>;
    };
    for (const part of Object.values(land.maps)) delete part.home;
    const old = await openSavedFarm(scene, before, Village);
    expect(findHome(old).get(HomeTrait)?.isBought).toBe(false);
    expect(readStage(old)).toBe(0);
    expect(old.farm.world.query(HomeSignTrait)).toHaveLength(1);
    await old.farm.unmount();

    //  A record of a repair on a house not bought, or past its stages,
    //  is refused.
    for (const home of [
        { isBought: false, stage: homeRules.buildStages },
        { isBought: true, stage: homeRules.buildStages + 1 },
    ]) {
        for (const part of Object.values(land.maps)) part.home = home;
        const world = createGameWorld(game, { alone: true });
        onTestFinished(() => world.destroy());
        const session = createSaveSession(world, {
            game,
            account: () => ({ id: "ada" }),
        });
        expect(session.load(before)).toMatchObject({ ok: false });
    }
}, 120_000);

/** Counts every moment but `moments` done, `due` of them shown, and the
 *  guide's chain done, so they alone can show. */
function leaveOnly(
    { farm }: Farmyard,
    moments: readonly GuideMoment[],
    due: GuideMoment[] = [],
) {
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, MomentsTrait, {
        due,
        done: guideMoments.filter((other) => !moments.includes(other)),
        crop: null,
    });
    setTrait(authority, farm.world, GuideTrait, { step: GuideStep.Done });
}

/** The village with only `moments` left to show, its chain done. */
async function openVillageFor(
    scene: Parameters<typeof openVillage>[0],
    moments: readonly GuideMoment[],
) {
    const yard = await openVillage(scene);
    leaveOnly(yard, moments);
    await atHour(yard, 12);
    return yard;
}

const readMarking = ({ farm }: Farmyard) => findMarkingMoment(farm.world);

/** The inn's door. */
const findInnDoor = ({ farm }: Farmyard): Entity =>
    farm.world
        .query(SleepDoorTrait)
        .find((door) => (door.get(SleepDoorTrait)?.price ?? 0) > 0) ??
    expect.unreachable("no inn on the village");

it("offers the house as a milestone once the inn's lesson is done, leads to the sign, the repair, and at bedtime the inn until the house stands whole, then its door, and ends at a night there alone", async ({
    scene,
}) => {
    const yard = await openVillageFor(scene, [
        GuideMoment.Inn,
        GuideMoment.Home,
    ]);
    give(yard, {}, homeRules.price);
    expect(readMarking(yard)?.moment).not.toBe(GuideMoment.Home);
    await atHour(yard, 21);
    expect(readMarking(yard)?.moment).toBe(GuideMoment.Inn);
    expect(readMarking(yard)?.target).toBe(findInnDoor(yard));
    give(yard, {}, innNightPrice);
    await sleepAt(yard, findInnDoor(yard));
    expect(isMomentDone(yard.farm.world, GuideMoment.Inn)).toBe(true);

    await atHour(yard, 12);
    expect(readMarking(yard)?.moment).toBe(GuideMoment.Home);
    expect(readMarking(yard)?.target).toBe(findSign(yard));
    //  At bedtime, the inn, tonight's bed.
    await atHour(yard, 21);
    expect(readMarking(yard)?.moment).toBe(GuideMoment.Home);
    expect(readMarking(yard)?.target).toBe(findInnDoor(yard));
    await atHour(yard, 12);
    await buyHome(yard);
    expect(isMomentDone(yard.farm.world, GuideMoment.Home)).toBe(true);
    expect(readMarking(yard)).toBeNull();
}, 240_000);

it("sends a short wallet from the farm to the stall before the road to the house", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    leaveOnly(yard, [GuideMoment.Home], [GuideMoment.Home]);
    await atHour(yard, 12);
    expect(readMarking(yard)?.moment).toBe(GuideMoment.Home);
    expect(readMarking(yard)?.target.has(RoadTrait)).toBe(true);

    give(yard, { [FarmItem.Wheat]: 5 }, homeRules.price - 1);
    await atHour(yard, 12);
    expect(readMarking(yard)?.target.has(StallTrait)).toBe(true);
    expect(readMarking(yard)?.need).toBe(coinsNeed);
}, 120_000);

it("offers the house at the first bedtime on the village, paid or not, and never from the farm's evening", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    leaveOnly(yard, [GuideMoment.Home]);
    await atHour(yard, 21);
    expect(yard.farm.world.get(MomentsTrait)?.due).not.toContain(
        GuideMoment.Home,
    );
    await atHour(yard, 12);

    const village = await travel(scene, yard, farmRoadPosition);
    await atHour(village, 12);
    expect(village.farm.world.get(MomentsTrait)?.due).not.toContain(
        GuideMoment.Home,
    );
    //  An empty wallet, so no night is paid.
    await atHour(village, 21);
    expect(readCoins(village)).toBe(0);
    expect(village.farm.world.get(MomentsTrait)?.due).toContain(
        GuideMoment.Home,
    );
}, 180_000);

it("leads the inn's lesson to the house's free door once the house stands whole", async ({
    scene,
}) => {
    const yard = await openVillageFor(scene, [GuideMoment.Inn]);
    await buyHome(yard);
    await repairHomeTo(yard, homeRules.buildStages);

    await atHour(yard, 21);
    expect(readMarking(yard)?.moment).toBe(GuideMoment.Inn);
    expect(readMarking(yard)?.target.get(SleepDoorTrait)?.price).toBe(0);
    await sleepAt(yard, readMarking(yard)?.target ?? expect.unreachable());
    expect(isMomentDone(yard.farm.world, GuideMoment.Inn)).toBe(true);
}, 180_000);
