// @vitest-environment node
import { expect } from "vitest";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    addCoins,
    ControlledTrait,
    definePlugin,
    defineSystem,
    emitEvent,
    InteractedEvent,
    Phase,
    readCoins,
    readEvents,
    requireAuthority,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addInventory,
    addItem,
    countItem,
    defineItem,
    inventory,
} from "@spawnite/engine/inventory";
import { cooldowns } from "@spawnite/engine/cooldowns";
import { machines } from "@spawnite/engine/machines";
import { stats } from "@spawnite/engine/stats";
import { test } from "@spawnite/engine/testing";
import {
    advanceBuildStage,
    BuildStageAdvancedEvent,
    BuildStageTrait,
    collectWorkshopBatch,
    readNextStageCost,
    readStageCost,
    startWorkshopBatch,
    VillageRefusal,
    WorkshopBuiltEvent,
    WorkshopMachine,
    WorkshopTrait,
    workshops,
    type AdvanceBuildStageResult,
    type BuildStage,
    type WorkshopRecipe,
} from "../../../src/kits/diorama-village";

for (const item of ["kit-verb-wheat", "kit-verb-flour", "kit-verb-bread"])
    defineItem(item, { displayName: item, maxStack: 99 });

/** A barn of three stages that cost three wheat in all. */
const stagedBarn: WorkshopRecipe = {
    name: "kit-verb-barn",
    cost: { coins: 0, items: { "kit-verb-wheat": 3 } },
    buildStages: 3,
    input: { item: "kit-verb-wheat", count: 1 },
    output: { item: "kit-verb-flour", count: 1 },
    most: 1,
    seconds: 1,
};

const mill: WorkshopRecipe = {
    name: "kit-verb-mill",
    cost: { coins: 0, items: {} },
    input: { item: "kit-verb-wheat", count: 2 },
    output: { item: "kit-verb-flour", count: 1 },
    most: 5,
    seconds: 1,
};

/** An oven whose own good takes two flour, and that also makes a good of
 *  a flour and a sheaf, which a press tries first. */
const oven: WorkshopRecipe = {
    name: "kit-verb-oven-two",
    cost: { coins: 0, items: {} },
    input: { item: "kit-verb-flour", count: 2 },
    output: { item: "kit-verb-bread", count: 1 },
    most: 4,
    seconds: 1,
    alsoMakes: [
        {
            name: "kit-verb-bun",
            inputs: [
                { item: "kit-verb-flour", count: 1 },
                { item: "kit-verb-wheat", count: 1 },
            ],
            output: { item: "kit-verb-bread", count: 2 },
            most: 4,
            seconds: 1,
        },
    ],
};

/** The verb the test plugin runs on its next step, on a workshop for a
 *  worker, as a game's villager would. */
let pending: ((step: AuthoritativeStep) => void) | null = null;

/** The stages `advanceBuildStage` raised, as the test plugin read their
 *  events, one step after each. */
let advanced = 0;

/** The shares the advanced stages took, as their events carry them. */
let receipts: { coins: number; items: Readonly<Record<string, number>> }[] = [];

/** Each workshop built and who built it, as the test plugin read their
 *  events. */
let built: { workshop: Entity | null; by: Entity | null }[] = [];

const verbs = definePlugin(() => ({
    name: "kit-verb-runs",
    systems: [
        defineSystem({
            name: "runVerb",
            phase: Phase.Rules,
            run: (step) => {
                for (const { record } of readEvents(
                    step,
                    BuildStageAdvancedEvent,
                )) {
                    advanced += 1;
                    receipts.push({ coins: record.coins, items: record.items });
                }
                for (const { entity, record } of readEvents(
                    step,
                    WorkshopBuiltEvent,
                ))
                    built.push({ workshop: entity ?? null, by: record.by });
                pending?.(step);
                pending = null;
            },
        }),
    ],
}));

const it = test.extend("plugins", () => [
    behaviours(),
    stats(),
    cooldowns(),
    inventory(),
    machines(),
    workshops({ recipes: [mill, stagedBarn, oven] }),
    verbs(),
]);

/** A built mill and a worker with `wheat` in her bag. */
function spawnMill(
    world: Parameters<typeof requireAuthority>[0],
    wheat: number,
) {
    const writer = requireAuthority(world);
    const workshop = world.spawn(
        WorkshopTrait({ recipe: mill.name, seconds: mill.seconds }),
    );
    WorkshopMachine.send(writer, workshop, "build");
    const worker: Entity = world.spawn();
    addInventory(writer, worker, 4);
    addItem(writer, worker, { item: "kit-verb-wheat", count: wheat });
    return { workshop, worker };
}

it("starts and takes a batch with the recipe its world registered, while another world names another the same", ({
    world,
    step,
    createTestWorld,
}) => {
    const { workshop, worker } = spawnMill(world, 6);
    step();
    pending = (now) => startWorkshopBatch(now, workshop, worker);
    step();
    expect(WorkshopMachine.read(workshop).value).toBe("working");
    expect(countItem(worker, "kit-verb-wheat")).toBe(0);

    //  Another game's world, live beside this one, whose mill of the same
    //  name bakes bread from one sheaf.
    const other = createTestWorld({
        plugins: [
            behaviours(),
            stats(),
            cooldowns(),
            inventory(),
            machines(),
            workshops({
                recipes: [
                    {
                        ...mill,
                        input: { item: "kit-verb-wheat", count: 1 },
                        output: { item: "kit-verb-bread", count: 3 },
                    },
                ],
            }),
            verbs(),
        ],
    });
    const there = spawnMill(other.world, 2);
    other.step();
    pending = (now) => startWorkshopBatch(now, there.workshop, there.worker);
    other.step();
    expect(WorkshopMachine.read(there.workshop).context.units).toBe(2);

    step(120);
    pending = (now) => collectWorkshopBatch(now, workshop, worker);
    step();

    expect(countItem(worker, "kit-verb-flour")).toBe(3);
    expect(countItem(worker, "kit-verb-bread")).toBe(0);
    expect(WorkshopMachine.read(workshop).value).toBe("idle");

    other.step(120);
    pending = (now) => collectWorkshopBatch(now, there.workshop, there.worker);
    other.step();

    expect(countItem(there.worker, "kit-verb-bread")).toBe(6);
    expect(countItem(there.worker, "kit-verb-flour")).toBe(0);
});

it("throws for a workshop whose recipe its world never registered", ({
    world,
    step,
}) => {
    const writer = requireAuthority(world);
    const workshop = world.spawn(
        WorkshopTrait({ recipe: "kit-verb-oven", seconds: 1 }),
    );
    WorkshopMachine.send(writer, workshop, "build");
    const worker = world.spawn();
    step();
    let thrown: unknown = null;
    pending = (now) => {
        try {
            startWorkshopBatch(now, workshop, worker);
        } catch (error) {
            thrown = error;
        }
    };
    step();

    expect(String(thrown)).toContain('"kit-verb-oven" names no recipe');
});

/** A built oven and a worker with four flour and two sheaves, which a
 *  press would bake into buns. */
function spawnOven(world: Parameters<typeof requireAuthority>[0]) {
    const writer = requireAuthority(world);
    const workshop = world.spawn(
        WorkshopTrait({ recipe: oven.name, seconds: oven.seconds }),
    );
    WorkshopMachine.send(writer, workshop, "build");
    const worker: Entity = world.spawn();
    addInventory(writer, worker, 4);
    addItem(writer, worker, { item: "kit-verb-flour", count: 4 });
    addItem(writer, worker, { item: "kit-verb-wheat", count: 2 });
    return { workshop, worker };
}

it("starts the good a caller passes over the one the bag would pick, the recipe itself for its own", ({
    world,
    step,
}) => {
    const { workshop, worker } = spawnOven(world);
    step();
    pending = (now) =>
        startWorkshopBatch(now, workshop, worker, { good: oven });
    step();

    expect(WorkshopMachine.read(workshop).context).toMatchObject({
        good: "",
        units: 2,
    });
    expect(countItem(worker, "kit-verb-flour")).toBe(0);
    expect(countItem(worker, "kit-verb-wheat")).toBe(2);
});

it("starts nothing for a good the bag lacks, though it holds another's", ({
    world,
    step,
}) => {
    const writer = requireAuthority(world);
    const workshop = world.spawn(
        WorkshopTrait({ recipe: oven.name, seconds: oven.seconds }),
    );
    WorkshopMachine.send(writer, workshop, "build");
    const worker: Entity = world.spawn();
    addInventory(writer, worker, 4);
    //  One flour and a sheaf: a bun, never the two flour a loaf takes.
    addItem(writer, worker, { item: "kit-verb-flour", count: 1 });
    addItem(writer, worker, { item: "kit-verb-wheat", count: 1 });
    step();
    let units = -1;
    pending = (now) => {
        units = startWorkshopBatch(now, workshop, worker, { good: oven });
    };
    step();

    expect(units).toBe(0);
    expect(WorkshopMachine.read(workshop).value).toBe("idle");
    expect(countItem(worker, "kit-verb-flour")).toBe(1);
});

it("throws in development for a good not its own, though named as one, and takes nothing", ({
    world,
    step,
}) => {
    const { workshop, worker } = spawnOven(world);
    step();
    let thrown: unknown = null;
    pending = (now) => {
        try {
            startWorkshopBatch(now, workshop, worker, {
                good: { ...oven, name: oven.name },
            });
        } catch (error) {
            thrown = error;
        }
    };
    step();

    expect(String(thrown)).toContain("is not one of its goods");
    expect(WorkshopMachine.read(workshop).value).toBe("idle");
    expect(countItem(worker, "kit-verb-flour")).toBe(4);
});

/** A site of three stages that cost three wheat in all, its stage
 *  `stage`, and `cost` in place of that where given. */
function spawnSite(
    world: Parameters<typeof requireAuthority>[0],
    build: Partial<BuildStage> = {},
) {
    return world.spawn(
        TransformTrait(),
        BuildStageTrait({
            buildStages: 3,
            cost: { coins: 0, items: { "kit-verb-wheat": 3 } },
            ...build,
        }),
    );
}

/** An actor with a body and `wheat` in its bag. */
function spawnActor(
    world: Parameters<typeof requireAuthority>[0],
    wheat: number,
) {
    const writer = requireAuthority(world);
    const actor: Entity = world.spawn(TransformTrait());
    addInventory(writer, actor, 4);
    if (wheat > 0)
        addItem(writer, actor, { item: "kit-verb-wheat", count: wheat });
    return actor;
}

it("advances a site one stage when two actors pay for the stage they both saw in one step", ({
    world,
    step,
}) => {
    advanced = 0;
    receipts = [];
    const site = spawnSite(world);
    const first = spawnActor(world, 6);
    const second = spawnActor(world, 6);
    step();
    const results: AdvanceBuildStageResult[] = [];
    pending = (now) => {
        results.push(
            advanceBuildStage(now, site, { actor: first, expectedStage: 0 }),
            advanceBuildStage(now, site, { actor: second, expectedStage: 0 }),
            advanceBuildStage(now, site, { actor: second }),
        );
    };
    step();
    step();

    expect(results).toEqual([
        { stage: 1 },
        { refusal: VillageRefusal.StaleStage },
        { refusal: VillageRefusal.SiteBusy },
    ]);
    expect(site.get(BuildStageTrait)?.stage).toBe(1);
    expect(countItem(first, "kit-verb-wheat")).toBe(5);
    expect(countItem(second, "kit-verb-wheat")).toBe(6);
    expect(advanced).toBe(1);
    //  The event carries what the stage took, for a page's receipt.
    expect(receipts).toEqual([{ coins: 0, items: { "kit-verb-wheat": 1 } }]);
});

it("carries the share a stage took on its event, whatever the site's cost is set to after", ({
    world,
    step,
}) => {
    receipts = [];
    const writer = requireAuthority(world);
    const site = spawnSite(world, {
        cost: { coins: 9, items: { "kit-verb-wheat": 3 } },
    });
    const actor = spawnActor(world, 6);
    addCoins(writer, actor, 10);
    step();
    pending = (now) => {
        advanceBuildStage(now, site, { actor });
        //  A price the game raises before any page reads the event.
        setTrait(now, site, BuildStageTrait, {
            cost: { coins: 90, items: { "kit-verb-wheat": 30 } },
        });
    };
    step();
    step();

    expect(readCoins(actor)).toBe(7);
    expect(countItem(actor, "kit-verb-wheat")).toBe(5);
    expect(receipts).toEqual([{ coins: 3, items: { "kit-verb-wheat": 1 } }]);
});

it("refuses a site built, one with no stages, an invalid cost or stage, and an actor short of the share, charging nothing", ({
    world,
    step,
}) => {
    advanced = 0;
    const actor = spawnActor(world, 6);
    const poor = spawnActor(world, 0);
    const sites = [
        spawnSite(world, { stage: 3 }),
        world.spawn(TransformTrait()),
        spawnSite(world, { buildStages: 2.5 }),
        spawnSite(world, { buildStages: 0 }),
        spawnSite(world, { stage: 0.5 }),
        spawnSite(world, { stage: -1 }),
        //  A stage past the safe integers on a build of safe stages, which
        //  only the stage's own guard refuses.
        spawnSite(world, { stage: 2 ** 53 }),
        spawnSite(world, { cost: { coins: -1, items: {} } }),
        //  Half a coin over two stages: each share, not the total, is a
        //  fraction.
        spawnSite(world, { buildStages: 2, cost: { coins: 0.5, items: {} } }),
        spawnSite(world, { cost: { coins: Number.MAX_VALUE, items: {} } }),
        spawnSite(world, { cost: { coins: Number.NaN, items: {} } }),
        spawnSite(world, {
            cost: { coins: 0, items: { "kit-verb-wheat": Number.NaN } },
        }),
        spawnSite(world, {
            cost: { coins: 0, items: { "kit-verb-wheat": -3 } },
        }),
        //  A cost whose total times its stages is past the safe integers,
        //  where a share would no longer be exact.
        spawnSite(world, {
            cost: { coins: 0, items: { "kit-verb-wheat": 2 ** 52 } },
        }),
    ];
    const reachable = spawnSite(world);
    step();
    const results: AdvanceBuildStageResult[] = [];
    pending = (now) => {
        for (const site of sites)
            results.push(advanceBuildStage(now, site, { actor }));
        results.push(advanceBuildStage(now, reachable, { actor: poor }));
    };
    step();
    step();

    expect(results).toEqual([
        { refusal: VillageRefusal.AlreadyBuilt },
        { refusal: VillageRefusal.InvalidTarget },
        ...Array.from({ length: 12 }, () => ({
            refusal: VillageRefusal.InvalidCost,
        })),
        { refusal: VillageRefusal.InsufficientResources },
    ]);
    expect(countItem(actor, "kit-verb-wheat")).toBe(6);
    expect(reachable.get(BuildStageTrait)?.stage).toBe(0);
    expect(advanced).toBe(0);
});

it("splits a cost of many items over its stages in shares that add up to it, dealt one of each kind round", () => {
    const build = {
        cost: { coins: 7, items: { wood: 2 ** 40, stone: 5 } },
        buildStages: 3,
    };
    const shares = [0, 1, 2].map((stage) => readStageCost(build, stage));

    expect(shares.reduce((sum, share) => sum + share.coins, 0)).toBe(7);
    expect(
        shares.reduce((sum, share) => sum + (share.items.wood ?? 0), 0),
    ).toBe(2 ** 40);
    expect(
        shares.reduce((sum, share) => sum + (share.items.stone ?? 0), 0),
    ).toBe(5);
    //  The stone is dealt with the first rounds' wood, so the first stage
    //  takes it all.
    expect(shares[0].items.stone).toBe(5);
    expect(
        readStageCost(
            {
                cost: { coins: 0, items: { wood: 2, stone: 2 } },
                buildStages: 2,
            },
            0,
        ).items,
    ).toEqual({ wood: 1, stone: 1 });
});

it("refuses a controlled actor that is no character, before it takes the share", ({
    world,
    step,
}) => {
    advanced = 0;
    const site = spawnSite(world);
    //  A prop a player drives, such as a cart: a body and a bag, but no
    //  steer or character for the hammer's act to hold.
    const prop: Entity = world.spawn(TransformTrait(), ControlledTrait());
    addInventory(requireAuthority(world), prop, 4);
    addItem(requireAuthority(world), prop, {
        item: "kit-verb-wheat",
        count: 6,
    });
    step();
    const results: AdvanceBuildStageResult[] = [];
    pending = (now) => {
        results.push(advanceBuildStage(now, site, { actor: prop }));
    };
    step();
    step();

    expect(results).toEqual([{ refusal: VillageRefusal.InvalidActor }]);
    expect(countItem(prop, "kit-verb-wheat")).toBe(6);
    expect(site.get(BuildStageTrait)?.stage).toBe(0);
    expect(advanced).toBe(0);
});

it("reads the next stage's share of a site, and none for a site built or one with no build stage", ({
    world,
}) => {
    const last = spawnSite(world, { stage: 2 });
    const built = spawnSite(world, { stage: 3 });
    const bare = world.spawn(TransformTrait());

    expect(readNextStageCost(last)).toEqual({
        coins: 0,
        items: { "kit-verb-wheat": 1 },
    });
    expect(readNextStageCost(built)).toBeNull();
    expect(readNextStageCost(bare)).toBeNull();
    //  A site of no stages, or a stage of no number, is no site built.
    for (const build of [
        { buildStages: 0 },
        { stage: Number.NaN },
        { buildStages: Number.NaN },
    ])
        expect(() => readNextStageCost(spawnSite(world, build))).toThrow(
            /whole/,
        );
});

it("throws for a share of a cost of no whole, finite amount, rather than dealing it forever", () => {
    const fractional = {
        cost: { coins: 0, items: { wood: 3, stone: Number.MIN_VALUE } },
        buildStages: 1,
    };
    //  The calculator the prompt and the panel call, past the action's
    //  guard.
    expect(() => readStageCost(fractional, 0)).toThrow(/whole/);
    expect(() =>
        workshops({ recipes: [{ ...stagedBarn, cost: fractional.cost }] }),
    ).toThrow(/whole/);
});

/** A workshop raised in the stages of `stagedBarn`, raised by `stage`. */
function spawnWorkshop(
    world: Parameters<typeof requireAuthority>[0],
    stage = 0,
) {
    return world.spawn(
        TransformTrait(),
        WorkshopTrait({ recipe: stagedBarn.name, seconds: 1 }),
        BuildStageTrait({
            stage,
            buildStages: 3,
            cost: stagedBarn.cost,
        }),
    );
}

it("raises a workshop's build stage once for two presses in one step, with one payment and one event, and charges nothing for a stage it stands past", ({
    world,
    step,
}) => {
    advanced = 0;
    const writer = requireAuthority(world);
    const barn = spawnWorkshop(world);
    const past = spawnWorkshop(world, 3);
    const first = spawnActor(world, 6);
    const second = spawnActor(world, 6);
    step();
    for (const by of [first, second])
        emitEvent(writer, InteractedEvent, { by }, { entity: barn });
    emitEvent(writer, InteractedEvent, { by: first }, { entity: past });
    step();
    step();

    expect(barn.get(BuildStageTrait)?.stage).toBe(1);
    expect(WorkshopMachine.read(barn).value).toBe("unbuilt");
    expect(past.get(BuildStageTrait)?.stage).toBe(3);
    expect(countItem(first, "kit-verb-wheat")).toBe(5);
    expect(countItem(second, "kit-verb-wheat")).toBe(6);
    expect(advanced).toBe(1);
});

it("refuses a stale stage on a workshop, and a workshop with no build stage, charging nothing", ({
    world,
    step,
}) => {
    advanced = 0;
    const writer = requireAuthority(world);
    const barn = spawnWorkshop(world, 1);
    const bare = world.spawn(
        TransformTrait(),
        WorkshopTrait({ recipe: stagedBarn.name, seconds: 1 }),
    );
    const actor = spawnActor(world, 6);
    step();
    emitEvent(writer, InteractedEvent, { by: actor }, { entity: bare });
    const results: AdvanceBuildStageResult[] = [];
    pending = (now) => {
        results.push(
            advanceBuildStage(now, barn, { actor, expectedStage: 0 }),
            advanceBuildStage(now, bare, { actor }),
        );
    };
    step();
    step();

    expect(results).toEqual([
        { refusal: VillageRefusal.StaleStage },
        { refusal: VillageRefusal.InvalidTarget },
    ]);
    expect(barn.get(BuildStageTrait)?.stage).toBe(1);
    expect(WorkshopMachine.read(bare).value).toBe("unbuilt");
    expect(countItem(actor, "kit-verb-wheat")).toBe(6);
    expect(advanced).toBe(0);
});

it("builds a workshop in the call that pays its last stage, by a press or by a game's own call", ({
    world,
    step,
}) => {
    built = [];
    const writer = requireAuthority(world);
    const pressed = spawnWorkshop(world, 2);
    const called = spawnWorkshop(world, 2);
    const presser = spawnActor(world, 6);
    const worker = spawnActor(world, 6);
    step();
    emitEvent(writer, InteractedEvent, { by: presser }, { entity: pressed });
    let stateAfterCall: string | undefined;
    pending = (now) => {
        advanceBuildStage(now, called, { actor: worker });
        //  What a save taken straight after the call would read.
        stateAfterCall = WorkshopMachine.read(called).value;
    };
    step();
    step();

    expect(stateAfterCall).toBe("idle");

    for (const workshop of [pressed, called]) {
        expect(workshop.get(BuildStageTrait)?.stage).toBe(3);
        expect(WorkshopMachine.read(workshop).value).toBe("idle");
    }
    expect(built).toHaveLength(2);
    expect(built).toContainEqual({ workshop: pressed, by: presser });
    expect(built).toContainEqual({ workshop: called, by: worker });
});
