// @vitest-environment node
import { expect } from "vitest";
import {
    CommandStatus,
    createSaveSession,
    dealDamage,
    definePlugin,
    defineSystem,
    DownedTrait,
    findCharacter,
    Phase,
    readPlayerId,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    SaveHost,
    sendCommand,
    setSavedEntity,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    InventoryTrait,
    removeItem,
    type ItemStack,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { game } from "../../src/game";
import { bagSlots } from "../../src/inventory/hotbar";
import { readMaterialStack } from "../../src/gathering/kinds";
import { benchCosts, Material } from "../../src/gathering/resources";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import {
    BenchItem,
    BenchRefusal,
    readBenchUnlock,
    readCost,
} from "../../src/lantern/bench";
import {
    addCraftOrder,
    CancelCraftRefusal,
    craftOrdersMost,
    craftSeconds,
    CraftQueueTrait,
    readCraftQueue,
} from "../../src/lantern/craftQueue";
import { type LanternLevel } from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { cargoBags } from "../../src/pvp/cargoBags.plugin";
import { readCargoBags } from "../../src/pvp/cargo";
import { CargoBagTrait, DroppedBagTrait } from "../../src/pvp/traits";
import { TableWorkTrait } from "../../src/home/traits";
import { WeaponId } from "../../src/weapons/arms";
import { spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable } from "./coveredTable";

//  The player's own craft queue: a craft made anywhere, and an order a
//  table took before tables kept their work, take time on it, and the room
//  runs it wherever the player goes. Each way a craft ends,
//  done, cancelled, a full bag, a knockout, a disconnect or a restart,
//  leaves the player the inputs or the item.

const { plugins } = game;
/** The queue's kit in a saved entity. */
const queueKit = "lanterns.craftQueue";
const start = 1_800_000_000;

/** The character the slot freer frees a slot of ore for on the next
 *  step, or null. */
const freeing = { character: null as Entity | null };

/** Frees one stack of ore from `freeing.character` once, after the
 *  queue's settle and before the knockout's drop, as banking frees a
 *  haul's slot in that step. */
const slotFreer = definePlugin(() => ({
    name: "test-slot-freer",
    systems: [
        defineSystem({
            name: "freeSlot",
            phase: Phase.Rules,
            after: [lanterns.systems.runCraftQueues],
            before: [cargoBags.systems.drop],
            run: (step) => {
                const character = freeing.character;
                if (!step.authoritative || !character) return;
                freeing.character = null;
                removeItem(step, character, {
                    item: Material.Ore,
                    count: readMaterialStack(Material.Ore),
                });
            },
        }),
    ],
}));

/** Ada beside her level-`level` home lantern at x 0, standing at `x`. */
function setUp(
    createTestWorld: CreateTestWorld,
    {
        x = 2,
        level = 4,
        extra = [],
    }: {
        x?: number;
        level?: LanternLevel;
        extra?: typeof plugins;
    } = {},
) {
    const made = createTestWorld({ plugins: [...plugins, ...extra] });
    setUnixSeconds(made.world, start);
    const ada = addPlayer(made.world, {
        name: "Ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    const lantern = spawnTestLantern(made.world, {
        position: [0, 0, 0],
        level,
        emptyAtSeconds: start + 86_400,
        planter: readPlayerId(ada),
    });
    //  Ada's group's table under its roof, beside the lantern.
    const { table } = spawnCoveredTable(made.world, lantern);
    const character = findCharacter(made.world, ada);
    if (!character) throw new Error("Ada has no character.");
    return { ...made, ada, character, table };
}

type Made = ReturnType<typeof setUp>;

/** Moves the room's clock on `seconds` and steps once: the queue runs on
 *  the Unix clock alone. */
function pass(made: Made, seconds: number) {
    setUnixSeconds(made.world, readUnixSeconds(made.world) + seconds);
    made.step();
}

/** Moves `character` to `x` on the ground. */
function walkTo(world: WritableWorld, character: Entity, x: number) {
    teleport(requireAuthority(world), character, {
        position: { x, y: 0, z: 0 },
    });
}

/** Sends a craft of `count` batches of `item` and steps once. */
async function craft(made: Made, item: BenchItem, count = 1) {
    const sent = sendCommand(made.world, lanterns.commands.craft, {
        item,
        count,
    });
    //  A quarter second apart, inside the command's four a second.
    made.step(Math.ceil(readTickRate(made.world) / 4));
    return sent;
}

/** Puts `count` batches of a table's `item` on the player's own queue, its
 *  inputs taken now, as an order a table took before tables kept their
 *  work: the queue still runs one to the bag. Steps a quarter second, as a
 *  craft's send does, and answers where its embers came from. */
function queueOwn(made: Made, item: BenchItem, count = 1) {
    const { count: each, trades } = readBenchUnlock(item);
    const paid = runAuthoritativeSystemForTest(made, (step) =>
        addCraftOrder(step, made.ada, {
            item,
            count,
            made: each,
            cost: readCost(item),
            ...(trades && { trades }),
        }),
    );
    made.step(Math.ceil(readTickRate(made.world) / 4));
    return paid;
}

/** The order ids of `character`'s queue, head first. */
const readOrders = (character: Entity) =>
    readCraftQueue(character).orders.map(({ item, count }) => ({
        item,
        count,
    }));

const give = (
    world: WritableWorld,
    character: Entity,
    item: string,
    count: number,
) => addItem(requireAuthority(world), character, { item, count });

it("queues five bandages in the field, takes their wood at once, and gives one every 4 s as the player walks on", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, { x: 200 });
    const { world, character } = made;
    const wood = benchCosts[BenchItem.Bandage][Material.Wood] ?? 0;
    give(world, character, Material.Wood, wood * 5 + 4);
    expect(craftSeconds[BenchItem.Bandage]).toBe(4);
    const queued = await craft(made, BenchItem.Bandage, 5);
    expect(queued.status).toBe(CommandStatus.Accepted);
    expect(countItem(character, Material.Wood)).toBe(4);
    expect(countItem(character, BenchItem.Bandage)).toBe(0);
    expect(readOrders(character)).toEqual([
        { item: BenchItem.Bandage, count: 5 },
    ]);
    pass(made, 4);
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    walkTo(world, character, 400);
    pass(made, 8);
    expect(countItem(character, BenchItem.Bandage)).toBe(3);
    pass(made, 8);
    expect(countItem(character, BenchItem.Bandage)).toBe(5);
    expect(readOrders(character)).toEqual([]);
});

it("refuses a round away from the crafting table, says so, and works one paid at the table on there when the player leaves the light", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, { x: 200 });
    const { world, character } = made;
    const item = BenchItem.RevolverCharcoalRounds;
    //  A charcoal and a sulfur, and no embers.
    for (const [material, count] of Object.entries(benchCosts[item]))
        give(world, character, material, count);
    const away = await craft(made, item);
    expect(away).toMatchObject({ reason: BenchRefusal.NoBench });
    expect(countItem(character, Material.Charcoal)).toBe(1);
    walkTo(world, character, 2);
    expect((await craft(made, item)).status).toBe(CommandStatus.Accepted);
    expect(readOrders(character)).toEqual([]);
    walkTo(world, character, 300);
    pass(made, craftSeconds[item]);
    expect(countItem(character, item)).toBe(0);
    expect(made.table.get(TableWorkTrait)?.ready).toEqual([
        { item, count: readBenchUnlock(item).count },
    ]);
});

it("cancels an order and gives back the inputs of every batch not made yet, embers to the purse and a refit's gun to the bag", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, step, ada, character } = made;
    give(world, character, Material.Wood, 60);
    const authority = requireAuthority(world);
    await craft(made, BenchItem.Bandage, 5);
    pass(made, 4);
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    const [bandages] = readCraftQueue(character).orders;
    const cancelled = sendCommand(world, lanterns.commands.cancelCraft, {
        order: bandages?.id ?? -1,
    });
    step();
    expect((await cancelled).status).toBe(CommandStatus.Accepted);
    expect(countItem(character, Material.Wood)).toBe(48);
    expect(readOrders(character)).toEqual([]);
    //  A refit gives back its embers, its blackwood and the gun it took.
    const cost = benchCosts[BenchItem.DoubleAction];
    addToPurse(authority, ada, cost[Material.Ember] ?? 0);
    give(world, character, Material.Blackwood, cost[Material.Blackwood] ?? 0);
    give(world, character, WeaponId.Revolver, 1);
    queueOwn(made, BenchItem.DoubleAction);
    expect(countItem(character, WeaponId.Revolver)).toBe(0);
    expect(readPurse(ada)).toBe(0);
    const [refit] = readCraftQueue(character).orders;
    void sendCommand(world, lanterns.commands.cancelCraft, {
        order: refit?.id ?? -1,
    });
    step();
    expect(countItem(character, WeaponId.Revolver)).toBe(1);
    expect(readPurse(ada)).toBe(cost[Material.Ember]);
    expect(countItem(character, Material.Blackwood)).toBe(
        cost[Material.Blackwood],
    );
});

/** Gives Ada a rifle's every input but its embers, 2 of them carried and
 *  the rest banked, and queues the rifle: its embers' answer. */
function craftRifleFromBoth(made: Made) {
    const { world, ada, character } = made;
    const rifle = BenchItem.SingleShotRifle;
    const cost = benchCosts[rifle];
    for (const [material, count] of Object.entries(cost))
        if (material !== Material.Ember && count)
            give(world, character, material, count);
    const embers = cost[Material.Ember] ?? 0;
    give(world, character, Material.Ember, 2);
    addToPurse(requireAuthority(world), ada, embers - 2);
    const paid = queueOwn(made, rifle);
    return { paid, embers };
}

it("pays a craft carried embers first, answers the split, and gives a cancel's carried embers back to the bag", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, step, ada, character } = made;
    const { paid, embers } = craftRifleFromBoth(made);
    expect(paid).toEqual({ carried: 2, banked: embers - 2 });
    expect(countItem(character, Material.Ember)).toBe(0);
    expect(readPurse(ada)).toBe(0);
    const [order] = readCraftQueue(character).orders;
    void sendCommand(world, lanterns.commands.cancelCraft, {
        order: order?.id ?? -1,
    });
    step();
    expect(countItem(character, Material.Ember)).toBe(2);
    expect(readPurse(ada)).toBe(embers - 2);
});

it("drops a queued craft's carried embers with the cargo at a knockout and banks the rest back", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, character } = made;
    const { embers } = craftRifleFromBoth(made);
    walkTo(world, character, 200);
    knockOut(made);
    expect(readOrders(character)).toEqual([]);
    expect(readDropped(world)[Material.Ember]).toBe(2);
    expect(readPurse(ada)).toBe(embers - 2);
});

it("keeps a finished item at the head while the bag is full, says so, and lands it once there is room, the next batch timed from then", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, step, character } = made;
    const rounds = BenchItem.RevolverCharcoalRounds;
    give(world, character, Material.Charcoal, 2);
    give(world, character, Material.Sulfur, 16);
    queueOwn(made, rounds, 2);
    //  Ore fills every slot the rounds could take.
    give(world, character, Material.Ore, 100_000);
    pass(made, 6);
    expect(countItem(character, rounds)).toBe(0);
    expect(readCraftQueue(character).isWaiting).toBe(true);
    pass(made, 30);
    expect(readOrders(character)).toEqual([{ item: rounds, count: 2 }]);
    //  Room: the first batch lands at once, and the second takes its 4 s.
    removeItem(requireAuthority(world), character, {
        item: Material.Ore,
        count: 100_000,
    });
    step();
    const batch = countItem(character, rounds);
    expect(batch).toBeGreaterThan(0);
    expect(readCraftQueue(character).isWaiting).toBe(false);
    pass(made, 3);
    expect(countItem(character, rounds)).toBe(batch);
    pass(made, 1.1);
    expect(countItem(character, rounds)).toBe(batch * 2);
});

it("refuses a cancel whose inputs the bag has no room for, and keeps the order", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, step, character } = made;
    give(world, character, Material.Wood, 60);
    await craft(made, BenchItem.Bandage, 5);
    give(world, character, Material.Ore, 100_000);
    const [order] = readCraftQueue(character).orders;
    const cancelled = sendCommand(world, lanterns.commands.cancelCraft, {
        order: order?.id ?? -1,
    });
    step();
    expect(await cancelled).toMatchObject({
        reason: CancelCraftRefusal.BagFull,
    });
    expect(readOrders(character)).toEqual([
        { item: BenchItem.Bandage, count: 5 },
    ]);
    expect(countItem(character, Material.Wood)).toBe(0);
});

it("gives a new order an id no finished or cancelled one had, so a late cancel leaves it alone", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, step, character } = made;
    give(world, character, Material.Wood, 24);
    await craft(made, BenchItem.Bandage);
    const [old] = readCraftQueue(character).orders;
    pass(made, 4);
    expect(readOrders(character)).toEqual([]);
    await craft(made, BenchItem.Bandage);
    const [replacement] = readCraftQueue(character).orders;
    expect(replacement?.id).not.toBe(old?.id);
    const late = sendCommand(world, lanterns.commands.cancelCraft, {
        order: old?.id ?? -1,
    });
    step();
    expect(await late).toMatchObject({ reason: CancelCraftRefusal.NoOrder });
    expect(readOrders(character)).toEqual([
        { item: BenchItem.Bandage, count: 1 },
    ]);
});

it("leaves every slot as it stood when a refund refused for room had begun to merge into a stack", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, step, character } = made;
    const rounds = BenchItem.RevolverCharcoalRounds;
    give(world, character, Material.Charcoal, 2);
    give(world, character, Material.Sulfur, 16);
    queueOwn(made, rounds, 2);
    //  Two sulfur stacks, the second 16 short of full, and ore in every
    //  other slot: the refund's sulfur fits on the second, its charcoal
    //  nowhere.
    give(
        world,
        character,
        Material.Sulfur,
        readMaterialStack(Material.Sulfur) * 2 - 16,
    );
    give(world, character, Material.Ore, 100_000);
    const before = JSON.stringify(character.get(InventoryTrait)?.stacks);
    const [order] = readCraftQueue(character).orders;
    const cancelled = sendCommand(world, lanterns.commands.cancelCraft, {
        order: order?.id ?? -1,
    });
    step();
    expect(await cancelled).toMatchObject({
        reason: CancelCraftRefusal.BagFull,
    });
    expect(JSON.stringify(character.get(InventoryTrait)?.stacks)).toBe(before);
});

/** The stacks of every cargo bag on the ground, by item. */
function readDropped(world: WritableWorld) {
    const dropped: Record<string, number> = {};
    for (const bag of readCargoBags(world))
        for (const stack of bag.get(CargoBagTrait)?.stacks ?? [])
            if (stack)
                dropped[stack.item] = (dropped[stack.item] ?? 0) + stack.count;
    return dropped;
}

/** Knocks `character` out and steps a second. */
function knockOut(made: Made) {
    dealDamage(requireAuthority(made.world), made.character, {
        amount: 1_000,
    });
    made.step(readTickRate(made.world));
    expect(made.character.has(DownedTrait)).toBe(true);
}

it("cancels the queue at a knockout that drops cargo, so the cargo bag takes the queued inputs as if nothing had been queued", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, { x: 200 });
    const { world, character } = made;
    give(world, character, Material.Wood, 40);
    await craft(made, BenchItem.Bandage, 3);
    expect(countItem(character, Material.Wood)).toBe(4);
    knockOut(made);
    expect(readOrders(character)).toEqual([]);
    expect(readDropped(world)).toEqual({ [Material.Wood]: 40 });
    //  The knocked-out panel reads that the queue went.
    expect(character.get(DroppedBagTrait)?.isQueueCancelled).toBe(true);
    pass(made, 12);
    expect(countItem(character, BenchItem.Bandage)).toBe(0);
    expect(countItem(character, Material.Wood)).toBe(0);
});

it("keeps a batch that landed before the knockout, and drops what the bag has no room for with the cargo", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, character } = made;
    const rounds = BenchItem.RevolverCharcoalRounds;
    give(world, character, Material.Charcoal, 3);
    give(world, character, Material.Sulfur, 24);
    queueOwn(made, rounds, 3);
    pass(made, craftSeconds[rounds]);
    const made1 = countItem(character, rounds);
    expect(made1).toBeGreaterThan(0);
    //  Ore in every slot left: the two batches' charcoal and sulfur find
    //  no room, and drop with the cargo, the charcoal no cargo of its own.
    give(world, character, Material.Ore, 100_000);
    const ore = countItem(character, Material.Ore);
    knockOut(made);
    expect(readOrders(character)).toEqual([]);
    expect(countItem(character, rounds)).toBe(made1);
    expect(countItem(character, Material.Ore)).toBe(ore);
    expect(readDropped(world)).toEqual({
        [Material.Charcoal]: 2,
        [Material.Sulfur]: 16,
    });
});

it("decides a knockout's drop after the queue settles, so a cargo batch that lands then leaves a purse-paid order running", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld, { extra: [slotFreer()] });
    const { world, ada, character } = made;
    //  Rounds paid with sulfur, cargo, and a rifle the purse paid.
    const rounds = BenchItem.RevolverCharcoalRounds;
    give(world, character, Material.Charcoal, 1);
    give(world, character, Material.Sulfur, 8);
    queueOwn(made, rounds);
    const rifle = BenchItem.SingleShotRifle;
    const embers = benchCosts[rifle][Material.Ember] ?? 0;
    addToPurse(requireAuthority(world), ada, embers);
    queueOwn(made, rifle);
    give(world, character, Material.Ore, 100_000);
    pass(made, craftSeconds[rounds]);
    expect(readCraftQueue(character).isWaiting).toBe(true);
    //  The knockout's step frees a slot after the queue's own settle.
    freeing.character = character;
    knockOut(made);
    expect(countItem(character, rounds)).toBeGreaterThan(0);
    expect(readOrders(character)).toEqual([{ item: rifle, count: 1 }]);
    expect(readCargoBags(world)).toEqual([]);
    expect(readPurse(ada)).toBe(0);
});

it("runs on through a knockout that drops nothing: a queue the purse paid, with no cargo in the bag", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, character } = made;
    const rifle = BenchItem.SingleShotRifle;
    const embers = benchCosts[rifle][Material.Ember] ?? 0;
    addToPurse(requireAuthority(world), ada, embers);
    expect(queueOwn(made, rifle)).toBeTruthy();
    walkTo(world, character, 200);
    knockOut(made);
    expect(readCargoBags(world)).toEqual([]);
    expect(readOrders(character)).toEqual([{ item: rifle, count: 1 }]);
    pass(made, craftSeconds[rifle]);
    expect(countItem(character, rifle)).toBe(1);
    expect(readPurse(ada)).toBe(0);
});

it("refuses a cancel and a craft while the player lies, and keeps a queue the knockout left", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, step, character } = made;
    //  A queue the purse paid, which a knockout leaves running.
    const rifle = BenchItem.SingleShotRifle;
    const embers = benchCosts[rifle][Material.Ember] ?? 0;
    addToPurse(requireAuthority(world), ada, embers);
    queueOwn(made, rifle);
    knockOut(made);
    const [order] = readCraftQueue(character).orders;
    const cancelled = sendCommand(world, lanterns.commands.cancelCraft, {
        order: order?.id ?? -1,
    });
    step();
    expect((await cancelled).status).toBe(CommandStatus.Refused);
    expect(readCraftQueue(character).orders).toHaveLength(1);
});

/** Holds `made`'s player's record in the world, as a room keeps it,
 *  loaded from `record`, with the character kept as `main`. */
function holdRecord(made: Made, record: unknown) {
    const authority = requireAuthority(made.world);
    const session = createSaveSession(made.world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    session.load(record);
    session.attachPlayer(made.ada, authority);
    setSavedEntity(authority, made.ada, made.character, { savedAs: "main" });
    return session;
}

/** What `session` keeps, as the room writes it out. */
function readRecord(session: ReturnType<typeof holdRecord>) {
    const read = session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    return JSON.parse(JSON.stringify(read.record)) as {
        entities: Record<string, { kits: Record<string, unknown> }>;
    };
}

/** A pre-unit record: no bag-units marker, and version 1 order costs
 *  and version 2 bag and stash counts in the old units. */
function oldCraftRecord(orders: object[], slots: readonly ItemStack[]) {
    return {
        kits: {
            "gathering.stash": {
                version: 2,
                state: { slots: [], equipment: {} },
            },
        },
        entities: {
            main: {
                kits: {
                    "inventory.bag": {
                        version: 2,
                        state: { slots, equipment: {} },
                    },
                    [queueKit]: {
                        version: 1,
                        state: { orders, nextId: 2 },
                    },
                },
            },
        },
    };
}

it("refunds only the remaining batches of a version-1 order in new units, beside the scaled old bag", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const session = holdRecord(
        made,
        oldCraftRecord(
            [
                {
                    id: 1,
                    item: BenchItem.Bandage,
                    count: 2,
                    made: 1,
                    cost: { [Material.Wood]: 3 },
                    startedAtSeconds: start,
                },
            ],
            [
                { item: Material.Wood, count: 8 },
                { item: BenchItem.Bandage, count: 1 },
            ],
        ),
    );
    made.step();
    expect(countItem(made.character, Material.Wood)).toBe(32);
    const cancelled = sendCommand(made.world, lanterns.commands.cancelCraft, {
        order: 1,
    });
    made.step();
    expect((await cancelled).status).toBe(CommandStatus.Accepted);
    expect(countItem(made.character, Material.Wood)).toBe(56);
    expect(countItem(made.character, BenchItem.Bandage)).toBe(1);
    expect(readOrders(made.character)).toEqual([]);
    const next = setUp(createTestWorld);
    holdRecord(next, readRecord(session));
    next.step();
    expect(countItem(next.character, Material.Wood)).toBe(56);
});

it("keeps a version-1 retired refund owed until its scaled bag has space, then pays it once", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const session = holdRecord(
        made,
        oldCraftRecord(
            [
                {
                    id: 1,
                    item: "bow",
                    count: 2,
                    made: 1,
                    cost: { [Material.Wood]: 6 },
                    startedAtSeconds: start,
                },
            ],
            [
                { item: Material.Wood, count: 90 },
                ...Array.from({ length: bagSlots - 1 }, () => ({
                    item: Material.Ore,
                    count: 100,
                })),
            ],
        ),
    );
    made.step(readTickRate(made.world));
    expect(countItem(made.character, Material.Wood)).toBe(360);
    expect(JSON.stringify(readRecord(session))).toContain('"bow"');
    const next = setUp(createTestWorld);
    const rejoined = holdRecord(next, readRecord(session));
    next.step(readTickRate(next.world));
    expect(countItem(next.character, Material.Wood)).toBe(360);
    removeItem(requireAuthority(next.world), next.character, {
        item: Material.Ore,
        count: 800,
    });
    next.step(readTickRate(next.world));
    expect(countItem(next.character, Material.Wood)).toBe(408);
    expect(JSON.stringify(readRecord(rejoined))).not.toContain('"bow"');
    next.step(readTickRate(next.world));
    expect(countItem(next.character, Material.Wood)).toBe(408);
});

it("keeps the queue in the record that keeps the bag, so a rejoin or a restart gives each batch whose time passed and runs the rest on", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, character } = made;
    const session = holdRecord(made, null);
    give(world, character, Material.Wood, 60);
    await craft(made, BenchItem.Bandage, 5);
    pass(made, 4);
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    const record = readRecord(session);
    expect(record.entities.main?.kits).toHaveProperty([queueKit]);
    //  A room 9 s on loads the record: the bag without the wood the
    //  order took, the one bandage made, and the four batches still owed.
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(world) + 9);
    holdRecord(next, record);
    expect(countItem(next.character, Material.Wood)).toBe(0);
    expect(countItem(next.character, BenchItem.Bandage)).toBe(1);
    expect(readOrders(next.character)).toEqual([
        { item: BenchItem.Bandage, count: 4 },
    ]);
    next.step();
    expect(countItem(next.character, BenchItem.Bandage)).toBe(3);
    pass(next, 8);
    expect(countItem(next.character, BenchItem.Bandage)).toBe(5);
    expect(readOrders(next.character)).toEqual([]);
    //  A record from before the queue joins with no queue.
    const { [queueKit]: _queue, ...kits } = record.entities.main?.kits ?? {};
    const older = setUp(createTestWorld);
    holdRecord(older, { ...record, entities: { main: { kits } } });
    expect(readOrders(older.character)).toEqual([]);
    expect(countItem(older.character, BenchItem.Bandage)).toBe(1);
});

it("keeps an order's carried embers in the record, and restores an order saved before they were kept whole and all banked", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const session = holdRecord(made, null);
    const { embers } = craftRifleFromBoth(made);
    const record = readRecord(session);
    const kit = record.entities.main?.kits[queueKit] as {
        version: number;
        state: { orders: Record<string, unknown>[] };
    };
    const [saved] = kit.state.orders;
    expect(saved).toMatchObject({ carried: 2 });
    const restore = (orders: Record<string, unknown>[]) => {
        const next = setUp(createTestWorld);
        holdRecord(next, {
            ...record,
            entities: {
                main: {
                    kits: {
                        ...record.entities.main?.kits,
                        [queueKit]: { ...kit, state: { ...kit.state, orders } },
                    },
                },
            },
        });
        return readCraftQueue(next.character).orders;
    };
    const rifle = { item: BenchItem.SingleShotRifle, count: 1 };
    expect(restore(kit.state.orders)).toMatchObject([{ ...rifle, carried: 2 }]);
    //  A save from before the field: the order whole, its embers banked.
    const { carried: _carried, ...older } = saved ?? {};
    const [order] = restore([older]);
    expect(order).toMatchObject({ ...rifle, carried: 0 });
    expect(order?.cost[Material.Ember]).toBe(embers);
});

it("gives a restored order's unmade batch back from the bag first, the made batch counted as banked", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, character } = made;
    const session = holdRecord(made, null);
    const rifle = BenchItem.SingleShotRifle;
    const cost = benchCosts[rifle];
    for (const [material, count] of Object.entries(cost))
        if (material !== Material.Ember && count)
            give(world, character, material, count * 2);
    //  Two rifles, carried embers past one batch's and the rest banked.
    const embers = cost[Material.Ember] ?? 0;
    const carried = embers + 3;
    give(world, character, Material.Ember, carried);
    addToPurse(requireAuthority(world), ada, embers * 2 - carried);
    queueOwn(made, rifle, 2);
    pass(made, craftSeconds[rifle]);
    expect(readOrders(character)).toEqual([{ item: rifle, count: 1 }]);
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(world));
    holdRecord(next, readRecord(session));
    const [order] = readCraftQueue(next.character).orders;
    const bankedBefore = readPurse(next.ada);
    const carriedBefore = countItem(next.character, Material.Ember);
    void sendCommand(next.world, lanterns.commands.cancelCraft, {
        order: order?.id ?? -1,
    });
    next.step();
    //  The unmade rifle's embers all come back carried: the bag paid more.
    expect(countItem(next.character, Material.Ember) - carriedBefore).toBe(
        embers,
    );
    expect(readPurse(next.ada)).toBe(bankedBefore);
});

it("starts a loaded head stamped past the room's clock at the room's now, so a clock behind the record never stalls the queue", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, character } = made;
    const session = holdRecord(made, null);
    give(world, character, Material.Wood, 24);
    await craft(made, BenchItem.Bandage, 2);
    const stamp = readCraftQueue(character).orders[0]?.startedAtSeconds;
    const record = JSON.parse(
        JSON.stringify(readRecord(session)).replace(
            `"startedAtSeconds":${stamp}`,
            `"startedAtSeconds":${(stamp ?? 0) + 3_600}`,
        ),
    ) as unknown;
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(world));
    holdRecord(next, record);
    expect(readCraftQueue(next.character).orders[0]?.startedAtSeconds).toBe(
        readUnixSeconds(next.world),
    );
    pass(next, craftSeconds[BenchItem.Bandage]);
    expect(countItem(next.character, BenchItem.Bandage)).toBe(1);
});

/** A record of Ada's queue with two bandages in it, and the bandages'
 *  order as the record keeps it, to load again with other orders. `fill`
 *  lays more in the recorded bag. */
async function readBandageRecord(
    createTestWorld: CreateTestWorld,
    fill?: (made: Made) => void,
) {
    const made = setUp(createTestWorld);
    const session = holdRecord(made, null);
    give(made.world, made.character, Material.Wood, 24);
    await craft(made, BenchItem.Bandage, 2);
    fill?.(made);
    const record = readRecord(session);
    const kit = record.entities.main?.kits[queueKit] as {
        version: number;
        state: { orders: { id: number; startedAtSeconds: number }[] };
    };
    const [bandages] = kit.state.orders;
    if (!bandages) throw new Error("The queue kept no order.");
    /** `record` with the queue's orders, its waiting flag and its kit. */
    const withQueue = (orders: object[], isWaiting = false) => ({
        ...record,
        entities: {
            main: {
                kits: {
                    ...record.entities.main?.kits,
                    [queueKit]: {
                        ...kit,
                        state: {
                            ...kit.state,
                            orders,
                            ...(isWaiting && { isWaiting }),
                        },
                    },
                },
            },
        },
    });
    return { made, bandages, withQueue };
}

it("gives back what a kept order of an item no bench makes took, as a cancel does, and starts the order behind it", async ({
    createTestWorld,
}) => {
    const { made, bandages, withQueue } =
        await readBandageRecord(createTestWorld);
    //  As the published build kept it: a scoped rifle's refit at the head,
    //  which took the blackwood rifle, 244 embers and 64 blackwood, the
    //  bandages waiting behind it, and a bow at the back.
    const record = withQueue([
        {
            ...bandages,
            id: 90,
            item: "scoped-rifle",
            count: 1,
            made: 1,
            cost: { [Material.Ember]: 244, [Material.Blackwood]: 64 },
            traded: WeaponId.Rifle,
            slot: 1,
        },
        { ...bandages, startedAtSeconds: 0 },
        {
            ...bandages,
            id: 91,
            item: "bow",
            count: 1,
            made: 1,
            cost: { [Material.Wood]: 40 },
            startedAtSeconds: 0,
        },
    ]);
    const next = setUp(createTestWorld);
    const now = readUnixSeconds(made.world);
    setUnixSeconds(next.world, now);
    const purse = readPurse(next.ada);
    holdRecord(next, record);
    expect(readOrders(next.character)).toEqual([
        { item: BenchItem.Bandage, count: 2 },
    ]);
    expect(readCraftQueue(next.character).orders[0]?.startedAtSeconds).toBe(
        now,
    );
    expect(countItem(next.character, WeaponId.Rifle)).toBe(1);
    expect(countItem(next.character, Material.Blackwood)).toBe(64);
    expect(countItem(next.character, Material.Wood)).toBe(40);
    expect(readPurse(next.ada)).toBe(purse + 244);
    next.step();
    expect(countItem(next.character, BenchItem.Bandage)).toBe(0);
    pass(next, craftSeconds[BenchItem.Bandage]);
    expect(countItem(next.character, BenchItem.Bandage)).toBe(1);
});

it("gives back what a kept order of a spear or a spike row took, and keeps the bandages behind it", async ({
    createTestWorld,
}) => {
    const { made, bandages, withQueue } =
        await readBandageRecord(createTestWorld);
    //  A made-up queue, since no build queued either: a spear at the head,
    //  then a spike row, with the bandages behind.
    const record = withQueue([
        {
            ...bandages,
            id: 92,
            item: "spear",
            count: 1,
            made: 1,
            cost: { [Material.Wood]: 16 },
        },
        {
            ...bandages,
            id: 93,
            item: "spike-row",
            count: 1,
            made: 1,
            cost: { [Material.Wood]: 40 },
            startedAtSeconds: 0,
        },
        { ...bandages, startedAtSeconds: 0 },
    ]);
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(made.world));
    holdRecord(next, record);
    expect(readOrders(next.character)).toEqual([
        { item: BenchItem.Bandage, count: 2 },
    ]);
    expect(countItem(next.character, Material.Wood)).toBe(56);
    expect(countItem(next.character, "spear")).toBe(0);
});

it("keeps a valid head's start and its wait for room where an order behind it is of an item no bench makes", async ({
    createTestWorld,
}) => {
    const { made, bandages, withQueue } =
        await readBandageRecord(createTestWorld);
    const record = withQueue(
        [
            bandages,
            {
                ...bandages,
                id: 91,
                item: "timber-arrow",
                count: 2,
                made: 4,
                cost: { [Material.Wood]: 4 },
                startedAtSeconds: 0,
            },
        ],
        true,
    );
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(made.world));
    holdRecord(next, record);
    const queue = readCraftQueue(next.character);
    expect(readOrders(next.character)).toEqual([
        { item: BenchItem.Bandage, count: 2 },
    ]);
    expect(queue.orders[0]?.startedAtSeconds).toBeLessThanOrEqual(
        bandages.startedAtSeconds,
    );
    expect(queue.isWaiting).toBe(true);
    expect(countItem(next.character, Material.Wood)).toBe(8);
});

it("keeps a kept retired order in the record while the bag has no room for its whole refund, and gives it back whole once there is room", async ({
    createTestWorld,
}) => {
    const blackwood = readMaterialStack(Material.Blackwood) - 24;
    const fill = ({ world, character }: Made) => {
        give(world, character, WeaponId.Revolver, 1);
        give(world, character, WeaponId.SingleShotRifle, 1);
        give(world, character, Material.Blackwood, blackwood);
        give(world, character, Material.Ore, 100_000);
    };
    const { made, bandages, withQueue } = await readBandageRecord(
        createTestWorld,
        fill,
    );
    //  The scoped refit alone, which took the blackwood rifle, 244 embers
    //  and 64 blackwood, loaded into a full bag whose blackwood stack has
    //  room for 24: none of it is given until all of it fits.
    const record = withQueue([
        {
            ...bandages,
            id: 90,
            item: "scoped-rifle",
            count: 1,
            made: 1,
            cost: { [Material.Ember]: 244, [Material.Blackwood]: 64 },
            traded: WeaponId.Rifle,
            slot: 1,
        },
    ]);
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(made.world));
    const purse = readPurse(next.ada);
    const session = holdRecord(next, record);
    next.step(readTickRate(next.world));
    expect(countItem(next.character, WeaponId.Rifle)).toBe(0);
    expect(countItem(next.character, Material.Blackwood)).toBe(blackwood);
    expect(readPurse(next.ada)).toBe(purse);
    expect(readOrders(next.character)).toEqual([]);
    //  A rejoin before there is room keeps the refund owed.
    const kept = readRecord(session);
    expect(JSON.stringify(kept.entities.main?.kits[queueKit])).toContain(
        "scoped-rifle",
    );
    const later = setUp(createTestWorld);
    setUnixSeconds(later.world, readUnixSeconds(made.world));
    const laterPurse = readPurse(later.ada);
    const rejoined = holdRecord(later, kept);
    later.step(readTickRate(later.world));
    expect(countItem(later.character, WeaponId.Rifle)).toBe(0);
    removeItem(requireAuthority(later.world), later.character, {
        item: Material.Ore,
        count: readMaterialStack(Material.Ore) * 2,
    });
    later.step(readTickRate(later.world));
    expect(countItem(later.character, WeaponId.Rifle)).toBe(1);
    expect(countItem(later.character, Material.Blackwood)).toBe(blackwood + 64);
    expect(readPurse(later.ada)).toBe(laterPurse + 244);
    expect(JSON.stringify(readRecord(rejoined))).not.toContain("scoped-rifle");
});

it("drops what a kept retired order is owed with the cargo at a knockout, so the queue shelters none of it", async ({
    createTestWorld,
}) => {
    const { made, bandages, withQueue } = await readBandageRecord(
        createTestWorld,
        ({ world, character }) => give(world, character, Material.Ore, 100_000),
    );
    const record = withQueue([
        {
            ...bandages,
            id: 90,
            item: "blackwood-bow",
            count: 1,
            made: 1,
            cost: { [Material.Ember]: 20, [Material.Wood]: 24 },
            traded: "bow",
        },
    ]);
    const next = setUp(createTestWorld, { x: 200 });
    setUnixSeconds(next.world, readUnixSeconds(made.world));
    const purse = readPurse(next.ada);
    const session = holdRecord(next, record);
    next.step(readTickRate(next.world));
    expect(countItem(next.character, Material.Wood)).toBe(0);
    knockOut(next);
    expect(readDropped(next.world)[Material.Wood]).toBe(24);
    expect(readPurse(next.ada)).toBe(purse + 20);
    expect(JSON.stringify(readRecord(session))).not.toContain("blackwood-bow");
});

it("lands a loaded batch that was done and waiting for room as soon as there is room, even where the room's clock is behind the record", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, character } = made;
    const session = holdRecord(made, null);
    const rounds = BenchItem.RevolverCharcoalRounds;
    give(world, character, Material.Charcoal, 2);
    give(world, character, Material.Sulfur, 16);
    queueOwn(made, rounds, 2);
    give(world, character, Material.Ore, 100_000);
    pass(made, craftSeconds[rounds]);
    expect(readCraftQueue(character).isWaiting).toBe(true);
    const record = readRecord(session);
    const next = setUp(createTestWorld);
    setUnixSeconds(next.world, readUnixSeconds(world) - 100);
    holdRecord(next, record);
    removeItem(requireAuthority(next.world), next.character, {
        item: Material.Ore,
        count: readMaterialStack(Material.Ore),
    });
    next.step();
    const batch = countItem(next.character, rounds);
    expect(batch).toBeGreaterThan(0);
    //  The next batch starts as the waiting one lands.
    pass(next, craftSeconds[rounds]);
    expect(countItem(next.character, rounds)).toBe(batch * 2);
});

it("refuses a craft the inputs of every batch asked for do not cover, taking nothing", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, character } = made;
    give(world, character, Material.Wood, 56);
    expect(await craft(made, BenchItem.Bandage, 5)).toMatchObject({
        reason: BenchRefusal.NotEnough,
    });
    expect(countItem(character, Material.Wood)).toBe(56);
    expect(readOrders(character)).toEqual([]);
});

it("makes a refit one at a time, and refuses an order past the queue's length", async ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, character } = made;
    const cost = benchCosts[BenchItem.DoubleAction];
    addToPurse(requireAuthority(world), ada, (cost[Material.Ember] ?? 0) * 2);
    give(world, character, Material.Blackwood, 792);
    expect(await craft(made, BenchItem.DoubleAction, 2)).toMatchObject({
        reason: BenchRefusal.OneAtATime,
    });
    give(world, character, Material.Wood, 12 * craftOrdersMost + 12);
    for (let order = 0; order < craftOrdersMost; order++)
        expect((await craft(made, BenchItem.Bandage)).status).toBe(
            CommandStatus.Accepted,
        );
    expect(await craft(made, BenchItem.Bandage)).toMatchObject({
        reason: BenchRefusal.QueueFull,
    });
    expect(countItem(character, Material.Wood)).toBe(12);
    expect(character.get(CraftQueueTrait)?.orders).toHaveLength(
        craftOrdersMost,
    );
});
