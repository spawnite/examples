import { act } from "react";
import { expect } from "vitest";
import { holdInput } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    requireAuthority,
    seedRandom,
    setTrait,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    GatherableMachine,
    GatherableTrait,
    type GatherableReward,
} from "../../src/kits/diorama-village";
import {
    goalChapters,
    readChapterPips,
    readMineFacts,
} from "../../src/farm/goalPlate";
import { GuideStep } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait, readArrival } from "../../src/farm/maps";
import { isVeinCut } from "../../src/farm/mine";
import { MineFindsTrait, shelfRules } from "../../src/farm/mineFinds";
import {
    findNodeSpot,
    geodeRules,
    MineCacheTrait,
    MineRubbleTrait,
    MineShelfTrait,
    mineSeals,
    readGeodeKey,
    isVeinWhole,
    spendVein,
    veinLoad,
} from "../../src/farm/mineInside";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import { findSale } from "../../src/farm/plot";
import { FarmCalendarTrait } from "../../src/farm/weather";
import {
    gallerySpots,
    geodeSpots,
    mineInsideFloorHeight,
    mineInsidePlaces,
    readRoomPoint,
    type MineSpot,
} from "../../src/maps/mineInsidePlaces";
import { mineMouths, minersShelfPlace } from "../../src/maps/minePlaces";
import {
    give,
    it,
    openResumedFarm,
    press,
    readCoins,
    readPosition,
    readRecord,
    standAt,
    swingSeconds,
} from "./farmyard";
import {
    followSwitch,
    openMine,
    openMouth,
    standing,
    walkIn,
    type MineYard,
} from "./mineYard";
import { ForgeTool, ForgedTrait } from "../../src/farm/forged";

//  The crystal gallery behind the mine's ledge door: the door's
//  round trip, the vein's load rolled once and fitted whole, a geode a
//  day in each room, the cracked wall's niche, the fossil shelf, and the
//  chapter's sixth pip.

const galleryDoor = mineInsidePlaces.rooms[MineRoom.Gallery];

/** Where a farmer works `spot` from, on its floor. */
const atStance = (spot: MineSpot): [number, number, number] =>
    standing(readRoomPoint(spot.room, spot.stance, spot.height));

/** The gallery, its ledge door paid open and walked through. */
async function openGallery(scene: Parameters<typeof openMine>[0]) {
    const yard = await openMine(scene);
    await openMouth(yard, MineDoor.Ledge);
    return walkIn(scene, yard, MineDoor.Ledge);
}

/** The node whose spot id or geode key is `id`, where its room stands. */
function findNode(yard: MineYard, id: string): Entity {
    const { world } = yard.farm;
    const node = world
        .query(GatherableTrait)
        .find((entity) => findNodeSpot(world, entity) === id);
    if (!node) throw new Error(`no node ${id}`);
    return node;
}

/** `times` swings at `node` from where the farmer stands. */
function swing(yard: MineYard, node: Entity, times: number) {
    for (let index = 0; index < times; index++) {
        press(yard, node);
        stepSeconds(yard.farm, swingSeconds);
    }
}

/** Fills `yard`'s bag to `free` empty slots, with no stack of the goods
 *  in `kept`: a full stack of each other good, and more wheat. */
function fillBag(yard: MineYard, free: number, kept: readonly FarmItem[] = []) {
    const authority = requireAuthority(yard.farm.world);
    for (const item of Object.values(FarmItem))
        if (!kept.includes(item))
            addItem(authority, yard.character, { item, count: 999 });
    const stacks = yard.character.get(InventoryTrait)?.stacks ?? [];
    let empty = stacks.filter((stack) => stack === null).length;
    while (empty > free) {
        addItem(authority, yard.character, {
            item: FarmItem.Wheat,
            count: 999,
        });
        empty -= 1;
    }
}

/** Takes one full stack of wheat out of `yard`'s bag. */
const freeSlot = (yard: MineYard) =>
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Wheat,
        count: 999,
    });

/** The reward `node` keeps rolled and not yet taken. */
const readPending = (node: Entity) =>
    node.get(GatherableTrait)?.pendingReward ?? null;

/** Each stack of `reward` as `yard`'s bag counts its item now. */
const countReward = (yard: MineYard, reward: GatherableReward) =>
    reward.map(({ item }) => ({
        item,
        count: countItem(yard.character, item),
    }));

/** Whether `reward` holds a ruby. */
const hasRuby = (reward: GatherableReward) =>
    reward.some(({ item }) => item === FarmItem.Ruby);

/** Swings the vein's last hit, refused, from fresh seeds of the world's
 *  stream until its roll draws a ruby, or none, as `isRuby` asks, and
 *  returns the load the vein then keeps. */
function rollVein(yard: MineYard, vein: Entity, isRuby: boolean) {
    const authority = requireAuthority(yard.farm.world);
    for (let seed = 1; seed < 100; seed++) {
        seedRandom(authority, seed);
        swing(yard, vein, 1);
        const pending = readPending(vein);
        expect(vein.get(GatherableTrait)?.hits).toBe(5);
        if (pending && hasRuby(pending) === isRuby) return pending;
        setTrait(authority, vein, GatherableTrait, { pendingReward: null });
    }
    throw new Error("no seed rolled the vein's load asked for");
}

/** Sets the farm's day on `yard`'s world, as the dawns that reach it. */
function setDay(yard: MineYard, day: number) {
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, FarmCalendarTrait, { day });
    stepSeconds(yard.farm, 0.1);
}

it("opens the ledge door in three stages, then walks in to the gallery's landing and out to its mouth", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMouth(yard, MineDoor.Ledge);
    const inside = await walkIn(scene, yard, MineDoor.Ledge);
    expect(inside.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.MineInside,
        door: MineDoor.Ledge,
    });
    expect(readArrival(inside.farm.world, FarmMap.MineInside)).toEqual(
        galleryDoor.landing,
    );
    await standAt(inside, standing(galleryDoor.door));
    const out = await followSwitch(scene, inside);
    expect(out.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
    expect(readArrival(out.farm.world, FarmMap.Mine)).toEqual(
        mineMouths[MineDoor.Ledge].end,
    );
}, 120_000);

/** Holds `move` on the farmer's stick until `isThere` reads its place,
 *  failing past `seconds`, and never lets it fall into the chasm. */
function walkUntil(
    yard: MineYard,
    move: { x: number; y: number },
    isThere: (at: { x: number; y: number; z: number }) => boolean,
    seconds = 8,
) {
    holdInput(yard.farm, characters.inputs.move, move);
    let at = readPosition(yard.character);
    for (let waited = 0; waited < seconds && !isThere(at); waited += 0.1) {
        stepSeconds(yard.farm, 0.1);
        at = readPosition(yard.character);
        expect(at.y, JSON.stringify(at)).toBeGreaterThan(0.8);
    }
    holdInput(yard.farm, characters.inputs.move, { x: 0, y: 0 });
    stepSeconds(yard.farm, 0.2);
    expect(isThere(at), JSON.stringify(at)).toBe(true);
}

it("walks the ring both ways by the farmer's own stick: up the west stair, along the back past the vein, down the east stair, and back", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    //  The day's geode on the east ledge's free spot, where it stands in
    //  the most of the way.
    const { world } = inside.farm;
    const finds = world.get(MineFindsTrait);
    setTrait(requireAuthority(world), world, MineFindsTrait, {
        geodes: {
            ...finds?.geodes,
            [MineRoom.Gallery]: {
                spot: gallerySpots.freeLedge.id,
                placedOnDay: world.get(FarmCalendarTrait)?.day ?? 0,
            },
        },
    });
    stepSeconds(inside.farm, 0.5);
    await act(async () => undefined);
    expect(
        findNode(
            inside,
            readGeodeKey(
                MineRoom.Gallery,
                world.get(FarmCalendarTrait)?.day ?? 0,
            ),
        ),
    ).toBeDefined();
    //  The lower floor at the west stair's foot.
    const [startX, , startZ] = readRoomPoint(MineRoom.Gallery, [3, 7]);
    await standAt(inside, [startX + 0.1, 1.5, startZ]);
    //  The ring's turns: the back ledge before the vein, the east end of
    //  it over the chasm's notch, row 2 down to the east ledge, and the
    //  east ledge's middle.
    const [, , backZ] = readRoomPoint(MineRoom.Gallery, [6, 1]);
    const [notchX, , rowTwoZ] = readRoomPoint(MineRoom.Gallery, [8, 2]);
    const [eastX] = readRoomPoint(MineRoom.Gallery, [10, 4]);
    const westX = startX + 0.1;
    const lowerZ = startZ - 0.3;
    type Leg = [
        { x: number; y: number },
        (at: { x: number; z: number }) => boolean,
    ];
    const up = { x: 0, y: 1 };
    const down = { x: 0, y: -1 };
    const east = { x: 1, y: 0 };
    const west = { x: -1, y: 0 };
    const legs: Leg[] = [
        [up, ({ z }) => z < backZ],
        [east, ({ x }) => x > notchX],
        [down, ({ z }) => z > rowTwoZ],
        [east, ({ x }) => x > eastX - 0.1],
        [down, ({ z }) => z > lowerZ],
        //  And back the other way.
        [up, ({ z }) => z < rowTwoZ],
        [west, ({ x }) => x < notchX],
        [up, ({ z }) => z < backZ],
        [west, ({ x }) => x < westX + 0.1],
        [down, ({ z }) => z > lowerZ],
    ];
    let ledge = false;
    for (const [move, isThere] of legs) {
        walkUntil(inside, move, (at) => {
            if (at.y > mineInsideFloorHeight + 0.8) ledge = true;
            return isThere(at);
        });
    }
    expect(ledge).toBe(true);
    expect(readPosition(inside.character).y).toBeLessThan(
        mineInsideFloorHeight + 0.3,
    );
}, 180_000);

it("cuts the vein out in six hits for its load, keeps it spent through a reload, regrows it at the next dawn, and fills the sixth pip", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const { world } = inside.farm;
    const vein = findNode(inside, gallerySpots.vein.id);
    await standAt(inside, atStance(gallerySpots.vein));
    expect(isVeinWhole(world)).toBe(true);
    swing(inside, vein, 6);
    expect(GatherableMachine.read(vein).value).toBe("depleted");
    expect(isVeinWhole(world)).toBe(false);
    expect(countItem(inside.character, FarmItem.CopperOre)).toBe(
        veinLoad.copperOre,
    );
    expect(countItem(inside.character, FarmItem.Amethyst)).toBe(
        veinLoad.amethyst,
    );
    expect(countItem(inside.character, FarmItem.Ruby)).toBeLessThanOrEqual(1);
    expect(readPending(vein)).toBeNull();
    expect(isVeinCut(world)).toBe(true);
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    expect(world.get(MineFindsTrait)?.veinSpentOnDay).toBe(day);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    const kept = findNode(loaded, gallerySpots.vein.id);
    stepSeconds(loaded.farm, 1);
    expect(GatherableMachine.read(kept).value).toBe("depleted");
    expect(isVeinWhole(loaded.farm.world)).toBe(false);
    expect(isVeinCut(loaded.farm.world)).toBe(true);
    const chapter = goalChapters.find(({ map }) => map === FarmMap.Mine);
    if (!chapter) throw new Error("no mine chapter");
    const pips = readChapterPips(chapter, GuideStep.MineCopper, {
        isMillBuilt: false,
        isBakeryBuilt: false,
        ...readMineFacts(loaded.farm.world),
    });
    expect(pips[5]).toBe(true);

    //  Three dawns later it stands whole once.
    setDay(loaded, day + 3);
    expect(GatherableMachine.read(kept).value).toBe("whole");
    expect(isVeinWhole(loaded.farm.world)).toBe(true);
    expect(kept.get(GatherableTrait)?.hits).toBe(0);
}, 180_000);

it("spends a vein cut partway, with a rolled load, as its last swing leaves it, through a same-day reload and back whole at the next dawn", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const { world } = inside.farm;
    const vein = findNode(inside, gallerySpots.vein.id);
    await standAt(inside, atStance(gallerySpots.vein));
    swing(inside, vein, 5);
    fillBag(inside, 0, [FarmItem.CopperOre, FarmItem.Amethyst, FarmItem.Ruby]);
    rollVein(inside, vein, false);
    expect(readPending(vein)).not.toBeNull();
    expect(spendVein(requireAuthority(world), world)).toBe(true);
    stepSeconds(inside.farm, 0.1);
    expect(GatherableMachine.read(vein).value).toBe("depleted");
    expect(vein.get(GatherableTrait)?.hits).toBe(0);
    expect(readPending(vein)).toBeNull();
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    expect(world.get(MineFindsTrait)?.veinSpentOnDay).toBe(day);
    expect(spendVein(requireAuthority(world), world)).toBe(false);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    const kept = findNode(loaded, gallerySpots.vein.id);
    stepSeconds(loaded.farm, 1);
    expect(isVeinWhole(loaded.farm.world)).toBe(false);
    setDay(loaded, day + 1);
    expect(isVeinWhole(loaded.farm.world)).toBe(true);
    expect(kept.get(GatherableTrait)?.hits).toBe(0);
}, 180_000);

it("keeps a vein cut partway its swings over a dawn", async ({ scene }) => {
    const inside = await openGallery(scene);
    const vein = findNode(inside, gallerySpots.vein.id);
    await standAt(inside, atStance(gallerySpots.vein));
    swing(inside, vein, 3);
    expect(vein.get(GatherableTrait)?.hits).toBe(3);
    setDay(inside, (inside.farm.world.get(FarmCalendarTrait)?.day ?? 0) + 1);
    expect(vein.get(GatherableTrait)?.hits).toBe(3);
    expect(GatherableMachine.read(vein).value).toBe("whole");
    expect(isVeinWhole(inside.farm.world)).toBe(true);
}, 120_000);

it("refuses a vein whose load drew a ruby with two free slots and no stack to take any of it, keeps that load through a reload, and pays it exactly once a third slot is free", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const goods = [FarmItem.CopperOre, FarmItem.Amethyst, FarmItem.Ruby];
    //  Rolled with no room at all, so a roll without a ruby is refused
    //  too, then tried again with two slots free.
    fillBag(inside, 0, goods);
    const vein = findNode(inside, gallerySpots.vein.id);
    await standAt(inside, atStance(gallerySpots.vein));
    swing(inside, vein, 5);
    //  The load the last swing's first try draws, a ruby among it.
    const load = rollVein(inside, vein, true);
    expect(load).toEqual([
        { item: FarmItem.CopperOre, count: veinLoad.copperOre },
        { item: FarmItem.Amethyst, count: veinLoad.amethyst },
        { item: FarmItem.Ruby, count: 1 },
    ]);
    freeSlot(inside);
    freeSlot(inside);
    swing(inside, vein, 1);
    expect(readPending(vein)).toEqual(load);
    expect(GatherableMachine.read(vein).value).toBe("whole");
    expect(vein.get(GatherableTrait)?.hits).toBe(5);
    expect(readPending(vein)).toEqual(load);
    expect(countReward(inside, load)).toEqual(
        load.map(({ item }) => ({ item, count: 0 })),
    );

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    const kept = findNode(loaded, gallerySpots.vein.id);
    expect(readPending(kept)).toEqual(load);
    expect(kept.get(GatherableTrait)?.hits).toBe(5);
    freeSlot(loaded);
    await standAt(loaded, atStance(gallerySpots.vein));
    swing(loaded, kept, 1);
    expect(GatherableMachine.read(kept).value).toBe("depleted");
    expect(countReward(loaded, load)).toEqual(load);
    expect(readPending(kept)).toBeNull();
}, 180_000);

it("refuses the vein's load of two goods with one free slot, and rolls it once whatever the tries", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    fillBag(inside, 1, [FarmItem.CopperOre, FarmItem.Amethyst, FarmItem.Ruby]);
    const vein = findNode(inside, gallerySpots.vein.id);
    await standAt(inside, atStance(gallerySpots.vein));
    swing(inside, vein, 5);
    //  A load of two goods alone, no ruby drawn.
    const rolled = rollVein(inside, vein, false);
    expect(rolled).toEqual([
        { item: FarmItem.CopperOre, count: veinLoad.copperOre },
        { item: FarmItem.Amethyst, count: veinLoad.amethyst },
    ]);
    expect(GatherableMachine.read(vein).value).toBe("whole");
    for (let tries = 0; tries < 3; tries++) swing(inside, vein, 1);
    expect(readPending(vein)).toEqual(rolled);
    expect(countItem(inside.character, FarmItem.CopperOre)).toBe(0);
}, 120_000);

it("refuses a geode with no free slot, keeps its find, and cracks it once a slot is free", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const { world } = inside.farm;
    const geode = world.get(MineFindsTrait)?.geodes[MineRoom.Gallery];
    if (!geode) throw new Error("no geode in the gallery");
    const spot = geodeSpots[MineRoom.Gallery].find(
        ({ id }) => id === geode.spot,
    );
    if (!spot) throw new Error("no geode spot");
    const node = findNode(
        inside,
        readGeodeKey(MineRoom.Gallery, geode.placedOnDay),
    );
    fillBag(inside, 0);
    await standAt(inside, atStance(spot));
    swing(inside, node, geodeRules.hits);
    const find = readPending(node);
    expect(find).not.toBeNull();
    expect(GatherableMachine.read(node).value).toBe("whole");
    freeSlot(inside);
    for (const { item } of find ?? [])
        removeItem(requireAuthority(world), inside.character, {
            item,
            count: 999,
        });
    swing(inside, node, 1);
    expect(GatherableMachine.read(node).value).toBe("depleted");
    for (const { item, count } of find ?? [])
        expect(countItem(inside.character, item)).toBe(count);
}, 120_000);

it("keeps a geode a forged pickaxe's one swing found with no room through a dawn, away and a reload, and pays that find once there is room", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const { world } = inside.farm;
    setTrait(requireAuthority(world), world, ForgedTrait, {
        tools: [ForgeTool.Pickaxe],
    });
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    const geode = world.get(MineFindsTrait)?.geodes[MineRoom.Gallery];
    if (!geode) throw new Error("no geode in the gallery");
    const spot = geodeSpots[MineRoom.Gallery].find(
        ({ id }) => id === geode.spot,
    );
    if (!spot) throw new Error("no geode spot");
    const key = readGeodeKey(MineRoom.Gallery, geode.placedOnDay);
    fillBag(inside, 0);
    await standAt(inside, atStance(spot));
    swing(inside, findNode(inside, key), 1);
    const find = readPending(findNode(inside, key));
    expect(find).not.toBeNull();
    expect(findNode(inside, key).get(GatherableTrait)?.hits).toBe(0);

    //  Out to the mountainside, a dawn there, then back in after a load.
    await standAt(
        inside,
        standing(mineInsidePlaces.rooms[MineRoom.Gallery].door),
    );
    const out = await followSwitch(scene, inside);
    setDay(out, day + 1);
    expect(
        out.farm.world.get(MineFindsTrait)?.geodes[MineRoom.Gallery],
    ).toMatchObject({ spot: geode.spot, placedOnDay: geode.placedOnDay });
    const record = readRecord(out.session);
    await out.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    const back = await walkIn(scene, loaded, MineDoor.Ledge);
    const kept = findNode(back, key);
    expect(readPending(kept)).toEqual(find);
    freeSlot(back);
    for (const { item } of find ?? [])
        removeItem(requireAuthority(back.farm.world), back.character, {
            item,
            count: 999,
        });
    await standAt(back, atStance(spot));
    swing(back, kept, 1);
    expect(GatherableMachine.read(kept).value).toBe("depleted");
    for (const { item, count } of find ?? [])
        expect(countItem(back.character, item)).toBe(count);
}, 180_000);

it("lays one geode a day in each room, keeps a spent one spent through a reload, keeps one cut partway over a dawn, and lands missed dawns as one", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const { world } = inside.farm;
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    const geodes = world.get(MineFindsTrait)?.geodes ?? {};
    for (const room of Object.values(MineRoom))
        expect(geodes[room]?.placedOnDay, room).toBe(day);
    const placed = geodes[MineRoom.Gallery];
    if (!placed) throw new Error("no geode in the gallery");
    const spot = geodeSpots[MineRoom.Gallery].find(
        ({ id }) => id === placed.spot,
    );
    if (!spot) throw new Error("no geode spot");
    const key = readGeodeKey(MineRoom.Gallery, day);
    await standAt(inside, atStance(spot));
    //  Cut partway, over a dawn: it keeps its spot and its swing.
    swing(inside, findNode(inside, key), 1);
    setDay(inside, day + 1);
    expect(world.get(MineFindsTrait)?.geodes[MineRoom.Gallery]).toEqual({
        ...placed,
        keptOnDay: day + 1,
    });
    expect(findNode(inside, key).get(GatherableTrait)?.hits).toBe(1);
    //  Spent, it stays spent through a reload: a reload makes no dawn.
    swing(inside, findNode(inside, key), 1);
    expect(GatherableMachine.read(findNode(inside, key)).value).toBe(
        "depleted",
    );
    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    stepSeconds(loaded.farm, 1);
    expect(loaded.farm.world.get(MineFindsTrait)?.geodes).toEqual(
        world.get(MineFindsTrait)?.geodes,
    );
    expect(GatherableMachine.read(findNode(loaded, key)).value).toBe(
        "depleted",
    );
    //  Five dawns later each room holds one geode, today's.
    setDay(loaded, day + 6);
    const later = loaded.farm.world.get(MineFindsTrait)?.geodes ?? {};
    for (const room of Object.values(MineRoom))
        expect(later[room]?.placedOnDay, room).toBe(day + 6);
    const fresh = findNode(loaded, readGeodeKey(MineRoom.Gallery, day + 6));
    expect(GatherableMachine.read(fresh).value).toBe("whole");
    expect(fresh.get(GatherableTrait)?.hits).toBe(0);
}, 180_000);

it("clears the cracked wall in four swings and pays the niche's fossil and 150 coins once", async ({
    scene,
}) => {
    const inside = await openGallery(scene);
    const { world } = inside.farm;
    const seal = mineSeals.find(
        ({ spot }) => spot.id === gallerySpots.crackedWall.id,
    );
    expect(seal?.hits).toBe(4);
    const wall = world
        .query(MineRubbleTrait)
        .find(
            (entity) =>
                entity.get(MineRubbleTrait)?.spot ===
                gallerySpots.crackedWall.id,
        );
    const niche = world
        .query(MineCacheTrait)
        .find(
            (entity) =>
                entity.get(MineCacheTrait)?.spot === gallerySpots.niche.id,
        );
    if (!wall || !niche) throw new Error("no cracked wall or niche");
    await standAt(inside, atStance(gallerySpots.crackedWall));
    for (let swings = 0; swings < 4; swings++) {
        expect(wall.get(MineRubbleTrait)?.isCleared).toBe(false);
        stepSeconds(inside.farm, swingSeconds);
        press(inside, wall);
    }
    expect(wall.get(MineRubbleTrait)?.isCleared).toBe(true);
    await standAt(inside, atStance(gallerySpots.niche));
    press(inside, niche);
    expect(readCoins(inside)).toBe(150);
    expect(countItem(inside.character, FarmItem.Fossil)).toBe(1);
    press(inside, niche);
    expect(readCoins(inside)).toBe(150);
    expect(countItem(inside.character, FarmItem.Fossil)).toBe(1);
}, 120_000);

it("sets each fossil on the miners' shelf for 50 coins in the same save that takes it from the bag, and sells fossils once all six are set", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    const { world } = yard.farm;
    give(yard, { [FarmItem.Fossil]: 7 });
    const shelf = world.query(MineShelfTrait)[0];
    if (!shelf) throw new Error("no shelf on the mountainside");
    const [x, y, z] = minersShelfPlace;
    await standAt(yard, [x, y + 0.5, z + 1.2]);
    press(yard, shelf);
    expect(world.get(MineFindsTrait)?.shelf).toBe(1);
    expect(countItem(yard.character, FarmItem.Fossil)).toBe(6);
    expect(readCoins(yard)).toBe(shelfRules.coins);
    expect(findSale(world, yard.character)).toBeNull();

    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const loaded = await openMine(scene, record);
    expect(loaded.farm.world.get(MineFindsTrait)?.shelf).toBe(1);
    expect(countItem(loaded.character, FarmItem.Fossil)).toBe(6);
    const kept = loaded.farm.world.query(MineShelfTrait)[0];
    if (!kept) throw new Error("no shelf after the load");
    await standAt(loaded, [x, y + 0.5, z + 1.2]);
    //  A press each, as the farmer's hand-over plays out.
    for (let place = 1; place <= shelfRules.places; place++) {
        press(loaded, kept);
        stepSeconds(loaded.farm, swingSeconds);
    }
    expect(loaded.farm.world.get(MineFindsTrait)?.shelf).toBe(6);
    expect(countItem(loaded.character, FarmItem.Fossil)).toBe(1);
    expect(readCoins(loaded)).toBe(shelfRules.coins * 6);
    expect(findSale(loaded.farm.world, loaded.character)).toMatchObject({
        item: FarmItem.Fossil,
        price: shelfRules.fossilPrice,
    });
}, 120_000);
