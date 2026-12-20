// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createGameWorld,
    createHeadlessGame,
    addOrSetTrait,
    createSaveSession,
    defineGame,
    destroy,
    requireAuthority,
    SaveHost,
    setSavedEntity,
    setTrait,
    readTickRate,
    spawn,
    stepWorld,
    TransformTrait,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { addInventory, addItem, countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { cycleSeconds } from "../../src/night/clock";
import { readMostYield } from "../../src/gathering/rich";
import { readMaterials } from "../../src/gathering/materials";
import { game } from "../../src/game";
import {
    GatheringDayTrait,
    GatherNodeTrait,
    NodeStatesTrait,
    renewAtDawn,
    settleNodeStates,
    type NodeState,
} from "../../src/gathering/nodes";
import {
    Material,
    NodeKind,
    nodeGathers,
    nodeHealth,
    Tool,
} from "../../src/gathering/resources";
import { pvpYieldScale } from "../../src/pvp/yields";
import {
    ChunkTrait,
    chunkSeconds,
    listChunkPlaces,
    PendingChunksTrait,
} from "../../src/gathering/chunks";
import { LootTrait } from "@spawnite/engine/inventory";
import { SaveRecordPart } from "@spawnite/schema";
import { openWorldRecord } from "../world/worldRecord";
import { readSiteId } from "../../src/gathering/bands";
import { GatherSitesTrait } from "../../src/gathering/scatter";
import { spawnTestLantern } from "../group/fixtures";

//  What a player gathered is the character's bag, which the player's
//  record in the world keeps under the inventory's save.

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

it("keeps the gathered materials in the bag's slots and the tools in the tools group's, in the player's record in the world", () => {
    const world = createGameWorld(game);
    worlds.push(world);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(world, { name: "Ada", controlled: character });
    //  The player's record in the world, as a room that holds one keeps it.
    const session = createSaveSession(world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    session.load(null);
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character, { savedAs: "main" });
    addInventory(authority, character, 16);
    addItem(authority, character, { item: Tool.Axe, count: 1 });
    addItem(authority, character, { item: Material.Wood, count: 8 });
    addItem(authority, character, { item: Material.Sulfur, count: 3 });
    const read = session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    const record = JSON.parse(JSON.stringify(read.record)) as {
        entities: Record<
            string,
            {
                kits: Record<
                    string,
                    {
                        state: {
                            slots: unknown[];
                            slotGroups?: Record<string, unknown[]>;
                        };
                    }
                >;
            }
        >;
    };
    const bag = record.entities.main.kits["inventory.bag"].state;
    expect(bag.slots).toEqual(
        expect.arrayContaining([
            { item: Material.Wood, count: 8 },
            { item: Material.Sulfur, count: 3 },
        ]),
    );
    //  The axe lands in the hotbar's tools group, which the record keeps
    //  under its name beside the weapons group and the empty heal group.
    expect(bag.slotGroups).toEqual({
        weapons: [null, null],
        tools: [{ item: Tool.Axe, count: 1 }, null, null],
        heals: [null, null, null, null],
    });
});

it("loads a bag saved before sulfur and the charcoals, with each of them at none", () => {
    /** Ada's character, its bag kept in her record as `main`, on a world
     *  whose save session loaded `record`. */
    const open = (record: unknown) => {
        const world = createGameWorld(game);
        worlds.push(world);
        const authority = requireAuthority(world);
        const character = spawnBareCharacter(world, {
            position: { x: 0, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addInventory(authority, character, 16);
        const player = addPlayer(world, { name: "Ada", controlled: character });
        //  The player's record in the world, where the bag is kept.
        const session = createSaveSession(world, {
            account: () => ({ id: "player" }),
            host: SaveHost.Room,
            holdsWorld: true,
            record: SaveRecordPart.PlayerWorld,
        });
        session.load(record);
        session.attachPlayer(player, authority);
        setSavedEntity(authority, player, character, { savedAs: "main" });
        return { world, player, character, session };
    };
    const before = open(null);
    const authority = requireAuthority(before.world);
    addItem(authority, before.character, { item: Material.Wood, count: 8 });
    addItem(authority, before.character, { item: Material.Ember, count: 5 });
    const read = before.session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    const record: unknown = JSON.parse(JSON.stringify(read.record));
    for (const added of ["sulfur", "charcoal", "heart-charcoal"])
        expect(JSON.stringify(record)).not.toContain(`"${added}"`);
    const after = open(record);
    expect(readMaterials(after.world, after.player)).toMatchObject({
        [Material.Wood]: 8,
        [Material.Sulfur]: 0,
        [Material.Charcoal]: 0,
        [Material.HeartCharcoal]: 0,
    });
    //  Its embers are a haul the character still carries.
    expect(countItem(after.character, Material.Ember)).toBe(5);
});

it("loads a published bag holding stone and a stone facing beside a pick in its tools, and the room takes both out within a second of a sweep", () => {
    const world = createGameWorld(game);
    worlds.push(world);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addInventory(authority, character, 16);
    const step = (seconds: number) => {
        for (
            let tick = 0;
            tick < Math.round(seconds * readTickRate(world));
            tick++
        )
            stepWorld(world);
    };
    //  The room's first sweep runs on its first tick, and the player joins
    //  just after it, so the next sweep is a whole second away.
    step(1 / readTickRate(world));
    const player = addPlayer(world, { name: "Ada", controlled: character });
    const session = createSaveSession(world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    //  The player's record in the world as a build with stone kept it,
    //  its stash beside the bag.
    session.load({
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
                        state: {
                            slots: [
                                { item: "stone", count: 40 },
                                { item: Material.Wood, count: 8 },
                                { item: "stone-facing", count: 2 },
                            ],
                            slotGroups: {
                                weapons: [null, null, null],
                                tools: [
                                    { item: Tool.Pick, count: 1 },
                                    null,
                                    null,
                                ],
                            },
                            equipment: {},
                        },
                    },
                },
            },
        },
    });
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character, { savedAs: "main" });
    /** The bag as the player's record reads it now. */
    const readBag = () => {
        const read = session.read();
        if (!read?.ok) throw new Error("The save did not read.");
        return (
            JSON.parse(JSON.stringify(read.record)) as {
                entities: {
                    main: {
                        kits: {
                            "inventory.bag": {
                                state: {
                                    slots: unknown[];
                                    slotGroups: Record<string, unknown[]>;
                                };
                            };
                        };
                    };
                };
            }
        ).entities.main.kits["inventory.bag"].state;
    };
    //  Each stays registered, so the record loads as it was kept.
    expect(countItem(character, "stone")).toBe(40);
    expect(countItem(character, "stone-facing")).toBe(2);
    expect(readBag().slotGroups.tools[0]).toEqual({
        item: Tool.Pick,
        count: 1,
    });
    step(1);
    expect(countItem(character, "stone")).toBe(0);
    expect(countItem(character, "stone-facing")).toBe(0);
    expect(countItem(character, Material.Wood)).toBe(32);
    expect(readBag().slotGroups.tools[0]).toEqual({
        item: Tool.Pick,
        count: 1,
    });
});

//  The node states in the world's own record: one session reads it, and
//  the next world loads it, as a restart does. The case makes a game of the
//  example's plugins, whose gathering keeps the node states and the chunks
//  among its own saves; test/world/restart.test.tsx runs the game itself.

const worldGame = defineGame({
    name: "gathering-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
});

/** A spent marked tree, two dawns to wait, as the world's states hold it. */
const spentTree: NodeState = {
    kind: NodeKind.MarkedTree,
    health: 0,
    dawnsLeft: 2,
};
const spentTreeId = "marked-tree:120:-80";

/** Sets `world`'s node states to `nodes`, not yet checked against a
 *  scatter. */
function setNodeStates(
    world: HeadlessGame["world"],
    nodes: [string, NodeState][],
) {
    setTrait(requireAuthority(world), world, NodeStatesTrait, {
        checkedKey: "",
        nodes: new Map(nodes),
    });
}

const headless: HeadlessGame[] = [];
afterEach(() => {
    for (const each of headless.splice(0)) each.world.destroy();
});

/** A world of the game with the world's record `world` loaded, and a
 *  read of that record as a checkpoint takes it. */
async function openWorld(world: unknown = {}, unixSeconds?: number) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: worldGame,
    });
    headless.push(room);
    if (unixSeconds !== undefined) setUnixSeconds(room.world, unixSeconds);
    const record = openWorldRecord(room.world, world, { game: worldGame });
    return { ...room, leave: () => record.read() };
}

it("keeps a spent node spent across a restart, with its dawns to wait, and no record of a whole one", async () => {
    const first = await openWorld();
    setNodeStates(first.world, [[spentTreeId, spentTree]]);
    const record = first.leave();
    //  The record holds the one node not whole, by its site, and no other.
    expect(JSON.stringify(record)).toContain(spentTreeId);
    const next = await openWorld(record);
    expect([...(next.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
        [spentTreeId, spentTree],
    ]);
    //  Whole again after its two dawns, it leaves the record.
    for (const isDawnNow of [true, false, true])
        renewAtDawn(requireAuthority(next.world), next.world, isDawnNow);
    const renewed = await openWorld(next.leave());
    expect(renewed.world.get(NodeStatesTrait)?.nodes.size).toBe(0);
});

it("renews a spent sulfur node at the wall clock's next dawn, a dawn passed while the room was closed included", async () => {
    //  Spent mid-day, 600 s into a cycle.
    const spentAt = 1_000 * cycleSeconds + 600;
    const veinId = "sulfur-vein:40:-20";
    const spent: NodeState = {
        kind: NodeKind.SulfurVein,
        health: 0,
        dawnsLeft: 1,
        spentAtSeconds: spentAt,
    };
    const first = await openWorld({}, spentAt);
    setNodeStates(first.world, [[veinId, spent]]);
    const record = first.leave();
    //  Opened again before the next dawn, it stays spent, its second kept.
    const before = await openWorld(record, spentAt + cycleSeconds - 700);
    settleNodeStates(
        requireAuthority(before.world),
        before.world,
        "a1b2c3d4",
        () => NodeKind.SulfurVein,
    );
    expect(before.world.get(NodeStatesTrait)?.nodes.get(veinId)).toEqual(spent);
    //  Opened three cycles on, no dawn seen by a room, it is whole.
    const after = await openWorld(record, spentAt + 3 * cycleSeconds);
    settleNodeStates(
        requireAuthority(after.world),
        after.world,
        "a1b2c3d4",
        () => NodeKind.SulfurVein,
    );
    expect(after.world.get(NodeStatesTrait)?.nodes.has(veinId)).toBe(false);
    //  A running room renews it at the dawn it sees, the wall's or a held
    //  one, such as a play check's held phase 100 s on.
    for (const seen of [spentAt + cycleSeconds - 600, spentAt + 100]) {
        const running = await openWorld(record, seen);
        renewAtDawn(requireAuthority(running.world), running.world, true);
        expect(running.world.get(NodeStatesTrait)?.nodes.has(veinId)).toBe(
            false,
        );
    }
});

it("renews a vein a packed claim held at a reopening past the dawn the room missed, and keeps it spent at a reopening before that dawn", async () => {
    //  Packed mid-day, 600 s into a cycle.
    const packAt = 1_000 * cycleSeconds + 600;
    const vein = {
        id: readSiteId(NodeKind.SulfurVein, 157, 150),
        kind: NodeKind.SulfurVein,
        x: 157,
        z: 150,
    };
    const first = await openWorld({}, packAt);
    const authority = requireAuthority(first.world);
    addOrSetTrait(authority, first.world, GatherSitesTrait, { sites: [vein] });
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
    });
    //  Spent three cycles ago, held since by the claim.
    setNodeStates(first.world, [
        [
            vein.id,
            {
                kind: NodeKind.SulfurVein,
                health: 0,
                dawnsLeft: 1,
                spentAtSeconds: packAt - 3 * cycleSeconds,
            },
        ],
    ]);
    renewAtDawn(authority, first.world, false);
    destroy(authority, lantern);
    renewAtDawn(authority, first.world, false);
    const record = first.leave();
    const settle = (world: HeadlessGame["world"]) =>
        settleNodeStates(
            requireAuthority(world),
            world,
            "a1b2c3d4",
            () => NodeKind.SulfurVein,
        );
    const before = await openWorld(record, packAt + cycleSeconds - 700);
    settle(before.world);
    expect(before.world.get(NodeStatesTrait)?.nodes.get(vein.id)).toEqual({
        kind: NodeKind.SulfurVein,
        health: 0,
        dawnsLeft: 1,
        spentAtSeconds: packAt,
    });
    const after = await openWorld(record, packAt + cycleSeconds + 600);
    settle(after.world);
    expect(after.world.get(NodeStatesTrait)?.nodes.has(vein.id)).toBe(false);
});

it("keeps a part-harvested node's yield across a restart, and loads a record kept before it with none, as a spent node keeps none", async () => {
    const struckId = "marked-tree:40:-20";
    const struck: NodeState = {
        kind: NodeKind.MarkedTree,
        health: 6,
        dawnsLeft: 0,
        keptYield: 24,
        isKeptRich: true,
    };
    const first = await openWorld();
    setNodeStates(first.world, [
        [struckId, struck],
        [spentTreeId, { ...spentTree, keptYield: 24, isKeptRich: true }],
    ]);
    const record = first.leave();
    const next = await openWorld(record);
    expect([...(next.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
        [struckId, struck],
        [spentTreeId, spentTree],
    ]);
    //  A version-3 record, kept before the field, holds the node with no
    //  yield, whose next stroke reads its dawn's.
    const { keptYield: _kept, isKeptRich: _rich, ...older } = struck;
    const earlier = await openWorld();
    setNodeStates(earlier.world, [[struckId, older]]);
    const kept = JSON.parse(JSON.stringify(earlier.leave())) as unknown;
    (kept as { kits: Record<string, { version: number }> }).kits[
        "gathering.nodes"
    ].version = 3;
    //  Version 8 doubles its health into the 24 parts a node has now.
    const reopened = await openWorld(kept);
    expect(reopened.world.get(NodeStatesTrait)?.nodes.get(struckId)).toEqual({
        ...older,
        health: 12,
    });
});

it("holds a kept yield to the most a node of its kind can give, a rich stand tree's at its tallest in the PvP zone", async () => {
    const struckId = "marked-tree:40:-20";
    //  The tallest stand tree's 64 wood at its highest draw, 72, three
    //  times, and 2.5 times that in the zone.
    expect(readMostYield(NodeKind.MarkedTree)).toBe(216);
    const most = 216 * pvpYieldScale;
    const first = await openWorld();
    setNodeStates(first.world, [
        [
            struckId,
            {
                kind: NodeKind.MarkedTree,
                health: 6,
                dawnsLeft: 0,
                keptYield: 9999,
                isKeptRich: true,
            },
        ],
    ]);
    const next = await openWorld(first.leave());
    expect(
        next.world.get(NodeStatesTrait)?.nodes.get(struckId)?.keptYield,
    ).toBe(most);
});

it("keeps a plain zone vein's scaled yield through a restart, so its last strokes pay the zone's share", async () => {
    const veinId = "sulfur-vein:40:-20";
    const scaled = nodeGathers[NodeKind.SulfurVein].yield * pvpYieldScale;
    const first = await openWorld();
    setNodeStates(first.world, [
        [
            veinId,
            {
                kind: NodeKind.SulfurVein,
                health: 6,
                dawnsLeft: 0,
                keptYield: scaled,
                isKeptRich: false,
            },
        ],
    ]);
    const next = await openWorld(first.leave());
    expect(next.world.get(NodeStatesTrait)?.nodes.get(veinId)?.keptYield).toBe(
        scaled,
    );
});

it("loads a kept yield of 0 as none, and keeps one with no richness beside it", async () => {
    const zeroId = "marked-tree:40:-20";
    const halfId = "marked-tree:60:-20";
    const first = await openWorld();
    setNodeStates(first.world, [
        [
            zeroId,
            {
                kind: NodeKind.MarkedTree,
                health: 6,
                dawnsLeft: 0,
                keptYield: 0,
                isKeptRich: false,
            },
        ],
        //  A yield with no richness beside it.
        [
            halfId,
            {
                kind: NodeKind.MarkedTree,
                health: 6,
                dawnsLeft: 0,
                keptYield: 24,
            },
        ],
    ]);
    const next = await openWorld(first.leave());
    const nodes = next.world.get(NodeStatesTrait)?.nodes;
    expect(nodes?.get(zeroId)).toEqual({
        kind: NodeKind.MarkedTree,
        health: 6,
        dawnsLeft: 0,
    });
    //  A yield kept with no richness stays: its harvest pays it.
    expect(nodes?.get(halfId)).toEqual({
        kind: NodeKind.MarkedTree,
        health: 6,
        dawnsLeft: 0,
        keptYield: 24,
    });
});

it("loads a record at full health as a whole node, with no yield, whatever dawns it says it waits", async () => {
    const wholeId = "marked-tree:40:-20";
    const first = await openWorld();
    setNodeStates(first.world, [
        [
            wholeId,
            {
                kind: NodeKind.MarkedTree,
                health: nodeHealth,
                dawnsLeft: 1,
                keptYield: 48,
                isKeptRich: true,
            },
        ],
    ]);
    const next = await openWorld(first.leave());
    expect(next.world.get(NodeStatesTrait)?.nodes.has(wholeId)).toBe(false);
});

it("holds a plain harvest's kept yield to its kind's plain most, and a rich one's or one of no record to its kind's most, each as the PvP zone scales it", async () => {
    const plainId = "ore-outcrop:40:-20";
    const richId = "ore-outcrop:60:-20";
    const unknownId = "ore-outcrop:80:-20";
    const treeId = "marked-tree:40:-40";
    const half = { health: 6, dawnsLeft: 0 };
    const first = await openWorld();
    setNodeStates(first.world, [
        [
            plainId,
            {
                kind: NodeKind.OreOutcrop,
                ...half,
                keptYield: 999999,
                isKeptRich: false,
            },
        ],
        [
            richId,
            {
                kind: NodeKind.OreOutcrop,
                ...half,
                keptYield: 99999,
                isKeptRich: true,
            },
        ],
        [unknownId, { kind: NodeKind.OreOutcrop, ...half, keptYield: 99999 }],
        [
            treeId,
            {
                kind: NodeKind.MarkedTree,
                ...half,
                keptYield: 999999,
                isKeptRich: false,
            },
        ],
    ]);
    const next = await openWorld(first.leave());
    const nodes = next.world.get(NodeStatesTrait)?.nodes;
    expect(
        [plainId, richId, unknownId, treeId].map(
            (id) => nodes?.get(id)?.keptYield,
        ),
    ).toEqual([64, 192, 192, 72].map((most) => most * pvpYieldScale));
});

it("keeps a harvest's recorded yield through a restart onto a site that now gives less, begun rich or plain", async () => {
    const richId = "marked-tree:40:-40";
    const plainId = "marked-tree:60:-40";
    const half = { kind: NodeKind.MarkedTree, health: 6, dawnsLeft: 0 };
    const rich: NodeState = { ...half, keptYield: 48, isKeptRich: true };
    const plain: NodeState = { ...half, keptYield: 16, isKeptRich: false };
    const first = await openWorld();
    setNodeStates(first.world, [
        [richId, rich],
        [plainId, plain],
    ]);
    const next = await openWorld(first.leave());
    //  The settle reads each site's kind alone, so a build that makes
    //  the trees give less keeps the yield each harvest began with.
    settleNodeStates(
        requireAuthority(next.world),
        next.world,
        "a1b2c3d4",
        () => NodeKind.MarkedTree,
    );
    const nodes = next.world.get(NodeStatesTrait)?.nodes;
    expect([nodes?.get(richId), nodes?.get(plainId)]).toEqual([rich, plain]);
});

it("keeps a renewal second only on a spent node its clock renews, so a restore renews no other", async () => {
    const spentAt = 1_000 * cycleSeconds + 600;
    const halfOutcropId = "ore-outcrop:40:-20";
    const halfVeinId = "sulfur-vein:60:-20";
    const spentOutcropId = "ore-outcrop:80:-20";
    const halfOutcrop: NodeState = {
        kind: NodeKind.OreOutcrop,
        health: 6,
        dawnsLeft: 0,
        keptYield: 24,
        isKeptRich: true,
    };
    const halfVein: NodeState = {
        kind: NodeKind.SulfurVein,
        health: 6,
        dawnsLeft: 0,
        keptYield: 4,
        isKeptRich: false,
    };
    const spentOutcrop: NodeState = {
        kind: NodeKind.OreOutcrop,
        health: 0,
        dawnsLeft: 2,
    };
    const first = await openWorld({}, spentAt);
    setNodeStates(first.world, [
        [halfOutcropId, { ...halfOutcrop, spentAtSeconds: spentAt }],
        [halfVeinId, { ...halfVein, spentAtSeconds: spentAt }],
        [spentOutcropId, { ...spentOutcrop, spentAtSeconds: spentAt }],
    ]);
    //  Opened three cycles on, past the dawn the second would renew at.
    const next = await openWorld(first.leave(), spentAt + 3 * cycleSeconds);
    const kinds = new Map([
        [halfOutcropId, NodeKind.OreOutcrop],
        [halfVeinId, NodeKind.SulfurVein],
        [spentOutcropId, NodeKind.OreOutcrop],
    ]);
    settleNodeStates(
        requireAuthority(next.world),
        next.world,
        "a1b2c3d4",
        (id) => kinds.get(id),
    );
    expect([...(next.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
        [halfOutcropId, halfOutcrop],
        [halfVeinId, halfVein],
        [spentOutcropId, spentOutcrop],
    ]);
});

/** The node states' saved record inside `record`, found by its key. */
function findNodesRecord(record: unknown): { nodes: unknown[] } {
    return (record as { kits: Record<string, { state: { nodes: unknown[] } }> })
        .kits["gathering.nodes"].state;
}

it("loads a version-1 record's first-tier swings left as parts of a node's health, 0 to 4 as 0 to 24, and drops its scatter's key", async () => {
    const first = await openWorld();
    setNodeStates(first.world, [[spentTreeId, spentTree]]);
    const record = JSON.parse(JSON.stringify(first.leave())) as unknown;
    //  The record as version 1 kept it: the save's version, and each node
    //  with its swings left.
    const part = (record as { kits: Record<string, { version: number }> }).kits[
        "gathering.nodes"
    ];
    expect(part.version).toBe(8);
    part.version = 1;
    //  Version 1 also kept the scatter's key, which version 2 drops.
    Object.assign(findNodesRecord(record), { scatterKey: "a1b2c3d4" });
    findNodesRecord(record).nodes.splice(
        0,
        Infinity,
        ...[0, 1, 2, 3].map((swingsLeft) => ({
            siteId: `marked-tree:${900 + swingsLeft}:40`,
            kind: NodeKind.MarkedTree,
            swingsLeft,
            dawnsLeft: swingsLeft === 0 ? 2 : 0,
        })),
        //  Four of four left: a whole tree, which leaves no record.
        {
            siteId: "marked-tree:904:40",
            kind: NodeKind.MarkedTree,
            swingsLeft: 4,
            dawnsLeft: 0,
        },
    );
    const next = await openWorld(record);
    const nodes = next.world.get(NodeStatesTrait)?.nodes;
    expect(
        [0, 1, 2, 3, 4].map(
            (swingsLeft) =>
                nodes?.get(`marked-tree:${900 + swingsLeft}:40`)?.health,
        ),
    ).toEqual([0, 6, 12, 18, undefined]);
});

it("loads a version-2 record with each resin sheen it kept gone, a kind no tree carries now, and every other node as it was", async () => {
    const vein: NodeState = {
        kind: NodeKind.SulfurVein,
        health: 0,
        dawnsLeft: 1,
        spentAtSeconds: dawnAt,
    };
    const veinId = "sulfur-vein:300:40";
    const first = await openWorld({}, dawnAt);
    setNodeStates(first.world, [
        [spentTreeId, spentTree],
        [veinId, vein],
    ]);
    const record = JSON.parse(JSON.stringify(first.leave())) as unknown;
    const part = (record as { kits: Record<string, { version: number }> }).kits[
        "gathering.nodes"
    ];
    part.version = 2;
    //  A plucked sheen on either side of the other two, as version 2 kept
    //  one, spent until the next dawn.
    const nodes = findNodesRecord(record).nodes;
    for (const at of [0, nodes.length + 1])
        nodes.splice(at, 0, {
            siteId: `resin-sheen:${at}:40`,
            kind: "resin-sheen",
            health: 0,
            dawnsLeft: 1,
        });
    expect(findNodesRecord(record).nodes).toHaveLength(4);
    const next = await openWorld(record, dawnAt);
    expect([...(next.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
        [spentTreeId, spentTree],
        [veinId, vein],
    ]);
});

it.each([2, 3, 4, 5, 6])(
    "loads a version-%i record with each glowing run and cold lantern it kept gone, as resin left, and every other node as it was",
    async (version) => {
        const first = await openWorld({}, dawnAt);
        setNodeStates(first.world, [[spentTreeId, spentTree]]);
        const record = JSON.parse(JSON.stringify(first.leave())) as unknown;
        const part = (record as { kits: Record<string, { version: number }> })
            .kits["gathering.nodes"];
        part.version = version;
        const nodes = findNodesRecord(record).nodes;
        const gone = [
            ["glowing-run:300:40", "glowing-run", 1],
            //  Relit, which never went cold again. Version 6 keeps none.
            ...(version < 6
                ? ([["cold-lantern:900:40", "cold-lantern", 0]] as const)
                : []),
        ] as const;
        //  On either side of the tree, as a record could keep them.
        for (const [siteId, kind, dawnsLeft] of gone) {
            const node = { kind, health: 0, dawnsLeft };
            nodes.unshift({ siteId, ...node });
            nodes.push({ siteId: siteId.replace("00:40", "00:80"), ...node });
        }
        expect(findNodesRecord(record).nodes).toHaveLength(2 * gone.length + 1);
        const next = await openWorld(record, dawnAt);
        expect([...(next.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
            [spentTreeId, spentTree],
        ]);
    },
);

it("loads a version-4 record with each rock it kept gone, since stone left the economy, and every other node as it was", async () => {
    const first = await openWorld();
    setNodeStates(first.world, [[spentTreeId, spentTree]]);
    const record = JSON.parse(JSON.stringify(first.leave())) as unknown;
    const part = (record as { kits: Record<string, { version: number }> }).kits[
        "gathering.nodes"
    ];
    expect(part.version).toBe(8);
    part.version = 4;
    //  A mined rock and a half-mined one, as version 4 kept them.
    const nodes = findNodesRecord(record).nodes;
    nodes.unshift({
        siteId: "rock:300:40",
        kind: "rock",
        health: 0,
        dawnsLeft: 2,
    });
    nodes.push({
        siteId: "rock:500:40",
        kind: "rock",
        health: 6,
        dawnsLeft: 0,
        keptYield: 8,
    });
    const next = await openWorld(record);
    expect([...(next.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
        [spentTreeId, spentTree],
    ]);
});

it("holds a kept record to what its kind gives now, keeps a site's first record of two, and drops a site's record the scatter lacks or knows as another kind", async () => {
    const first = await openWorld();
    setNodeStates(first.world, [
        [spentTreeId, spentTree],
        //  Kept when a tree waited five dawns.
        ["marked-tree:300:40", { ...spentTree, dawnsLeft: 5 }],
        [
            "marked-tree:500:40",
            { kind: NodeKind.MarkedTree, health: nodeHealth, dawnsLeft: 0 },
        ],
    ]);
    const record = first.leave();
    //  A whole first record of another tree, then a spent second one, and
    //  a second record of the spent tree, as a damaged record holds them.
    findNodesRecord(record).nodes.unshift({
        siteId: "marked-tree:700:40",
        kind: NodeKind.MarkedTree,
        health: nodeHealth,
        dawnsLeft: 0,
    });
    findNodesRecord(record).nodes.push({
        siteId: "marked-tree:700:40",
        kind: NodeKind.MarkedTree,
        health: 0,
        dawnsLeft: 2,
    });
    findNodesRecord(record).nodes.push({
        siteId: spentTreeId,
        kind: NodeKind.OreOutcrop,
        health: 1,
        dawnsLeft: 0,
    });
    const next = await openWorld(record);
    const states = () => next.world.get(NodeStatesTrait);
    expect(states()?.nodes.get(spentTreeId)).toEqual(spentTree);
    //  The whole first record stands: the tree is whole.
    expect(states()?.nodes.has("marked-tree:700:40")).toBe(false);
    expect(states()?.nodes.get("marked-tree:300:40")?.dawnsLeft).toBe(2);
    //  A whole tree's health is a whole tree, with no record.
    expect(states()?.nodes.has("marked-tree:500:40")).toBe(false);
    const writer = requireAuthority(next.world);
    //  Checked against the same scatter, a record of a site it lacks, or
    //  of another kind at that site, goes; the rest stay.
    const kinds = new Map([[spentTreeId, NodeKind.MarkedTree]]);
    settleNodeStates(writer, next.world, "a1b2c3d4", (siteId) =>
        kinds.get(siteId),
    );
    expect([...(states()?.nodes.keys() ?? [])]).toEqual([spentTreeId]);
    kinds.set(spentTreeId, NodeKind.OreOutcrop);
    setNodeStates(next.world, [[spentTreeId, spentTree]]);
    settleNodeStates(writer, next.world, "a1b2c3d4", (siteId) =>
        kinds.get(siteId),
    );
    expect(states()?.nodes.size).toBe(0);
});

/** The node states of a world that held `nodes` on one scatter, settled
 *  on an edited one whose sites are `kinds`, by id. */
async function settleOnEditedMap(
    nodes: [string, NodeState][],
    kinds: Map<string, NodeKind>,
) {
    const room = await openWorld();
    setNodeStates(room.world, nodes);
    settleNodeStates(
        requireAuthority(room.world),
        room.world,
        "ffff0000",
        (id) => kinds.get(id),
    );
    const states = room.world.get(NodeStatesTrait);
    expect(states).toMatchObject({ checkedKey: "ffff0000" });
    return new Map(states?.nodes);
}

it("keeps, across an edited set of sites, each state whose site stayed, and drops one whose site went", async () => {
    //  An outcrop added, and the tree at 700 gone.
    const kept = await settleOnEditedMap(
        [
            [spentTreeId, spentTree],
            ["marked-tree:700:40", spentTree],
        ],
        new Map([
            [spentTreeId, NodeKind.MarkedTree],
            ["ore-outcrop:100:100", NodeKind.OreOutcrop],
        ]),
    );
    expect(kept).toEqual(new Map([[spentTreeId, spentTree]]));
});

it("drops, across an edited set of sites, a state whose site the scatter now knows as another kind", async () => {
    const struck: NodeState = {
        kind: NodeKind.OreOutcrop,
        health: 6,
        dawnsLeft: 0,
    };
    const kept = await settleOnEditedMap(
        [
            [spentTreeId, spentTree],
            ["ore-outcrop:300:40", struck],
        ],
        new Map([
            [spentTreeId, NodeKind.MarkedTree],
            ["ore-outcrop:300:40", NodeKind.MarkedTree],
        ]),
    );
    expect(kept).toEqual(new Map([[spentTreeId, spentTree]]));
});

/** The first world's clock, in a dawn that ends 20 s on. */
const dawnAt = 1_800_000_000;

/** A world whose dawn came and was counted at `dawnAt`, with a node
 *  spent after the count, two dawns to wait. */
async function closeInDawn() {
    const first = await openWorld({}, dawnAt);
    const writer = requireAuthority(first.world);
    renewAtDawn(writer, first.world, true);
    //  As the night's clock reads a dawn with 20 s left.
    setTrait(writer, first.world, GatheringDayTrait, {
        wasDawn: true,
        dawnEndsAtSeconds: dawnAt + 20,
    });
    setNodeStates(first.world, [[spentTreeId, spentTree]]);
    return first.leave();
}

/** The dawns the node waits for in a world opened on `record` at
 *  `unixSeconds`, after its first step reads a dawn. */
async function readDawnsLeftAfterDawn(record: unknown, unixSeconds: number) {
    const next = await openWorld(record, unixSeconds);
    renewAtDawn(requireAuthority(next.world), next.world, true);
    return next.world.get(NodeStatesTrait)?.nodes.get(spentTreeId)?.dawnsLeft;
}

it("counts a dawn once when the world closes and opens again inside it", async () => {
    expect(await readDawnsLeftAfterDawn(await closeInDawn(), dawnAt + 5)).toBe(
        2,
    );
});

it("counts the next dawn when the world opens again a cycle later", async () => {
    expect(
        await readDawnsLeftAfterDawn(
            await closeInDawn(),
            dawnAt + cycleSeconds,
        ),
    ).toBe(1);
});

/** Every chunk lying in `world`: its item, count and place, by place. */
function listChunks(world: HeadlessGame["world"]) {
    return world
        .query(ChunkTrait, LootTrait)
        .map((entity) => {
            const loot = entity.get(LootTrait);
            const at = entity.get(TransformTrait)?.position;
            return {
                item: loot?.item,
                count: loot?.count,
                x: Math.round((at?.x ?? 0) * 100) / 100,
                z: Math.round((at?.z ?? 0) * 100) / 100,
                goneAtSeconds: entity.get(ChunkTrait)?.goneAtSeconds,
            };
        })
        .sort((a, b) => a.z - b.z || a.x - b.x);
}

it("lays no stone chunk a record kept on the ground, and every other chunk as it lay", async () => {
    const first = await openWorld({}, dawnAt);
    const writer = requireAuthority(first.world);
    for (const [item, x] of [
        ["stone", 4],
        [Material.Wood, 9],
    ] as const)
        spawn(writer, {
            position: [x, 3, 1],
            traits: [
                LootTrait({ item, count: 2, radius: 1.2 }),
                ChunkTrait({
                    material: Material.Wood,
                    goneAtSeconds: dawnAt + chunkSeconds,
                }),
            ],
        });
    const next = await openWorld(first.leave(), dawnAt + 60);
    expect(listChunks(next.world).map(({ item }) => item)).toEqual([
        Material.Wood,
    ]);
});

it("keeps a felled tree's yield across a restart: the chunks on the ground, what is left of one partly taken, and a fall still in the air", async () => {
    const first = await openWorld({}, dawnAt);
    const writer = requireAuthority(first.world);
    //  A chunk half taken, and one whose time has run out by the restart.
    spawn(writer, {
        position: [4, 3, 1],
        traits: [
            LootTrait({ item: Material.Wood, count: 1, radius: 1.2 }),
            ChunkTrait({
                material: Material.Wood,
                goneAtSeconds: dawnAt + chunkSeconds,
            }),
        ],
    });
    spawn(writer, {
        position: [9, 3, 1],
        traits: [
            LootTrait({ item: Material.Ore, count: 2, radius: 1.2 }),
            ChunkTrait({
                material: Material.Ore,
                goneAtSeconds: dawnAt + 30,
            }),
        ],
    });
    //  A tree felled toward +z whose trunk has not landed yet.
    const tree = spawn(writer, {
        position: [0, 3, 20],
        traits: [
            GatherNodeTrait({
                kind: NodeKind.MarkedTree,
                health: 0,
                dawnsLeft: 2,
                reach: 2,
            }),
        ],
    });
    spawn(writer, {
        traits: [
            PendingChunksTrait({
                landAtSeconds: 1_000_000 / 30,
                places: listChunkPlaces(first.world, tree, { x: 0, z: 1 }, 32),
            }),
        ],
    });
    const record = first.leave();
    const next = await openWorld(record, dawnAt + 60);
    const lying = listChunks(next.world);
    //  The half-taken chunk as it was, the expired one gone, and the
    //  fall's four chunks of eight wood along its line, to go ten
    //  minutes after the save.
    expect(lying).toEqual([
        {
            item: Material.Wood,
            count: 1,
            x: 4,
            z: 1,
            goneAtSeconds: dawnAt + chunkSeconds,
        },
        ...[22.5, 24.5, 26.5, 28.5].map((z, index) => ({
            item: Material.Wood,
            count: 8,
            x: index % 2 === 0 ? 0.35 : -0.35,
            z,
            goneAtSeconds: dawnAt + chunkSeconds,
        })),
    ]);
    //  The restored world lays no chunk twice: the fall came back as its
    //  chunks, with nothing left in the air.
    expect(next.world.query(PendingChunksTrait)).toHaveLength(0);
    //  A second save and restore keeps the same chunks: none laid twice,
    //  none lost, and still nothing in the air.
    const again = await openWorld(next.leave(), dawnAt + 120);
    expect(listChunks(again.world)).toEqual(lying);
    expect(again.world.query(PendingChunksTrait)).toHaveLength(0);
});
