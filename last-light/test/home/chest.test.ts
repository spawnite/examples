// @vitest-environment node
import { expect } from "vitest";
import {
    CommandStatus,
    requireAuthority,
    sendCommand,
    spawn,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    inventory,
    InventoryTrait,
    openStorage,
    StorageSessionTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { addPlayer, it, spawnBareCharacter } from "@spawnite/engine/testing";
import { ChestTrait } from "../../src/home/traits";
import { Material, readMaterialStack } from "../../src/gathering/resources";
import { readChestSlots, setChestStacks } from "../../src/home/chest";
import { HomePiece } from "../../src/home/pieces";
import { readTankSeconds } from "../../src/lantern/lantern";
import {
    at,
    groundY,
    makeSite,
    mustPlace,
    setLevel,
    site,
    start,
    type Site,
} from "./site";
import { spawnTestLantern } from "../group/fixtures";

//  The communal chest: 12 stacks from the first level, and twice that once
//  its lantern reaches the bench's capacity row, in the engine's storage.

/** Lays `stacks` in `chest` once its storage stands. */
function fillChest(made: Site, chest: Entity, stacks: (ItemStack | null)[]) {
    made.step();
    setChestStacks(requireAuthority(made.world), chest, stacks);
}

/** Asks the room to store Ada's stack of ore in `chest`, opened to her,
 *  as the inventory window's Shift-click does. */
async function storeOre(made: Site, chest: Entity) {
    made.step();
    openStorage(requireAuthority(made.world), made.character, chest);
    const slot = (made.character.get(InventoryTrait)?.stacks ?? []).findIndex(
        (stack) => stack?.item === Material.Ore,
    );
    const sent = sendCommand(
        made.world,
        inventory.commands.transfer,
        {
            holder: made.character,
            slot,
            target: chest,
            targetSlot: -1,
            count: 0,
        },
        { entity: made.character },
    );
    made.step();
    return sent;
}

it("holds 12 stacks from level 2, where it opens, and 24 once its lantern reaches level 5", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    addItem(requireAuthority(made.world), made.character, {
        item: Material.Ore,
        count: 99,
    });
    //  On the ground 2 m from Ada, inside the home's light.
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    expect(readChestSlots(made.world, chest)).toBe(12);
    //  Every slot full of wood: no room for ore.
    fillChest(
        made,
        chest,
        Array.from({ length: 12 }, () => ({
            item: Material.Wood,
            count: readMaterialStack(Material.Wood),
        })),
    );
    const refused = await storeOre(made, chest);
    expect(refused).toMatchObject({
        status: CommandStatus.Refused,
        reason: "full",
    });

    setLevel(made, 5);
    expect(readChestSlots(made.world, chest)).toBe(24);
    const stored = await storeOre(made, chest);
    expect(stored.status).toBe(CommandStatus.Accepted);
    const stacks = chest.get(StorageTrait)?.stacks ?? [];
    expect(stacks[12]).toMatchObject({ item: Material.Ore });
    expect(
        stacks.slice(0, 12).every((stack) => stack?.item === Material.Wood),
    ).toBe(true);
});

it("keeps the stacks past 12 when its lantern falls below level 5, and takes no new one there", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 5 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    addItem(requireAuthority(made.world), made.character, {
        item: Material.Ore,
        count: 99,
    });
    //  Twelve full slots of wood, then blackwood in the 13th and an
    //  empty 14th.
    fillChest(made, chest, [
        ...Array.from({ length: 12 }, () => ({
            item: Material.Wood,
            count: readMaterialStack(Material.Wood),
        })),
        { item: Material.Blackwood, count: 5 },
        null,
    ]);
    setLevel(made, 4);
    expect(readChestSlots(made.world, chest)).toBe(12);
    const refused = await storeOre(made, chest);
    expect(refused).toMatchObject({ reason: "full" });
    const stacks = chest.get(StorageTrait)?.stacks ?? [];
    expect(stacks[12]).toEqual({ item: Material.Blackwood, count: 5 });
    expect(stacks[13] ?? null).toBeNull();
});

it("grows with its home's group's level, and never with a stranger's", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    //  A stranger's level-5 lantern 60 m east.
    spawnTestLantern(made.world, {
        position: [site.x + 60, 0, site.z],
        level: 5,
        emptyAtSeconds: start + readTankSeconds(5),
        planter: "stranger",
    });
    expect(readChestSlots(made.world, chest)).toBe(12);
    setLevel(made, 5);
    expect(readChestSlots(made.world, chest)).toBe(24);
});

it("gives a chest a checkpoint brought back with its storage its keepers' rule before its first tick's commands", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const writer = requireAuthority(made.world);
    const stranger = spawnBareCharacter(made.world, {
        position: { x: site.x, y: groundY, z: site.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const bo = addPlayer(made.world, { name: "Bo", controlled: stranger });
    //  As a checkpoint brings a chest back: its storage stands, and its
    //  rule, a function no checkpoint keeps, was never given on this world.
    const chest = spawn(writer, {
        position: [site.x, groundY, site.z],
        traits: [
            ChestTrait({ stacks: [] }),
            StorageTrait({ stacks: new Array(12).fill(null), slots: 12 }),
        ],
    });
    //  Bo's open, taken in the continued world's first step.
    writeCommand(writer, bo, {
        command: inventory.commands.open,
        payload: { storage: chest },
        entity: stranger,
    });
    made.step();
    expect(stranger.get(StorageSessionTrait)?.storage ?? null).toBeNull();
});
