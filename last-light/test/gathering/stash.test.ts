// @vitest-environment node
import { afterEach, describe, expect } from "vitest";
import {
    box,
    CommandStatus,
    createGameWorld,
    createSaveSession,
    definePrefab,
    findCommandResult,
    findOwner,
    InteractTrait,
    requireAuthority,
    setTrait,
    spawn,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    inventory,
    InventoryRefusal,
    InventoryTrait,
    StorageSessionTrait,
} from "@spawnite/engine/inventory";
import { SaveRecordPart } from "@spawnite/schema";
import {
    addPlayer,
    pressInteract,
    removePlayer,
    it,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { readRiseCost, Material, Tool } from "../../src/gathering/resources";
import {
    findStash,
    StashChestTrait,
    stashChestPositions,
    stashReach,
    stashSlots,
    StashTrait,
} from "../../src/gathering/stash";

const { plugins } = game;

/** The player's record in the world, as far as these tests read it. */
interface StashRecord {
    kits: Record<string, { state: { slots: unknown[] } }>;
}

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

const floor = definePrefab("stashTestFloor", {
    collider: { shape: box({ size: [60, 1, 60] }) },
});

/** The chest at the spawn's home, as a scene places it. */
const stashChestPosition = stashChestPositions.home;

/** The chest at the spawn's home, as a scene places it. */
function placeChest(world: WritableWorld) {
    return spawn(requireAuthority(world), {
        position: [stashChestPosition.x, 0, stashChestPosition.z],
        traits: [
            StashChestTrait,
            InteractTrait({ prompt: "Open your stash", radius: stashReach }),
        ],
    });
}

/** A player's character `metres` east of the chest. */
function join(world: WritableWorld, name: string, metres: number) {
    const character = spawnBareCharacter(world, {
        position: {
            x: stashChestPosition.x + metres,
            y: 0,
            z: stashChestPosition.z,
        },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(world, { name, controlled: character });
    //  The start kit's axe: a character a test brings takes no starting
    //  items, which a join's spawn gives.
    addItem(requireAuthority(world), character, { item: Tool.Axe, count: 1 });
    return { player, character };
}

/** A floor, the chest, and Ada at it and Bo at it or `boMetres` off. */
function standAtChest(createTestWorld: CreateTestWorld, boMetres = 1) {
    const made = createTestWorld({ plugins });
    spawn(requireAuthority(made.world), floor, { position: [0, -0.5, 0] });
    const chest = placeChest(made.world);
    const ada = join(made.world, "Ada", -1);
    const bo = join(made.world, "Bo", boMetres);
    made.step();
    return { ...made, chest, ada, bo };
}

type Made = ReturnType<typeof standAtChest>;
type Seat = Made["ada"];

/** Presses E on the chest through `seat`'s character, as the room takes
 *  the press, which opens the player's own stash there. */
function openAtChest(made: Made, seat: Seat) {
    pressInteract(made.world, seat.character, made.chest, { clicked: true });
    made.step();
}

/** Sends `seat`'s transfer between `holder` and `target`, by the landing
 *  rule, and its answer. */
function transfer(
    made: Made,
    seat: Seat,
    holder: Entity,
    slot: number,
    target: Entity,
) {
    const answer = writeCommand(requireAuthority(made.world), seat.player, {
        command: inventory.commands.transfer,
        payload: { holder, slot, target, targetSlot: -1, count: 0 },
        entity: seat.character,
    });
    made.step();
    return findCommandResult(made.world, seat.player, answer);
}

/** Sends `seat`'s Store every material into `stash`, and its answer. */
function storeMaterials(made: Made, seat: Seat, stash: Entity) {
    const answer = writeCommand(requireAuthority(made.world), seat.player, {
        command: inventory.commands.transferAll,
        payload: { holder: seat.character, target: stash, tags: ["material"] },
        entity: seat.character,
    });
    made.step();
    return findCommandResult(made.world, seat.player, answer);
}

/** The slot of `entity`'s bag that holds `item`. */
function findSlot(entity: Entity, item: string) {
    const stacks = entity.get(InventoryTrait)?.stacks ?? [];
    return stacks.findIndex((stack) => stack?.item === item);
}

describe("the stash", () => {
    it("gives each player a stash of their own, owned by the player, which another's moves never reach", async ({
        createTestWorld,
    }) => {
        const made = standAtChest(createTestWorld);
        const { world, ada, bo } = made;
        const adaStash = findStash(world, ada.player);
        const boStash = findStash(world, bo.player);
        expect(adaStash?.has(StashTrait)).toBe(true);
        expect(boStash?.has(StashTrait)).toBe(true);
        expect(adaStash).not.toBe(boStash);
        expect(findOwner(world, adaStash!)).toBe(ada.player);
        expect(findOwner(world, boStash!)).toBe(bo.player);

        addItem(requireAuthority(world), ada.character, {
            item: Material.Wood,
            count: 8,
        });
        openAtChest(made, ada);
        openAtChest(made, bo);
        expect(ada.character.get(StorageSessionTrait)).toMatchObject({
            storage: adaStash,
            at: made.chest,
        });
        expect(bo.character.get(StorageSessionTrait)?.storage).toBe(boStash);
        const stored = transfer(
            made,
            ada,
            ada.character,
            findSlot(ada.character, Material.Wood),
            adaStash!,
        );
        expect(stored).toMatchObject({ status: CommandStatus.Accepted });
        expect(countItem(adaStash!, Material.Wood)).toBe(8);
        expect(countItem(ada.character, Material.Wood)).toBe(0);
        //  Bo's take from Ada's stash is refused: his session is his own.
        expect(transfer(made, bo, adaStash!, 0, bo.character)).toMatchObject({
            reason: InventoryRefusal.NotOpen,
        });
        expect(transfer(made, bo, boStash!, 0, bo.character)).toMatchObject({
            reason: InventoryRefusal.EmptySlot,
        });
        expect(countItem(adaStash!, Material.Wood)).toBe(8);
        expect(countItem(bo.character, Material.Wood)).toBe(0);
        //  Ada takes it back.
        expect(transfer(made, ada, adaStash!, 0, ada.character)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(ada.character, Material.Wood)).toBe(8);
    });

    it("stores every material and keeps the tools in the bag, for a player at the chest alone", async ({
        createTestWorld,
    }) => {
        const made = standAtChest(createTestWorld, 12);
        const { world, ada, bo } = made;
        const authority = requireAuthority(world);
        for (const character of [ada.character, bo.character]) {
            addItem(authority, character, { item: Material.Sulfur, count: 3 });
            addItem(authority, character, { item: Material.Ore, count: 4 });
        }
        const adaStash = findStash(world, ada.player)!;
        openAtChest(made, ada);
        expect(storeMaterials(made, ada, adaStash)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(adaStash, Material.Sulfur)).toBe(3);
        expect(countItem(adaStash, Material.Ore)).toBe(4);
        expect(countItem(ada.character, Tool.Axe)).toBe(1);
        expect(countItem(adaStash, Tool.Axe)).toBe(0);
        //  Bo stands 12 m off: his press opens nothing.
        openAtChest(made, bo);
        expect(bo.character.has(StorageSessionTrait)).toBe(false);
        expect(
            storeMaterials(made, bo, findStash(world, bo.player)!),
        ).toMatchObject({ reason: InventoryRefusal.NotOpen });
        expect(countItem(bo.character, Material.Sulfur)).toBe(3);
    });

    it("keeps the stash's bag in the player's record in the world, apart from the character's bag, and brings it back", () => {
        /** A world with Ada joined and her save session in the world on
         *  `record`. */
        const open = (record: unknown) => {
            const world = createGameWorld(game);
            worlds.push(world);
            const player = addPlayer(world, { name: "Ada" });
            const session = createSaveSession(world, {
                account: () => ({ id: "ada" }),
                record: SaveRecordPart.PlayerWorld,
            });
            session.load(record);
            session.attachPlayer(player, requireAuthority(world));
            return { world, player, session };
        };
        const first = open(null);
        const stash = findStash(first.world, first.player);
        if (!stash) throw new Error("The player has no stash.");
        expect(stashSlots).toBe(24);
        expect(stash.get(InventoryTrait)?.stacks).toHaveLength(24);
        addItem(requireAuthority(first.world), stash, {
            item: Material.Heartwood,
            count: 2,
        });
        const read = first.session.read();
        if (!read?.ok) throw new Error("The save did not read.");
        const record = JSON.parse(JSON.stringify(read.record)) as StashRecord;
        expect(record.kits["gathering.stash"].state.slots).toContainEqual(
            expect.objectContaining({ item: Material.Heartwood, count: 2 }),
        );

        const next = open(record);
        const back = findStash(next.world, next.player);
        expect(back && countItem(back, Material.Heartwood)).toBe(2);
        expect(back?.get(InventoryTrait)?.stacks).toHaveLength(24);

        //  A stash saved at the old 32 slots comes back at 24, unless a
        //  stack lies past them, which keeps its slot.
        const slots = record.kits["gathering.stash"].state.slots;
        const wide = (last: unknown) => ({
            ...record,
            kits: {
                ...record.kits,
                "gathering.stash": {
                    ...record.kits["gathering.stash"],
                    state: {
                        ...record.kits["gathering.stash"].state,
                        slots: [
                            ...slots,
                            ...Array.from(
                                { length: 31 - slots.length },
                                () => null,
                            ),
                            last,
                        ],
                    },
                },
            },
        });
        const trimmed = open(wide(null));
        expect(
            findStash(trimmed.world, trimmed.player)?.get(InventoryTrait)
                ?.stacks,
        ).toHaveLength(24);
        const retired = open(wide({ item: "stone", count: 3 }));
        const retiredStash = findStash(retired.world, retired.player);
        expect(retiredStash && countItem(retiredStash, "stone")).toBe(0);
        //  Its only stack past slot 24 was stone, so nothing holds it wide.
        expect(retiredStash?.get(InventoryTrait)?.stacks).toHaveLength(24);

        const kept = open(wide({ item: Material.Ore, count: 3 }));
        const keptStash = findStash(kept.world, kept.player);
        expect(keptStash?.get(InventoryTrait)?.stacks).toHaveLength(32);
        expect(keptStash && countItem(keptStash, Material.Ore)).toBe(3);
    });

    it("marks the stash opened at the Pine's chest alone, the starter chain's last step", ({
        createTestWorld,
    }) => {
        const made = standAtChest(createTestWorld);
        const pine = stashChestPositions.pine;
        spawn(requireAuthority(made.world), floor, {
            position: [pine.x, -0.5, pine.z],
        });
        const pineChest = spawn(requireAuthority(made.world), {
            position: [pine.x, 0, pine.z],
            traits: [
                StashChestTrait({ place: "pine" }),
                InteractTrait({
                    prompt: "Open your stash",
                    radius: stashReach,
                }),
            ],
        });
        const carl = spawnBareCharacter(made.world, {
            position: { x: pine.x + 1, y: 0, z: pine.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        const carlPlayer = addPlayer(made.world, {
            name: "Second Keeper",
            controlled: carl,
        });
        made.step();
        const opened = (player: Entity) =>
            findStash(made.world, player)?.get(StashTrait)?.hasOpenedAtPine;
        expect(opened(made.ada.player)).toBe(false);
        openAtChest(made, made.ada);
        expect(opened(made.ada.player)).toBe(false);

        pressInteract(made.world, carl, pineChest, { clicked: true });
        made.step();
        expect(opened(carlPlayer)).toBe(true);
        expect(opened(made.ada.player)).toBe(false);
    });

    it("keeps the Pine's opening in the stash's record, and reads a record kept before it as never opened", () => {
        const open = (record: unknown) => {
            const world = createGameWorld(game);
            worlds.push(world);
            const player = addPlayer(world, { name: "Ada" });
            const session = createSaveSession(world, {
                account: () => ({ id: "ada" }),
                record: SaveRecordPart.PlayerWorld,
            });
            session.load(record);
            session.attachPlayer(player, requireAuthority(world));
            return { world, player, session };
        };
        const first = open(null);
        const stash = findStash(first.world, first.player);
        if (!stash) throw new Error("The player has no stash.");
        setTrait(requireAuthority(first.world), stash, StashTrait, {
            hasOpenedAtPine: true,
        });
        const read = first.session.read();
        if (!read?.ok) throw new Error("The save did not read.");
        const record = JSON.parse(JSON.stringify(read.record)) as {
            kits: Record<string, { state: Record<string, unknown> }>;
        };
        const state = record.kits["gathering.stash"].state;
        expect(state.hasOpenedAtPine).toBe(true);
        const back = open(record);
        expect(
            findStash(back.world, back.player)?.get(StashTrait)
                ?.hasOpenedAtPine,
        ).toBe(true);

        const { hasOpenedAtPine: _flag, ...before } = state;
        const old = open({
            ...record,
            kits: {
                ...record.kits,
                "gathering.stash": {
                    ...record.kits["gathering.stash"],
                    state: before,
                },
            },
        });
        expect(
            findStash(old.world, old.player)?.get(StashTrait)?.hasOpenedAtPine,
        ).toBe(false);
    });

    it("moves the stack in the slot named, its data with it, and leaves the other copies", ({
        createTestWorld,
    }) => {
        const made = standAtChest(createTestWorld);
        const { world, ada } = made;
        const authority = requireAuthority(world);
        addItem(authority, ada.character, {
            item: Tool.Axe,
            count: 1,
            data: { mark: "second" },
        });
        const slots = ada.character.get(InventoryTrait)?.stacks ?? [];
        const second = slots.findIndex(
            (stack) => stack?.data?.mark === "second",
        );
        const stash = findStash(world, ada.player);
        openAtChest(made, ada);
        expect(
            transfer(made, ada, ada.character, second, stash!),
        ).toMatchObject({ status: CommandStatus.Accepted });
        expect(stash?.get(InventoryTrait)?.stacks[0]).toEqual({
            item: Tool.Axe,
            count: 1,
            data: { mark: "second" },
        });
        const kept = ada.character.get(InventoryTrait)?.stacks ?? [];
        expect(kept.filter((stack) => stack?.item === Tool.Axe)).toEqual([
            { item: Tool.Axe, count: 1 },
        ]);
    });

    it("keeps a stack of an item this version no longer registers, through a load and a save", () => {
        /** Ada's save session in the world on `record`, in a world of its
         *  own. */
        const open = (record: unknown) => {
            const world = createGameWorld(game);
            worlds.push(world);
            const player = addPlayer(world, { name: "Ada" });
            const session = createSaveSession(world, {
                account: () => ({ id: "ada" }),
                record: SaveRecordPart.PlayerWorld,
            });
            session.load(record);
            session.attachPlayer(player, requireAuthority(world));
            const read = () => {
                const result = session.read();
                if (!result?.ok) throw new Error("The save did not read.");
                return JSON.parse(JSON.stringify(result.record)) as StashRecord;
            };
            return { world, player, read };
        };
        const first = open(null);
        const stash = findStash(first.world, first.player);
        if (!stash) throw new Error("The player has no stash.");
        expect(stashSlots).toBe(24);
        expect(stash.get(InventoryTrait)?.stacks).toHaveLength(24);
        addItem(requireAuthority(first.world), stash, {
            item: Material.Sulfur,
            count: 2,
        });
        //  A stack an older version kept, of an item this one retired.
        const record = first.read();
        const retired = { item: "retired-item", count: 1 };
        record.kits["gathering.stash"].state.slots[5] = retired;

        const next = open(record);
        const back = findStash(next.world, next.player);
        expect(back && countItem(back, Material.Sulfur)).toBe(2);
        expect(next.read().kits["gathering.stash"].state.slots[5]).toEqual(
            retired,
        );
    });

    it("takes a stash away once its player has left", ({ createTestWorld }) => {
        const made = standAtChest(createTestWorld);
        const { world, ada } = made;
        const stash = findStash(world, ada.player);
        removePlayer(world, ada.player);
        made.step(2);
        expect(stash?.isAlive()).toBe(false);
        expect(findStash(world, made.bo.player)?.isAlive()).toBe(true);
    });
});

describe("the offering", () => {
    it("stakes nothing on the first bell and charges only the materials for each rise", () => {
        const kinds = (level: number) =>
            Object.keys(readRiseCost(level)).sort();
        expect(readRiseCost(2)).toEqual({});
        expect(kinds(3)).toEqual(["ember", Material.Wood]);
        expect(kinds(4)).toEqual(["ember", "sulfur"]);
        expect(kinds(5)).toEqual(["blackwood", "ember"]);
        for (const level of [6, 7])
            expect(kinds(level)).toEqual(["blackwood", "ember", "iron"]);
        for (const level of [8, 9, 10])
            expect(kinds(level)).toEqual(["ember", "heartwood", "iron"]);
        for (const level of [11, 12])
            expect(kinds(level)).toEqual([
                "ember",
                "heartwood",
                "iron",
                "sulfur",
            ]);
        //  Past either end, the end's.
        expect(readRiseCost(1)).toEqual(readRiseCost(2));
        expect(readRiseCost(13)).toEqual(readRiseCost(12));
        //  Each stake grows or holds with the level within its material.
        for (let level = 8; level <= 12; level++)
            expect(readRiseCost(level).heartwood ?? 0).toBeGreaterThanOrEqual(
                readRiseCost(level - 1).heartwood ?? 0,
            );
    });
});
