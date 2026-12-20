// @vitest-environment node
import { afterEach, expect, it, onTestFinished } from "vitest";
import {
    createGameWorld,
    createHeadlessGame,
    createQuery,
    createSaveSession,
    DevWorldTrait,
    readEach,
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
    bagSave,
    countItem,
    InventoryTrait,
    StorageTrait,
    transferStack,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    readWritableWorld,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { game } from "../../src/game";
import { Material, Tool } from "../../src/gathering/resources";
import { findStash, stashSave, stashSlots } from "../../src/gathering/stash";
import { GroupTrait } from "../../src/group/group";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { ChestTrait } from "../../src/home/traits";
import { lanternCratePrefab } from "../../src/lantern/pack";
import {
    LanternCrateTrait,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { LanternPieceTrait } from "../../src/lantern/save";
import { readCargoBags, spawnCargoBag } from "../../src/pvp/cargo";
import { GunFamily, RoundKind, WeaponId } from "../../src/weapons/arms";
import { readLoaded, readLoadedKind } from "../../src/weapons/rules";
import { magazineSave } from "../../src/weapons/save";
import { CargoBagTrait } from "../../src/pvp/traits";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";

//  The watch lens, the crafted lamps, the bows and their arrows, the
//  spears and the spike row are no longer given. A stack of one a world
//  stored leaves every store as it loads, in a development world too, and
//  the stacks beside it stay. A scoped rifle comes back as the blackwood
//  rifle its refit took.

const lens = { item: "watch-lens", count: 1 };
const lamps = ["lamp-2", "lamp-3", "lamp-4", "top-lamp"];
const bows = ["bow", "blackwood-bow", "timber-arrow"];
const spears = ["spear", "resin-spear", "best-spear", "spike-row"];
const scoped = { item: "scoped-rifle", count: 1 };
const sulfur = { item: Material.Sulfur, count: 4 };

const start = 1_800_000_000;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A world of the game with `world` loaded as its record, marked as a
 *  development world, where an unregistered stack throws. */
async function openWorld(world: unknown = null) {
    const room = await createHeadlessGame({ scene: () => undefined, game });
    games.push(room);
    readWritableWorld(room.world).add(DevWorldTrait);
    setUnixSeconds(room.world, start);
    const record = openWorldRecord(room.world, world);
    return { ...room, leave: () => record.read() };
}

/** A player with a character in `room`, stepped so its stash stands. */
function join(room: Awaited<ReturnType<typeof openWorld>>) {
    const world = readWritableWorld(room.world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(world, { name: "ada", controlled: character });
    stepSeconds(room, 0.1);
    return { character, player };
}

it.each([lens.item, ...lamps, ...bows, ...spears])(
    "loads a player's record in the published layout, its %s gone from its bag and stash and every other stack in its slot",
    (item) => {
        const retired = { item, count: 1 };
        const world = createGameWorld(game);
        onTestFinished(() => world.destroy());
        readWritableWorld(world).add(DevWorldTrait);
        const authority = requireAuthority(world);
        const character = spawnBareCharacter(world, {
            position: { x: 0, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addInventory(authority, character, 16);
        const step = (seconds: number) => {
            const ticks = Math.round(seconds * readTickRate(world));
            for (let tick = 0; tick < ticks; tick++) stepWorld(world);
        };
        //  The room's first sweep runs on its first tick, before the join.
        step(1 / readTickRate(world));
        const player = addPlayer(world, { name: "Ada", controlled: character });
        const session = createSaveSession(world, {
            account: () => ({ id: "player" }),
            host: SaveHost.Room,
            holdsWorld: true,
            record: SaveRecordPart.PlayerWorld,
        });
        const wood = { item: Material.Wood, count: 8 };
        const pick = { item: Tool.Pick, count: 1 };
        session.load({
            kits: {
                "gathering.stash": {
                    version: 2,
                    state: { slots: [retired, null, sulfur], equipment: {} },
                },
            },
            entities: {
                main: {
                    kits: {
                        "inventory.bag": {
                            version: 2,
                            state: {
                                slots: [retired, wood, null, sulfur],
                                slotGroups: {
                                    weapons: [null, null, null],
                                    tools: [pick, null, null],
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
        const stash = findStash(world, player);
        expect(stash?.get(InventoryTrait)?.stacks.slice(0, 3)).toEqual([
            null,
            null,
            { item: Material.Sulfur, count: 32 },
        ]);
        step(1);
        const read = session.read();
        if (!read?.ok) throw new Error("The save did not read.");
        const { state } = (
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
        ).entities.main.kits["inventory.bag"];
        expect(countItem(character, item)).toBe(0);
        expect(state.slots.slice(0, 4)).toEqual([
            null,
            { item: Material.Wood, count: 32 },
            null,
            { item: Material.Sulfur, count: 32 },
        ]);
        expect(state.slotGroups.tools?.[0]).toEqual(pick);
    },
);

it("loads a player's record with a scoped rifle as the blackwood rifle in its slot, its loaded rounds and their kind kept", () => {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    readWritableWorld(world).add(DevWorldTrait);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addInventory(authority, character, 16);
    const step = (seconds: number) => {
        const ticks = Math.round(seconds * readTickRate(world));
        for (let tick = 0; tick < ticks; tick++) stepWorld(world);
    };
    step(1 / readTickRate(world));
    const player = addPlayer(world, { name: "Ada", controlled: character });
    const session = createSaveSession(world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    const revolver = { item: WeaponId.Revolver, count: 1 };
    session.load({
        kits: {
            "gathering.stash": {
                version: 2,
                state: { slots: [scoped, null, sulfur], equipment: {} },
            },
        },
        entities: {
            main: {
                kits: {
                    "inventory.bag": {
                        version: 2,
                        state: {
                            slots: [sulfur],
                            slotGroups: {
                                weapons: [revolver, scoped, null],
                                tools: [null, null, null],
                            },
                            equipment: {},
                        },
                    },
                    //  The magazine as the published build kept it, at
                    //  version 2, with a bow's and its refit's counts.
                    "arms.magazine": {
                        version: 2,
                        state: {
                            loaded: {
                                [WeaponId.Revolver]: 6,
                                "scoped-rifle": 3,
                                bow: 1,
                                "blackwood-bow": 0,
                            },
                            kind: { "scoped-rifle": RoundKind.Charcoal },
                            selected: {
                                bow: RoundKind.Plain,
                                [GunFamily.Rifle]: RoundKind.Charcoal,
                            },
                        },
                    },
                },
            },
        },
    });
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character, { savedAs: "main" });
    step(1);
    expect(countItem(character, scoped.item)).toBe(0);
    expect(countItem(character, WeaponId.Rifle)).toBe(1);
    expect(readLoaded(character, WeaponId.Rifle)).toBe(3);
    expect(readLoadedKind(character, WeaponId.Rifle)).toBe(RoundKind.Charcoal);
    expect(readLoaded(character, WeaponId.Revolver)).toBe(6);
    const stash = findStash(world, player);
    expect(stash?.get(InventoryTrait)?.stacks.slice(0, 3)).toEqual([
        { item: WeaponId.Rifle, count: 1 },
        null,
        { item: Material.Sulfur, count: 32 },
    ]);
});

it.each([
    {
        name: "a stale empty entry for the rifle the refit took",
        loaded: { [WeaponId.Rifle]: 0, "scoped-rifle": 3 },
        kind: { "scoped-rifle": RoundKind.Charcoal },
        expected: { loaded: 3, kind: RoundKind.Charcoal },
    },
    {
        name: "an empty blackwood rifle beside it",
        loaded: { [WeaponId.Rifle]: 0, "scoped-rifle": 2 },
        kind: {},
        expected: { loaded: 2, kind: undefined },
    },
    {
        name: "a loaded plain blackwood rifle beside it",
        loaded: { [WeaponId.Rifle]: 4, "scoped-rifle": 3 },
        kind: { "scoped-rifle": RoundKind.Charcoal },
        expected: { loaded: 4, kind: undefined },
    },
])(
    "moves a scoped rifle's count and kind to the blackwood rifle together, with $name",
    ({ loaded, kind, expected }) => {
        const migrate = magazineSave.migrations?.[3];
        if (!migrate) throw new Error("The magazine save keeps no version 3.");
        const moved = migrate({ loaded, kind }) as {
            loaded: Record<string, number>;
            kind?: Record<string, string>;
        };
        expect(moved.loaded).toEqual({ [WeaponId.Rifle]: expected.loaded });
        expect(moved.kind?.[WeaponId.Rifle]).toBe(expected.kind);
        expect(moved.kind?.["scoped-rifle"]).toBeUndefined();
    },
);

/** A character whose player's record loads `bag`'s weapon slots beside a
 *  full general bag, and the session that keeps the record, stepped one
 *  second. */
function loadWeapons(bag: unknown) {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    readWritableWorld(world).add(DevWorldTrait);
    const authority = requireAuthority(world);
    const character = spawnBareCharacter(world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addInventory(authority, character, 16);
    const step = (seconds: number) => {
        const ticks = Math.round(seconds * readTickRate(world));
        for (let tick = 0; tick < ticks; tick++) stepWorld(world);
    };
    step(1 / readTickRate(world));
    const player = addPlayer(world, { name: "Ada", controlled: character });
    const session = createSaveSession(world, {
        account: () => ({ id: "player" }),
        host: SaveHost.Room,
        holdsWorld: true,
        record: SaveRecordPart.PlayerWorld,
    });
    session.load({
        entities: { main: { kits: { "inventory.bag": bag } } },
    });
    session.attachPlayer(player, authority);
    setSavedEntity(authority, player, character, { savedAs: "main" });
    step(1);
    const read = () => {
        const record = session.read();
        if (!record?.ok) throw new Error("The save did not read.");
        return JSON.parse(JSON.stringify(record.record)) as {
            entities: { main: { kits: { "inventory.bag": unknown } } };
        };
    };
    return { character, read };
}

/** A published bag's record: `weapons` in its three weapon slots, and a
 *  general bag full of sulfur. */
const fullBag = (weapons: unknown[]) => ({
    version: 2,
    state: {
        slots: Array.from({ length: 24 }, () => sulfur),
        slotGroups: { weapons, tools: [null, null, null] },
        equipment: {},
    },
});

it.each([
    { name: "lands in the free weapon slot", second: null, isLanded: true },
    {
        name: "waits set aside in a full bag",
        second: { item: WeaponId.SingleShotRifle, count: 1 },
        isLanded: false,
    },
])(
    "brings back a scoped rifle from a bag's third weapon slot, which $name",
    ({ second, isLanded }) => {
        const { character, read } = loadWeapons(
            fullBag([{ item: WeaponId.Revolver, count: 1 }, second, scoped]),
        );
        expect(countItem(character, scoped.item)).toBe(0);
        expect(countItem(character, WeaponId.Rifle)).toBe(isLanded ? 1 : 0);
        //  One that waits stays in the record, to land at a later load.
        expect(JSON.stringify(read()).includes(scoped.item)).toBe(!isLanded);
    },
);

it("lands a scoped rifle that waited behind a bow in its weapon slots at the next load, the bow's slot free", () => {
    const first = loadWeapons(
        fullBag([
            { item: WeaponId.Revolver, count: 1 },
            { item: "bow", count: 1 },
            scoped,
        ]),
    );
    expect(countItem(first.character, "bow")).toBe(0);
    expect(countItem(first.character, WeaponId.Rifle)).toBe(0);
    const kept = first.read();
    expect(JSON.stringify(kept).includes(scoped.item)).toBe(true);
    const next = loadWeapons(kept.entities.main.kits["inventory.bag"]);
    expect(countItem(next.character, scoped.item)).toBe(0);
    expect(countItem(next.character, WeaponId.Rifle)).toBe(1);
    expect(JSON.stringify(next.read()).includes(scoped.item)).toBe(false);
});

it("brings a scoped rifle back as the blackwood rifle in a home chest, a cargo bag and a packed crate", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const placed = {
        piece: HomePiece.Chest,
        cell: [77, 0, 75] as [number, number, number],
        quarterTurns: 0 as const,
    };
    spawn(requireAuthority(first.world), homePieces[placed.piece], {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece: placed.piece,
                x: placed.cell[0],
                y: placed.cell[1],
                z: placed.cell[2],
                quarterTurns: placed.quarterTurns,
                variant: "",
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            ChestTrait({ stacks: [scoped, null, sulfur] }),
        ],
    });
    spawnCargoBag(requireAuthority(first.world), {
        position: { x: 40, y: 1.5, z: -12 },
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks: [scoped],
    });
    spawn(requireAuthority(first.world), lanternCratePrefab, {
        position: [10, 0, 10],
        traits: [
            PackedLanternTrait({
                group: readTestGroup(lantern),
                outAtSeconds: start,
                stacks: [scoped, sulfur],
            }),
        ],
    });
    const next = await openWorld(first.leave());
    stepSeconds(next, 1.2);
    const rifle = { item: WeaponId.Rifle, count: 1 };
    const [chest] = next.world.query(ChestTrait);
    expect(chest?.get(StorageTrait)?.stacks.slice(0, 3)).toEqual([
        rifle,
        null,
        sulfur,
    ]);
    const bags = readCargoBags(next.world);
    expect(bags[0]?.get(StorageTrait)?.stacks.slice(0, 1)).toEqual([rifle]);
    const held: unknown[] = [];
    readEach(next.world, createQuery(PackedLanternTrait), ([record]) => {
        held.push(record.stacks);
    });
    expect(held).toEqual([[rifle, sulfur]]);
});

it("takes a stored lens out of a player's bag within a second, the rest kept", async () => {
    const room = await openWorld();
    const { character, player } = join(room);
    bagSave.restore(
        {
            world: room.world,
            player,
            target: character,
            entity: character,
            writer: requireAuthority(room.world),
        } as never,
        { slots: [lens, sulfur], equipment: {} },
    );
    stepSeconds(room, 1.1);
    expect(countItem(character, lens.item)).toBe(0);
    expect(countItem(character, sulfur.item)).toBe(sulfur.count);
    expect(
        character
            .get(InventoryTrait)
            ?.stacks.some((s) => s?.item === lens.item),
    ).toBe(false);
});

it("takes a lens a transfer carried into a store before the sweep out of that store too", async () => {
    const room = await openWorld();
    const { character, player } = join(room);
    const stash = findStash(room.world, player);
    if (!stash) throw new Error("the player has no stash");
    const writer = requireAuthority(room.world);
    bagSave.restore(
        {
            world: room.world,
            player,
            target: character,
            entity: character,
            writer,
        } as never,
        { slots: [lens, sulfur], equipment: {} },
    );
    const slotOf = (item: string) =>
        character
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === item) ?? -1;
    transferStack(writer, character, {
        slot: slotOf(lens.item),
        target: stash,
    });
    transferStack(writer, character, {
        slot: slotOf(sulfur.item),
        target: stash,
    });
    expect(countItem(stash, lens.item)).toBe(1);
    stepSeconds(room, 1.1);
    expect(countItem(stash, lens.item)).toBe(0);
    expect(countItem(character, lens.item)).toBe(0);
    expect(countItem(stash, sulfur.item)).toBe(sulfur.count);
});

it("takes a stored lens out of a player's stash as it loads, the rest kept", async () => {
    const room = await openWorld();
    const { player } = join(room);
    const stash = findStash(room.world, player);
    if (!stash) throw new Error("the player has no stash");
    stashSave.restore(
        {
            world: room.world,
            player,
            writer: requireAuthority(room.world),
        } as never,
        { slots: [lens, null, sulfur], equipment: {} },
    );
    expect(countItem(stash, lens.item)).toBe(0);
    expect(countItem(stash, sulfur.item)).toBe(sulfur.count);
});

it("keeps a stash at its size when the lens it strips sat past its last slot", async () => {
    const room = await openWorld();
    const { player } = join(room);
    const stash = findStash(room.world, player);
    if (!stash) throw new Error("the player has no stash");
    const slots = Array.from({ length: stashSlots + 2 }, () => null) as (
        typeof lens | null
    )[];
    slots[0] = sulfur;
    slots[stashSlots + 1] = lens;
    stashSave.restore(
        {
            world: room.world,
            player,
            writer: requireAuthority(room.world),
        } as never,
        { slots, equipment: {} },
    );
    expect(stash.get(InventoryTrait)?.stacks).toHaveLength(stashSlots);
    expect(stash.get(InventoryTrait)?.stacks[0]).toEqual(sulfur);
});

it("takes a stored lens out of a home chest as it loads, its slot free", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const placed = {
        piece: HomePiece.Chest,
        cell: [77, 0, 75] as [number, number, number],
        quarterTurns: 0 as const,
    };
    spawn(requireAuthority(first.world), homePieces[placed.piece], {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece: placed.piece,
                x: placed.cell[0],
                y: placed.cell[1],
                z: placed.cell[2],
                quarterTurns: placed.quarterTurns,
                variant: "",
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            ChestTrait({ stacks: [lens, null, sulfur] }),
        ],
    });
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.1);
    const [chest] = next.world.query(ChestTrait);
    expect(chest?.get(ChestTrait)?.stacks.slice(0, 3)).toEqual([
        null,
        null,
        sulfur,
    ]);
    expect(chest?.get(StorageTrait)?.stacks.slice(0, 3)).toEqual([
        null,
        null,
        sulfur,
    ]);
});

it("takes a stored lens out of a cargo bag as it loads, and a bag that held only the lens goes", async () => {
    const first = await openWorld();
    spawnCargoBag(requireAuthority(first.world), {
        position: { x: 40, y: 1.5, z: -12 },
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks: [lens, sulfur],
    });
    spawnCargoBag(requireAuthority(first.world), {
        position: { x: 44, y: 1.5, z: -12 },
        owner: "bo",
        ownerName: "Bo",
        expiresAtSeconds: start + 600,
        stacks: [lens],
    });
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.2);
    const bags = readCargoBags(next.world);
    expect(bags).toHaveLength(1);
    expect(bags[0]?.get(CargoBagTrait)?.owner).toBe("ada");
    expect(bags[0]?.get(StorageTrait)?.stacks.slice(0, 2)).toEqual([
        null,
        sulfur,
    ]);
});

it("takes a stored lens out of a packed lantern's crate as it loads, and a crate that held only the lens goes", async () => {
    const first = await openWorld();
    const home = spawnTestLantern(first.world, {
        position: [0, 0, 0],
        level: 3,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const group = readTestGroup(home);
    const crate = (x: number, stacks: { item: string; count: number }[]) =>
        spawn(requireAuthority(first.world), lanternCratePrefab, {
            position: [x, 0, 10],
            traits: [
                PackedLanternTrait({ group, outAtSeconds: start, stacks }),
            ],
        });
    crate(10, [lens, sulfur]);
    crate(14, [lens]);
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.2);
    const held: unknown[] = [];
    const levels: unknown[] = [];
    readEach(
        next.world,
        createQuery(PackedLanternTrait, LanternCrateTrait),
        ([record]) => {
            held.push(record.stacks);
            levels.push(record.group?.get(GroupTrait)?.level);
        },
    );
    expect(held).toEqual([[sulfur]]);
    //  It keeps its link to its group through the write.
    expect(levels).toEqual([3]);
});
