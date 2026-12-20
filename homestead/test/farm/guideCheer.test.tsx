// @vitest-environment node
import { expect } from "vitest";
import {
    stepSeconds,
    OneShotClipTrait,
    TransformTrait,
    requireAuthority,
    setTrait,
    readGameSeconds,
} from "@spawnite/engine/core";
import {
    FieldAct,
    GatheringTrait,
    WorkTrait,
} from "../../src/kits/diorama-village";
import {
    GuideStep,
    GuideTrait,
    isCelebrating,
    isVillageOpened,
    villageCheer,
} from "../../src/farm/guide";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { StallKeeperTrait } from "../../src/farm/plot";
import { it, openFarm, openSavedFarm, readRecord } from "./farmyard";
import { readStep, settle, handOver } from "./guideYard";

it("fires the cheer once as Hazel takes the job, gathers the villagers at the stall for it, then lets them go", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await handOver(yard);
    await settle(yard);
    const world = yard.farm.world;
    const cheeredAt = world.get(GuideTrait)?.cheerStartsAtSeconds;

    expect(cheeredAt).toBeTypeOf("number");
    //  The moment waits for the handshake to play.
    expect(isCelebrating(world)).toBe(false);
    expect(isVillageOpened(world)).toBe(false);
    stepSeconds(yard.farm, villageCheer.leadSeconds + 0.1);
    await settle(yard);
    expect(isCelebrating(world)).toBe(true);
    expect(isVillageOpened(world)).toBe(true);
    const workers = world.query(WorkTrait);
    expect(workers.length).toBeGreaterThan(0);
    expect(world.query(GatheringTrait)).toHaveLength(workers.length);
    //  The keeper walks round the counter to the crowd before it.
    const [keeper] = world.query(StallKeeperTrait);
    if (!keeper) throw new Error("no keeper");
    stepSeconds(yard.farm, 6);
    const spot =
        keeper.get(GatheringTrait) ?? expect.unreachable("no gathering");
    const at =
        keeper.get(TransformTrait)?.position ??
        expect.unreachable("no transform");
    expect(Math.hypot(at.x - spot.x, at.z - spot.z)).toBeLessThan(1);
    //  At the crowd it cheers, arms up, not its counter's hand-over.
    expect(spot.act).toBe(FieldAct.Cheer);
    expect(keeper.get(OneShotClipTrait)?.name).toBe(FieldAct.Cheer);

    expect(world.get(GuideTrait)?.cheerStartsAtSeconds).toBe(cheeredAt);
    //  Bring the cheer's last quarter-second into view.
    const nearEnd = readGameSeconds(world) - villageCheer.waitSeconds + 0.25;
    setTrait(requireAuthority(world), world, GuideTrait, {
        cheerStartsAtSeconds: nearEnd,
    });
    stepSeconds(yard.farm, 0.3);
    await settle(yard);

    expect(world.get(GuideTrait)?.cheerStartsAtSeconds).toBe(nearEnd);
    expect(isCelebrating(world)).toBe(false);
    expect(world.query(GatheringTrait)).toHaveLength(0);
}, 60_000);

it("starts a farm whose hand took the job at the road to the village, which stands open, and keeps it open over a reload, its sign standing with no cheer again", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await handOver(first);
    await settle(first);
    expect(readStep(first)).toBe(GuideStep.Travel);
    expect(first.farm.world.get(FarmMapTrait)?.opened).toEqual([
        FarmMap.Village,
    ]);

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(readStep(next)).toBe(GuideStep.Travel);
    expect(next.farm.world.get(GuideTrait)?.cheerStartsAtSeconds).toBeNull();
    expect(isCelebrating(next.farm.world)).toBe(false);
    expect(isVillageOpened(next.farm.world)).toBe(true);
}, 60_000);
