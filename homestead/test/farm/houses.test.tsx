// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    OneShotClipTrait,
    readDisplayName,
    readTickRate,
    stepSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    BuildStageAdvancedEvent,
    FieldAct,
    isWandering,
    readStageCost,
    VillageRefusal,
    ResidenceTrait,
    ResidentMovedInEvent,
    VillagerTrait,
    BuildStageRefusedEvent,
    WorkTrait,
} from "../../src/kits/diorama-village";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    houseRules,
    HouseRepairTrait,
    isHouseRepaired,
    readHouseStage,
    VillageHouse,
} from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { Village } from "../../src/scenes/Village";
import {
    give,
    it,
    openSavedFarm,
    openVillage,
    press,
    readCoins,
    readRecord,
    standAt,
    swingSeconds,
    type Farmyard,
} from "./farmyard";

/** The village house `house`. */
function findHouse({ farm }: Farmyard, house: VillageHouse): Entity {
    const found = farm.world
        .query(HouseRepairTrait)
        .find((entity) => entity.get(HouseRepairTrait)?.house === house);
    if (!found) throw new Error(`no ${house} house on the village`);
    return found;
}

/** Stands the character at `house`'s door, within its press's reach. */
async function standAtHouse(yard: Farmyard, house: VillageHouse) {
    const [x, y, z] = houseRules[house].position;
    await standAt(yard, [x, y + 0.5, z + houseRules[house].depth / 2 + 1]);
}

/** Presses `house` once its last swing has played. */
function pressHouse(yard: Farmyard, house: VillageHouse) {
    stepSeconds(yard.farm, swingSeconds);
    press(yard, findHouse(yard, house));
}

/** Whether `name` stands on the village, moved in. */
const isMovedIn = ({ farm }: Farmyard, name: string) =>
    farm.world
        .query(VillagerTrait)
        .some((villager) => readDisplayName(villager) === name);

it("repairs a house a stage at each press that pays one, and moves its villager in at the last", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const house = VillageHouse.Farmhand;
    const rules = houseRules[house];
    await standAtHouse(yard, house);

    //  A press short of the first stage's share raises nothing, and is
    //  refused with what it lacks.
    pressHouse(yard, house);
    expect(readHouseStage(findHouse(yard, house))).toBe(0);
    expect(
        readHeldEvents(yard.farm.world, BuildStageRefusedEvent),
    ).toContainEqual(
        expect.objectContaining({
            by: yard.character,
            coins: readStageCost(rules, 0).coins,
        }),
    );

    give(yard, rules.cost.items, rules.cost.coins);
    for (let stage = 1; stage <= rules.buildStages; stage += 1) {
        pressHouse(yard, house);
        expect(readHouseStage(findHouse(yard, house))).toBe(stage);
    }
    expect(
        readHeldEvents(yard.farm.world, BuildStageAdvancedEvent),
    ).toHaveLength(rules.buildStages);
    expect(isHouseRepaired(findHouse(yard, house))).toBe(true);
    expect(readCoins(yard)).toBe(0);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);
    expect(countItem(yard.character, FarmItem.Stone)).toBe(0);

    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    expect(findHouse(yard, house).get(ResidenceTrait)?.occupied).toBe(true);
    expect(readHeldEvents(yard.farm.world, ResidentMovedInEvent)).toHaveLength(
        1,
    );
    expect(isMovedIn(yard, rules.villager)).toBe(true);

    //  A press on a repaired house takes nothing more.
    give(yard, rules.cost.items, rules.cost.coins);
    pressHouse(yard, house);
    expect(readCoins(yard)).toBe(rules.cost.coins);
}, 60_000);

it("answers a repair pressed while the last swing still plays, and raises nothing", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const house = VillageHouse.Farmhand;
    const rules = houseRules[house];
    give(yard, rules.cost.items, rules.cost.coins);
    await standAtHouse(yard, house);

    pressHouse(yard, house);
    press(yard, findHouse(yard, house));

    expect(readHouseStage(findHouse(yard, house))).toBe(1);
    expect(
        readHeldEvents(yard.farm.world, BuildStageRefusedEvent),
    ).toContainEqual(
        expect.objectContaining({
            by: yard.character,
            refusal: VillageRefusal.ActorBusy,
            coins: 0,
            items: {},
        }),
    );
});

it("moves each house's villager in to stroll near its door, with no work loop and no stoop while idle", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    for (const house of Object.values(VillageHouse)) {
        const rules = houseRules[house];
        await standAtHouse(yard, house);
        give(yard, rules.cost.items, rules.cost.coins);
        for (let stage = 1; stage <= rules.buildStages; stage += 1)
            pressHouse(yard, house);
    }
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    await standAt(yard, [0, 1.5, 0]);

    //  Tobin keeps the cart's posts by the clock, which days.test reads.
    const strollers = Object.values(VillageHouse).filter(
        (house) => house !== VillageHouse.CartDriver,
    );
    const residents = strollers.map((house) => {
        const name = houseRules[house].villager;
        const npc = yard.farm.world
            .query(VillagerTrait)
            .find((villager) => readDisplayName(villager) === name);
        if (!npc) throw new Error(`${name} did not move in`);
        return npc;
    });
    const starts = residents.map((npc) => {
        const at = npc.get(TransformTrait)?.position;
        return { x: at?.x ?? 0, z: at?.z ?? 0 };
    });
    const clips = new Set<string>();
    const farthest = residents.map(() => 0);
    const tickSeconds = 1 / readTickRate(yard.farm.world);
    for (let elapsed = 0; elapsed < 30; elapsed += tickSeconds) {
        stepSeconds(yard.farm, tickSeconds);
        residents.forEach((npc, index) => {
            const clip = npc.get(OneShotClipTrait)?.name;
            if (clip) clips.add(clip);
            const at = npc.get(TransformTrait)?.position;
            const start = starts[index];
            if (at && start)
                farthest[index] = Math.max(
                    farthest[index] ?? 0,
                    Math.hypot(at.x - start.x, at.z - start.z),
                );
        });
    }
    for (const npc of residents) {
        expect(isWandering(npc.get(VillagerTrait)?.wander ?? 0)).toBe(true);
        expect(npc.has(WorkTrait)).toBe(false);
    }
    //  Each strolls, and none plays a clip while nothing is asked of it.
    for (const distance of farthest) expect(distance).toBeGreaterThan(0.3);
    expect([...clips]).not.toContain(FieldAct.Stoop);
}, 90_000);

it("keeps no house's villager out of a house the player has not repaired", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    stepSeconds(yard.farm, 1);
    for (const house of Object.values(VillageHouse))
        expect(findHouse(yard, house).get(ResidenceTrait)?.occupied).toBe(
            false,
        );
}, 60_000);

it("splits each house's repair cost over its stages, every share paying some of it", () => {
    for (const rules of Object.values(houseRules)) {
        let coins = 0;
        for (let stage = 0; stage < rules.buildStages; stage += 1) {
            const share = readStageCost(rules, stage);
            expect(share.coins).toBeGreaterThan(0);
            coins += share.coins;
        }
        expect(coins).toBe(rules.cost.coins);
    }
});

it("keeps a house's repair stage and its villager through a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Village);
    const raised = VillageHouse.Woodcutter;
    const repaired = VillageHouse.CartDriver;
    await standAtHouse(first, raised);
    const share = readStageCost(houseRules[raised], 0);
    give(first, share.items, share.coins);
    pressHouse(first, raised);
    const { cost, buildStages } = houseRules[repaired];
    give(first, cost.items, cost.coins);
    await standAtHouse(first, repaired);
    for (let stage = 0; stage < buildStages; stage += 1)
        pressHouse(first, repaired);
    stepSeconds(first.farm, 0.5);
    await act(async () => undefined);
    const record = readRecord(first.session);
    await first.farm.unmount();

    const next = await openSavedFarm(scene, record, Village);
    stepSeconds(next.farm, 0.5);
    await act(async () => undefined);

    expect(readHouseStage(findHouse(next, raised))).toBe(1);
    expect(findHouse(next, raised).get(ResidenceTrait)?.occupied).toBe(false);
    expect(isHouseRepaired(findHouse(next, repaired))).toBe(true);
    expect(findHouse(next, repaired).get(ResidenceTrait)?.occupied).toBe(true);
    expect(isMovedIn(next, houseRules[repaired].villager)).toBe(true);
}, 120_000);
