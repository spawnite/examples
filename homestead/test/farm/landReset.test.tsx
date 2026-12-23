// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import { requireAuthority, setTrait, stepSeconds } from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { AxePulledTrait } from "../../src/farm/gladeGoals";
import { GuideStep, readGuideStep } from "../../src/farm/guide";
import { FarmMap, FarmMapTrait, RoadGateTrait } from "../../src/farm/maps";
import { type SavedLand } from "../../src/farm/save";
import { gladeLandVersion } from "../../src/farm/saves/migrations";
import { Glade } from "../../src/scenes/Glade";
import { findLandOwner, it, loadFarmWorld, readRecord } from "./farmyard";

/** A land record from before the glade, of a farm well past the lane: the
 *  glade done, the village open and the bakery's step under way. */
function writeLivedInRecord() {
    const { world, session } = loadFarmWorld(null);
    const record = readRecord(session);
    world.destroy();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    const land = owner.state as SavedLand;
    const farm = land.maps[FarmMap.Farm] ?? expect.unreachable("no farm");
    owner.version = gladeLandVersion - 1;
    owner.state = {
        ...land,
        map: FarmMap.Village,
        opened: [FarmMap.Village],
        visited: [FarmMap.Glade, FarmMap.Farm, FarmMap.Village],
        guide: GuideStep.Bake,
        day: 6,
        maps: {
            ...land.maps,
            [FarmMap.Glade]: {
                ...farm,
                glade: { isAxePulled: true, felledOaks: 3, swordCrafts: 1 },
            },
        },
    } satisfies SavedLand;
    return record;
}

it("starts a farm saved before the glade over on the glade, at its first step with its road shut", async ({
    scene,
}) => {
    const { world, session } = loadFarmWorld(writeLivedInRecord());

    expect(world.get(FarmMapTrait)).toMatchObject({
        visited: [],
        from: null,
        opened: [],
    });
    expect(readGuideStep(world)).toBe(GuideStep.PullAxe);
    expect(world.get(AxePulledTrait)?.isPulled).toBe(false);
    expect(world.get(SwordCraftedTrait)?.crafts).toBe(0);

    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(glade, 0.5);
    await act(async () => undefined);

    expect([...world.query(RoadGateTrait)]).toHaveLength(1);
    expect(findLandOwner(readRecord(session))?.state).toMatchObject({
        guide: GuideStep.PullAxe,
        day: 0,
        opened: [],
    });
}, 90_000);
