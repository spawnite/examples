// @vitest-environment node
//  A file of its own: the shut-gate return keeps each map's gate line for
//  the module's life, and no other case here steps a map but the glade,
//  so a line read from the wrong map finds nothing kept to hide it.
import { expect } from "vitest";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { act } from "react";
import { AxePulledTrait } from "../../src/farm/gladeGoals";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { FarmMap, isRoadOpen } from "../../src/farm/maps";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { it, openNewGlade, startNewFarm } from "./farmyard";

it("starts a new farm on a glade whose lessons are done, the gate shut again behind the fresh lessons", async ({
    scene,
}) => {
    const yard = await openNewGlade(scene);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, AxePulledTrait, { isPulled: true });
    setTrait(authority, world, SwordCraftedTrait, { crafts: 1 });
    setTrait(authority, world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    setTrait(authority, world, DummyTrainingTrait, { isDodgeLanded: true });
    stepSeconds(yard.farm, 0.5);
    await act(async () => undefined);
    const isRoadOpenBefore = isRoadOpen(world, FarmMap.Glade, FarmMap.Farm);

    await startNewFarm(yard);

    expect(isRoadOpenBefore).toBe(true);
    expect(isRoadOpen(world, FarmMap.Glade, FarmMap.Farm)).toBe(false);
    expect(world.get(AxePulledTrait)?.isPulled).toBe(false);
    expect(world.get(GuideTrait)?.step).toBe(GuideStep.PullAxe);
}, 120_000);
