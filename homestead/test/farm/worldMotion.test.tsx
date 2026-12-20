// @vitest-environment node
import { expect } from "vitest";
import { act } from "react";
import {
    NpcTrait,
    OneShotClipTrait,
    readTickRate,
    requireAuthority,
    stepSeconds,
    stepUntil,
    teleport,
    WalkTargetTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    FieldAct,
    HenTrait,
    VillagerTrait,
    WorkshopMachine,
    WorkTrait,
} from "../../src/kits/diorama-village";
import { FarmItem } from "../../src/farm/items";
import { StallTrait } from "../../src/farm/plot";
import { bakery, mill } from "../../src/farm/workshops";
import {
    bakerySidePosition,
    counterSidePosition,
    millSidePosition,
} from "../../src/scenes/Farm";
import { readMovementClips } from "../../src/views/Characters";
import {
    build,
    findNearest,
    findWorkshop,
    give,
    it,
    openFarm,
    openVillage,
    press,
    readPosition,
    standAt,
    type Farmyard,
} from "./farmyard";

/** The farm's NPC named `name`. */
function findNpc({ farm }: Farmyard, name: string): Entity {
    const npc = [...farm.world.query(NpcTrait)].find(
        (entity) => entity.get(NpcTrait)?.name === name,
    );
    if (!npc) throw new Error(`no ${name} on this map`);
    return npc;
}

const readRoutine = (npc: Entity) => npc.get(NpcTrait)?.routine;

it("carries sacks from the mill while it grinds, and stops once it is done", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    await act(async () => undefined);
    stepSeconds(yard.farm, 1);
    const bram = findNpc(yard, "Bram");
    expect(readRoutine(bram)).not.toBe("work");

    give(yard, { [FarmItem.Wheat]: 6 });
    press(yard, findWorkshop(yard, mill.name));
    stepSeconds(yard.farm, 0.2);

    expect(readRoutine(bram)).toBe("work");
    expect(bram.get(WorkTrait)?.isCarrying).toBe(true);
    expect(readMovementClips(bram)).toEqual({
        idle: "carry-idle",
        walk: "carry",
        run: "carry",
    });
    stepUntil(yard.farm, () => bram.get(WorkTrait)?.isCarrying === false, {
        maxSeconds: 8,
    });
    expect(bram.get(OneShotClipTrait)?.name).toBe(FieldAct.HandOver);

    const workshop = findWorkshop(yard, mill.name);
    const clips = new Set<string>();
    stepUntil(
        yard.farm,
        () => {
            const clip = bram.get(OneShotClipTrait)?.name;
            if (clip) clips.add(clip);
            return WorkshopMachine.read(workshop).value === "ready";
        },
        { maxSeconds: mill.seconds },
    );
    expect([...clips]).toEqual([FieldAct.HandOver]);
    stepSeconds(yard.farm, 0.2);
    expect(readRoutine(bram)).not.toBe("work");
    expect(readMovementClips(bram)).toBeUndefined();
}, 60_000);

it("puts no villager to a work loop that stoops to the ground", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    await build(yard, bakery, bakerySidePosition);
    await act(async () => undefined);
    stepSeconds(yard.farm, 0.1);
    const acts = yard.farm.world
        .query(WorkTrait)
        .map((entity) => entity.get(WorkTrait)?.act);

    expect(acts.length).toBeGreaterThanOrEqual(3);
    expect(acts).not.toContain(FieldAct.Stoop);
}, 60_000);

it("carries to the oven and sets each load in by hand while the bakery bakes, then wanders near home", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, bakery, bakerySidePosition);
    await act(async () => undefined);
    stepSeconds(yard.farm, 1);
    const wren = findNpc(yard, "Wren");
    expect(readRoutine(wren)).not.toBe("work");

    give(yard, { [FarmItem.Flour]: 4 });
    press(yard, findWorkshop(yard, bakery.name));
    const tickSeconds = 1 / readTickRate(yard.farm.world);
    const clips = new Set<string>();
    const handOvers: { x: number; z: number }[] = [];
    let plays = wren.get(OneShotClipTrait)?.plays ?? 0;
    let carried = false;
    for (let elapsed = 0; elapsed < bakery.seconds; elapsed += tickSeconds) {
        stepSeconds(yard.farm, tickSeconds);
        const clip = wren.get(OneShotClipTrait)?.name;
        if (clip) clips.add(clip);
        if (wren.get(WorkTrait)?.isCarrying) carried = true;
        const played = wren.get(OneShotClipTrait)?.plays ?? 0;
        if (played !== plays && clip === FieldAct.HandOver) {
            const { x, z } = readPosition(wren);
            handOvers.push({ x, z });
        }
        plays = played;
    }
    expect(carried).toBe(true);
    expect([...clips]).toEqual([FieldAct.HandOver]);
    //  Each end of the carry sees a hand-over: at home by the door, and
    //  at the mouth of the oven on the bakery's east gable, 5.15 m east and
    //  1.5 m north of where the player presses.
    const home = wren.get(VillagerTrait);
    if (!home) throw new Error("no home");
    const pressAt = readPosition(findWorkshop(yard, bakery.name));
    expect(
        handOvers.some(
            (at) => Math.hypot(at.x - home.homeX, at.z - home.homeZ) < 1,
        ),
    ).toBe(true);
    const mouth = { x: pressAt.x + 5.15, z: pressAt.z - 1.5 };
    expect(
        handOvers.some((at) => Math.hypot(at.x - mouth.x, at.z - mouth.z) < 1),
    ).toBe(true);
    expect(home.wander).toBeGreaterThan(0);
    const targets: { x: number; z: number }[] = [];
    //  Read from where she stands as her stroll starts, so the walk home
    //  from the oven counts for nothing.
    stepUntil(yard.farm, () => readRoutine(wren) === "stay", {
        maxSeconds: 10,
    });
    const { x: startX, z: startZ } = readPosition(wren);
    let farthest = 0;
    for (let elapsed = 0; elapsed < 30; elapsed += tickSeconds) {
        stepSeconds(yard.farm, tickSeconds);
        const at = readPosition(wren);
        if (readRoutine(wren) === "stay")
            farthest = Math.max(
                farthest,
                Math.hypot(at.x - startX, at.z - startZ),
            );
        const point = wren.get(WalkTargetTrait)?.point;
        if (readRoutine(wren) === "stay" && point)
            targets.push({ x: point[0], z: point[point.length - 1] });
    }
    expect(targets.length).toBeGreaterThan(0);
    //  It walks to them, not only picks them.
    expect(farthest).toBeGreaterThan(0.3);
    for (const { x, z } of targets)
        expect(Math.hypot(x - home.homeX, z - home.homeZ)).toBeLessThanOrEqual(
            home.wander + 1e-6,
        );
}, 90_000);

it("stands at the stall between trades with no stoop, and hands the coins back on a sale", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const marigold = findNpc(yard, "Marigold");
    stepSeconds(yard.farm, 0.5);
    expect(readRoutine(marigold)).not.toBe("work");
    //  Her sweep's stoop read as a fault: she no longer works the stall.
    for (let beat = 0; beat < 50; beat += 1) {
        stepSeconds(yard.farm, 0.1);
        expect(marigold.get(OneShotClipTrait)?.name).not.toBe(FieldAct.Stoop);
    }

    give(yard, { [FarmItem.Wheat]: 6 });
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    expect(yard.character.get(OneShotClipTrait)?.name).toBe(FieldAct.HandOver);
    stepUntil(
        yard.farm,
        () => marigold.get(OneShotClipTrait)?.name === FieldAct.HandOver,
        { maxSeconds: 2 },
    );
    stepSeconds(yard.farm, 3);
    expect(readRoutine(marigold)).not.toBe("work");
}, 30_000);

it("scatters a hen from the farmer's step, and it pecks again after", async ({
    scene,
}) => {
    const yard = await openVillage(scene);
    const hen = findNpc(yard, "Hen");
    stepSeconds(yard.farm, 0.5);
    const { x, y, z } = readPosition(hen);
    expect(readRoutine(hen)).toBe("peck");

    teleport(requireAuthority(yard.farm.world), yard.character, {
        position: { x: x + 0.8, y: y + 0.5, z },
        keepVelocity: false,
    });

    stepUntil(yard.farm, () => hen.get(HenTrait)?.isFleeing === true, {
        maxSeconds: 1,
    });
    //  The routine takes the flight on the step after.
    stepUntil(yard.farm, () => readRoutine(hen) === "flee", {
        maxSeconds: 0.2,
    });
    stepUntil(yard.farm, () => readRoutine(hen) === "peck", { maxSeconds: 3 });
}, 20_000);
