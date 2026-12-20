import { Vector3 } from "three";
import { expect } from "vitest";
import { holdInput, walkTo, type Position } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    requireAuthority,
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
    BookPlace,
    findGoodLock,
    isGoodOpen,
    readGoodWays,
} from "../../src/farm/book";
import { farmBagSlots } from "../../src/farm/FarmScene";
import {
    goalChapters,
    readChapterPips,
    readMineFacts,
} from "../../src/farm/goalPlate";
import { GuideStep } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait, readArrival } from "../../src/farm/maps";
import { isDriftCrossed, MineMilestoneTrait } from "../../src/farm/mine";
import { MineFindsTrait } from "../../src/farm/mineFinds";
import {
    driftGlowcaps,
    driftTorches,
    isGlowcapPicked,
    isTorchLit,
    MineCacheTrait,
    MineGlowcapsTrait,
    MineTorchTrait,
} from "../../src/farm/mineInside";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import type { SavedLand } from "../../src/farm/save";
import { FarmCalendarTrait } from "../../src/farm/weather";
import { bridgeProportions } from "../../src/kits/diorama-village";
import {
    driftBridge,
    driftSpots,
    driftStream,
    mineInsideFloorHeight,
    mineInsidePlaces,
    readRoomPoint,
} from "../../src/maps/mineInsidePlaces";
import { mineMouths } from "../../src/maps/minePlaces";
import {
    findLandOwner,
    give,
    it,
    openResumedFarm,
    press,
    readPosition,
    readRecord,
    standAt,
} from "./farmyard";
import {
    followSwitch,
    openMine,
    openMouth,
    readHeight,
    standing,
    walkIn,
    findSavedBag,
    isSavedGood,
    type MineYard,
} from "./mineYard";

//  The flooded drift behind the mine's west door: the door's
//  round trip, the bridge the only way over its stream, its torches, its
//  grotto's glowcaps and cache, the chapter's fourth pip, and the bag's
//  room for the inside's goods.

const driftDoor = mineInsidePlaces.rooms[MineRoom.Drift];

/** A cell of the drift as a place a character stands, on its floor. */
const atDrift = (column: number, row: number): Position =>
    standing(readRoomPoint(MineRoom.Drift, [column, row]));

/** The drift, its west door paid open and walked through. */
async function openDrift(scene: Parameters<typeof openMine>[0]) {
    const yard = await openMine(scene);
    await openMouth(yard, MineDoor.West);
    return walkIn(scene, yard, MineDoor.West);
}

/** The entity of `trait` on `spot`. */
function findOnSpot(
    yard: MineYard,
    trait: typeof MineTorchTrait | typeof MineGlowcapsTrait,
    spot: string,
): Entity {
    const found = yard.farm.world
        .query(trait)
        .find((entity) => entity.get(trait)?.spot === spot);
    if (!found) throw new Error(`nothing on ${spot}`);
    return found;
}

/** The drift's stream's rows run between these map z, north to south. */
const [streamNorth, streamSouth] = (() => {
    const [, , north] = readRoomPoint(MineRoom.Drift, [0, driftStream.rows[0]]);
    const [, , south] = readRoomPoint(MineRoom.Drift, [0, driftStream.rows[1]]);
    return [north - 0.5, south + 0.5];
})();

/** The bridge's column's middle, along x. */
const bridgeX = readRoomPoint(MineRoom.Drift, [driftBridge.column, 0])[0];

/** Whether `at` stands over the stream's water, off the bridge's deck. */
const isOverWater = ({ x, z }: { x: number; z: number }) =>
    z > streamNorth && z < streamSouth && Math.abs(x - bridgeX) > 0.6;

/** Metres from `at` to the nearest of the bridge's four drawn end posts,
 *  each square, 0.02 m past either edge of the deck, as the kit draws
 *  them. */
const measurePostGap = ({ x, z }: { x: number; z: number }) => {
    const across = driftBridge.width / 2 + 0.02;
    const half = bridgeProportions.endPost.size / 2;
    return Math.min(
        ...[streamNorth, streamSouth].flatMap((postZ) =>
            [-across, across].map((side) =>
                Math.hypot(
                    Math.max(Math.abs(x - bridgeX - side) - half, 0),
                    Math.max(Math.abs(z - postZ) - half, 0),
                ),
            ),
        ),
    );
};

/** Steps `yard` a tick at a time for `seconds`, calling `check` after
 *  each tick, until it returns true. */
function stepChecking(
    yard: Parameters<typeof standAt>[0],
    seconds: number,
    check: () => boolean | void,
) {
    for (let tick = 0; tick < seconds * 60; tick += 1) {
        stepSeconds(yard.farm, 1 / 60);
        if (check()) return;
    }
}

it("opens the west door in three stages, then walks in to the drift's landing and out to its mouth", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMouth(yard, MineDoor.West);
    const inside = await walkIn(scene, yard, MineDoor.West);
    expect(inside.farm.world.get(FarmMapTrait)).toMatchObject({
        map: FarmMap.MineInside,
        door: MineDoor.West,
    });
    expect(readArrival(inside.farm.world, FarmMap.MineInside)).toEqual(
        driftDoor.landing,
    );

    await standAt(inside, standing(driftDoor.door));
    const out = await followSwitch(scene, inside);
    expect(out.farm.world.get(FarmMapTrait)?.map).toBe(FarmMap.Mine);
    expect(readArrival(out.farm.world, FarmMap.Mine)).toEqual(
        mineMouths[MineDoor.West].end,
    );
}, 120_000);

it("crosses the stream over its bridge by the farmer's own walk, both ways, never in the water, and fills the chapter's fourth pip through a load", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const { world } = inside.farm;
    expect(isDriftCrossed(world)).toBe(false);
    const near = atDrift(driftBridge.column, 5);
    const far = atDrift(driftBridge.column, driftBridge.farRow);
    for (const [from, to, move] of [
        [near, far, { x: 0, y: 1 }],
        [far, near, { x: 0, y: -1 }],
    ] as const) {
        await standAt(inside, from);
        holdInput(inside.farm, characters.inputs.move, move);
        let isOnDeck = false;
        for (let second = 0; second < 8; second += 0.1) {
            stepSeconds(inside.farm, 0.1);
            const at = readPosition(inside.character);
            expect(isOverWater(at), `${at.x}, ${at.z}`).toBe(false);
            expect(readHeight(inside.character)).toBeGreaterThan(
                mineInsideFloorHeight - 0.2,
            );
            if (at.z > streamNorth && at.z < streamSouth) isOnDeck = true;
            if (Math.abs(at.z - to[2]) < 0.3) break;
        }
        holdInput(inside.farm, characters.inputs.move, { x: 0, y: 0 });
        stepSeconds(inside.farm, 0.2);
        expect(Math.abs(readPosition(inside.character).z - to[2])).toBeLessThan(
            0.6,
        );
        expect(isOnDeck).toBe(true);
    }
    expect(world.get(MineMilestoneTrait)?.isDriftCrossed).toBe(true);
    expect(isDriftCrossed(world)).toBe(true);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    expect(isDriftCrossed(loaded.farm.world)).toBe(true);
    const chapter = goalChapters.find(({ map }) => map === FarmMap.Mine);
    if (!chapter) throw new Error("no mine chapter");
    const pips = readChapterPips(chapter, GuideStep.MineCopper, {
        isMillBuilt: false,
        isBakeryBuilt: false,
        ...readMineFacts(loaded.farm.world),
    });
    expect(pips[3]).toBe(true);
    expect(chapter.pips[3]?.isComing).toBeUndefined();
}, 180_000);

//  The far shore is a metre deep between the rock and the stream's drop,
//  narrower than the navmesh keeps once it erodes the walker's girth from
//  each edge, so no route reaches it: a villager never walks there, and
//  none crosses the water.
it("routes no villager over the stream: the navmesh holds the near shore and leaves the far one out", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const { world } = inside.farm;
    await standAt(inside, atDrift(5, 4));
    for (const cell of [
        [5, 1],
        [driftBridge.column, driftBridge.farRow],
        [13, 1],
    ] as const) {
        const [x, , z] = readRoomPoint(MineRoom.Drift, cell);
        const route = walkTo(
            requireAuthority(world),
            new Vector3(x, mineInsideFloorHeight, z),
            inside.character,
        );
        for (const corner of route.corners ?? [])
            expect(isOverWater(corner), JSON.stringify(corner)).toBe(false);
        expect(route.refusal).toBe("destination-off-mesh");
    }
    const [x, , z] = readRoomPoint(MineRoom.Drift, [9, 5]);
    const route = walkTo(
        requireAuthority(world),
        new Vector3(x, mineInsideFloorHeight, z),
        inside.character,
    );
    expect(route.refusal ?? null).toBeNull();
}, 120_000);

it("keeps the farmer out of the stream from either shore and off the bridge's sides", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const walks: { from: Position; move: { x: number; y: number } }[] = [
        //  North off the near shore, south off the far one.
        { from: atDrift(5, 4), move: { x: 0, y: 1 } },
        { from: atDrift(12, 4), move: { x: 0, y: 1 } },
        { from: atDrift(5, 1), move: { x: 0, y: -1 } },
        { from: atDrift(13, 1), move: { x: 0, y: -1 } },
        //  East and west off the middle of the deck.
        { from: atDrift(driftBridge.column, 2), move: { x: 1, y: 0 } },
        { from: atDrift(driftBridge.column, 3), move: { x: -1, y: 0 } },
        //  Diagonals off the deck, at the run.
        { from: atDrift(driftBridge.column, 2), move: { x: 1, y: 1 } },
        { from: atDrift(driftBridge.column, 3), move: { x: -1, y: 1 } },
        { from: atDrift(driftBridge.column, 3), move: { x: 1, y: -1 } },
        { from: atDrift(driftBridge.column, 2), move: { x: -1, y: -1 } },
    ];
    for (const { from, move } of walks) {
        await standAt(inside, from);
        const checkTick = () => {
            const at = readPosition(inside.character);
            expect(isOverWater(at), JSON.stringify({ from, at })).toBe(false);
            expect(readHeight(inside.character)).toBeGreaterThan(
                mineInsideFloorHeight - 0.2,
            );
        };
        holdInput(inside.farm, characters.inputs.move, move);
        stepChecking(inside, 2, checkTick);
        holdInput(inside.farm, characters.inputs.move, { x: 0, y: 0 });
        stepChecking(inside, 0.2, checkTick);
    }
}, 180_000);

it("takes a farmer who walks at the bridge a little off its middle onto the deck, from either shore", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const [, , nearZ] = atDrift(driftBridge.column, 5);
    const [, , farZ] = atDrift(driftBridge.column, driftBridge.farRow);
    const stops: string[] = [];
    let postGap = Infinity;
    for (const offset of [-0.8, -0.6, -0.3, 0.3, 0.6, 0.8])
        for (const [fromZ, toZ, y] of [
            [nearZ, farZ, 1],
            [farZ, nearZ, -1],
        ] as const) {
            await standAt(inside, [
                bridgeX + offset,
                mineInsideFloorHeight + 0.5,
                fromZ,
            ]);
            const checkTick = () => {
                const at = readPosition(inside.character);
                expect(isOverWater(at), `${at.x}, ${at.z}`).toBe(false);
                expect(readHeight(inside.character)).toBeGreaterThan(
                    mineInsideFloorHeight - 0.2,
                );
                postGap = Math.min(postGap, measurePostGap(at));
                return Math.abs(at.z - toZ) < 0.3;
            };
            holdInput(inside.farm, characters.inputs.move, { x: 0, y });
            stepChecking(inside, 6, checkTick);
            holdInput(inside.farm, characters.inputs.move, { x: 0, y: 0 });
            stepChecking(inside, 0.2, () => void checkTick());
            const at = readPosition(inside.character);
            if (Math.abs(at.z - toZ) > 0.6)
                stops.push(
                    `${offset} ${y > 0 ? "north" : "south"}: ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`,
                );
        }
    expect(stops).toEqual([]);
    //  The walk never draws the farmer through a post: pressed against the
    //  far shore's edge, his 0.31 m girth already stands 0.21 m off the
    //  post, which reaches 0.1 m onto the shore, and no step comes nearer.
    expect(postGap).toBeGreaterThan(0.2);
}, 240_000);

it("walks the far shore past the bridge's end, both ways", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const [, , farZ] = atDrift(driftBridge.column, driftBridge.farRow);
    const [westX] = atDrift(6, driftBridge.farRow);
    const [eastX] = atDrift(12, driftBridge.farRow);
    for (const [fromX, toX, x] of [
        [westX, eastX, 1],
        [eastX, westX, -1],
    ] as const) {
        await standAt(inside, [fromX, mineInsideFloorHeight + 0.5, farZ]);
        holdInput(inside.farm, characters.inputs.move, { x, y: 0 });
        for (let second = 0; second < 8; second += 0.1) {
            stepSeconds(inside.farm, 0.1);
            if (Math.abs(readPosition(inside.character).x - toX) < 0.3) break;
        }
        holdInput(inside.farm, characters.inputs.move, { x: 0, y: 0 });
        stepSeconds(inside.farm, 0.2);
        expect(Math.abs(readPosition(inside.character).x - toX)).toBeLessThan(
            0.6,
        );
    }
}, 240_000);

it("lights each of the drift's four torches at a press, for good, through a save", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const { world } = inside.farm;
    expect(driftTorches).toHaveLength(4);
    for (const spot of driftTorches) {
        expect(isTorchLit(world, spot.id)).toBe(false);
        await standAt(
            inside,
            standing(readRoomPoint(MineRoom.Drift, spot.stance)),
        );
        press(inside, findOnSpot(inside, MineTorchTrait, spot.id));
        expect(isTorchLit(world, spot.id)).toBe(true);
    }
    //  A second press puts none out.
    press(inside, findOnSpot(inside, MineTorchTrait, driftTorches[0].id));
    expect(world.get(MineFindsTrait)?.litTorches).toHaveLength(4);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const land = findLandOwner(record)?.state as SavedLand;
    expect(
        [...(land.maps[FarmMap.MineInside]?.inside?.litTorches ?? [])].sort(),
    ).toEqual(driftTorches.map(({ id }) => id).sort());
    const loaded = await openResumedFarm(scene, record);
    for (const spot of driftTorches)
        expect(isTorchLit(loaded.farm.world, spot.id)).toBe(true);
}, 120_000);

it("picks each glowcap patch once a farm day, back whole at the next dawn however many dawns pass", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    const { world } = inside.farm;
    const day = world.get(FarmCalendarTrait)?.day ?? 0;
    for (const spot of driftGlowcaps) {
        await standAt(inside, atDrift(...spot.cell));
        const patch = findOnSpot(inside, MineGlowcapsTrait, spot.id);
        press(inside, patch);
        press(inside, patch);
        expect(isGlowcapPicked(world, spot.id)).toBe(true);
    }
    expect(countItem(inside.character, FarmItem.Glowcaps)).toBe(5);

    //  A reload makes no dawn: each stays picked.
    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    for (const spot of driftGlowcaps)
        expect(isGlowcapPicked(loaded.farm.world, spot.id)).toBe(true);

    //  Three dawns later each is back once.
    setTrait(
        requireAuthority(loaded.farm.world),
        loaded.farm.world,
        FarmCalendarTrait,
        {
            day: day + 3,
        },
    );
    for (const spot of driftGlowcaps)
        expect(isGlowcapPicked(loaded.farm.world, spot.id)).toBe(false);
    await standAt(loaded, atDrift(...driftGlowcaps[0].cell));
    press(loaded, findOnSpot(loaded, MineGlowcapsTrait, driftGlowcaps[0].id));
    press(loaded, findOnSpot(loaded, MineGlowcapsTrait, driftGlowcaps[0].id));
    expect(countItem(loaded.character, FarmItem.Glowcaps)).toBe(6);
}, 120_000);

/** Fills every slot of `yard`'s bag but none with ruby: a full stack of
 *  every other good and a second of wheat. */
function fillBag(yard: MineYard) {
    const authority = requireAuthority(yard.farm.world);
    for (const item of Object.values(FarmItem))
        if (item !== FarmItem.Ruby)
            addItem(authority, yard.character, { item, count: 999 });
    addItem(authority, yard.character, { item: FarmItem.Wheat, count: 999 });
}

it("refuses the grotto's cache with a full bag, keeps it claimable through a reload, and pays its two rubies once room is free", async ({
    scene,
}) => {
    const inside = await openDrift(scene);
    fillBag(inside);
    const stance = standing(
        readRoomPoint(MineRoom.Drift, driftSpots.cache.stance),
    );
    await standAt(inside, stance);
    const findCache = (yard: MineYard) => {
        const cache = yard.farm.world
            .query(MineCacheTrait)
            .find(
                (entity) =>
                    entity.get(MineCacheTrait)?.spot === driftSpots.cache.id,
            );
        if (!cache) throw new Error("no grotto cache");
        return cache;
    };
    press(inside, findCache(inside));
    expect(findCache(inside).get(MineCacheTrait)).toMatchObject({
        isOpened: true,
        isClaimed: false,
    });
    expect(countItem(inside.character, FarmItem.Ruby)).toBe(0);

    const record = readRecord(inside.session);
    await inside.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    expect(findCache(loaded).get(MineCacheTrait)?.isClaimed).toBe(false);
    removeItem(requireAuthority(loaded.farm.world), loaded.character, {
        item: FarmItem.Wheat,
        count: 999,
    });
    await standAt(loaded, stance);
    press(loaded, findCache(loaded));
    expect(countItem(loaded.character, FarmItem.Ruby)).toBe(2);
    expect(findCache(loaded).get(MineCacheTrait)?.isClaimed).toBe(true);
    press(loaded, findCache(loaded));
    expect(countItem(loaded.character, FarmItem.Ruby)).toBe(2);
}, 120_000);

/** The goods a bag held before the mine's inside: the sixteen before
 *  the mine, then copper ore, a slot each. */
const beforeInside: readonly FarmItem[] = [
    FarmItem.Wheat,
    FarmItem.Carrot,
    FarmItem.Corn,
    FarmItem.Wood,
    FarmItem.Stone,
    FarmItem.Flour,
    FarmItem.Bread,
    FarmItem.TreeSeed,
    FarmItem.Egg,
    FarmItem.Milk,
    FarmItem.Apple,
    FarmItem.Pear,
    FarmItem.ApplePie,
    FarmItem.BreadPudding,
    FarmItem.CarrotCake,
    FarmItem.CornMuffin,
    FarmItem.CopperOre,
];

it.for([
    ["17-slot bag that skipped the workings' release", beforeInside],
    [
        "18-slot bag from the workings' release",
        [...beforeInside, FarmItem.Coal],
    ],
] as const)(
    "grows a %s to one slot a good, 23, keeping each of its stacks",
    { timeout: 120_000 },
    async ([, goods], { scene }) => {
        expect(farmBagSlots).toBe(23);
        const yard = await openMine(scene);
        give(yard, Object.fromEntries(goods.map((item) => [item, 3])));
        const record = readRecord(yard.session);
        await yard.farm.unmount();
        //  The bag as the older release kept it: its stacks, no slot over.
        const slots = findSavedBag(record);
        if (!slots) throw new Error("the record keeps no bag");
        slots.splice(goods.length);
        expect(slots).toHaveLength(goods.length);
        expect(slots.every(isSavedGood)).toBe(true);
        const loaded = await openMine(scene, record);
        for (const item of goods)
            expect(countItem(loaded.character, item), item).toBe(3);
        expect(loaded.character.get(InventoryTrait)?.stacks).toHaveLength(23);
    },
);

it("shows the drift's finds locked behind the west mouth while only the main one stands open, and open once it is", async ({
    scene,
}) => {
    const yard = await openMine(scene);
    await openMouth(yard, MineDoor.Main);
    const { world } = yard.farm;
    for (const item of [FarmItem.IronOre, FarmItem.Glowcaps]) {
        expect(isGoodOpen(world, item), item).toBe(false);
        expect(findGoodLock(world, item), item).toEqual({
            door: MineDoor.West,
        });
    }
    //  A geode in the workings already finds amethyst and rubies, while
    //  the vein's way names the ledge's mouth it waits behind, and the
    //  stone of each room's boulder its own door.
    expect(isGoodOpen(world, FarmItem.Ruby)).toBe(true);
    const vein = readGoodWays(FarmItem.Ruby).find(
        ({ place }) => place === BookPlace.Vein,
    );
    expect(vein?.sources.map(({ door }) => door)).toEqual([MineDoor.Ledge]);
    const boulders = readGoodWays(FarmItem.Stone).find(
        ({ place }) => place === BookPlace.Boulders,
    );
    expect(
        boulders?.sources.flatMap(({ door }) => (door ? [door] : [])),
    ).toEqual([MineDoor.Main, MineDoor.Ledge]);
    await openMouth(yard, MineDoor.West);
    for (const item of [FarmItem.IronOre, FarmItem.Glowcaps])
        expect(isGoodOpen(world, item), item).toBe(true);
}, 120_000);
