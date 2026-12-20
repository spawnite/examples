// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { expect } from "vitest";
import {
    InteractTrait,
    OneShotClipTrait,
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    seedRandom,
    stepSeconds,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { countItem, countItemSpace } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    FieldAct,
    GatherableDepletedEvent,
    GatherableKind,
    GatherableMachine,
    GatherablePlantedEvent,
    GatherableTrait,
    TreeGrowth,
    swingBeats,
} from "../../src/kits/diorama-village";
import { farmGatherables } from "../../src/farm/gathering";
import { FarmItem } from "../../src/farm/items";
import {
    SeedBinTrait,
    seedHoldSeconds,
    treeSeedPrice,
    woodlotPosition,
    woodlotSpots,
    woodlotTree,
} from "../../src/farm/woodlot";
import { PressRefusedEvent } from "../../src/farm/plot";
import { Village } from "../../src/scenes/Village";
import {
    expectWaitBegun,
    findSavedLand,
    give,
    growWhole,
    it,
    openFarm,
    openVillage,
    openPatchAt,
    openSavedFarm,
    press,
    readCoins,
    readPosition,
    readSwingStand,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";

const { growSeconds } = woodlotTree.plant;

/** The woodlot's spots, west to east and north to south, so a reloaded
 *  farm finds them in the same order. */
const findSpots = ({ farm }: Farmyard): Entity[] =>
    [...farm.world.query(GatherableTrait)]
        .filter((entity) => entity.get(GatherableTrait)?.isPlanted)
        .sort((a, b) => {
            const [from, to] = [readPosition(a), readPosition(b)];
            return from.x - to.x || from.z - to.z;
        });

function requireSpot(yard: Farmyard) {
    const [spot] = findSpots(yard);
    if (!spot) throw new Error("no woodlot spot on the farm");
    return spot;
}

const readState = (spot: Entity) => GatherableMachine.read(spot);

/** Moves the first spot's wait `seconds` on, as that many seconds
 *  stepped would. */
function moveWaitOn(yard: Farmyard, seconds: number) {
    const spot = requireSpot(yard);
    const waitStartAtSeconds =
        spot.get(GatherableTrait)?.waitStartAtSeconds ??
        expect.unreachable("the spot waits on nothing");
    setTrait(requireAuthority(yard.farm.world), spot, GatherableTrait, {
        waitStartAtSeconds: waitStartAtSeconds - seconds,
    });
}

/** Seconds between two swings: a player's pace, a press as the last
 *  swing ends, since a press during one is dropped. */
const swingSeconds = swingBeats.swingSeconds + 0.05;

/** Stands at `spot`'s side, where a swing needs no walk first, and
 *  presses it `times`. */
async function pressSpot(yard: Farmyard, spot: Entity, times = 1) {
    await standAt(yard, readSwingStand(spot));
    for (let index = 0; index < times; index += 1) {
        if (index > 0) stepSeconds(yard.farm, swingSeconds);
        press(yard, spot);
    }
}

/** Opens the woodlot and plants a seed in its first spot. */
async function plantFirstSpot(yard: Farmyard) {
    await openPatchAt(yard, woodlotPosition);
    give(yard, { [FarmItem.TreeSeed]: 1 });
    const spot = requireSpot(yard);
    await pressSpot(yard, spot);
    return spot;
}

it("opens the woodlot into its empty spots once its debris is cleared", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    expect(findSpots(yard)).toEqual([]);

    await openPatchAt(yard, woodlotPosition);

    const spots = findSpots(yard);
    expect(spots).toHaveLength(woodlotSpots.length);
    for (const spot of spots) expect(readState(spot).value).toBe("empty");
}, 60_000);

it("plants a seed from the bag at an empty spot with one press", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await openPatchAt(yard, woodlotPosition);
    give(yard, { [FarmItem.TreeSeed]: 2 });
    const spot = requireSpot(yard);

    await pressSpot(yard, spot);

    expect(readState(spot).value).toBe(TreeGrowth.Sprout);
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(1);
    expect(
        readHeldEvents(yard.farm.world, GatherablePlantedEvent),
    ).toContainEqual({ by: yard.character, item: FarmItem.TreeSeed });
}, 60_000);

/** Whether `entity` faces `at` within 30°, the way its body draws. */
function isFacing(entity: Entity, at: Entity) {
    const from = entity.get(TransformTrait);
    const to = at.get(TransformTrait)?.position;
    if (!from || !to) return false;
    const forward = new Vector3(0, 0, -1).applyQuaternion(from.rotation);
    const way = new Vector3(
        to.x - from.position.x,
        0,
        to.z - from.position.z,
    ).normalize();
    return forward.setY(0).normalize().dot(way) > Math.cos(Math.PI / 6);
}

it("turns the planter to the spot and stoops as it plants", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await openPatchAt(yard, woodlotPosition);
    give(yard, { [FarmItem.TreeSeed]: 1 });
    const spot = requireSpot(yard);
    const { x, y, z } = readPosition(spot);
    await standAt(yard, [x + 1.5, y + 0.5, z]);
    //  Turned east, away from the spot to its west.
    teleport(requireAuthority(yard.farm.world), yard.character, {
        rotation: new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            -Math.PI / 2,
        ),
    });
    const plays = yard.character.get(OneShotClipTrait)?.plays ?? 0;

    press(yard, spot);

    expect(yard.character.get(OneShotClipTrait)).toMatchObject({
        name: FieldAct.Stoop,
        plays: plays + 1,
    });
    expect(isFacing(yard.character, spot)).toBe(true);
}, 60_000);

it("plants nothing at an empty spot while the bag holds no seed", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await openPatchAt(yard, woodlotPosition);
    const wood = countItem(yard.character, FarmItem.Wood);
    const spot = requireSpot(yard);

    await pressSpot(yard, spot);

    expect(readState(spot).value).toBe("empty");
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(0);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(wood);
    expect(readHeldEvents(yard.farm.world, GatherablePlantedEvent)).toEqual([]);
}, 60_000);

it("grows a planted seed through each stage to a tree after its seconds", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const spot = await plantFirstSpot(yard);

    const stages = [
        [TreeGrowth.Sprout, TreeGrowth.Sapling],
        [TreeGrowth.Sapling, TreeGrowth.Young],
        [TreeGrowth.Young, "whole"],
    ] as const;
    for (const [stage, next] of stages) {
        expect(readState(spot).value).toBe(stage);
        //  Each stage's wait starts at its entry, then runs on to a second
        //  short of its seconds, and that last second is stepped.
        expectWaitBegun(
            yard,
            spot.get(GatherableTrait)?.waitStartAtSeconds ?? null,
        );
        setTrait(requireAuthority(yard.farm.world), spot, GatherableTrait, {
            waitStartAtSeconds:
                readGameSeconds(yard.farm.world) - growSeconds[stage] + 1,
        });
        stepSeconds(yard.farm, 0.5);
        expect(readState(spot).value).toBe(stage);
        stepSeconds(yard.farm, 0.6);
        expect(readState(spot).value).toBe(next);
    }
    expect(readState(spot)).toMatchObject({
        value: "whole",
        context: { hits: 0 },
    });
}, 120_000);

it("fells a grown woodlot tree into wood, then clears its stump into an empty spot", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const spot = await plantFirstSpot(yard);
    growWhole(yard, spot);
    //  The lot's stumps gave wood as it was cleared.
    const cleared = countItem(yard.character, FarmItem.Wood);

    await pressSpot(yard, spot, woodlotTree.hits);

    const wood = countItem(yard.character, FarmItem.Wood) - cleared;
    expect(wood).toBeGreaterThanOrEqual(woodlotTree.gives.min);
    expect(wood).toBeLessThanOrEqual(woodlotTree.gives.max);
    expect(readState(spot).value).toBe("felled");
    stepSeconds(yard.farm, woodlotTree.depletedSeconds - 0.5);
    expect(readState(spot).value).toBe("felled");
    stepSeconds(yard.farm, 0.5);
    expect(readState(spot)).toMatchObject({
        value: "empty",
        context: { hits: 0 },
    });
}, 120_000);

/** Fells the farm's first stand oak on a world stream seeded `seed`,
 *  and returns the seeds it dropped into the bag. */
async function fellOakSeeded(yard: Farmyard, seed: number) {
    const oak = [...yard.farm.world.query(GatherableTrait)]
        .filter((entity) => {
            const record = entity.get(GatherableTrait);
            return record?.kind === GatherableKind.Tree && !record.isPlanted;
        })
        .sort((a, b) => readPosition(a).x - readPosition(b).x)[0];
    if (!oak) throw new Error("no oak on the farm");
    await standAt(yard, readSwingStand(oak));
    seedRandom(requireAuthority(yard.farm.world), seed);
    for (
        let index = 0;
        index < farmGatherables[GatherableKind.Tree].hits;
        index += 1
    ) {
        if (index > 0) stepSeconds(yard.farm, swingSeconds);
        press(yard, oak);
    }
    return countItem(yard.character, FarmItem.TreeSeed);
}

//  Two seeds of the world's stream, found by running it: the first draws
//  under the drop's chance on the fell, the second over it.
const droppingSeed = 3;
const keepingSeed = 1;

it("drops a tree seed into the bag on a fell whose seeded draw falls under its chance", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    expect(await fellOakSeeded(yard, droppingSeed)).toBe(1);
    expect(
        readHeldEvents(yard.farm.world, GatherableDepletedEvent),
    ).toContainEqual(
        expect.objectContaining({
            by: yard.character,
            dropped: FarmItem.TreeSeed,
        }),
    );
}, 60_000);

it("drops no seed on a fell whose seeded draw falls over its chance", async ({
    scene,
}) => {
    const yard = await openFarm(scene);

    expect(await fellOakSeeded(yard, keepingSeed)).toBe(0);
    expect(
        readHeldEvents(yard.farm.world, GatherableDepletedEvent),
    ).toContainEqual(expect.objectContaining({ dropped: "" }));
}, 60_000);

it("fells into wood and leaves out the seed while the bag holds no room for one", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    //  A stack of wood with room, and every other slot full of seeds.
    give(yard, { [FarmItem.Wood]: 1 });
    give(yard, {
        [FarmItem.TreeSeed]: countItemSpace(yard.character, FarmItem.TreeSeed),
    });
    const seeds = countItem(yard.character, FarmItem.TreeSeed);

    expect(await fellOakSeeded(yard, droppingSeed)).toBe(seeds);
    expect(countItem(yard.character, FarmItem.Wood)).toBeGreaterThan(1);
    expect(
        readHeldEvents(yard.farm.world, GatherableDepletedEvent),
    ).toContainEqual(
        expect.objectContaining({ by: yard.character, dropped: "" }),
    );
}, 60_000);

it("sells a tree seed at the stall's seed bin for its price, and none short of it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, {}, treeSeedPrice + 1);
    const [bin] = yard.farm.world.query(SeedBinTrait);
    if (!bin) throw new Error("no seed bin on the farm");
    const { x, y, z } = readPosition(bin);
    await standAt(yard, [x, y + 0.5, z + 1]);

    press(yard, bin);
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(1);
    expect(readCoins(yard)).toBe(1);

    //  Past the bought seed's hold, which takes no press of its own.
    stepSeconds(yard.farm, seedHoldSeconds + 1);
    press(yard, bin);
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(1);
    expect(readCoins(yard)).toBe(1);
    expect(readHeldEvents(yard.farm.world, PressRefusedEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character, coins: treeSeedPrice }),
    );
}, 60_000);

it("says the bag is full at the seed bin, and sells nothing into it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(
        yard,
        {
            [FarmItem.TreeSeed]: countItemSpace(
                yard.character,
                FarmItem.TreeSeed,
            ),
        },
        treeSeedPrice,
    );
    const [bin] = yard.farm.world.query(SeedBinTrait);
    if (!bin) throw new Error("no seed bin on the farm");
    const { x, y, z } = readPosition(bin);
    await standAt(yard, [x, y + 0.5, z + 1]);
    const seeds = countItem(yard.character, FarmItem.TreeSeed);

    expect(bin.get(InteractTrait)?.prompt).toBe("Tree seed · Bag full");
    press(yard, bin);
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(seeds);
    expect(readCoins(yard)).toBe(treeSeedPrice);
}, 60_000);

it("keeps a growing tree's stage and seconds through a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await plantFirstSpot(first);
    //  The sprout's seconds and ten of the sapling's, moved on rather than
    //  stepped, as `stepCropStages` moves a crop's.
    moveWaitOn(first, growSeconds[TreeGrowth.Sprout] - 1);
    stepSeconds(first.farm, 1.1);
    moveWaitOn(first, 10);
    stepSeconds(first.farm, 0.1);
    const kept = readState(requireSpot(first));
    expect(kept.value).toBe(TreeGrowth.Sapling);

    const next = await openSavedFarm(scene, readRecord(first.session), Village);

    const spot = readState(requireSpot(next));
    expect(spot.value).toBe(TreeGrowth.Sapling);
    //  The seconds between the read and the load, and the next farm's
    //  own first steps, under a few seconds, wait on top.
    expect(spot.waitedSeconds).toBeGreaterThanOrEqual(
        kept.waitedSeconds ?? Infinity,
    );
    expect(spot.waitedSeconds).toBeLessThan((kept.waitedSeconds ?? 0) + 5);
    expect(findSpots(next)).toHaveLength(woodlotSpots.length);
}, 60_000);

it("grows a planted tree on through the seconds the game stood closed", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await plantFirstSpot(first);
    //  By day, so the load's moved clock lands before bedtime and runs no
    //  night on to the wake.
    setTimeOfDay(requireAuthority(first.farm.world), 9);
    stepSeconds(first.farm, 0.1);
    const record = readRecord(first.session);
    const land = findSavedLand(record);
    if (typeof land?.savedAtSeconds !== "number")
        throw new Error("the record keeps no clock");
    land.savedAtSeconds -=
        growSeconds[TreeGrowth.Sprout] + growSeconds[TreeGrowth.Sapling] + 5;

    const next = await openSavedFarm(scene, record, Village);

    const spot = readState(requireSpot(next));
    expect(spot.value).toBe(TreeGrowth.Young);
    expect(spot.waitedSeconds).toBeGreaterThanOrEqual(5);
    expect(spot.waitedSeconds).toBeLessThan(10);
}, 60_000);
