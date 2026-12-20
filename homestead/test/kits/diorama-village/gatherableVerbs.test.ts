// @vitest-environment node
import { expect } from "vitest";
import { behaviours } from "@spawnite/engine/behaviours";
import {
    ControlledTrait,
    defineSystem,
    definePlugin,
    destroy,
    Phase,
    readEvents,
    requireAuthority,
    TransformTrait,
    WorldRandomTrait,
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
import { test, type WritableWorld } from "@spawnite/engine/testing";
import {
    advanceGatherable,
    GatherableDepletedEvent,
    GatherableHitEvent,
    GatherableMachine,
    GatherablePlantedEvent,
    GatherableTrait,
    gatherables,
    PlantPayment,
    plantGatherable,
    strikeGatherable,
    VillageRefusal,
} from "../../../src/kits/diorama-village";

const wood = "kit-gather-wood";
const seed = "kit-gather-seed";
const stone = "kit-gather-stone";
defineItem(wood, { displayName: wood, maxStack: 99 });
defineItem(seed, { displayName: seed, maxStack: 99 });
defineItem(stone, { displayName: stone, maxStack: 1 });

/** The calls the test plugin makes on its next step, as a game's press or
 *  villager would. */
let pending: ((step: AuthoritativeStep) => void) | null = null;

/** The kit's events the test plugin has read, one step after each emit. */
const seen = { hits: 0, depleted: 0, planted: 0 };

const verbs = definePlugin(() => ({
    name: "kit-gather-runs",
    systems: [
        defineSystem({
            name: "runVerb",
            phase: Phase.Rules,
            run: (step) => {
                seen.hits += readEvents(step, GatherableHitEvent).length;
                seen.depleted += readEvents(
                    step,
                    GatherableDepletedEvent,
                ).length;
                seen.planted += readEvents(step, GatherablePlantedEvent).length;
                pending?.(step);
                pending = null;
            },
        }),
    ],
}));

const plugins = () => [
    behaviours(),
    stats(),
    cooldowns(),
    inventory(),
    machines(),
    gatherables(),
    verbs(),
];

const it = test.extend("plugins", plugins);

/** Runs `calls` on the next step, then one more step so the test plugin
 *  reads what they emitted. */
function runOnStep<Result>(
    step: (steps?: number) => void,
    calls: (step: AuthoritativeStep) => Result,
): Result {
    let result: Result | undefined;
    seen.hits = seen.depleted = seen.planted = 0;
    pending = (now) => {
        result = calls(now);
    };
    step();
    step();
    return result as Result;
}

/** An actor with a body and a bag of `slots`. */
function spawnActor(world: WritableWorld, slots = 4) {
    const actor: Entity = world.spawn(TransformTrait());
    addInventory(requireAuthority(world), actor, slots);
    return actor;
}

/** A whole tree one swing fells for two to three wood. */
function spawnTree(world: WritableWorld) {
    return world.spawn(
        TransformTrait(),
        GatherableTrait({ item: wood, min: 2, max: 3, hitsToDeplete: 1 }),
    );
}

/** A planted tree's spot, cleared and empty, that `seed` plants. */
function spawnEmptySpot(world: WritableWorld, step: (steps?: number) => void) {
    const spot = world.spawn(
        TransformTrait(),
        GatherableTrait({
            item: wood,
            isPlanted: true,
            plantItem: seed,
            depletedSeconds: 1,
        }),
    );
    step();
    const writer = requireAuthority(world);
    GatherableMachine.send(writer, spot, "deplete");
    step();
    advanceGatherable(writer, spot, 2);
    step();
    return spot;
}

const readRandom = (world: WritableWorld) => ({
    ...world.get(WorldRandomTrait),
});

it("refuses a strike on a felled stump or a sprout, leaving its hits, the bag and the events", ({
    world,
    step,
}) => {
    const spot = spawnEmptySpot(world, step);
    const actor = spawnActor(world);
    expect(GatherableMachine.read(spot).value).toBe("empty");
    const felled = world.spawn(
        TransformTrait(),
        //  Three swings, so a strike on it sends no deplete the machine would
        //  refuse: the whole-state check alone stops it.
        GatherableTrait({
            item: wood,
            hitsToDeplete: 3,
            isPlanted: true,
            plantItem: seed,
        }),
    );
    step();
    GatherableMachine.send(requireAuthority(world), felled, "deplete");
    step();

    const results = runOnStep(step, (now) => {
        plantGatherable(now, spot, { actor, payment: PlantPayment.Free });
        return [
            strikeGatherable(now, felled, { actor }),
            strikeGatherable(now, spot, { actor }),
        ];
    });

    expect(GatherableMachine.read(felled).value).toBe("felled");
    expect(GatherableMachine.read(spot).value).toBe("sprout");
    expect(results).toEqual([
        { refusal: VillageRefusal.NotWhole },
        { refusal: VillageRefusal.NotWhole },
    ]);
    expect(felled.get(GatherableTrait)?.hits).toBe(0);
    expect(spot.get(GatherableTrait)?.hits).toBe(0);
    expect(countItem(actor, wood)).toBe(0);
    expect(seen.hits).toBe(0);
});

it("refuses a last strike whose most yield the bag has no room for, before its draw", ({
    world,
    step,
}) => {
    const tree = spawnTree(world);
    const actor = spawnActor(world, 1);
    addItem(requireAuthority(world), actor, { item: stone, count: 1 });
    step();
    const before = readRandom(world);

    const result = runOnStep(step, (now) =>
        strikeGatherable(now, tree, { actor }),
    );

    expect(result).toEqual({ refusal: VillageRefusal.InventoryFull });
    expect(readRandom(world)).toEqual(before);
    expect(GatherableMachine.read(tree).value).toBe("whole");
    expect(countItem(actor, wood)).toBe(0);
    expect(seen).toEqual({ hits: 0, depleted: 0, planted: 0 });
});

it("lands a strike's last hit, its yield and one of each event", ({
    world,
    step,
}) => {
    const tree = spawnTree(world);
    const actor = spawnActor(world);
    step();

    const result = runOnStep(step, (now) =>
        strikeGatherable(now, tree, { actor }),
    );

    expect(result).toMatchObject({ hits: 1, hitsLeft: 0, item: wood });
    expect(GatherableMachine.read(tree).value).toBe("depleted");
    expect(countItem(actor, wood)).toBeGreaterThanOrEqual(2);
    expect(seen).toEqual({ hits: 1, depleted: 1, planted: 0 });
});

it("refuses a strike on a source whose yield or drop names no item or no whole amount, before it falls or draws", ({
    world,
    step,
}) => {
    const actor = spawnActor(world);
    const sources = [
        { item: "kit-gather-missing" },
        { dropItem: "kit-gather-missing", dropChance: 1 },
        { dropItem: seed, dropChance: 2 },
        { min: 3, max: 2 },
        { min: 0.5, max: 2 },
    ].map((rules) =>
        world.spawn(
            TransformTrait(),
            GatherableTrait({ item: wood, min: 2, max: 3, ...rules }),
        ),
    );
    step();
    const before = readRandom(world);

    const results = runOnStep(step, (now) =>
        sources.map((source) => strikeGatherable(now, source, { actor })),
    );

    expect(results).toEqual(
        sources.map(() => ({ refusal: VillageRefusal.InvalidYield })),
    );
    expect(readRandom(world)).toEqual(before);
    for (const source of sources)
        expect(GatherableMachine.read(source).value).toBe("whole");
    expect(countItem(actor, wood)).toBe(0);
    expect(seen.hits).toBe(0);
});

it("refuses a strike on a target that is no gatherable, and an actor with no bag or the target itself", ({
    world,
    step,
}) => {
    const tree = spawnTree(world);
    const actor = spawnActor(world);
    const prop = world.spawn(TransformTrait());
    const bagless = world.spawn(TransformTrait());
    step();

    const results = runOnStep(step, (now) => [
        strikeGatherable(now, prop, { actor }),
        strikeGatherable(now, tree, { actor: bagless }),
        strikeGatherable(now, tree, { actor: tree }),
    ]);

    expect(results).toEqual([
        { refusal: VillageRefusal.InvalidTarget },
        { refusal: VillageRefusal.InvalidActor },
        { refusal: VillageRefusal.InvalidActor },
    ]);
    expect(tree.get(GatherableTrait)?.hits).toBe(0);
    expect(seen.hits).toBe(0);
});

it("refuses a last strike and a paid planting by a controlled actor that is no character, before either writes", ({
    world,
    step,
}) => {
    const tree = spawnTree(world);
    const spot = spawnEmptySpot(world, step);
    //  A prop a player drives, such as a cart: a body and a bag, but no
    //  steer or character for the act to hold.
    const prop: Entity = world.spawn(TransformTrait(), ControlledTrait());
    addInventory(requireAuthority(world), prop, 4);
    addItem(requireAuthority(world), prop, { item: seed, count: 1 });
    const random = readRandom(world);
    step();

    const results = runOnStep(step, (now) => [
        strikeGatherable(now, tree, { actor: prop }),
        plantGatherable(now, spot, {
            actor: prop,
            payment: PlantPayment.Seed,
        }),
    ]);

    expect(results).toEqual([
        { refusal: VillageRefusal.InvalidActor },
        { refusal: VillageRefusal.InvalidActor },
    ]);
    expect(GatherableMachine.read(tree).value).toBe("whole");
    expect(GatherableMachine.read(spot).value).toBe("empty");
    expect(countItem(prop, seed)).toBe(1);
    expect(countItem(prop, wood)).toBe(0);
    expect(readRandom(world)).toEqual(random);
    expect(seen).toEqual({ hits: 0, depleted: 0, planted: 0 });
});

it("refuses a strike or a planting on an entity of another world, or one destroyed", ({
    world,
    step,
    createTestWorld,
}) => {
    const tree = spawnTree(world);
    const actor = spawnActor(world);
    const gone = spawnTree(world);
    const other = createTestWorld({ plugins: plugins() });
    const foreign = spawnTree(other.world);
    other.step();
    step();
    destroy(requireAuthority(world), gone);
    step();

    const results = runOnStep(step, (now) => [
        strikeGatherable(now, foreign, { actor }),
        strikeGatherable(now, tree, { actor: foreign }),
        plantGatherable(now, foreign, { actor, payment: PlantPayment.Free }),
        strikeGatherable(now, gone, { actor }),
        plantGatherable(now, gone, { actor, payment: PlantPayment.Free }),
    ]);

    expect(results).toEqual([
        { refusal: VillageRefusal.DifferentWorld },
        { refusal: VillageRefusal.DifferentWorld },
        { refusal: VillageRefusal.DifferentWorld },
        { refusal: VillageRefusal.EntityUnavailable },
        { refusal: VillageRefusal.EntityUnavailable },
    ]);
    expect(GatherableMachine.read(foreign).value).toBe("whole");
    expect(seen.hits).toBe(0);
});

it("plants a spot once when two actors plant it in one step, taking one seed and emitting one event", ({
    world,
    step,
}) => {
    const spot = spawnEmptySpot(world, step);
    const first = spawnActor(world);
    const second = spawnActor(world);
    const writer = requireAuthority(world);
    addItem(writer, first, { item: seed, count: 2 });
    addItem(writer, second, { item: seed, count: 2 });
    step();

    const results = runOnStep(step, (now) => [
        plantGatherable(now, spot, {
            actor: first,
            payment: PlantPayment.Seed,
        }),
        plantGatherable(now, spot, {
            actor: second,
            payment: PlantPayment.Seed,
        }),
    ]);

    expect(results).toEqual([
        { state: "sprout" },
        { refusal: VillageRefusal.SpotOccupied },
    ]);
    expect(GatherableMachine.read(spot).value).toBe("sprout");
    expect(countItem(first, seed)).toBe(1);
    expect(countItem(second, seed)).toBe(2);
    expect(seen.planted).toBe(1);
});

it("refuses a paid planting with no seed, and a planting on a gatherable no seed plants", ({
    world,
    step,
}) => {
    const spot = spawnEmptySpot(world, step);
    const tree = spawnTree(world);
    const actor = spawnActor(world);
    step();

    const results = runOnStep(step, (now) => [
        plantGatherable(now, spot, { actor, payment: PlantPayment.Seed }),
        plantGatherable(now, tree, { actor, payment: PlantPayment.Free }),
    ]);

    expect(results).toEqual([
        { refusal: VillageRefusal.SeedMissing },
        { refusal: VillageRefusal.NotPlantable },
    ]);
    expect(GatherableMachine.read(spot).value).toBe("empty");
    expect(seen.planted).toBe(0);
});
