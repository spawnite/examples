import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    advanceGatherable,
    GatherableMachine,
    GatherableTrait,
} from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import {
    findSavedBag,
    findSources,
    isSavedGood,
    meetWorkings,
    openMine,
    swingAt,
} from "./mineYard";
import {
    GuideStep,
    GuideTrait,
    findGuideTarget,
    readGuideStep,
    readShownGuideStep,
} from "../../src/farm/guide";
import { readWorldChapter } from "../../src/farm/goalPlate";
import {
    isMouthSeamMined,
    MineMilestoneTrait,
    readMouthSeamName,
} from "../../src/farm/mine";
import { FarmMap } from "../../src/farm/maps";
import mineMap from "../../src/maps/mine.json";
import { ForgeTool, ForgedTrait } from "../../src/farm/forged";
import {
    give,
    it,
    openMap,
    press,
    readPosition,
    readRecord,
    swingSeconds,
} from "./farmyard";
import { setTrait } from "../writes";

//  The mine's sources: an ore seam beside each mouth and the quarry's
//  boulders, the chapter's pips they fill, and the bag they hold.

it("stands an ore seam beside each mouth and two stone boulders at the quarry, and leads the player to the nearest seam", async ({
    scene,
}) => {
    const mine = await openMine(scene);
    const seams = findSources(mine, FarmItem.CopperOre);
    const mouths = Object.values(mineMap.props).filter(
        ({ kind }) => kind === "mine-entrance",
    );
    expect(seams).toHaveLength(mouths.length);
    for (const mouth of mouths) {
        const [x, z] = mouth.position;
        const near = seams.map((seam) => {
            const at = readPosition(seam);
            return Math.hypot(at.x - x, at.z - z);
        });
        //  Beside the mouth, outside its frame, where a door can stand.
        expect(Math.min(...near), mouth.position.join()).toBeGreaterThan(2);
        expect(Math.min(...near), mouth.position.join()).toBeLessThan(5.5);
    }
    expect(findSources(mine, FarmItem.Stone)).toHaveLength(2);

    //  At the mine's chapter's first step, from the road's arrival, the
    //  west seam stands nearest.
    const { world } = mine.farm;
    openMap(mine, FarmMap.Mine);
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.MineCopper,
    });
    stepSeconds(mine.farm, 0.5);
    const [west, main] = seams;
    expect(readShownGuideStep(world)).toBe(GuideStep.MineCopper);
    expect(findGuideTarget(world)).toBe(west);
    if (!west) throw new Error("no west seam");

    //  Its first seam spent fills the chapter's first pip, and the guide
    //  goes on to the workings.
    await swingAt(mine, west, 4);
    stepSeconds(mine.farm, 0.5);
    expect(world.get(MineMilestoneTrait)?.isMouthSeamMined).toBe(true);
    expect(readGuideStep(world)).toBe(GuideStep.MineWorkings);
    expect(readWorldChapter(world)).toEqual({
        title: "Bring ore to the smith",
        pips: [true, false, false, false, false, false],
    });
    //  With the workings met, short of a tool's copper, the forge's step
    //  leads on to the next whole seam, not down the road.
    meetWorkings(world);
    stepSeconds(mine.farm, 0.5);
    expect(readShownGuideStep(world)).toBe(GuideStep.ForgeTool);
    expect(findGuideTarget(world)).toBe(main);
    //  Each mouth's seam goes by its mouth's name; a quarry boulder by
    //  none.
    expect(seams.map((seam) => readMouthSeamName(world, seam))).toEqual([
        "west",
        "main",
        "ledge",
    ]);
    const [quarry] = findSources(mine, FarmItem.Stone);
    expect(quarry && readMouthSeamName(world, quarry)).toBeNull();
}, 90_000);

it("keeps the first seam's pip through a load after the seam regrows, and fills the forge's from a tool forged", async ({
    scene,
}) => {
    const mine = await openMine(scene);
    const { world } = mine.farm;
    openMap(mine, FarmMap.Mine);
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.MineCopper,
    });
    const [west] = findSources(mine, FarmItem.CopperOre);
    if (!west) throw new Error("no seams on the mine");
    await swingAt(mine, west, 4);
    //  Its 3 minutes back to whole run on at once, as a night's do.
    advanceGatherable(requireAuthority(world), west, 181);
    stepSeconds(mine.farm, 0.1);
    expect(GatherableMachine.read(west).value).toBe("whole");
    const record = readRecord(mine.session);
    await mine.farm.unmount();

    const loaded = await openMine(scene, record);
    expect(isMouthSeamMined(loaded.farm.world)).toBe(true);
    expect(readWorldChapter(loaded.farm.world)?.pips).toEqual([
        true,
        false,
        false,
        false,
        false,
        false,
    ]);

    //  A tool forged fills the third, and the first with it.
    setTrait(
        requireAuthority(loaded.farm.world),
        loaded.farm.world,
        ForgedTrait,
        { tools: [ForgeTool.Axe] },
    );
    expect(readWorldChapter(loaded.farm.world)?.pips).toEqual([
        true,
        false,
        true,
        false,
        false,
        false,
    ]);
}, 120_000);

it("gives 2 to 3 ore from a seam's fourth swing, back whole 3 minutes on, and splits it in two with the forged pickaxe", async ({
    scene,
}) => {
    const mine = await openMine(scene);
    const [west, middle] = findSources(mine, FarmItem.CopperOre);
    if (!west || !middle) throw new Error("no seams on the mine");

    //  The numbers chosen on fork 1: four swings, 2 to 3 copper ore, and
    //  whole again 3 minutes after the last.
    await swingAt(mine, west, 3);
    expect(GatherableMachine.read(west).value).toBe("whole");
    stepSeconds(mine.farm, swingSeconds);
    press(mine, west);
    expect(GatherableMachine.read(west).value).toBe("depleted");
    const ore = countItem(mine.character, FarmItem.CopperOre);
    expect(ore).toBeGreaterThanOrEqual(2);
    expect(ore).toBeLessThanOrEqual(3);

    //  Each wait runs on to a fifth of a second short of its end, and the
    //  steps cross it; mineSeams.extended waits the 3 minutes out.
    const { world } = mine.farm;
    for (const [stage, seconds, next] of [
        ["depleted", 90, "regrowing"],
        ["regrowing", 90, "whole"],
    ] as const) {
        expect(GatherableMachine.read(west).value).toBe(stage);
        setTrait(requireAuthority(world), west, GatherableTrait, {
            waitStartAtSeconds: readGameSeconds(world) - seconds + 0.2,
        });
        stepSeconds(mine.farm, 0.1);
        expect(GatherableMachine.read(west).value).toBe(stage);
        stepSeconds(mine.farm, 0.15);
        expect(GatherableMachine.read(west).value).toBe(next);
    }

    setTrait(requireAuthority(mine.farm.world), mine.farm.world, ForgedTrait, {
        tools: [ForgeTool.Pickaxe],
    });
    await swingAt(mine, middle, 2);
    expect(GatherableMachine.read(middle).value).toBe("depleted");
    expect(countItem(mine.character, FarmItem.CopperOre)).toBeGreaterThan(ore);
}, 90_000);

/** The goods the mine and its inside added, after the 16-slot bag. */
const insideGoods: readonly FarmItem[] = [
    FarmItem.CopperOre,
    FarmItem.Coal,
    FarmItem.IronOre,
    FarmItem.Glowcaps,
    FarmItem.Amethyst,
    FarmItem.Ruby,
    FarmItem.Fossil,
];

/** One stack of every good but those. */
const everyOtherGood = Object.fromEntries(
    Object.values(FarmItem)
        //  The mine inside's goods came after the mine's 16-slot bag too.
        .filter((item) => !insideGoods.includes(item))
        .map((item) => [item, 1]),
);

it("takes the first copper ore into a bag that holds a stack of every other good, a 16-slot bag saved before the mine's among them", async ({
    scene,
}) => {
    const fresh = await openMine(scene);
    give(fresh, everyOtherGood);
    const [freshSeam] = findSources(fresh, FarmItem.CopperOre);
    if (!freshSeam) throw new Error("no seams on the mine");
    await swingAt(fresh, freshSeam, 4);
    expect(GatherableMachine.read(freshSeam).value).toBe("depleted");
    expect(countItem(fresh.character, FarmItem.CopperOre)).toBeGreaterThan(0);

    //  The same bag as a 16-slot one saved before the mine kept it: its
    //  sixteen stacks, and no slot over.
    const { session, ...withGoods } = await openMine(scene);
    give(withGoods, everyOtherGood);
    const record = readRecord(session);
    await withGoods.farm.unmount();
    const slots = findSavedBag(record);
    if (!slots) throw new Error("the record keeps no bag");
    slots.splice(Object.keys(everyOtherGood).length);
    expect(slots).toHaveLength(16);
    expect(slots.every(isSavedGood)).toBe(true);
    const loaded = await openMine(scene, record);

    for (const item of Object.keys(everyOtherGood))
        expect(countItem(loaded.character, item), item).toBe(1);
    const [seam] = findSources(loaded, FarmItem.CopperOre);
    if (!seam) throw new Error("no seams on the mine");
    await swingAt(loaded, seam, 4);
    expect(GatherableMachine.read(seam).value).toBe("depleted");
    expect(countItem(loaded.character, FarmItem.CopperOre)).toBeGreaterThan(0);
}, 120_000);
