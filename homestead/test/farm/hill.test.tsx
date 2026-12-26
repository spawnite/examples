// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    InteractTrait,
    readDisplayName,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    BuildStageTrait,
    GatherableKind,
    GatherableTrait,
    readStageCost,
    ResidenceTrait,
    VillagerTrait,
} from "../../src/kits/diorama-village";
import {
    findHillSite,
    HillHouse,
    hillHouseRules,
    hillRules,
    isHillOpen,
} from "../../src/farm/hill";
import {
    findGuideTarget,
    findRoad,
    GuideStep,
    GuideTrait,
    isMilestone,
    readGuideStep,
} from "../../src/farm/guide";
import { HouseRepairTrait, isHouseRepaired } from "../../src/farm/houses";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { guideMoments, MomentsTrait } from "../../src/farm/moments";
import { findNextHillRepair, readHillStage } from "../../src/farm/harbourSites";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import {
    give,
    it,
    onRoad,
    openSavedHarbour,
    press,
    readCoins,
    readRecord,
    standAt,
    swingSeconds,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";

//  The harbour's hill: a site at its bridge the player pays to take down
//  in stages, then three houses each repaired in stages for its villager
//  to move in.

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

const requireSite = ({ farm }: Pick<Farmyard, "farm">) =>
    findHillSite(farm.world) ?? expect.unreachable("no hill site");

/** The hill house `house`. */
function findHillHouse({ farm }: Pick<Farmyard, "farm">, house: HillHouse) {
    return (
        farm.world
            .query(HouseRepairTrait)
            .find((entity) => entity.get(HouseRepairTrait)?.house === house) ??
        expect.unreachable(`no ${house} house on the harbour`)
    );
}

/** Repairs the hill house `house` whole, one press a stage. */
async function repairHillHouse(yard: Yard, house: HillHouse) {
    const rules = hillHouseRules[house];
    const entity = findHillHouse(yard, house);
    const [x, y, z] = rules.position;
    give(yard, rules.cost.items, rules.cost.coins);
    for (let stage = 1; stage <= rules.buildStages; stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        await standAt(yard, [x, y + 0.5, z + rules.depth / 2 + 1]);
        press(yard, entity);
        expect(entity.get(BuildStageTrait)?.stage, house).toBe(stage);
    }
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    return entity;
}

/** Pays `site`'s every stage at the gate, one press each. */
async function payEveryStage(yard: Yard, site: Entity) {
    give(yard, hillRules.cost.items, hillRules.cost.coins);
    for (let stage = 1; stage <= hillRules.buildStages; stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        await standAt(yard, harbourPlaces.hillGateSide);
        press(yard, site);
        expect(site.get(BuildStageTrait)?.stage).toBe(stage);
    }
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
}

/** Whether the guide's `target` is one of the harbour meadow's oaks, the
 *  harbour's one source of wood. */
const isMeadowOak = (target: Entity | null | undefined) =>
    target?.get(GatherableTrait)?.kind === GatherableKind.Tree;

it("takes the bridge's fence down a stage at each press that pays one, refuses a short one, and opens the hill at the last", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    const site = requireSite(yard);
    expect(isHillOpen(site)).toBe(false);

    const first = readStageCost(hillRules, 0);
    give(yard, first.items, first.coins - 1);
    await standAt(yard, harbourPlaces.hillGateSide);
    expect(site.get(InteractTrait)?.prompt).toMatch(/^Open the hill · /);
    press(yard, site);
    expect(site.get(BuildStageTrait)?.stage).toBe(0);
    give(yard, {}, 1);
    stepSeconds(yard.farm, swingSeconds);
    press(yard, site);
    expect(site.get(BuildStageTrait)?.stage).toBe(1);
    expect(readCoins(yard)).toBe(0);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);

    //  The rest of the stages, from an empty bag: what stage one paid is
    //  taken off the whole.
    give(yard, {}, 0);
    for (let stage = 1; stage < hillRules.buildStages; stage += 1) {
        const share = readStageCost(hillRules, stage);
        give(yard, share.items, share.coins);
        stepSeconds(yard.farm, swingSeconds);
        press(yard, site);
        expect(site.get(BuildStageTrait)?.stage).toBe(stage + 1);
    }
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    expect(isHillOpen(site)).toBe(true);
}, 120_000);

it("repairs each hill house in stages once the hill is open, and moves its villager in at the last", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    await payEveryStage(yard, requireSite(yard));
    for (const house of Object.values(HillHouse)) {
        const rules = hillHouseRules[house];
        const entity = await repairHillHouse(yard, house);
        expect(isHouseRepaired(entity)).toBe(true);
        expect(entity.get(ResidenceTrait)?.occupied, house).toBe(true);
        expect(
            yard.farm.world
                .query(VillagerTrait)
                .some(
                    (villager) => readDisplayName(villager) === rules.villager,
                ),
            rules.villager,
        ).toBe(true);
    }
}, 180_000);

it("gives every hill villager a name no other villager wears", () => {
    const names = Object.values(hillHouseRules).map(({ villager }) => villager);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names)
        expect(["Bram", "Wren", "Hazel", "Marigold", "Tobin"]).not.toContain(
            name,
        );
});

/** Stands the guide at `step` on `yard`'s world, every lesson done. */
async function standGuideAt(yard: Pick<Farmyard, "farm">, step: GuideStep) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, GuideTrait, { step });
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: [...guideMoments],
        crop: null,
    });
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
}

it("leads the chain to the hill's gate as a milestone, then to each hill house in turn", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const settle = async () => {
        stepSeconds(yard.farm, 0.1);
        await act(async () => undefined);
    };
    const readTarget = () => findGuideTarget(world);
    give(yard, {}, hillRules.cost.coins);
    await standGuideAt(yard, GuideStep.OpenHill);
    expect(isMilestone(GuideStep.OpenHill)).toBe(true);
    //  Short of wood, the nearest whole meadow oak. Short of stone alone,
    //  which the harbour has no boulder for, the road toward the farm's
    //  stand. Then the gate once the bag holds both.
    expect(isMeadowOak(readTarget())).toBe(true);
    give(yard, { [FarmItem.Wood]: hillRules.cost.items[FarmItem.Wood] });
    await settle();
    expect(readTarget()).toBe(findRoad(world, FarmMap.Farm));
    give(yard, { [FarmItem.Stone]: hillRules.cost.items[FarmItem.Stone] });
    await settle();
    expect(readTarget()).toBe(requireSite(yard));

    await payEveryStage(yard, requireSite(yard));
    await settle();
    expect(readGuideStep(world)).toBe(GuideStep.RepairStallkeeper);
    //  The gate spent the bag's wood and stone: the first house leads to a
    //  meadow oak again, and with every oak felled, to the road.
    const { cost } = hillHouseRules[HillHouse.Stallkeeper];
    give(yard, {}, cost.coins);
    await settle();
    expect(isMeadowOak(readTarget())).toBe(true);
    for (const oak of world.query(GatherableTrait))
        setTrait(authority, oak, GatherableTrait, {
            state: "depleted",
            waitStartAtSeconds: readGameSeconds(world),
        });
    await settle();
    expect(readTarget()).toBe(findRoad(world, FarmMap.Farm));
    const repairSteps = {
        [HillHouse.Stallkeeper]: GuideStep.RepairStallkeeper,
        [HillHouse.QuayHand]: GuideStep.RepairQuayHand,
        [HillHouse.Carter]: GuideStep.RepairCarter,
    };
    for (const house of Object.values(HillHouse)) {
        await standGuideAt(yard, repairSteps[house]);
        give(
            yard,
            hillHouseRules[house].cost.items,
            hillHouseRules[house].cost.coins,
        );
        await settle();
        expect(readTarget(), house).toBe(findHillHouse(yard, house));
        await repairHillHouse(yard, house);
        await settle();
        expect(readGuideStep(world), house).not.toBe(repairSteps[house]);
    }
}, 180_000);

it("keeps leading to the hill's gate and its next house from the village, toward their wood and stone and then back up the road", async ({
    scene,
}) => {
    const harbour = await openSavedHarbour(scene, null);
    const { world } = harbour.farm;
    await standGuideAt(harbour, GuideStep.OpenHill);
    give(harbour, {}, hillRules.cost.coins);
    stepSeconds(harbour.farm, 0.1);
    expect(isMeadowOak(findGuideTarget(world))).toBe(true);

    //  Off the harbour, short of wood and stone: toward them, never the
    //  road back; then, the bag full, the road back to the gate.
    const village = await walkRoad(
        scene,
        harbour,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const readVillageTarget = () => findGuideTarget(village.farm.world);
    expect(readGuideStep(village.farm.world)).toBe(GuideStep.OpenHill);
    expect(readVillageTarget()).toBeDefined();
    expect(readVillageTarget()).not.toBe(
        findRoad(village.farm.world, FarmMap.Harbour),
    );
    give(village, hillRules.cost.items);
    stepSeconds(village.farm, 0.1);
    expect(readVillageTarget()).toBe(
        findRoad(village.farm.world, FarmMap.Harbour),
    );
    const back = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    expect(findGuideTarget(back.farm.world)).toBe(requireSite(back));

    //  The gate open, the first house leads the same way.
    await payEveryStage(back, requireSite(back));
    give(back, {}, hillHouseRules[HillHouse.Stallkeeper].cost.coins);
    stepSeconds(back.farm, 0.1);
    expect(readGuideStep(back.farm.world)).toBe(GuideStep.RepairStallkeeper);
    const again = await walkRoad(
        scene,
        back,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const readAgain = () => findGuideTarget(again.farm.world);
    expect(readAgain()).toBeDefined();
    expect(readAgain()).not.toBe(findRoad(again.farm.world, FarmMap.Harbour));
    give(again, hillHouseRules[HillHouse.Stallkeeper].cost.items);
    stepSeconds(again.farm, 0.1);
    expect(readAgain()).toBe(findRoad(again.farm.world, FarmMap.Harbour));
    const up = await walkRoad(
        scene,
        again,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    expect(findGuideTarget(up.farm.world)).toBe(
        findHillHouse(up, HillHouse.Stallkeeper),
    );
}, 240_000);

it("reads the hill's stage and its next house's from the harbour's kept land on another map, as the guide's card shows them", async ({
    scene,
}) => {
    const harbour = await openSavedHarbour(scene, null);
    const site = requireSite(harbour);
    const share = readStageCost(hillRules, 0);
    give(harbour, share.items, share.coins);
    stepSeconds(harbour.farm, swingSeconds);
    await standAt(harbour, harbourPlaces.hillGateSide);
    press(harbour, site);
    expect(site.get(BuildStageTrait)?.stage).toBe(1);
    const toVillage = onRoad(FarmMap.Harbour, FarmMap.Village);
    const village = await walkRoad(scene, harbour, toVillage);
    expect(readHillStage(village.farm.world)).toBe(1);
    expect(findNextHillRepair(village.farm.world)).toMatchObject({
        house: HillHouse.Stallkeeper,
        stage: 0,
    });

    const back = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    const authority = requireAuthority(back.farm.world);
    setTrait(authority, requireSite(back), BuildStageTrait, {
        stage: hillRules.buildStages,
    });
    setTrait(
        authority,
        findHillHouse(back, HillHouse.Stallkeeper),
        BuildStageTrait,
        { stage: hillHouseRules[HillHouse.Stallkeeper].buildStages },
    );
    setTrait(
        authority,
        findHillHouse(back, HillHouse.QuayHand),
        BuildStageTrait,
        {
            stage: 2,
        },
    );
    stepSeconds(back.farm, 0.1);
    const again = await walkRoad(scene, back, toVillage);
    expect(readHillStage(again.farm.world)).toBe(hillRules.buildStages);
    expect(findNextHillRepair(again.farm.world)).toMatchObject({
        house: HillHouse.QuayHand,
        stage: 2,
    });
}, 240_000);

it("keeps the hill's open bridge, each house's repair and its villager through a closed game", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    await payEveryStage(yard, requireSite(yard));
    await repairHillHouse(yard, HillHouse.Stallkeeper);
    const quayHand = findHillHouse(yard, HillHouse.QuayHand);
    const share = readStageCost(hillHouseRules[HillHouse.QuayHand], 0);
    give(yard, share.items, share.coins);
    stepSeconds(yard.farm, swingSeconds);
    const [x, y, z] = hillHouseRules[HillHouse.QuayHand].position;
    await standAt(yard, [
        x,
        y + 0.5,
        z + hillHouseRules[HillHouse.QuayHand].depth / 2 + 1,
    ]);
    press(yard, quayHand);
    expect(quayHand.get(BuildStageTrait)?.stage).toBe(1);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const next = await openSavedHarbour(scene, record);
    expect(isHillOpen(requireSite(next))).toBe(true);
    const stall = findHillHouse(next, HillHouse.Stallkeeper);
    expect(isHouseRepaired(stall)).toBe(true);
    expect(stall.get(ResidenceTrait)?.occupied).toBe(true);
    expect(
        findHillHouse(next, HillHouse.QuayHand).get(BuildStageTrait)?.stage,
    ).toBe(1);
}, 180_000);
