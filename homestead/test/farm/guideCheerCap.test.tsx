// @vitest-environment node
import { expect } from "vitest";
import {
    stepSeconds,
    MovementTrait,
    requireAuthority,
    readGameSeconds,
} from "@spawnite/engine/core";
import {
    GatheringTrait,
    WorkTrait,
    isAtGathering,
} from "../../src/kits/diorama-village";
import { GuideTrait, isCelebrating, villageCheer } from "../../src/farm/guide";
import { it, openFarm, standWorkshopBuilt } from "./farmyard";
import { settle, handOver } from "./guideYard";
import { mill } from "../../src/farm/workshops";
import { setTrait } from "../writes";

it("ends the cheer at its cap when a villager it calls can never reach its spot", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    standWorkshopBuilt(yard, mill.name);
    await settle(yard);
    const miller = yard.farm.world
        .query(WorkTrait)
        .find((worker) => worker.get(WorkTrait)?.place === "mill");
    if (!miller) throw new Error("no miller");
    setTrait(requireAuthority(yard.farm.world), miller, MovementTrait, {
        speed: 0,
    });

    await handOver(yard);
    stepSeconds(yard.farm, villageCheer.leadSeconds + 0.1);
    await settle(yard);
    const { world } = yard.farm;
    expect(miller.has(GatheringTrait)).toBe(true);
    expect(isAtGathering(miller)).toBe(false);

    setTrait(requireAuthority(world), world, GuideTrait, {
        cheerStartsAtSeconds:
            readGameSeconds(world) - villageCheer.waitSeconds + 0.5,
    });
    stepSeconds(yard.farm, 0.25);
    expect(isCelebrating(world)).toBe(true);
    expect(isAtGathering(miller)).toBe(false);
    stepSeconds(yard.farm, 0.3);
    expect(isCelebrating(world)).toBe(false);
    await settle(yard);
    expect(yard.farm.world.query(GatheringTrait)).toHaveLength(0);
}, 60_000);
