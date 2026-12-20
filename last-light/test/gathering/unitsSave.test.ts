// @vitest-environment node
import { expect, it, onTestFinished } from "vitest";
import {
    createGameWorld,
    createSaveSession,
    DevWorldTrait,
    readTickRate,
    requireAuthority,
    SaveHost,
    setSavedEntity,
    stepWorld,
} from "@spawnite/engine/core";
import {
    addInventory,
    addItem,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    readWritableWorld,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { game } from "../../src/game";
import { chunkSave } from "../../src/gathering/chunks";
import {
    Material,
    NodeKind,
    nodeGathers,
    readHitDamage,
    readStrokePay,
    toolTiers,
} from "../../src/gathering/kinds";
import { NodeStatesTrait, nodeStateSave } from "../../src/gathering/nodes";
import { findStash } from "../../src/gathering/stash";
import { homeSaves } from "../../src/home/save";
import { packedLanternSave } from "../../src/lantern/packed";
import { readOwed, rewardsSave } from "../../src/night/materials";
import { ledgerSave, NightLedgerTrait } from "../../src/night/settlement";
import { lanternDepositSave } from "../../src/night/setup";
import { cargoBagSave } from "../../src/pvp/cargo";
import { openWorldRecord } from "../world/worldRecord";

//  A record kept before each material took its unit loads with every
//  count multiplied once: wood 4 times, ore, sulfur, blackwood and
//  heartwood 8, and the embers, iron and charcoal as they were, and a
//  node's health from twelfths to the 8 swings' parts. A record kept
//  after loads as it is.

const start = 1_800_000_000;
const stack = (item: string, count: number) => ({ item, count });

/** A player's record kept before the units, loaded into a fresh world of
 *  the game with a character standing; answers the world, the player, the
 *  character and the session that reads it back. */
function loadPlayer(record: object) {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    readWritableWorld(world).add(DevWorldTrait);
    setUnixSeconds(world, start);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 400, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addInventory(authority, character, 16);
    const player = addPlayer(world, { name: "Ada", controlled: character });
    const session = createSaveSession(world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    expect(session.load(record).ok).toBe(true);
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character, { savedAs: "main" });
    return { world, player, character, session };
}

const oldPlayer = {
    kits: {
        "gathering.stash": {
            version: 2,
            state: {
                slots: [stack(Material.Wood, 30), stack(Material.Iron, 9)],
                equipment: {},
            },
        },
        "night.rewards": {
            version: 12,
            state: {
                droppedLevels: [2],
                owed: { [Material.Sulfur]: 2, [Material.Ember]: 4 },
                owedItems: {},
            },
        },
    },
    entities: {
        main: {
            kits: {
                "inventory.bag": {
                    version: 2,
                    state: {
                        slots: [
                            stack(Material.Ore, 10),
                            stack(Material.Wood, 8),
                            stack(Material.Ember, 5),
                            stack(Material.Heartwood, 2),
                        ],
                        equipment: {},
                    },
                },
            },
        },
    },
};

it("loads a player's record kept before the units with the bag, the stash and what is owed each in its unit, once", () => {
    const { world, player, character, session } = loadPlayer(oldPlayer);
    expect(readOwed(player)).toEqual({
        [Material.Sulfur]: 16,
        [Material.Ember]: 4,
    });
    stepWorld(world);
    const bag = () =>
        (character.get(InventoryTrait)?.stacks ?? []).filter(
            (each) => each !== null,
        );
    expect(bag()).toEqual(
        expect.arrayContaining([
            stack(Material.Ore, 80),
            stack(Material.Wood, 32),
            stack(Material.Ember, 5),
            stack(Material.Heartwood, 16),
        ]),
    );
    expect(
        findStash(world, player)?.get(InventoryTrait)?.stacks.slice(0, 2),
    ).toEqual([stack(Material.Wood, 120), stack(Material.Iron, 9)]);
    //  More steps never scale it again.
    for (let tick = 0; tick < readTickRate(world); tick++) stepWorld(world);
    expect(bag()).toEqual(expect.arrayContaining([stack(Material.Ore, 80)]));
    //  The record it writes back loads as it is.
    const read = session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    const again = loadPlayer(read.record);
    stepWorld(again.world);
    expect(again.character.get(InventoryTrait)?.stacks).toEqual(
        expect.arrayContaining([
            stack(Material.Ore, 80),
            stack(Material.Wood, 32),
        ]),
    );
});

it("leaves a restored bag saved before the stash record in its original counts", () => {
    const { world, character, session } = loadPlayer({
        entities: oldPlayer.entities,
    });
    stepWorld(world);
    expect(character.get(InventoryTrait)?.stacks).toEqual(
        expect.arrayContaining([
            stack(Material.Wood, 8),
            stack(Material.Ore, 10),
        ]),
    );
    const read = session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    const again = loadPlayer(read.record);
    stepWorld(again.world);
    expect(again.character.get(InventoryTrait)?.stacks).toEqual(
        expect.arrayContaining([
            stack(Material.Wood, 8),
            stack(Material.Ore, 10),
        ]),
    );
});

it("leaves a new player's bag as it stands, whatever it holds by the first step", () => {
    //  No record of the player in this world: nothing to scale.
    const { world, character } = loadPlayer({ kits: {}, entities: {} });
    addItem(requireAuthority(world), character, stack(Material.Wood, 6));
    for (let tick = 0; tick < readTickRate(world); tick++) stepWorld(world);
    expect(character.get(InventoryTrait)?.stacks).toEqual(
        expect.arrayContaining([stack(Material.Wood, 6)]),
    );
});

it("moves each world record that keeps a count to its unit in one step", () => {
    const step = <Save extends { version: number; migrations?: object }>(
        save: Save,
    ) => {
        const migrate = (
            save.migrations as Record<number, (state: never) => unknown>
        )?.[save.version];
        if (!migrate) throw new Error("No step to the units.");
        return migrate as (state: unknown) => unknown;
    };
    expect(
        step(chunkSave)({ chunks: [{ ...stack(Material.Ore, 2), x: 0 }] }),
    ).toEqual({ chunks: [{ ...stack(Material.Ore, 16), x: 0 }] });
    expect(
        step(nodeStateSave)({
            nodes: [
                { kind: NodeKind.SulfurVein, health: 6, keptYield: 4 },
                { kind: NodeKind.MarkedTree, health: 6, keptYield: 8 },
                { kind: NodeKind.MarkedTree, health: 12 },
            ],
        }),
    ).toEqual({
        //  A vein paid nothing before its last stroke, and a tree half its
        //  wood by the work done: 2 of 8 at half its health.
        nodes: [
            {
                kind: NodeKind.SulfurVein,
                health: 12,
                keptYield: 32,
                paidYield: 0,
            },
            {
                kind: NodeKind.MarkedTree,
                health: 12,
                keptYield: 32,
                paidYield: 8,
            },
            { kind: NodeKind.MarkedTree, health: 24 },
        ],
    });
    expect(
        step(lanternDepositSave)({
            puts: [{ account: "ada", material: Material.Blackwood, count: 3 }],
        }),
    ).toEqual({
        puts: [{ account: "ada", material: Material.Blackwood, count: 24 }],
    });
    for (const save of [
        homeSaves.homeChests,
        packedLanternSave,
        cargoBagSave,
    ] as const)
        expect(
            step(save)({
                stacks: [stack(Material.Wood, 8), stack(Material.Iron, 2)],
            }),
        ).toEqual({
            stacks: [stack(Material.Wood, 32), stack(Material.Iron, 2)],
        });
    expect(
        step(ledgerSave)({
            owed: { eve: { [Material.Ore]: 2, [Material.Ember]: 3 } },
            drops: { eve: [{ level: 5, drop: { [Material.Blackwood]: 2 } }] },
            nights: [],
        }),
    ).toEqual({
        owed: { eve: { [Material.Ore]: 16, [Material.Ember]: 3 } },
        drops: { eve: [{ level: 5, drop: { [Material.Blackwood]: 16 } }] },
        nights: [],
    });
    expect(rewardsSave.version).toBe(13);
});

it("pays a node part harvested before the units the rest it still owed, in the new units", () => {
    //  A tree of 8 wood at half its health had paid 2; 6 wood, 24 in the
    //  new units, is owed, whichever tier finishes it.
    const tree = nodeGathers[NodeKind.MarkedTree];
    for (const tier of toolTiers.filter(({ tool }) => tool === tree.tool)) {
        let health = 12;
        let paid = 8;
        while (health > 0) {
            const after = Math.max(
                health - readHitDamage(tree, tier.gatherRate),
                0,
            );
            paid += readStrokePay(tree, 32, tier, paid, after, 0.5);
            health = after;
        }
        expect(paid - 8, tier.displayName).toBe(
            Math.round(32 * tier.yieldRate) - 8,
        );
    }
});

it("loads a world kept before the units through its record, with a part-felled tree and a night's stake in the units, once", () => {
    /** A world of the game with `saved` loaded as its record. */
    const openWorld = (saved: unknown = null) => {
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        readWritableWorld(world).add(DevWorldTrait);
        setUnixSeconds(world, start);
        stepWorld(world);
        const record = openWorldRecord(readWritableWorld(world), saved);
        return { world, leave: () => record.read() };
    };
    const saved = openWorld().leave() as unknown as {
        kits: Record<string, { version: number; state: object }>;
    };
    const siteId = "marked-tree:500:40";
    saved.kits["gathering.nodes"] = {
        version: 7,
        state: {
            nodes: [
                {
                    siteId,
                    kind: NodeKind.MarkedTree,
                    health: 6,
                    dawnsLeft: 0,
                    keptYield: 8,
                    isKeptRich: false,
                },
            ],
        },
    };
    const night = {
        id: "night-1",
        night: 1,
        x: 0,
        z: 0,
        level: 3,
        difficulty: "standard",
        isRise: true,
        isOpen: false,
        pot: 40,
        list: [{ account: "ada", role: "member" }],
        staker: "ada",
        stake: { [Material.Wood]: 20, [Material.Ember]: 40 },
        deposits: [],
        sources: [{ material: Material.Wood, count: 20, from: "ada" }],
        boostEmbers: 0,
        outcome: "running",
        isSettled: false,
    };
    saved.kits["night.ledger"] = {
        version: 9,
        state: {
            owed: { eve: { [Material.Sulfur]: 2 } },
            drops: {},
            nights: [night],
        },
    };
    const next = openWorld(saved);
    const readTree = (world: typeof next.world) =>
        world.get(NodeStatesTrait)?.nodes.get(siteId);
    expect(readTree(next.world)).toMatchObject({
        health: 12,
        keptYield: 32,
        paidYield: 8,
    });
    const ledger = next.world.get(NightLedgerTrait);
    expect(ledger?.owed).toEqual({ eve: { [Material.Sulfur]: 16 } });
    expect(ledger?.nights.find(({ id }) => id === night.id)).toMatchObject({
        stake: { [Material.Wood]: 80, [Material.Ember]: 40 },
        sources: [{ material: Material.Wood, count: 80, from: "ada" }],
    });
    //  Its record read back loads as it is.
    const again = openWorld(next.leave());
    expect(readTree(again.world)).toMatchObject({
        health: 12,
        keptYield: 32,
        paidYield: 8,
    });
    expect(again.world.get(NightLedgerTrait)?.owed).toEqual({
        eve: { [Material.Sulfur]: 16 },
    });
    expect(
        again.world
            .get(NightLedgerTrait)
            ?.nights.find(({ id }) => id === night.id),
    ).toMatchObject({
        stake: { [Material.Wood]: 80, [Material.Ember]: 40 },
        sources: [{ material: Material.Wood, count: 80, from: "ada" }],
    });
});
