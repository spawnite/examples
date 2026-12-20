// @vitest-environment node
import { expect } from "vitest";
import {
    hasTrait,
    InactiveTrait,
    OneShotClipTrait,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    type Entity,
} from "@spawnite/engine/core";
import { jobHours, marigoldPlaces } from "../../src/farm/days";
import {
    FieldAct,
    measureFieldAct,
    readVillagerDay,
    type Place,
} from "../../src/kits/diorama-village";
import { countItem } from "@spawnite/engine/inventory";
import { FarmItem, readSackSize } from "../../src/farm/items";
import { StallKeeperTrait, StallTrait, tradeRules } from "../../src/farm/plot";
import {
    SeedBinTrait,
    seedHoldSeconds,
    treeSeedPrice,
} from "../../src/farm/woodlot";
import { boardSidePosition, counterSidePosition } from "../../src/scenes/Farm";
import { readMovementClips } from "../../src/views/Characters";
import {
    type Farmyard,
    findBoard,
    findNearest,
    give,
    it,
    openFarm,
    passFirstSale,
    press,
    readPosition,
    readRequest,
    standAt,
} from "./farmyard";

/** The one-shot clip `entity`'s body last played. */
const readAct = (entity: Entity) => entity.get(OneShotClipTrait)?.name;

it("hands the goods over the counter, and the keeper hands back after their beat", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Carrot]: 6, [FarmItem.Bread]: 1 });
    const [keeper] = yard.farm.world.query(StallKeeperTrait);
    if (!keeper) throw new Error("no keeper at the stall");
    await standAt(yard, counterSidePosition);
    const stall = findNearest(yard, StallTrait);

    press(yard, stall);

    expect(readAct(yard.character)).toBe(FieldAct.HandOver);
    expect(countItem(yard.character, FarmItem.Bread)).toBe(0);
    //  A press while the farmer's hand-over plays sells nothing more.
    press(yard, stall);
    expect(countItem(yard.character, FarmItem.Carrot)).toBe(6);
    //  0.1 s gone: past the farmer's 0.58 s act, short of the keeper's
    //  0.66 s answer, a press still waits for her.
    stepSeconds(yard.farm, 0.5);
    press(yard, stall);
    expect(countItem(yard.character, FarmItem.Carrot)).toBe(6);
    expect(readAct(keeper)).not.toBe(FieldAct.HandOver);
    stepSeconds(yard.farm, 0.1);
    expect(readAct(keeper)).toBe(FieldAct.HandOver);
    //  While her hand back plays, a press waits too.
    press(yard, stall);
    expect(countItem(yard.character, FarmItem.Carrot)).toBe(6);
    stepSeconds(yard.farm, measureFieldAct(FieldAct.HandOver).seconds);
    press(yard, stall);
    expect(countItem(yard.character, FarmItem.Carrot)).toBe(0);
}, 20_000);

it("sells at the stall once Marigold has gone home by the road, with no hand back", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const [keeper] = yard.farm.world.query(StallKeeperTrait);
    if (!keeper) throw new Error("no keeper at the stall");
    setTimeOfDay(requireAuthority(yard.farm.world), jobHours.end + 1);
    stepUntil(yard.farm, () => hasTrait(keeper, InactiveTrait), {
        maxSeconds: 60,
    });
    give(yard, { [FarmItem.Bread]: 1 });
    await standAt(yard, counterSidePosition);

    press(yard, findNearest(yard, StallTrait));
    stepSeconds(yard.farm, measureFieldAct(FieldAct.HandOver).seconds + 0.2);

    expect(countItem(yard.character, FarmItem.Bread)).toBe(0);
    expect(readAct(keeper)).not.toBe(FieldAct.HandOver);
}, 60_000);

/** Steps `yard`'s day to `hour` and on until Marigold stands at `place`. */
async function keepMarigoldAt(
    yard: Farmyard,
    keeper: Entity,
    { hour, place }: { hour: number; place: Place },
) {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    //  The schedule reads the new hour on the next step.
    stepSeconds(yard.farm, 0.1);
    stepUntil(
        yard.farm,
        () => {
            const day = readVillagerDay(keeper);
            return day?.place === place.name && day.isAtScheduledStop;
        },
        { maxSeconds: 60 },
    );
}

it("sells at the stall while Marigold keeps the board at noon, with no hand back from the board", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const [keeper] = yard.farm.world.query(StallKeeperTrait);
    if (!keeper) throw new Error("no keeper at the stall");
    await keepMarigoldAt(yard, keeper, {
        hour: jobHours.noon + 0.25,
        place: marigoldPlaces.board,
    });
    give(yard, { [FarmItem.Bread]: 1 });
    await standAt(yard, counterSidePosition);

    press(yard, findNearest(yard, StallTrait));
    stepSeconds(yard.farm, tradeRules.keeperSeconds + 0.2);

    expect(countItem(yard.character, FarmItem.Bread)).toBe(0);
    expect(readAct(keeper)).not.toBe(FieldAct.HandOver);
}, 60_000);

it("hands back nothing for a sale made as Marigold's stall shift ends and she leaves for the board", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const [keeper] = yard.farm.world.query(StallKeeperTrait);
    if (!keeper) throw new Error("no keeper at the stall");
    await keepMarigoldAt(yard, keeper, {
        hour: jobHours.noon - 0.5,
        place: marigoldPlaces.stall,
    });
    const leaves = readVillagerDay(keeper)?.nextStopAtHour;
    if (leaves === undefined) throw new Error("Marigold keeps no day");
    give(yard, { [FarmItem.Bread]: 1 });
    await standAt(yard, counterSidePosition);
    //  Her answer comes after her boundary: the sale lands while she
    //  serves, and her hand back is due once she has left the stall.
    setTimeOfDay(requireAuthority(yard.farm.world), leaves - 0.005);

    press(yard, findNearest(yard, StallTrait));
    expect(countItem(yard.character, FarmItem.Bread)).toBe(0);
    stepSeconds(yard.farm, tradeRules.keeperSeconds + 0.2);

    expect(readVillagerDay(keeper)?.place).toBe(marigoldPlaces.board.name);
    expect(readAct(keeper)).not.toBe(FieldAct.HandOver);
}, 60_000);

it("reaches into the seed bin for a bought seed", async ({ scene }) => {
    const yard = await openFarm(scene);
    give(yard, {}, 2 * treeSeedPrice);
    const [bin] = yard.farm.world.query(SeedBinTrait);
    if (!bin) throw new Error("no seed bin on the farm");
    const { x, y, z } = readPosition(bin);
    await standAt(yard, [x, y + 0.5, z + 1]);

    press(yard, bin);

    expect(readAct(yard.character)).toBe(FieldAct.HandOver);
    //  While the seed shows in the hand, a press buys no second one.
    stepSeconds(yard.farm, 0.6);
    press(yard, bin);
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(1);
    stepSeconds(yard.farm, seedHoldSeconds);
    press(yard, bin);
    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(2);
}, 20_000);

it("buys a seed straight after a sale's hand-over", async ({ scene }) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Wheat]: 6 });
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    const [bin] = yard.farm.world.query(SeedBinTrait);
    if (!bin) throw new Error("no seed bin on the farm");
    const { x, y, z } = readPosition(bin);
    //  The walk waits out the farmer's 0.58 s act, well inside the
    //  seed's 1.16 s hold had the sale been a purchase.
    await standAt(yard, [x, y + 0.5, z + 1]);

    press(yard, bin);

    expect(countItem(yard.character, FarmItem.TreeSeed)).toBe(1);
}, 20_000);

it("hands a filled request over at the board", async ({ scene }) => {
    const yard = await openFarm(scene);
    await passFirstSale(yard);
    give(yard, readRequest(yard, 0).items);
    await standAt(yard, boardSidePosition);

    press(yard, findBoard(yard));

    expect(readAct(yard.character)).toBe(FieldAct.HandOver);
}, 20_000);

it("walks light whatever the bag holds", async ({ scene }) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Wheat]: 40 });

    expect(readMovementClips(yard.character)).toBeUndefined();
});

//  A carrying villager's sack reads the same bag count; the character
//  here is only a bag to fill.
it("sizes a carrying villager's sack small at 1 good, middling at 12 and full at 30", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    expect(readSackSize(yard.character)).toBe(0);

    give(yard, { [FarmItem.Wheat]: 1 });
    expect(readSackSize(yard.character)).toBe(1);
    give(yard, { [FarmItem.Wheat]: 10 });
    expect(readSackSize(yard.character)).toBe(1);
    give(yard, { [FarmItem.Stone]: 1 });
    expect(readSackSize(yard.character)).toBe(2);
    give(yard, { [FarmItem.Wood]: 18 });

    expect(readSackSize(yard.character)).toBe(3);
});
