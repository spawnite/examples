// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { FarmArea } from "../../src/farm/areas";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { isGoalEnemyAwake } from "../../src/farm/FirstGuide";
import { findGuideTarget } from "../../src/farm/guide";
import { it, openFarm, readPosition, standAt } from "./farmyard";

//  The goal's picture floats over an enemy's foot at a height a pea is far
//  below, so it hides while the enemy is awake, whose bar marks it then.
it("hides the goal's picture over an enemy while it is awake, and shows it again once it sleeps", async ({
    scene,
}) => {
    const yard = await openFarm(scene, undefined, { heldFrom: FarmArea.Lane });
    const { world } = yard.farm;
    //  An enemy wakes only at a player who holds the sword.
    setTrait(requireAuthority(world), world, SwordCraftedTrait, { crafts: 1 });
    const enemy = findGuideTarget(world) ?? expect.unreachable("no enemy");
    expect(isGoalEnemyAwake(world)).toBe(false);

    const { x, y, z } = readPosition(enemy);
    await standAt(yard, [x + 2, y + 0.5, z]);
    expect(isGoalEnemyAwake(world)).toBe(true);

    await standAt(yard, [x + 20, y + 0.5, z]);
    expect(isGoalEnemyAwake(world)).toBe(false);
}, 120_000);
