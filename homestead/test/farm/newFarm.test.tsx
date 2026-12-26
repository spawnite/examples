// @vitest-environment node
import { FarmArea } from "../../src/farm/areas";
import { expect } from "vitest";
import {
    addOrSetTrait,
    findCharacter,
    HealthTrait,
    findTimeOfDay,
    readGameSeconds,
    readRespawnPoint,
    readUnixSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    teleport,
    WalletTrait,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import type { Position } from "@spawnite/engine";
import { setUnixSeconds } from "@spawnite/engine/testing";
import { act } from "react";
import {
    BuildStageTrait,
    ResidenceTrait,
    WorkshopTrait,
} from "../../src/kits/diorama-village";
import { CartTrait } from "../../src/farm/cart";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { QuayHandLoadTrait } from "../../src/farm/quay";
import { FarmItem } from "../../src/farm/items";
import { newFarm } from "../../src/farm/newFarm";
import { TownParcelTrait } from "../../src/farm/townDoor";
import { PatchTrait } from "../../src/farm/plot";
import { Upgrade, UpgradesTrait } from "../../src/farm/upgrades";
import { FarmCalendarTrait, FarmWeather } from "../../src/farm/weather";
import { mill } from "../../src/farm/workshops";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import { wakeHour } from "../../src/farm/sleep";
import { AxePulledTrait, FelledOaksTrait } from "../../src/farm/gladeGoals";
import { isSwordCrafted, SwordCraftedTrait } from "../../src/farm/benchWeapons";
import {
    isEnemyFallen,
    isEnemyGroupCleared,
    markEnemyFallen,
    markEnemyGroupCleared,
} from "../../src/combat/enemyGroups";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { Glade } from "../../src/scenes/Glade";
import {
    findMeadow,
    findSavedLand,
    findWorkshop,
    give,
    it,
    onRoad,
    openMeadow,
    openNewGlade,
    openResumedFarm,
    readPosition,
    openSavedFarm,
    readRecord,
    sow,
    standAt,
    standWorkshopBuilt,
    startNewFarm,
    walkRoad,
    type Farmyard,
} from "./farmyard";

/** The record's land with the wall clock left out, which runs on, the
 *  hour to a tenth, and each board slot's request, which a new board
 *  draws at random. */
function readLand(record: unknown) {
    const land = findSavedLand(record);
    if (!land) throw new Error("the record keeps no land");
    const { savedAtSeconds: _wall, hour, ...rest } = land;
    return {
        ...(JSON.parse(JSON.stringify(rest), (key, value: unknown) =>
            key === "request" ? typeof value : value,
        ) as object),
        hour: Math.round(Number(hour) * 10) / 10,
    };
}

/** Takes the farm past its first morning: a later day under rain at
 *  another hour, a villager in the cottage, the mill working a batch, and
 *  coins, goods, a sown plot and an opened patch. */
async function growFarm(yard: Farmyard) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    give(yard, { [FarmItem.Wood]: 5, [FarmItem.Stone]: 3 }, 40);
    await sow(yard);
    await openMeadow(yard);
    setTrait(authority, world, FarmCalendarTrait, {
        day: 9,
        spell: { weather: FarmWeather.Rain, fromHour: 7, toHour: 15 },
    });
    setTimeOfDay(authority, 10.5);
    for (const home of world.query(ResidenceTrait))
        setTrait(authority, home, ResidenceTrait, { occupied: true });
    //  Corin's first load, which the whole game keeps beside the maps.
    setTrait(authority, world, QuayHandLoadTrait, { isShipLoadedByHand: true });
    standWorkshopBuilt(yard, mill.name);
    const built = findWorkshop(yard, mill.name);
    setTrait(authority, built, WorkshopTrait, {
        state: "working",
        units: 1,
        waitStartAtSeconds: readGameSeconds(world),
        waitHeldAtSeconds: null,
    });
    stepSeconds(yard.farm, 0.1);
}

/** What a new farm holds, read off the world. */
function readFarm({ farm, player }: Farmyard) {
    const { world } = farm;
    const character = findCharacter(world, player);
    if (!character) throw new Error("the farm has no farmer");
    return {
        coins: player.get(WalletTrait)?.coins ?? 0,
        goods: Object.values(FarmItem).reduce(
            (sum, item) => sum + countItem(character, item),
            0,
        ),
        guide: world.get(GuideTrait)?.step,
        day: world.get(FarmCalendarTrait)?.day,
        spell: world.get(FarmCalendarTrait)?.spell,
        occupied: [...world.query(ResidenceTrait)].some(
            (home) => home.get(ResidenceTrait)?.occupied,
        ),
        working: [...world.query(WorkshopTrait)].some(
            (workshop) => workshop.get(WorkshopTrait)?.state === "working",
        ),
        stages: [...world.query(BuildStageTrait)].reduce(
            (sum, site) => sum + (site.get(BuildStageTrait)?.stage ?? 0),
            0,
        ),
        hour: Math.round((findTimeOfDay(world) ?? -1) * 10) / 10,
    };
}

it("counts a new farm's away time from its own clock, whatever moment the farm before it kept", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = yard.farm;
    const now = readUnixSeconds(world);
    //  The clock read a day ahead as the old farm was played, and was set
    //  right since.
    setUnixSeconds(world, now + 86_400);
    stepSeconds(yard.farm, 0.1);
    setUnixSeconds(world, now);
    await startNewFarm(yard);
    stepSeconds(yard.farm, 0.1);

    const { savedAtSeconds } = findSavedLand(readRecord(yard.session)) ?? {};
    const later = readUnixSeconds(world);
    await yard.farm.unmount();
    expect(savedAtSeconds).toBeGreaterThanOrEqual(now);
    expect(savedAtSeconds).toBeLessThanOrEqual(later);
}, 120_000);

it("starts a new farm: the land, the calendar, the hour, the wallet, the bag and the guide as a first morning's", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    const fresh = readFarm(yard);
    const freshLand = readLand(readRecord(yard.session));
    await growFarm(yard);
    const grown = readFarm(yard);
    expect(grown).toMatchObject({ day: 9, occupied: true, working: true });
    expect(grown.stages).toBeGreaterThan(fresh.stages);
    expect(grown.hour).not.toBe(fresh.hour);
    expect(readLand(readRecord(yard.session))).not.toEqual(freshLand);

    await startNewFarm(yard);

    const firstMorning = {
        ...fresh,
        coins: 0,
        goods: 0,
        //  A new farm's lane stands held again.
        guide: GuideStep.ClearLane,
        day: 0,
        spell: null,
        occupied: false,
        working: false,
    };
    expect(readFarm(yard)).toEqual(firstMorning);
    expect(findMeadow(yard).patch.get(PatchTrait)?.open).toBe(false);
    const record = readRecord(yard.session);
    expect(readLand(record)).toEqual(freshLand);
    //  What the save writes next is the new farm, so a reload opens it.
    //  One farm at a time, as a page holds one: the devtools file each
    //  world's rows by its own entity ids.
    await yard.farm.unmount();
    const next = await openSavedFarm(scene, record, undefined, {
        heldFrom: FarmArea.Lane,
    });
    expect(readFarm(next)).toEqual(firstMorning);
    expect(findMeadow(next).patch.get(PatchTrait)?.open).toBe(false);
}, 120_000);

it("starts a new farm with no cart hired or delivered and no upgrade bought", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const [upgrade] = Object.values(Upgrade);
    if (!upgrade) throw new Error("the craft street sells no upgrade");
    setTrait(authority, world, CartTrait, { isHired: true, delivered: 2 });
    setTrait(authority, world, UpgradesTrait, { steps: { [upgrade]: 1 } });

    await startNewFarm(yard);

    expect(world.get(CartTrait)).toMatchObject({
        isHired: false,
        delivered: 0,
    });
    expect(world.get(UpgradesTrait)?.steps).toEqual({});
}, 120_000);

it("starts a new farm with every enemy standing and no group cleared", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    markEnemyFallen(authority, world, { group: "yard", id: "first" });
    markEnemyGroupCleared(authority, world, "yard");

    await startNewFarm(yard);

    expect(isEnemyGroupCleared(world, "yard")).toBe(false);
    expect(isEnemyFallen(world, "yard", "first")).toBe(false);
}, 120_000);

it("starts a new farm on the glade, at its waking place, with the axe in its stump, no oak felled and no sword", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await growFarm(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, AxePulledTrait, { isPulled: true });
    setTrait(authority, world, FelledOaksTrait, { count: 3 });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    await standAt(yard, [6, 0, 4]);
    setTimeOfDay(authority, 22);
    stepSeconds(yard.farm, 0.1);
    readRecord(yard.session);

    writeCommand(authority, yard.player, {
        command: newFarm.commands.start,
        payload: {},
    });
    stepSeconds(yard.farm, 0.05);

    //  The page's switch follows the request, as a road's does.
    expect(world.get(FarmMapTrait)?.requested).toBe(FarmMap.Glade);
    await yard.farm.unmount();
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(glade, 0.5);
    await act(async () => undefined);
    expect(world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Glade,
        requested: null,
    });
    expect(world.get(AxePulledTrait)?.isPulled).toBe(false);
    expect(world.get(FelledOaksTrait)?.count).toBe(0);
    expect(isSwordCrafted(world)).toBe(false);
    expect(world.get(GuideTrait)?.step).toBe(GuideStep.PullAxe);
    const character =
        findCharacter(world, yard.player) ??
        expect.unreachable("no character on the glade");
    const at = readPosition(character);
    const [x, , z] = gladePlaces.start.position;
    expect([at.x, at.z]).toEqual([expect.closeTo(x, 1), expect.closeTo(z, 1)]);
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 1);
}, 120_000);

/** The glade's waking place, east and south, to the metre. */
const readGladeStart = () => {
    const [x, , z] = gladePlaces.start.position;
    return [expect.closeTo(x, 0), expect.closeTo(z, 0)];
};

it("starts a new farm on the glade over a far place and a late hour at the glade's waking place, in the morning", async ({
    scene,
}) => {
    const yard = await openNewGlade(scene);
    const { world } = yard.farm;
    const far = findCharacter(world, yard.player);
    if (!far) throw new Error("no character on the glade");
    teleport(requireAuthority(world), far, {
        position: { x: 0, y: gladePlaces.roadArrival[1], z: -9.4 },
        keepVelocity: false,
    });
    setTimeOfDay(requireAuthority(world), 22);
    stepSeconds(yard.farm, 0.5);
    //  What a write keeps for the player's place, as the page saves it.
    readRecord(yard.session);

    await startNewFarm(yard);

    const character =
        findCharacter(world, yard.player) ??
        expect.unreachable("no character on the glade");
    const at = readPosition(character);
    expect([at.x, at.z]).toEqual(readGladeStart());
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 1);
}, 120_000);

it("holds the glade's clock at the wake hour, so the farm's first day starts as the player arrives", async ({
    scene,
}) => {
    const yard = await openNewGlade(scene);
    const { world } = yard.farm;
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 1);
    //  A minute of the lessons: over an hour of the farm's day.
    stepSeconds(yard.farm, 60);
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 1);
    const authority = requireAuthority(world);
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    setTrait(authority, world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    setTrait(authority, world, DummyTrainingTrait, { isDodgeLanded: true });
    const character =
        findCharacter(world, yard.player) ??
        expect.unreachable("no character on the glade");

    const farm = await walkRoad(
        scene,
        { ...yard, character },
        onRoad(FarmMap.Glade, FarmMap.Farm),
    );

    expect(farm.map).toBe(FarmMap.Farm);
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 1);
    expect(world.get(FarmCalendarTrait)?.day).toBe(0);
    //  On the farm the clock runs.
    stepSeconds(farm.farm, 10);
    expect(findTimeOfDay(world)).toBeGreaterThan(wakeHour + 0.1);
}, 120_000);

it("keeps a farm under way's place and hour on a load", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    const place: Position = [6, 0, 4];
    await standAt(yard, place);
    setTimeOfDay(requireAuthority(world), 20.5);
    stepSeconds(yard.farm, 0.1);
    const before = readPosition(yard.character);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const back = await openResumedFarm(scene, record);
    expect(back.map).toBe(FarmMap.Farm);
    const at = readPosition(back.character);
    expect([at.x, at.z]).toEqual([
        expect.closeTo(before.x, 0),
        expect.closeTo(before.z, 0),
    ]);
    expect(findTimeOfDay(back.farm.world)).toBeCloseTo(20.5, 0);
}, 120_000);

it("starts a new farm with the character's health whole and no goods waiting in the town parcel", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const maximum = yard.character.get(HealthTrait)?.maximum ?? 0;
    setTrait(authority, yard.character, HealthTrait, { current: maximum / 2 });
    addOrSetTrait(authority, yard.player, TownParcelTrait, {
        goods: [{ item: FarmItem.Wheat, count: 3 }],
    });

    await startNewFarm(yard);

    const character =
        findCharacter(world, yard.player) ??
        expect.unreachable("no character after the new farm");
    expect(character.get(HealthTrait)?.current).toBe(maximum);
    expect(yard.player.get(TownParcelTrait)?.goods).toEqual([]);
}, 120_000);

it("starts a new farm from a farm whose lane is held at the glade's waking place, not at the lane's respawn", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, undefined, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = yard.farm;
    await standAt(yard, [6, 0, 4]);
    expect(readRespawnPoint(yard.player)).not.toBeNull();

    writeCommand(requireAuthority(world), yard.player, {
        command: newFarm.commands.start,
        payload: {},
    });
    //  A page mounts the glade a frame or more after the command, and its
    //  spawn stands the farmer on any point the player holds then.
    stepSeconds(yard.farm, 0.5);
    expect(readRespawnPoint(yard.player)).toBeNull();
    await yard.farm.unmount();
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(glade, 0.5);
    await act(async () => undefined);
    const character =
        findCharacter(world, yard.player) ??
        expect.unreachable("no character on the glade");
    const at = readPosition(character);
    expect([at.x, at.z]).toEqual(readGladeStart());
}, 120_000);
