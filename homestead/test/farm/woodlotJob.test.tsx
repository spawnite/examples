// @vitest-environment node
import { expect } from "vitest";
import { readStandingLand } from "../../src/farm/jobLand";
import {
    readGameSeconds,
    removeTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import {
    GatherableMachine,
    GatherableTrait,
} from "../../src/kits/diorama-village";
import { VillageHouse } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import {
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    VillagerJob,
} from "../../src/farm/jobs";
import { DayTallyTrait } from "../../src/farm/tally";
import { woodlotPosition } from "../../src/farm/woodlot";
import { woodlotJob, woodlotRules } from "../../src/farm/woodlotJob";
import {
    findJobCrate,
    growWhole,
    it,
    openVillage,
    press,
    readPosition,
    repairHouse,
    shakeWith,
    standAt,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";
import {
    awayPosition,
    findSpots,
    isHis,
    openWoodlotVillage,
    readCrate,
} from "./woodlotYard";

it("plants the woodlot's empty spots, fells each tree he planted once grown, and stacks its wood, none of it the player's takings", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const woodcutter = await openWoodlotVillage(yard);
    expect(woodcutter.has(JobTrait)).toBe(true);

    stepUntil(yard.farm, () => findSpots(yard).every(isHis), {
        maxSeconds: 120,
    });
    for (const spot of findSpots(yard))
        expect(spot.has(GatherableMachine.is.sprout)).toBe(true);

    for (const spot of findSpots(yard)) growWhole(yard, spot);
    stepUntil(yard.farm, () => (readCrate(yard)[FarmItem.Wood] ?? 0) > 0, {
        maxSeconds: 120,
    });

    //  A fell gives 1 or 2 wood, all of it stacked: under six keeps no
    //  wage.
    expect(readCrate(yard)[FarmItem.Wood]).toBeGreaterThanOrEqual(1);
    expect(countFelled(yard)).toBeGreaterThan(0);
    expect(yard.farm.world.get(DayTallyTrait)?.taken).toEqual({});
}, 120_000);

/** The spots he has felled since they stood grown, as stumps or planted
 *  again. */
const countFelled = (yard: Farmyard) =>
    findSpots(yard).filter((spot) => !spot.has(GatherableMachine.is.whole))
        .length;

it("leaves a tree the player planted to the player", async ({ scene }) => {
    const yard = await openVillage(scene);
    await writePatchOpen(yard, woodlotPosition);
    const [players] = findSpots(yard);
    const at = readPosition(players);
    addItem(requireAuthority(yard.farm.world), yard.character, {
        item: FarmItem.TreeSeed,
        count: 1,
    });
    await standAt(yard, [at.x + 1, at.y + 0.5, at.z]);
    press(yard, players);
    expect(players.has(GatherableMachine.is.sprout)).toBe(true);
    growWhole(yard, players);

    const woodcutter = await repairHouse(yard, VillageHouse.Woodcutter);
    if (!woodcutter) throw new Error("the woodcutter did not move in");
    await shakeWith(yard, woodcutter, awayPosition);
    stepUntil(
        yard.farm,
        () =>
            findSpots(yard).filter(isHis).length === findSpots(yard).length - 1,
        { maxSeconds: 120 },
    );
    stepSeconds(yard.farm, 10);

    expect(isHis(players)).toBe(false);
    expect(players.has(GatherableMachine.is.whole)).toBe(true);
    expect(players.get(GatherableTrait)?.hits).toBe(0);
}, 120_000);

it("waits while the woodlot's crate is full", async ({ scene }) => {
    const yard = await openVillage(scene);
    const woodcutter = await openWoodlotVillage(yard);
    setTrait(
        requireAuthority(yard.farm.world),
        findJobCrate(yard, VillagerJob.Woodlot),
        JobCrateTrait,
        { goods: { [FarmItem.Wood]: woodlotRules.crateRoom } },
    );
    stepSeconds(yard.farm, 3);

    expect(woodcutter.get(JobTrait)?.blocked).toBe(JobBlock.CrateFull);
}, 60_000);

it("reads his pace the same whether a stump of the player's has cleared, as a night and an arrival each meet it", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    await openWoodlotVillage(yard);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const [spot] = findSpots(yard);
    //  The player's fell: a stump with no mark of his, as the last swing
    //  leaves it, which the land's timer clears to an empty spot.
    removeTrait(authority, spot, JobHeldTrait);
    setTrait(authority, spot, GatherableTrait, {
        state: "depleted",
        waitStartAtSeconds: readGameSeconds(world),
        waitHeldAtSeconds: null,
    });
    const stump = structuredClone(woodlotJob.readRate(readStandingLand(world)));
    setTrait(authority, spot, GatherableTrait, {
        state: "empty",
        waitStartAtSeconds: null,
        waitHeldAtSeconds: null,
    });

    expect(stump).not.toBeNull();
    expect(woodlotJob.readRate(readStandingLand(world))).toEqual(stump);
}, 120_000);
