// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    readSecondsSince,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { farmBagSlots } from "../../src/farm/FarmScene";
import { FarmItem, itemPrices } from "../../src/farm/items";
import {
    OrchardPickedEvent,
    orchardRules,
    orchardSpots,
    OrchardTrait,
} from "../../src/farm/orchard";
import { StallTrait, tradeRules } from "../../src/farm/plot";
import { farmhouseDoorStand, SleepDoorTrait } from "../../src/farm/sleep";
import { sleepBeats, TreeFruitTrait } from "../../src/kits/diorama-village";
import { counterSidePosition } from "../../src/scenes/Farm";
import { Village } from "../../src/scenes/Village";
import {
    findNearest,
    give,
    it,
    openFarm,
    openVillage,
    farmRoadPosition,
    travel,
    villageRoadPosition,
    openSavedFarm,
    press,
    readCoins,
    readRecord,
    standAt,
    type Farmyard,
} from "./farmyard";

const [appleSpot] = orchardSpots;
if (!appleSpot) throw new Error("no orchard tree");

/** The orchard press at `spot`'s foot. */
function findOrchardTree({ farm }: Farmyard, spot = appleSpot): Entity {
    const [x, , z] = spot.position;
    const tree = farm.world.query(OrchardTrait).find((entity) => {
        const at = entity.get(TransformTrait)?.position;
        return at?.x === x && at.z === z;
    });
    return tree ?? expect.unreachable(`no orchard tree at ${x}, ${z}`);
}

const readTree = (yard: Farmyard) =>
    findOrchardTree(yard).get(OrchardTrait) ??
    expect.unreachable("the tree has no orchard trait");

/** The share of its fruit the map's apple tree shows in its crown. */
function readShownShare({ farm }: Farmyard) {
    const [x, , z] = appleSpot.position;
    const tree = farm.world.query(TreeFruitTrait).find((entity) => {
        const at = entity.get(TransformTrait)?.position;
        return at && Math.abs(at.x - x) < 0.01 && Math.abs(at.z - z) < 0.01;
    });
    return (
        tree?.get(TreeFruitTrait)?.share ??
        expect.unreachable("no fruit tree on the map at the apple spot")
    );
}

/** Stands south of the apple tree, in reach of it, and presses it. */
async function pick(yard: Farmyard) {
    const [x, y, z] = appleSpot.position;
    await standAt(yard, [x, y + 0.5, z + 1]);
    press(yard, findOrchardTree(yard));
}

it("picks a bearing tree's fruit into the bag and leaves it bare", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    expect(readTree(yard).fruit).toBe(orchardRules.fruit);
    expect(readShownShare(yard)).toBe(1);

    await pick(yard);
    stepSeconds(yard.farm, 0.1);

    expect(countItem(yard.character, FarmItem.Apple)).toBe(orchardRules.fruit);
    expect(readTree(yard).fruit).toBe(0);
    expect(readShownShare(yard)).toBe(0);

    //  A bare tree gives nothing to a second press.
    await pick(yard);
    expect(countItem(yard.character, FarmItem.Apple)).toBe(orchardRules.fruit);
});

it("leaves on the tree the fruit a full bag cannot take", async ({ scene }) => {
    const yard = await openVillage(scene);
    //  Every slot full but one, which holds 998 apples, room for one.
    give(yard, {
        [FarmItem.Carrot]: 999 * (farmBagSlots - 1),
        [FarmItem.Apple]: 998,
    });

    await pick(yard);

    expect(countItem(yard.character, FarmItem.Apple)).toBe(999);
    expect(readTree(yard)).toMatchObject({
        fruit: orchardRules.fruit - 1,
        bareAtSeconds: null,
    });
    expect(readHeldEvents(yard.farm.world, OrchardPickedEvent)).toContainEqual(
        expect.objectContaining({ picked: 1, left: orchardRules.fruit - 1 }),
    );
    removeItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.Carrot,
        count: 999,
    });
    await pick(yard);
    expect(readTree(yard).fruit).toBe(0);
});

/** Runs a bare tree's regrowth on by `seconds` at once, as a sleep's
 *  night does, rather than stepping a whole day of the farm. */
function ageBareTree(yard: Farmyard, seconds: number) {
    const { bareAtSeconds } = readTree(yard);
    if (bareAtSeconds === null) return expect.unreachable("the tree bears");
    setTrait(
        requireAuthority(yard.farm.world),
        findOrchardTree(yard),
        OrchardTrait,
        {
            bareAtSeconds: bareAtSeconds - seconds,
        },
    );
}

it("bears again once a bare tree's regrowth has run", async ({ scene }) => {
    const yard = await openVillage(scene);
    await pick(yard);

    ageBareTree(yard, orchardRules.regrowSeconds - 3);
    stepSeconds(yard.farm, 2);
    expect(readTree(yard).fruit).toBe(0);
    stepSeconds(yard.farm, 2);

    expect(readTree(yard)).toMatchObject({
        fruit: orchardRules.fruit,
        bareAtSeconds: null,
    });
    expect(readShownShare(yard)).toBe(1);
}, 60_000);

it("runs a bare tree's regrowth through a night slept at the farmhouse, as the player walks back", async ({
    scene,
}) => {
    const first = await openVillage(scene);
    await pick(first);
    setTimeOfDay(requireAuthority(first.farm.world), 21);
    stepSeconds(first.farm, 0.1);

    const home = await travel(scene, first, villageRoadPosition);
    await standAt(home, farmhouseDoorStand);
    const [door] = home.farm.world.query(SleepDoorTrait);
    press(home, door ?? expect.unreachable("no farmhouse door on the farm"));
    //  The night's seconds run at the dark's end, before the fade up.
    stepSeconds(
        home.farm,
        sleepBeats.fallSeconds + sleepBeats.darkSeconds + 0.2,
    );
    expect(findTimeOfDay(home.farm.world)).toBeGreaterThan(6);

    const yard = await travel(scene, home, farmRoadPosition);
    const bareAtSeconds =
        readTree(yard).bareAtSeconds ?? expect.unreachable("borne");
    const regrownSeconds = readSecondsSince(yard.farm.world, bareAtSeconds);
    //  21:00 to 6:30 is 9.5 of the 20-minute day's 24 hours, 475 s.
    expect(regrownSeconds).toBeGreaterThan(470);
}, 60_000);

it("keeps a bare tree bare over a reload, with the seconds it has regrown", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    await pick(first);
    ageBareTree(first, orchardRules.regrowSeconds - 4);
    stepSeconds(first.farm, 0.1);
    expect(readTree(first).fruit).toBe(0);

    const loaded = await openSavedFarm(
        scene,
        readRecord(first.session),
        Village,
    );

    expect(readTree(loaded).fruit).toBe(0);
    expect(readShownShare(loaded)).toBe(0);
    //  The regrowth carries on from the seconds it ran, not from the load.
    stepSeconds(loaded.farm, 6);
    expect(readTree(loaded).fruit).toBe(orchardRules.fruit);
}, 60_000);

it("sells apples and pears at the stall at their own prices", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Apple]: 3, [FarmItem.Pear]: 2 });
    await standAt(yard, counterSidePosition);

    press(yard, findNearest(yard, StallTrait));
    stepSeconds(yard.farm, tradeRules.coinSeconds + 0.2);
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    expect(readCoins(yard)).toBe(
        3 * (itemPrices[FarmItem.Apple] ?? 0) +
            2 * (itemPrices[FarmItem.Pear] ?? 0),
    );
    expect(readCoins(yard)).toBeGreaterThan(0);
    expect(countItem(yard.character, FarmItem.Apple)).toBe(0);
    expect(countItem(yard.character, FarmItem.Pear)).toBe(0);
});
