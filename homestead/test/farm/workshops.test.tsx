// @vitest-environment node
import { expect } from "vitest";
import type { Position } from "@spawnite/engine";
import {
    InteractTrait,
    NpcTrait,
    readTickRate,
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import { changeTickRate } from "@spawnite/engine/testing";
import {
    addInventory,
    addItem,
    countItem,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { act } from "react";
import {
    BuildStageAdvancedEvent,
    BuildStageTrait,
    readStageCost,
    WorkshopBuiltEvent,
    WorkshopMachine,
    BuildStageRefusedEvent,
    workshops,
    WorkshopTrait,
    VillageRefusal,
    type WorkshopRecipe,
} from "../../src/kits/diorama-village";
import { playAct, SwingAct } from "../../src/kits/diorama-village/characters";
import { PlotPartTrait, StallTrait } from "../../src/farm/plot";
import type { SavedMapLand } from "../../src/farm/save";
import { FarmItem, itemPrices } from "../../src/farm/items";
import {
    bakery,
    breadPudding,
    mill,
    villageBakery,
} from "../../src/farm/workshops";
import {
    bakerySidePosition,
    counterSidePosition,
    millSidePosition,
} from "../../src/scenes/Farm";
import {
    build,
    findNearest,
    swingSeconds,
    findWorkshop,
    give,
    harvestCount,
    it,
    openFarm,
    openSavedFarm,
    press,
    readCoins,
    readRecord,
    ripen,
    standAt,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";

/** The stages `workshop` has been raised by. */
const readStage = (workshop: Entity) => workshop.get(BuildStageTrait)?.stage;

/** Moves the batch of `recipe`'s workshop on to half a second short of
 *  the recipe's seconds, as that wait stepped would, for a case about what
 *  a batch makes rather than how long it takes. "grinds a batch of wheat
 *  into flour after the mill's seconds" steps a whole wait. */
function passBatchWait(
    yard: Farmyard,
    recipe: Pick<WorkshopRecipe, "name" | "seconds">,
) {
    const { world } = yard.farm;
    setTrait(
        requireAuthority(world),
        findWorkshop(yard, recipe.name),
        WorkshopTrait,
        { waitStartAtSeconds: readGameSeconds(world) - recipe.seconds + 0.5 },
    );
}

it("refuses to build the mill while the player is short, and takes nothing", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Wood]: 1 }, 10);
    await standAt(yard, millSidePosition);

    press(yard, findWorkshop(yard, mill.name));

    expect(WorkshopMachine.read(findWorkshop(yard, mill.name)).value).toBe(
        "unbuilt",
    );
    expect(countItem(yard.character, FarmItem.Wood)).toBe(1);
    expect(readCoins(yard)).toBe(10);
    //  The refusal names what the next stage lacks, for the page to answer.
    const lack = readStageCost(mill, 0);
    expect(
        readHeldEvents(yard.farm.world, BuildStageRefusedEvent),
    ).toContainEqual(
        expect.objectContaining({
            by: yard.character,
            coins: Math.max(0, lack.coins - 10),
        }),
    );
});

it("builds the mill with its wood, stone and coins", async ({ scene }) => {
    const yard = await openFarm(scene);

    await build(yard, mill, millSidePosition);

    expect(WorkshopMachine.read(findWorkshop(yard, mill.name)).value).toBe(
        "idle",
    );
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);
    expect(countItem(yard.character, FarmItem.Stone)).toBe(0);
    expect(readCoins(yard)).toBe(0);
    expect(readHeldEvents(yard.farm.world, WorkshopBuiltEvent)).toContainEqual(
        expect.objectContaining({ by: yard.character }),
    );
});

//  A site has no door yet, so it takes a delivery from any side of its
//  walls.
it.for<[string, Position]>([
    ["south, at the path's end", [17.6, 1.5, 13.3]],
    ["south-east", [19.9, 1.5, 11.6]],
    ["east", [19.6, 1.5, 8.4]],
    ["north-east", [19.4, 1.5, 9.1]],
    ["north, off the walls", [18.4, 1.5, 6.4]],
    ["north, against the walls", [17.5, 1.5, 6.45]],
    ["west", [15.6, 1.5, 11.1]],
])(
    "raises the mill's site pressed from the %s",
    async ([, side], { scene }) => {
        const yard = await openFarm(scene);
        give(yard, mill.cost.items, mill.cost.coins);
        await standAt(yard, side);
        const workshop = findWorkshop(yard, mill.name);

        press(yard, workshop);

        expect(readStage(workshop)).toBe(1);
    },
);

it("presses the built mill from before its door alone", async ({ scene }) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    give(yard, { [FarmItem.Wheat]: mill.input.count });
    const workshop = findWorkshop(yard, mill.name);

    await standAt(yard, [18.4, 1.5, 6.4]);
    press(yard, workshop);
    expect(WorkshopMachine.read(workshop).value).toBe("idle");

    await standAt(yard, millSidePosition);
    press(yard, workshop);
    expect(WorkshopMachine.read(workshop).value).toBe("working");
});

it("splits the mill's cost over its stages, each taking wood or stone", () => {
    const stages = Array.from({ length: mill.buildStages ?? 1 }, (_, stage) =>
        readStageCost(mill, stage),
    );

    expect(stages.length).toBeGreaterThan(1);
    for (const { items } of stages)
        expect(
            Object.values(items).reduce((sum, count) => sum + count, 0),
        ).toBeGreaterThan(0);
    const sum = (read: (cost: (typeof stages)[number]) => number) =>
        stages.reduce((total, cost) => total + read(cost), 0);
    expect(sum(({ coins }) => coins)).toBe(mill.cost.coins);
    for (const [item, count] of Object.entries(mill.cost.items))
        expect(sum(({ items }) => items[item] ?? 0)).toBe(count);
});

it("raises the mill one stage a delivery, taking that stage's share", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, mill.cost.items, mill.cost.coins);
    await standAt(yard, millSidePosition);
    const workshop = findWorkshop(yard, mill.name);
    const first = readStageCost(mill, 0);

    press(yard, workshop);

    expect(readStage(workshop)).toBe(1);
    expect(WorkshopMachine.read(workshop).value).toBe("unbuilt");
    expect(readCoins(yard)).toBe(mill.cost.coins - first.coins);
    for (const [item, count] of Object.entries(mill.cost.items))
        expect(countItem(yard.character, item)).toBe(
            count - (first.items[item] ?? 0),
        );
    expect(
        readHeldEvents(yard.farm.world, BuildStageAdvancedEvent),
    ).toContainEqual(expect.objectContaining({ by: yard.character, stage: 1 }));
    expect(readHeldEvents(yard.farm.world, WorkshopBuiltEvent)).toEqual([]);
});

it("drops a delivery pressed while the last swing still plays", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, mill.cost.items, mill.cost.coins);
    await standAt(yard, millSidePosition);
    const workshop = findWorkshop(yard, mill.name);

    press(yard, workshop);
    press(yard, workshop);

    expect(readStage(workshop)).toBe(1);
    //  The dropped press answers its presser, as a short one does, with
    //  nothing lacked.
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

it("answers a press made while the last stage's swing still plays, and starts no batch", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, mill.cost.items, mill.cost.coins);
    give(yard, { [FarmItem.Wheat]: 4 });
    await standAt(yard, millSidePosition);
    const workshop = findWorkshop(yard, mill.name);
    for (let stage = 0; stage < (mill.buildStages ?? 1); stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        press(yard, workshop);
    }
    expect(WorkshopMachine.read(workshop).value).toBe("idle");

    //  The mill stands built, but its last stage lands on the strike.
    press(yard, workshop);

    expect(WorkshopMachine.read(workshop).value).toBe("idle");
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(4);
    expect(
        readHeldEvents(yard.farm.world, BuildStageRefusedEvent),
    ).toContainEqual(
        expect.objectContaining({
            by: yard.character,
            refusal: VillageRefusal.SiteBusy,
        }),
    );
});

it("starts a batch pressed in the last stage's recovery, once its strike stands the mill", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, mill.cost.items, mill.cost.coins);
    give(yard, { [FarmItem.Wheat]: 4 });
    await standAt(yard, millSidePosition);
    const workshop = findWorkshop(yard, mill.name);
    for (let stage = 0; stage < (mill.buildStages ?? 1); stage += 1) {
        stepSeconds(yard.farm, swingSeconds);
        press(yard, workshop);
    }

    //  Past the strike at 0.18 s, inside the recovery that ends at 0.46.
    stepSeconds(yard.farm, 0.25);
    press(yard, workshop);

    expect(WorkshopMachine.read(workshop).value).toBe("working");
});

it("starts a batch at a built workshop while the presser swings at something else", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    give(yard, { [FarmItem.Wheat]: 4 });
    const workshop = findWorkshop(yard, mill.name);

    playAct(requireAuthority(yard.farm.world), yard.character, SwingAct.Chop);
    press(yard, workshop);

    expect(WorkshopMachine.read(workshop).value).toBe("working");
});

it("raises nothing on a delivery short of its stage's share", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    const first = readStageCost(mill, 0);
    give(yard, first.items, first.coins - 1);
    await standAt(yard, millSidePosition);
    const workshop = findWorkshop(yard, mill.name);

    press(yard, workshop);

    expect(readStage(workshop)).toBe(0);
    expect(readCoins(yard)).toBe(first.coins - 1);
});

it("keeps a half-built mill's stage after a reload", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    give(first, mill.cost.items, mill.cost.coins);
    await standAt(first, millSidePosition);
    press(first, findWorkshop(first, mill.name));
    stepSeconds(first.farm, swingSeconds);
    press(first, findWorkshop(first, mill.name));
    expect(readStage(findWorkshop(first, mill.name))).toBe(2);

    const next = await openSavedFarm(scene, readRecord(first.session));

    const restored = findWorkshop(next, mill.name);
    expect(WorkshopMachine.read(restored).value).toBe("unbuilt");
    expect(readStage(restored)).toBe(2);
}, 60_000);

/** Whether an NPC named `name` stands on the farm. */
const hasNpc = ({ farm }: Farmyard, name: string) =>
    [...farm.world.query(NpcTrait)].some(
        (entity) => entity.get(NpcTrait)?.name === name,
    );

it("brings the miller to the mill once it is built", async ({ scene }) => {
    const yard = await openFarm(scene);
    expect(hasNpc(yard, "Bram")).toBe(false);

    await build(yard, mill, millSidePosition);
    await act(async () => undefined);
    stepSeconds(yard.farm, 0.1);

    expect(hasNpc(yard, "Bram")).toBe(true);
});

it("leaves the mill's first grind at the first sale, and the mill grinds it", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await ripen(yard);
    press(yard, findNearest(yard, PlotPartTrait));
    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(mill.input.count);

    await build(yard, mill, millSidePosition);
    const workshop = findWorkshop(yard, mill.name);
    press(yard, workshop);

    expect(WorkshopMachine.read(workshop).value).toBe("working");
}, 60_000);

it("sells every sheaf once the mill stands", async ({ scene }) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    give(yard, { [FarmItem.Wheat]: harvestCount });

    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    expect(countItem(yard.character, FarmItem.Wheat)).toBe(0);
}, 60_000);

it("grinds a batch of wheat into flour after the mill's seconds", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    give(yard, { [FarmItem.Wheat]: 24 });
    const workshop = findWorkshop(yard, mill.name);

    press(yard, workshop);
    expect(countItem(yard.character, FarmItem.Wheat)).toBe(0);
    expect(WorkshopMachine.read(workshop).value).toBe("working");
    stepSeconds(yard.farm, mill.seconds - 1);
    expect(WorkshopMachine.read(workshop).value).toBe("working");
    stepSeconds(yard.farm, 1.1);
    expect(WorkshopMachine.read(workshop).value).toBe("ready");
    press(yard, workshop);

    expect(countItem(yard.character, FarmItem.Flour)).toBe(12);
    expect(WorkshopMachine.read(workshop).value).toBe("idle");
}, 60_000);

it("grinds its batch in the mill's seconds where the room lowers its rate mid-batch", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    give(yard, { [FarmItem.Wheat]: 24 });
    const workshop = findWorkshop(yard, mill.name);

    press(yard, workshop);
    stepSeconds(yard.farm, 1);
    //  A step on, the room steps at 20, and the batch keeps its seconds.
    changeTickRate(yard.farm.world, {
        atSeconds:
            readGameSeconds(yard.farm.world) +
            1 / readTickRate(yard.farm.world),
        tickRate: 20,
    });
    stepSeconds(yard.farm, mill.seconds - 2);
    expect(readTickRate(yard.farm.world)).toBe(20);
    expect(WorkshopMachine.read(workshop).value).toBe("working");
    stepSeconds(yard.farm, 1.1);
    expect(WorkshopMachine.read(workshop).value).toBe("ready");
}, 60_000);

it("leaves a batch ready and the bag as it was where the bag has no space for it all", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, mill, millSidePosition);
    give(yard, { [FarmItem.Wheat]: 24 });
    const workshop = findWorkshop(yard, mill.name);
    press(yard, workshop);
    passBatchWait(yard, mill);
    stepSeconds(yard.farm, 0.6);
    //  Two slots: a stack of flour with its own data, which the batch's
    //  flour cannot merge with, and a plain stack with space for 9 of
    //  its 12.
    const authority = requireAuthority(yard.farm.world);
    addInventory(authority, yard.character, 2);
    const marked = { item: FarmItem.Flour, count: 5, data: { gift: true } };
    addItem(authority, yard.character, marked);
    addItem(authority, yard.character, { item: FarmItem.Flour, count: 990 });

    press(yard, workshop);

    expect(WorkshopMachine.read(workshop).value).toBe("ready");
    expect(yard.character.get(InventoryTrait)?.stacks).toEqual([
        marked,
        { item: FarmItem.Flour, count: 990 },
    ]);
}, 60_000);

it("sells bread for more than the wheat it took", async ({ scene }) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.Bread]: 2 });

    await standAt(yard, counterSidePosition);
    press(yard, findNearest(yard, StallTrait));

    const bread = itemPrices[FarmItem.Bread] ?? 0;
    expect(readCoins(yard)).toBe(2 * bread);
    const wheatPerBread =
        (bakery.input.count / bakery.output.count) *
        (mill.input.count / mill.output.count);
    expect(bread).toBeGreaterThan(
        wheatPerBread * (itemPrices[FarmItem.Wheat] ?? 0),
    );
}, 60_000);

it("bakes bread alone from a bag that holds flour and apples, and leaves the apples", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    await build(yard, bakery, bakerySidePosition);
    give(yard, { [FarmItem.Flour]: 6, [FarmItem.Apple]: 9 });
    const workshop = findWorkshop(yard, bakery.name);

    press(yard, workshop);
    passBatchWait(yard, bakery);
    stepSeconds(yard.farm, 0.4);
    expect(WorkshopMachine.read(workshop).value).toBe("working");
    stepSeconds(yard.farm, 0.2);
    press(yard, workshop);

    expect(countItem(yard.character, FarmItem.Bread)).toBe(3);
    expect(countItem(yard.character, FarmItem.Apple)).toBe(9);
    expect(countItem(yard.character, FarmItem.ApplePie)).toBe(0);
}, 60_000);

it("names flour alone as an idle bakery's need", async ({ scene }) => {
    const yard = await openFarm(scene);
    await build(yard, bakery, bakerySidePosition);
    await standAt(yard, bakerySidePosition);

    expect(findWorkshop(yard, bakery.name).get(InteractTrait)?.prompt).toBe(
        "Needs 2 flour to bake",
    );
}, 60_000);

it("sells an apple pie for more than the flour and apples it took", async ({
    scene,
}) => {
    const yard = await openFarm(scene);
    give(yard, { [FarmItem.ApplePie]: 2 });
    await standAt(yard, counterSidePosition);

    press(yard, findNearest(yard, StallTrait));

    const pie = itemPrices[FarmItem.ApplePie] ?? 0;
    expect(readCoins(yard)).toBe(2 * pie);
    //  A sack of flour is the sheaves the mill took for it.
    const worth = (item: FarmItem): number =>
        item === FarmItem.Flour
            ? mill.input.count * (itemPrices[FarmItem.Wheat] ?? 0)
            : (itemPrices[item] ?? 0);
    expect(pie).toBeGreaterThan(
        villageBakery.inputs.reduce(
            (sum, { item, count }) => sum + count * worth(item),
            0,
        ),
    );
    expect(pie).toBeLessThan(itemPrices[FarmItem.Bread] ?? 0);
});

it("hands over a loaf for each pie of a batch saved while the bakery baked pies, then bakes bread as usual", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await build(first, bakery, bakerySidePosition);
    give(first, { [FarmItem.Flour]: 6 });
    press(first, findWorkshop(first, bakery.name));
    stepSeconds(first.farm, 0.5);
    const record = readRecord(first.session);
    const saved = findSavedWorkshops(record).find(
        ({ state }) => state === "working",
    );
    if (!saved) throw new Error("the record keeps no batch");
    //  A full batch of pies, as the bakery made them.
    const pies = 4;
    Object.assign(saved, { good: "apple-pie", units: pies });

    const next = await openSavedFarm(scene, record);

    const workshop = findWorkshop(next, bakery.name);
    expect(WorkshopMachine.read(workshop).value).toBe("working");
    passBatchWait(next, bakery);
    stepSeconds(next.farm, 0.6);
    press(next, workshop);
    expect(countItem(next.character, FarmItem.Bread)).toBe(pies);
    give(next, { [FarmItem.Flour]: 2 });
    press(next, workshop);
    passBatchWait(next, bakery);
    stepSeconds(next.farm, 0.6);
    press(next, workshop);
    expect(countItem(next.character, FarmItem.Bread)).toBe(pies + 1);
}, 60_000);

it("brings back a built bakery and the mill's batch mid-work after a reload", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    await build(first, bakery, bakerySidePosition);
    await build(first, mill, millSidePosition);
    give(first, { [FarmItem.Wheat]: 10 });
    press(first, findWorkshop(first, mill.name));
    stepSeconds(first.farm, 1);
    const kept = WorkshopMachine.read(findWorkshop(first, mill.name));
    expect(kept.value).toBe("working");

    const next = await openSavedFarm(scene, readRecord(first.session));

    expect(WorkshopMachine.read(findWorkshop(next, bakery.name)).value).toBe(
        "idle",
    );
    const batch = WorkshopMachine.read(findWorkshop(next, mill.name));
    expect(batch.value).toBe("working");
    expect(batch.context.units).toBe(5);
    expect(batch.waitedSeconds ?? -1).toBeGreaterThanOrEqual(
        kept.waitedSeconds ?? 0,
    );
    expect(batch.waitedSeconds ?? -1).toBeLessThan(
        (kept.waitedSeconds ?? 0) + 1,
    );
    passBatchWait(next, mill);
    stepSeconds(next.farm, 0.6);
    expect(WorkshopMachine.read(findWorkshop(next, mill.name)).value).toBe(
        "ready",
    );
}, 60_000);

/** The workshops' parts of a land record, wherever the save files them. */
function findSavedWorkshops(record: unknown): SavedMapLand["workshops"] {
    if (typeof record !== "object" || record === null) return [];
    if ("workshops" in record && Array.isArray(record.workshops))
        return record.workshops;
    return Object.values(record).flatMap(findSavedWorkshops);
}

it("refuses a saved batch larger than its recipe makes", async ({ scene }) => {
    const first = await openSavedFarm(scene, null);
    await build(first, mill, millSidePosition);
    stepSeconds(first.farm, swingSeconds);
    expect(WorkshopMachine.read(findWorkshop(first, mill.name)).value).toBe(
        "idle",
    );
    const record = readRecord(first.session);
    const [saved] = findSavedWorkshops(record);
    if (!saved) throw new Error("the record keeps no workshop");
    Object.assign(saved, { state: "ready", units: 9999, waitedSeconds: null });

    const next = await openSavedFarm(scene, record);

    const restored = WorkshopMachine.read(findWorkshop(next, mill.name));
    expect(restored.value).not.toBe("ready");
    expect(restored.context.units).toBe(0);
}, 60_000);

it("loads each workshop's stage from a save written before the stage moved onto its build stage", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const record = readRecord(first.session);
    //  The saved workshop keeps the shape it had while the stage was the
    //  workshop machine's: its `stage` beside its state and batch.
    const saved = findSavedWorkshops(record);
    expect(saved.length).toBeGreaterThan(0);
    for (const workshop of saved)
        Object.assign(workshop, { state: "unbuilt", stage: 2 });

    const next = await openSavedFarm(scene, record);

    for (const recipe of [mill, bakery]) {
        const workshop = findWorkshop(next, recipe.name);
        expect(readStage(workshop)).toBe(2);
        expect(WorkshopMachine.read(workshop).value).toBe("unbuilt");
    }
}, 60_000);

it("refuses a saved site raised past its recipe's stages", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    const record = readRecord(first.session);
    const saved = findSavedWorkshops(record);
    expect(saved.length).toBeGreaterThan(0);
    for (const workshop of saved) Object.assign(workshop, { stage: 99 });

    const next = await openSavedFarm(scene, record);

    expect(readStage(findWorkshop(next, mill.name))).toBe(0);
    expect(readStage(findWorkshop(next, bakery.name))).toBe(0);
}, 60_000);

it("refuses a recipe whose build stages are no whole number of presses", () => {
    for (const buildStages of [0, -1, 1.5, Number.NaN])
        expect(() =>
            workshops({ recipes: [{ ...mill, buildStages }] }),
        ).toThrow(/whole number of 1 or more/);
});

it("refuses a good that takes one item in two of its inputs", () => {
    const inputs = [...breadPudding.inputs, { item: FarmItem.Milk, count: 1 }];
    expect(() =>
        workshops({
            recipes: [{ ...bakery, alsoMakes: [{ ...breadPudding, inputs }] }],
        }),
    ).toThrow(/takes milk twice/);
});

it("refuses a good named as another of its workshop's goods, or named nothing", () => {
    for (const alsoMakes of [
        [breadPudding, breadPudding],
        [{ ...breadPudding, name: bakery.name }],
        [{ ...breadPudding, name: "" }],
    ])
        expect(() =>
            workshops({ recipes: [{ ...bakery, alsoMakes }] }),
        ).toThrow(/name each good once/);
});

it("splits any whole number of stages into shares that add up to the cost", () => {
    for (const buildStages of [1, 2, 3, 7, 12]) {
        const shares = Array.from({ length: buildStages }, (_, stage) =>
            readStageCost({ ...bakery, buildStages }, stage),
        );
        expect(shares.reduce((sum, { coins }) => sum + coins, 0)).toBe(
            bakery.cost.coins,
        );
        for (const [item, count] of Object.entries(bakery.cost.items))
            expect(
                shares.reduce((sum, { items }) => sum + (items[item] ?? 0), 0),
            ).toBe(count);
    }
});
