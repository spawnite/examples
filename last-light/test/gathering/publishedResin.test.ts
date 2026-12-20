// @vitest-environment node
import { afterEach, expect, it, onTestFinished } from "vitest";
import {
    createGameWorld,
    createHeadlessGame,
    createSaveSession,
    DevWorldTrait,
    readTickRate,
    requireAuthority,
    SaveHost,
    setSavedEntity,
    spawn,
    stepSeconds,
    stepWorld,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { PieceTrait } from "@spawnite/engine/building";
import {
    addInventory,
    InventoryTrait,
    StorageTrait,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    readWritableWorld,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { game } from "../../src/game";
import { NodeStatesTrait } from "../../src/gathering/nodes";
import { readPurse } from "../../src/gathering/purse";
import { Material, NodeKind } from "../../src/gathering/resources";
import { findStash } from "../../src/gathering/stash";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { ChestTrait } from "../../src/home/traits";
import { PackedLanternTrait } from "../../src/lantern/packed";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readOwed } from "../../src/night/materials";
import { NightLedgerTrait, settleOwed } from "../../src/night/settlement";
import { readCargoBags, spawnCargoBag } from "../../src/pvp/cargo";
import { spawnTestGroup, spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";

//  A record as the published build wrote it, resin and the fitting in
//  every store that could hold one, read through the load path of a
//  development world, where an unregistered item throws. No ember is lost
//  and no record is refused.

const start = 1_800_000_000;
const resin = (count: number) => ({ item: "resin", count });
const ember = (count: number) => ({ item: Material.Ember, count });
const fitting = { item: "lantern-fitting", count: 1 };
const wood = { item: Material.Wood, count: 8 };
/** The published build's `wood` as it loads, in the wood's unit of 4. */
const keptWood = { item: Material.Wood, count: 32 };

const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

it("loads a published player's record: the bag's resin as haul, the stash's resin and embers in the purse, and what is owed as embers", () => {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    readWritableWorld(world).add(DevWorldTrait);
    setUnixSeconds(world, start);
    const authority = requireAuthority(world);
    //  Out in the dark, where no haul banks.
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
    const loaded = session.load({
        kits: {
            "gathering.stash": {
                version: 2,
                state: {
                    slots: [resin(20), null, ember(40), fitting, wood],
                    equipment: {},
                },
            },
            "night.rewards": {
                version: 7,
                state: {
                    droppedLevels: [2],
                    owed: { resin: 8, ember: 2 },
                    thanks: [],
                    pineFullAtSeconds: -1,
                },
            },
        },
        entities: {
            main: {
                kits: {
                    "inventory.bag": {
                        version: 2,
                        state: {
                            slots: [resin(17), wood, fitting, ember(5)],
                            slotGroups: {
                                weapons: [null, null, null],
                                tools: [null, null, null],
                            },
                            equipment: {},
                        },
                    },
                },
            },
        },
    });
    expect(loaded.ok).toBe(true);
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character, { savedAs: "main" });
    expect(readOwed(player)).toEqual({ ember: 7 });
    for (let tick = 0; tick < 2.2 * readTickRate(world); tick++)
        stepWorld(world);
    //  20 resin is 12 embers beside the stash's 40, and the 7 owed pay in.
    expect(readPurse(player)).toBe(12 + 40);
    runAuthoritativeSystemForTest(
        { world: readWritableWorld(world), step: () => stepWorld(world) },
        settleOwed,
    );
    expect(readPurse(player)).toBe(12 + 40 + 7);
    expect(readOwed(player)).toEqual({});
    const stash = findStash(world, player);
    expect(stash?.get(InventoryTrait)?.stacks.slice(0, 5)).toEqual([
        null,
        null,
        null,
        null,
        keptWood,
    ]);
    //  17 resin is 11 embers, which she still carries.
    expect(character.get(InventoryTrait)?.stacks).toEqual(
        expect.arrayContaining([ember(11), ember(5), keptWood]),
    );
    const read = session.read();
    if (!read?.ok) throw new Error("The save did not read.");
    expect(JSON.stringify(read.record)).not.toMatch(/"resin"|lantern-fitting/);
});

/** A world of the game with `saved` loaded as its record. */
async function openWorld(saved: unknown = null) {
    const room = await createHeadlessGame({ scene: () => undefined, game });
    games.push(room);
    readWritableWorld(room.world).add(DevWorldTrait);
    setUnixSeconds(room.world, start);
    //  Past tick 0, where the sweep of each second falls, so what the
    //  record's first step does is no sweep's.
    stepWorld(room.world);
    const record = openWorldRecord(room.world, saved);
    return { ...room, leave: () => record.read() };
}

it("loads a published world's record: a chest's and a packed home's embers owed to their owners, a cargo bag's as haul, the ledger's as embers, and no resin node", async () => {
    const first = await openWorld();
    const writer = requireAuthority(first.world);
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const cell: [number, number, number] = [77, 0, 75];
    spawn(writer, homePieces[HomePiece.Chest], {
        position: readPieceCentre({
            piece: HomePiece.Chest,
            cell,
            quarterTurns: 0,
        }),
        traits: [
            PieceTrait({
                piece: HomePiece.Chest,
                x: cell[0],
                y: cell[1],
                z: cell[2],
                quarterTurns: 0,
                variant: "",
                placedBy: "ben",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            ChestTrait({ stacks: [resin(10), ember(30), wood, fitting] }),
        ],
    });
    spawn(writer, {
        position: [0, 0, 0],
        traits: [
            PackedLanternTrait({
                group: spawnTestGroup(first.world, { leader: "cy" }),
                outAtSeconds: 0,
                stacks: [resin(5), wood],
            }),
        ],
    });
    spawnCargoBag(writer, {
        owner: "dee",
        ownerName: "Dee",
        expiresAtSeconds: start + 3600,
        position: { x: 4, y: 0, z: 0 },
        stacks: [resin(5), wood],
    });
    const saved = first.leave() as unknown as {
        kits: Record<string, { version: number; state: object }>;
    };
    saved.kits["night.ledger"] = {
        version: 4,
        state: {
            owed: { eve: { resin: 5, stone: 4, [Material.Wood]: 1 } },
            drops: { eve: [{ level: 3, drop: { resin: 6, ember: 1 } }] },
            debts: { fay: { resin: 3 } },
            restores: [],
            retreats: [],
            ended: [],
        },
    };
    saved.kits["gathering.nodes"] = {
        version: 4,
        state: {
            ...saved.kits["gathering.nodes"]?.state,
            nodes: [
                {
                    siteId: "glowing-run:300:40",
                    kind: "glowing-run",
                    health: 0,
                    dawnsLeft: 1,
                    spentAtSeconds: start,
                },
                {
                    siteId: "cold-lantern:900:40",
                    kind: "cold-lantern",
                    health: 0,
                    dawnsLeft: 0,
                },
                {
                    siteId: "marked-tree:500:40",
                    kind: "marked-tree",
                    health: 0,
                    dawnsLeft: 2,
                },
            ],
        },
    };

    const next = await openWorld(saved);
    expect(
        [...(next.world.get(NodeStatesTrait)?.nodes ?? [])].map(
            ([, { kind }]) => kind,
        ),
    ).toEqual([NodeKind.MarkedTree]);
    expect(next.world.get(NightLedgerTrait)).toMatchObject({
        //  The published build's 1 wood owed, in the wood's unit of 4.
        owed: { eve: { ember: 3, [Material.Wood]: 4 } },
        drops: { eve: [{ level: 3, drop: { ember: 5 } }] },
    });
    //  A repair debt the published build kept goes with the repair.
    expect(next.world.get(NightLedgerTrait)).not.toHaveProperty("debts");
    //  Before anyone can open it: the first step empties the chest's copy,
    //  and lays its storage from that.
    stepWorld(next.world);
    const [chest] = next.world.query(ChestTrait);
    //  Kept at the current versions: in the units already.
    const left = [null, null, wood, null];
    expect(JSON.stringify(chest?.get(StorageTrait)?.stacks)).not.toMatch(
        /"resin"|"ember"/,
    );
    stepSeconds(next, 2.2);
    //  Nobody is in the room: each owner's embers wait on the ledger.
    expect(next.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 36 },
        cy: { ember: 3 },
        eve: { ember: 3, [Material.Wood]: 4 },
    });
    expect(chest?.get(ChestTrait)?.stacks.slice(0, 4)).toEqual(left);
    expect(chest?.get(StorageTrait)?.stacks.slice(0, 4)).toEqual(left);
    expect(
        next.world
            .query(PackedLanternTrait)
            .map((each) => each.get(PackedLanternTrait)?.stacks),
    ).toEqual([[wood]]);
    //  A knockout's haul stays in its bag, at risk as it was.
    expect(
        readCargoBags(next.world).map((each) => each.get(StorageTrait)?.stacks),
    ).toEqual([[ember(3), wood]]);
    expect(JSON.stringify(next.leave())).not.toMatch(
        /"resin"|lantern-fitting|glowing-run|cold-lantern/,
    );
});
