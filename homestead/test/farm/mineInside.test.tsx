import { expect } from "vitest";
import {
    requireAuthority,
    emitEvent,
    hasTrait,
    holdInput,
    InactiveTrait,
    InteractedEvent,
    InteractTrait,
    setTrait,
    stepSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { countItem } from "@spawnite/engine/inventory";
import type { Position } from "@spawnite/engine";
import {
    GatherableMachine,
    GatherableTrait,
} from "../../src/kits/diorama-village";
import {
    goalChapters,
    readChapterPips,
    readMineFacts,
} from "../../src/farm/goalPlate";
import {
    findPictureWaypoint,
    GuideStep,
    readRoadOffset,
} from "../../src/farm/guide";
import { readGuideMarkerHeight } from "../../src/farm/FirstGuide";
import { isMarkerOverCharacter } from "../../src/farm/prompt";
import { standGuideAt } from "./guideYard";
import { FarmItem } from "../../src/farm/items";
import {
    FarmMap,
    FarmMapTrait,
    readArrival,
    RoadTrait,
} from "../../src/farm/maps";
import { isWorkingsMined, MineMilestoneTrait } from "../../src/farm/mine";
import {
    MineCacheTrait,
    MineRubbleTrait,
    rubbleRules,
} from "../../src/farm/mineInside";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import { leaveMap, type SavedLand } from "../../src/farm/save";
import {
    mineInsidePlaces,
    readRoomPoint,
    workingsSpots,
} from "../../src/maps/mineInsidePlaces";
import { mineMouths } from "../../src/maps/minePlaces";
import {
    findLandOwner,
    give,
    it,
    openResumedFarm,
    press,
    readCoins,
    readRecord,
    standAt,
    swingSeconds,
} from "./farmyard";
import {
    followSwitch,
    openMine,
    openMouth,
    readGroundDistance,
    standing,
    walkIn,
    type MineYard,
} from "./mineYard";
import { findMouth, isMouthOpen, mouthRules } from "../../src/farm/mineDoors";

//  Map 5, the mine's inside behind the mountainside's mouths: the main
//  mouth paid open, the walk in and out through its door, the workings'
//  rubble and cache, the chapter's second pip, and the inside's part of
//  the land save, whose loads finish a crossing and stand the farmer at
//  a room's landing.

type InsideYard = MineYard;

/** Pays the main mouth's stages from its yard. */
const openMainMouth = (yard: InsideYard) => openMouth(yard, MineDoor.Main);

const workingsDoor = mineInsidePlaces.rooms[MineRoom.Workings];

it("keeps the main mouth boarded until its two stages are paid, then walks in through it to the workings' landing and out to its mouth", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await standAt(yard, standing(mineMouths[MineDoor.Main].threshold));
    expect(yard.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);

    await openMainMouth(yard);
    expect(isMouthOpen(yard.farm.world, MineDoor.Main)).toBe(true);
    expect(isMouthOpen(yard.farm.world, MineDoor.West)).toBe(false);
    expect(readCoins(yard)).toBe(0);
    expect(yard.farm.world.get(FarmMapTrait)?.opened).toContain(
        FarmMap.MineInside,
    );

    const inside = await walkIn(scene, yard, MineDoor.Main);
    expect(inside.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.MineInside,
        door: MineDoor.Main,
    });
    expect(readArrival(inside.farm.world, FarmMap.MineInside)).toEqual(
        workingsDoor.landing,
    );

    await standAt(inside, standing(workingsDoor.door));
    const out = await followSwitch(scene, inside);
    //  A headless mount keeps the character where it stood, as the maps'
    //  own walks note, so the arrival is read where the scene spawns it.
    expect(out.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
    expect(readArrival(out.farm.world, FarmMap.Mine)).toEqual(
        mineMouths[MineDoor.Main].end,
    );
}, 120_000);

it("takes a farmer who walks straight south from the workings' landing out through its door, past no post", async ({
    scene,
}) => {
    const mine = await openMine(scene);
    await openMainMouth(mine);
    const inside = await walkIn(scene, mine, MineDoor.Main);
    await standAt(inside, standing(workingsDoor.landing.position));
    expect(inside.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.MineInside);

    //  S, under the camera's heading: south, back out the tunnel.
    holdInput(inside.farm, characters.inputs.move, { x: 0, y: -1 });
    stepSeconds(inside.farm, 3);
    holdInput(inside.farm, characters.inputs.move, { x: 0, y: 0 });
    expect(inside.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
}, 120_000);

/** Pays `door`'s mouth open from where the issue's player stands, inside
 *  the door's reach, the doors armed first as the walk up the yard arms
 *  them. */
async function payFromThreshold(yard: InsideYard, door: MineDoor) {
    const rules = mouthRules[door];
    const mouth = findMouth(yard.farm.world, door);
    if (!rules || !mouth) throw new Error(`no ${door} mouth`);
    stepSeconds(yard.farm, 1);
    give(yard, rules.cost.items, rules.cost.coins);
    const [x, y, z] = mineMouths[door].threshold;
    await standAt(yard, [x, y + 0.5, z + 0.6]);
    for (let stage = 0; stage < rules.buildStages; stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        press(yard, mouth);
    }
    stepSeconds(yard.farm, swingSeconds);
    expect(isMouthOpen(yard.farm.world, door)).toBe(true);
}

it.for([MineDoor.West, MineDoor.Main, MineDoor.Ledge])(
    "keeps the player who opened the %s mouth from against it before the doorway while they stand, then takes them in at their first move toward it",
    { timeout: 120_000 },
    async (door, { scene }) => {
        const yard = await openMine(scene);
        await payFromThreshold(yard, door);
        stepSeconds(yard.farm, 2);
        expect(yard.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);

        //  W, under the camera's heading: north, into the mountain.
        holdInput(yard.farm, characters.inputs.move, { x: 0, y: 1 });
        stepSeconds(yard.farm, 0.2);
        holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
        expect(yard.farm.world.get(FarmMapTrait)).toMatchObject({
            map: FarmMap.MineInside,
            door,
        });

        //  The arrival stands them at the room's landing, off its door.
        const inside = await followSwitch(scene, yard);
        stepSeconds(inside.farm, 2);
        expect(inside.farm.world.get(FarmMapTrait)?.map).toBe(
            FarmMap.MineInside,
        );
    },
);

it("keeps the player who opened a mouth from against it on the mountainside as they walk away from it, or along its face", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await payFromThreshold(yard, MineDoor.Main);
    for (const move of [
        { x: 1, y: 0 },
        { x: 0, y: -1 },
    ]) {
        holdInput(yard.farm, characters.inputs.move, move);
        stepSeconds(yard.farm, 0.2);
        expect(yard.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
    }
}, 60_000);

it("takes the mountainside's presses out of play on the step its door is taken, so a swing under way lands nothing the save no longer reads", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const { world } = yard.farm;
    const seam = world
        .query(GatherableTrait)
        .filter(
            (entity) =>
                entity.get(GatherableTrait)?.item === FarmItem.CopperOre,
        )
        .sort(
            (a, b) =>
                readGroundDistance(a, mineMouths[MineDoor.Main].end.position) -
                readGroundDistance(b, mineMouths[MineDoor.Main].end.position),
        )[0];
    if (!seam) throw new Error("no mouth seam");
    expect(hasTrait(seam, InactiveTrait)).toBe(false);

    await standAt(yard, standing(mineMouths[MineDoor.Main].threshold));

    expect(world.get(FarmMapTrait)?.map).toBe(FarmMap.MineInside);
    expect(hasTrait(seam, InactiveTrait)).toBe(true);
    const pressable = world
        .query(InteractTrait)
        .filter((entity) => !hasTrait(entity, InactiveTrait));
    expect(pressable).toEqual([]);
}, 60_000);

it("keeps the copper goal's picture off the farmer in line with the workings' door from its landing and the first steps in, and shows it once they walk clear", async ({
    scene,
}) => {
    const mine = await openMine(scene);
    await openMainMouth(mine);
    const inside = await walkIn(scene, mine, MineDoor.Main);
    await standGuideAt(inside, GuideStep.MineCopper);
    const { world } = inside.farm;
    //  In line with the door, where the landing stood before it moved
    //  aside of the way Isla comes in.
    const [x] = workingsDoor.door;
    const [, y, z] = standing(workingsDoor.landing.position);
    const isPictureOver = async (north: number) => {
        await standAt(inside, [x, y, z - north]);
        const target = findPictureWaypoint(world)?.entity;
        expect(target?.get(RoadTrait)?.to).toBe(FarmMap.Mine);
        const offset =
            readRoadOffset(world, target) ?? expect.unreachable("no road");
        return isMarkerOverCharacter(
            offset,
            readGuideMarkerHeight(GuideStep.MineCopper),
        );
    };
    expect(await isPictureOver(0)).toBe(true);
    expect(await isPictureOver(2)).toBe(true);
    expect(await isPictureOver(3)).toBe(false);
}, 120_000);

it("prices each mouth as the design's table does: the main two stages, the west and the ledge's three", () => {
    expect(mouthRules).toEqual({
        [MineDoor.Main]: {
            cost: {
                coins: 150,
                items: { [FarmItem.Wood]: 8, [FarmItem.Stone]: 4 },
            },
            buildStages: 2,
        },
        [MineDoor.West]: {
            cost: {
                coins: 300,
                items: { [FarmItem.Wood]: 12, [FarmItem.Stone]: 9 },
            },
            buildStages: 3,
        },
        [MineDoor.Ledge]: {
            cost: {
                coins: 450,
                items: { [FarmItem.Wood]: 15, [FarmItem.Stone]: 12 },
            },
            buildStages: 3,
        },
    });
});

it("clears the rubble in three swings and pays the alcove's 200 coins once, across a reload", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    const { world } = inside.farm;
    const rubble = world.query(MineRubbleTrait)[0];
    const cache = world.query(MineCacheTrait)[0];
    if (!rubble || !cache) throw new Error("no rubble or cache");

    //  The cache lies within a press's reach of the lane through the
    //  rock: it offers no press, and one sent at it pays nothing, until
    //  the rubble clears.
    await standAt(inside, standing(readRoomPoint(MineRoom.Workings, [2, 6])));
    expect(cache.has(InteractTrait)).toBe(false);
    emitEvent(
        requireAuthority(world),
        InteractedEvent,
        { by: inside.character },
        { entity: cache },
    );
    stepSeconds(inside.farm, 0.1);
    expect(readCoins(inside)).toBe(0);
    expect(cache.get(MineCacheTrait)?.isClaimed).toBe(false);
    await standAt(
        inside,
        standing(readRoomPoint(MineRoom.Workings, workingsSpots.rubble.stance)),
    );
    for (let swing = 0; swing < rubbleRules.hits; swing += 1) {
        expect(rubble.get(MineRubbleTrait)?.isCleared).toBe(false);
        stepSeconds(inside.farm, swingSeconds);
        press(inside, rubble);
    }
    expect(rubble.get(MineRubbleTrait)).toMatchObject({
        hits: rubbleRules.hits,
        isCleared: true,
    });

    await standAt(
        inside,
        standing(readRoomPoint(MineRoom.Workings, workingsSpots.cache.stance)),
    );
    expect(cache.has(InteractTrait)).toBe(true);
    press(inside, cache);
    expect(readCoins(inside)).toBe(rubbleRules.cacheCoins);
    press(inside, cache);
    expect(readCoins(inside)).toBe(rubbleRules.cacheCoins);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.maps[FarmMap.MineInside]?.inside).toMatchObject({
        room: MineRoom.Workings,
        door: null,
        rubble: expect.arrayContaining([
            { at: workingsSpots.rubble.id, hits: 3, isCleared: true },
        ]),
        caches: expect.arrayContaining([
            { at: workingsSpots.cache.id, isOpened: true, isClaimed: true },
        ]),
    });

    const loaded = await openResumedFarm(scene, record);
    expect(loaded.map).toBe(FarmMap.MineInside);
    const kept = loaded.farm.world.query(MineCacheTrait)[0];
    if (!kept) throw new Error("no cache after the load");
    expect(kept.get(MineCacheTrait)?.isClaimed).toBe(true);
    const coins = readCoins(loaded);
    await standAt(
        loaded,
        standing(readRoomPoint(MineRoom.Workings, workingsSpots.cache.stance)),
    );
    press(loaded, kept);
    expect(readCoins(loaded)).toBe(coins);
}, 120_000);

it("loads inside the room the save names, where the character stood", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    const place = readRoomPoint(MineRoom.Workings, [12, 2]);
    await standAt(inside, standing(place));
    const record = readRecord(inside.session);
    await inside.farm.unmount();

    const loaded = await openResumedFarm(scene, record);
    expect(loaded.map).toBe(FarmMap.MineInside);
    expect(readGroundDistance(loaded.character, place)).toBeLessThan(0.3);
}, 120_000);

/** The record a save reads with the farmer standing at `position` by
 *  the workings' main door, the door held unarmed so it takes nobody. */
async function readSaveOnDoor(yard: InsideYard, position: Position) {
    const door = yard.farm.world
        .query(RoadTrait)
        .find((road) => road.get(RoadTrait)?.door === MineDoor.Main);
    if (!door) throw new Error("no main door inside");
    setTrait(requireAuthority(yard.farm.world), door, RoadTrait, {
        isArmed: false,
    });
    await standAt(yard, position);
    return readRecord(yard.session);
}

it("loads on a threshold at the door's landing, facing in, and crosses once the farmer steps back on", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    //  Just outside the trigger's reach, as the door counts it, a save
    //  names no threshold.
    const [doorX, doorY, doorZ] = workingsDoor.door;
    const outside = await readSaveOnDoor(inside, [
        doorX,
        doorY + 0.5,
        doorZ - 1.6,
    ]);
    const outsideLand = findLandOwner(outside)?.state as SavedLand | undefined;
    expect(outsideLand?.threshold).toBeNull();
    //  A save read with the farmer on the threshold, as a load that stood
    //  them there leaves them before the door counts: the door is held
    //  unarmed so standing on it crosses nothing.
    const record = await readSaveOnDoor(inside, standing(workingsDoor.door));
    const onLand = findLandOwner(record)?.state as SavedLand | undefined;
    expect(onLand?.threshold).toBe(MineDoor.Main);
    await inside.farm.unmount();

    const loaded = await openResumedFarm(scene, record);
    expect(loaded.map).toBe(FarmMap.MineInside);
    stepSeconds(loaded.farm, 1);
    expect(loaded.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.MineInside);
    expect(
        readGroundDistance(loaded.character, workingsDoor.landing.position),
    ).toBeLessThan(0.3);
    const turn = loaded.character.get(TransformTrait)?.rotation;
    expect(Math.abs(turn?.y ?? 1)).toBeLessThan(0.01);

    await standAt(loaded, standing(workingsDoor.door));
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Mine,
        door: MineDoor.Main,
    });
}, 120_000);

it("takes a farmer a load stood just off a door through it as they first walk on", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    const [x, y, z] = workingsDoor.door;
    await standAt(inside, [x, y + 0.5, z - 1.65]);
    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const saved = findLandOwner(record)?.state as SavedLand | undefined;
    expect(saved?.threshold).toBeNull();

    const loaded = await openResumedFarm(scene, record);
    //  The player walks onto the door at once, as the load settles.
    await standAt(loaded, standing(workingsDoor.door));
    stepSeconds(loaded.farm, 1);
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Mine,
        door: MineDoor.Main,
    });
}, 120_000);

it("takes a farmer a load stood just off a shut mouth, who walked onto it as the load settled, in at their first move once they pay it open", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    const [x, y, z] = mineMouths[MineDoor.West].threshold;
    await standAt(yard, [x, y + 0.5, z + 1.65]);
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const saved = findLandOwner(record)?.state as SavedLand | undefined;
    expect(saved?.threshold).toBeNull();

    const loaded = await openResumedFarm(scene, record);
    expect(loaded.map).toBe(FarmMap.Mine);
    //  The player walks onto the shut door at once, as the load settles.
    await standAt(loaded, [x, y + 0.5, z + 0.6]);
    const rules = mouthRules[MineDoor.West];
    const mouth = findMouth(loaded.farm.world, MineDoor.West);
    if (!rules || !mouth) throw new Error("no west mouth");
    give(loaded, rules.cost.items, rules.cost.coins);
    for (let stage = 0; stage < rules.buildStages; stage += 1) {
        stepSeconds(loaded.farm, swingSeconds);
        press(loaded, mouth);
    }
    stepSeconds(loaded.farm, swingSeconds + 1);
    expect(loaded.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);

    holdInput(loaded.farm, characters.inputs.move, { x: 0, y: 1 });
    stepSeconds(loaded.farm, 0.2);
    holdInput(loaded.farm, characters.inputs.move, { x: 0, y: 0 });
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.MineInside,
        door: MineDoor.West,
    });
}, 120_000);

it("takes a left map's presses out of play after a jump that leaves it with no road", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    const { world } = yard.farm;
    leaveMap(requireAuthority(world), world, {
        to: FarmMap.Harbour,
        arrival: { position: [0, 2, 0], facing: 0 },
    });
    stepSeconds(yard.farm, 0.1);
    const pressable = world
        .query(InteractTrait)
        .filter((entity) => !hasTrait(entity, InactiveTrait));
    expect(pressable).toEqual([]);
}, 60_000);

it("finishes a crossing a save caught under way, the farmer arriving at the room's landing", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    await standAt(yard, standing(mineMouths[MineDoor.Main].threshold));
    expect(yard.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.MineInside,
        requested: FarmMap.MineInside,
        door: MineDoor.Main,
    });
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.map).toBe(FarmMap.MineInside);
    expect(land.maps[FarmMap.MineInside]?.inside?.door).toBe(MineDoor.Main);

    const loaded = await openResumedFarm(scene, record);
    expect(loaded.map).toBe(FarmMap.MineInside);
    //  The load finishes the crossing: the inside's scene spawns the
    //  farmer at the door's far end, which a page stands them at; a
    //  headless mount keeps the engine's kept place, as the maps' own
    //  walks note, so the arrival is read where the scene spawns it.
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        from: FarmMap.Mine,
        door: MineDoor.Main,
    });
    expect(readArrival(loaded.farm.world, FarmMap.MineInside)).toEqual(
        workingsDoor.landing,
    );

    const after = findLandOwner(readRecord(loaded.session))?.state as SavedLand;
    expect(after.maps[FarmMap.MineInside]?.inside?.door).toBeNull();
}, 120_000);

it("finishes a crossing out a save caught under way, the farmer arriving before the main mouth", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    await standAt(inside, standing(workingsDoor.door));
    expect(inside.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.Mine,
        requested: FarmMap.Mine,
        door: MineDoor.Main,
    });
    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const land = findLandOwner(record)?.state as SavedLand;
    expect(land.map).toBe(FarmMap.Mine);
    expect(land.maps[FarmMap.MineInside]?.inside?.door).toBe(MineDoor.Main);

    const loaded = await openResumedFarm(scene, record);
    expect(loaded.map).toBe(FarmMap.Mine);
    expect(loaded.farm.world.get(FarmMapTrait)).toMatchObject({
        from: FarmMap.MineInside,
        door: MineDoor.Main,
    });
    expect(readArrival(loaded.farm.world, FarmMap.Mine)).toEqual(
        mineMouths[MineDoor.Main].end,
    );
}, 120_000);

it("fills the chapter's second pip once the player spends a seam in the opened workings, and keeps it through a load", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    expect(isWorkingsMined(inside.farm.world)).toBe(false);
    const [x, y, z] = readRoomPoint(
        MineRoom.Workings,
        workingsSpots.westCoal.stance,
    );
    const seam = inside.farm.world
        .query(GatherableTrait)
        .filter((entity) => entity.get(GatherableTrait)?.item === FarmItem.Coal)
        .sort(
            (a, b) =>
                readGroundDistance(a, [x, y, z]) -
                readGroundDistance(b, [x, y, z]),
        )[0];
    if (!seam) throw new Error("no coal seam");
    await standAt(inside, [x, y + 0.5, z]);
    for (let swing = 0; swing < 3; swing += 1) {
        stepSeconds(inside.farm, swingSeconds);
        press(inside, seam);
    }
    stepSeconds(inside.farm, 2);
    expect(countItem(inside.character, FarmItem.Coal)).toBeGreaterThan(0);
    expect(
        inside.farm.world.get(MineMilestoneTrait)?.firstSeams[
            MineRoom.Workings
        ],
    ).toBe(workingsSpots.westCoal.id);
    expect(isWorkingsMined(inside.farm.world)).toBe(true);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    expect(isWorkingsMined(loaded.farm.world)).toBe(true);
    const chapter = goalChapters.find(({ map }) => map === FarmMap.Mine);
    if (!chapter) throw new Error("no mine chapter");
    const pips = readChapterPips(chapter, GuideStep.MineCopper, {
        isMillBuilt: false,
        isBakeryBuilt: false,
        ...readMineFacts(loaded.farm.world),
    });
    expect(pips[1]).toBe(true);
    expect(chapter.pips[1]?.isComing).toBeUndefined();
}, 120_000);

/** The copper seam nearest the stance of the workings' `spot`. */
function findCopperSeam(
    yard: MineYard,
    spot: typeof workingsSpots.northEastCopper,
) {
    const place = readRoomPoint(MineRoom.Workings, spot.stance);
    const seam = yard.farm.world
        .query(GatherableTrait)
        .filter(
            (entity) =>
                entity.get(GatherableTrait)?.item === FarmItem.CopperOre,
        )
        .sort(
            (a, b) =>
                readGroundDistance(a, place) - readGroundDistance(b, place),
        )[0];
    if (!seam) throw new Error(`no copper seam by ${spot.id}`);
    return seam;
}

//  A seam's saved state is kept under its spot's id, never its place, so a
//  seam a layout moved keeps the id a save from before the move holds.
it("keeps a moved seam's spent state under the id a save from before the move holds, with no second record and no second yield", async ({
    scene,
}) => {
    const spot = workingsSpots.northEastCopper;
    expect(spot.id).toBe("workings-south-west-copper");
    const yard = await openMine(scene);
    await openMainMouth(yard);
    const inside = await walkIn(scene, yard, MineDoor.Main);
    const seam = findCopperSeam(inside, spot);
    await standAt(
        inside,
        standing(readRoomPoint(MineRoom.Workings, spot.stance)),
    );
    for (let swing = 0; swing < 3; swing += 1) {
        stepSeconds(inside.farm, swingSeconds);
        press(inside, seam);
    }
    stepSeconds(inside.farm, 2);
    const ore = countItem(inside.character, FarmItem.CopperOre);
    expect(ore).toBeGreaterThan(0);
    expect(GatherableMachine.read(seam).value).toBe("depleted");

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const land = findLandOwner(record)?.state as SavedLand;
    const kept = land.maps[FarmMap.MineInside]?.gatherables ?? [];
    expect(kept.filter(({ at }) => at === `node:${spot.id}`)).toEqual([
        expect.objectContaining({ state: "depleted" }),
    ]);
    const keys = kept.map(({ at }) => at);
    expect(new Set(keys).size).toBe(keys.length);

    const loaded = await openResumedFarm(scene, record);
    const reloaded = findCopperSeam(loaded, spot);
    expect(GatherableMachine.read(reloaded).value).toBe("depleted");
    await standAt(
        loaded,
        standing(readRoomPoint(MineRoom.Workings, spot.stance)),
    );
    const before = countItem(loaded.character, FarmItem.CopperOre);
    for (let swing = 0; swing < 3; swing += 1) {
        stepSeconds(loaded.farm, swingSeconds);
        press(loaded, reloaded);
    }
    stepSeconds(loaded.farm, 2);
    expect(countItem(loaded.character, FarmItem.CopperOre)).toBe(before);
}, 120_000);
