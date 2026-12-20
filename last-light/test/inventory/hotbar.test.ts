// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    HeldWeaponsTrait,
    readPlayerId,
    readTrait,
    setTrait,
    destroy,
    editList,
    requireAuthority,
    writeCommand,
    ItemInHandTrait,
} from "@spawnite/engine/core";
import {
    addItem,
    bagSave,
    countItem,
    removeItem,
    findSlotGroup,
    HotbarTrait,
    inventory,
    InventoryTrait,
    LootTrait,
} from "@spawnite/engine/inventory";
import { readWritableWorld } from "@spawnite/engine/testing";
import { Material, Tool } from "../../src/gathering/resources";
import { hammerItem } from "../../src/home/materials";
import { retiredRoundItems, WeaponId } from "../../src/weapons/arms";
import { readLoaded } from "../../src/weapons/rules";
import { healGroupFirstSlot, HotbarGroup } from "../../src/inventory/hotbar";
import { HealItem } from "../../src/deep/heals";
import { GroupTrait } from "../../src/group/group";
import { spawnTestGroup } from "../group/fixtures";
import { openNight } from "../night/scene";
import { joinKeeper } from "../join";
import { selectGun } from "../weapons/inHand";

//  Last Light's hotbar: a weapons group of 2, a tools group of 3 and a
//  heal group of up to 4 before a bag of 24, the start kit laid on them by
//  group and place, and the gun in hand the one the character is armed
//  with.

async function joinNewcomer() {
    const night = await openNight({ second: 300, lanterns: [[80, 80]] });
    const { player, character } = joinKeeper(night.world, { name: "ada" });
    night.step(1 / 60);
    return {
        night,
        character,
        player,
        authority: requireAuthority(night.world),
    };
}

/** The item in the slot of the bag's one list `slot`, or null. */
const readSlot = (character: Parameters<typeof countItem>[0], slot: number) =>
    character.get(InventoryTrait)?.stacks[slot]?.item ?? null;

describe("Last Light's hotbar", () => {
    it("lays a weapons group of 2 and a tools group of 3 before the bag", async () => {
        const { character } = await joinNewcomer();
        expect(findSlotGroup(character, 0)).toMatchObject({
            name: HotbarGroup.Weapons,
            firstSlot: 0,
            slots: 2,
        });
        expect(findSlotGroup(character, 2)).toMatchObject({
            name: HotbarGroup.Tools,
            firstSlot: 2,
            slots: 3,
        });
        expect(findSlotGroup(character, healGroupFirstSlot)).toMatchObject({
            name: HotbarGroup.Heals,
            firstSlot: 5,
            slots: 4,
        });
        expect(findSlotGroup(character, healGroupFirstSlot + 4)?.name).toBe(
            "bag",
        );
    });

    it("lands heals alone on the heal group, five bandages or three tonics a slot, the rest in the bag", async () => {
        const { character, authority } = await joinNewcomer();
        addItem(authority, character, { item: Material.Wood, count: 4 });
        addItem(authority, character, { item: HealItem.Bandage, count: 5 });
        addItem(authority, character, { item: HealItem.Tonic, count: 4 });
        const stacks = character.get(InventoryTrait)?.stacks ?? [];
        expect(stacks[healGroupFirstSlot]).toMatchObject({
            item: HealItem.Bandage,
            count: 5,
        });
        expect(stacks[healGroupFirstSlot + 1]).toMatchObject({
            item: HealItem.Tonic,
            count: 3,
        });
        //  Two slots at level 1: the fourth tonic and the wood in the bag.
        const tonicInBag = stacks.findIndex(
            (stack, slot) =>
                slot > healGroupFirstSlot + 1 && stack?.item === HealItem.Tonic,
        );
        expect(findSlotGroup(character, tonicInBag)?.name).toBe("bag");
        const wood = stacks.findIndex((stack) => stack?.item === Material.Wood);
        expect(findSlotGroup(character, wood)?.name).toBe("bag");
    });

    it("opens two heal slots at level 1, three at level 6 and four at level 10", async () => {
        const { night, character, player } = await joinNewcomer();
        const healSlots = () =>
            findSlotGroup(character, healGroupFirstSlot)?.unlockedSlots;
        expect(healSlots()).toBe(2);
        const group = spawnTestGroup(readWritableWorld(night.world), {
            level: 6,
            leader: readPlayerId(player),
        });
        night.step(1 / 60);
        expect(healSlots()).toBe(3);
        const record = group.get(GroupTrait);
        if (!record) throw new Error("The group holds no record.");
        setTrait(requireAuthority(night.world), group, GroupTrait, {
            ...record,
            members: [...record.members],
            sparks: [...record.sparks],
            level: 10,
        });
        night.step(1 / 60);
        expect(healSlots()).toBe(4);
    });

    it("closes heal slots past a level's count at once and keeps a filled one open until it empties", async () => {
        const { night, character, player, authority } = await joinNewcomer();
        const healSlots = () =>
            findSlotGroup(character, healGroupFirstSlot)?.unlockedSlots;
        const group = spawnTestGroup(readWritableWorld(night.world), {
            level: 10,
            leader: readPlayerId(player),
        });
        night.step(1 / 60);
        expect(healSlots()).toBe(4);
        //  A stack in the third heal slot, the fourth empty.
        addItem(authority, character, { item: HealItem.Bandage, count: 13 });
        const stacks = () => character.get(InventoryTrait)?.stacks ?? [];
        expect(stacks()[healGroupFirstSlot + 2]?.count).toBe(3);
        expect(stacks()[healGroupFirstSlot + 3]).toBeFalsy();
        //  Out of the group: level 1's two slots, the third kept for its
        //  stack.
        destroy(authority, group);
        night.step(1 / 60);
        expect(healSlots()).toBe(3);
        removeItem(authority, character, { item: HealItem.Bandage, count: 13 });
        night.step(1 / 60);
        expect(healSlots()).toBe(2);
    });

    it("moves a stack past a level's slots into a gap below it, so no empty slot stays open past the count", async () => {
        const { night, character, player, authority } = await joinNewcomer();
        const healSlots = () =>
            findSlotGroup(character, healGroupFirstSlot)?.unlockedSlots;
        const group = spawnTestGroup(readWritableWorld(night.world), {
            level: 10,
            leader: readPlayerId(player),
        });
        night.step(1 / 60);
        //  Four slots full, then the third emptied: slots 1, 2 and 4 hold.
        addItem(authority, character, { item: HealItem.Bandage, count: 20 });
        const stacks = () => character.get(InventoryTrait)?.stacks ?? [];
        editList(authority, character, InventoryTrait.fields.stacks).set(
            healGroupFirstSlot + 2,
            null,
        );
        destroy(authority, group);
        night.step(1 / 60);
        expect(healSlots()).toBe(3);
        expect(stacks()[healGroupFirstSlot + 2]?.count).toBe(5);
        expect(stacks()[healGroupFirstSlot + 3]).toBeFalsy();
        expect(countItem(character, HealItem.Bandage)).toBe(15);
    });

    it("restores a bag saved before the heal group with its bandages in the bag, and a saved heal group whole", async () => {
        const { night, character, player } = await joinNewcomer();
        const writer = requireAuthority(night.world);
        const context = {
            world: night.world,
            player,
            target: character,
            entity: character,
            writer,
        };
        //  The bag as saved before the heal group: two groups and the bag.
        bagSave.restore(context as never, {
            slots: [{ item: HealItem.Bandage, count: 4 }],
            slotGroups: {
                [HotbarGroup.Weapons]: [{ item: WeaponId.Revolver, count: 1 }],
                [HotbarGroup.Tools]: [{ item: Tool.Axe, count: 1 }],
            },
            equipment: {},
        });
        night.step(1 / 60);
        expect(countItem(character, HealItem.Bandage)).toBe(4);
        const bandage = (character.get(InventoryTrait)?.stacks ?? []).findIndex(
            (stack) => stack?.item === HealItem.Bandage,
        );
        expect(findSlotGroup(character, bandage)?.name).toBe("bag");
        //  A heal group saved at level 10, four slots full, loads at level 1
        //  whole: the two slots past level 1's find no gap below, so they
        //  stay open, as a live fall keeps them, until each is emptied.
        const full = { item: HealItem.Tonic, count: 3 };
        bagSave.restore(context as never, {
            slots: [],
            slotGroups: { [HotbarGroup.Heals]: [full, full, full, full] },
            equipment: {},
        });
        night.step(1 / 60);
        expect(countItem(character, HealItem.Tonic)).toBe(12);
        expect(
            character.get(InventoryTrait)?.stacks[healGroupFirstSlot + 3],
        ).toMatchObject(full);
        expect(
            findSlotGroup(character, healGroupFirstSlot)?.unlockedSlots,
        ).toBe(4);
    });

    it("packs a restored stack past the level's slots into a locked gap below it, in the restore's first step", async () => {
        const { night, character, player } = await joinNewcomer();
        const context = {
            world: night.world,
            player,
            target: character,
            entity: character,
            writer: requireAuthority(night.world),
        };
        //  Level 1 opens two: the gap at the third slot is locked when the
        //  save is laid, and the fourth slot's stack moves into it.
        const full = { item: HealItem.Tonic, count: 3 };
        bagSave.restore(context as never, {
            slots: [],
            slotGroups: { [HotbarGroup.Heals]: [full, full, null, full] },
            equipment: {},
        });
        night.step(1 / 60);
        const stacks = character.get(InventoryTrait)?.stacks ?? [];
        expect(stacks[healGroupFirstSlot + 2]).toMatchObject(full);
        expect(stacks[healGroupFirstSlot + 3]).toBeFalsy();
        expect(
            findSlotGroup(character, healGroupFirstSlot)?.unlockedSlots,
        ).toBe(3);
    });

    it("packs a restored heal group's stacks past the level's slots down into its gaps, as a live fall does", async () => {
        const { night, character, player } = await joinNewcomer();
        const context = {
            world: night.world,
            player,
            target: character,
            entity: character,
            writer: requireAuthority(night.world),
        };
        //  Saved at level 10 with its first two slots emptied: at level 1
        //  both stacks move into the two slots it opens.
        const full = { item: HealItem.Tonic, count: 3 };
        bagSave.restore(context as never, {
            slots: [],
            slotGroups: { [HotbarGroup.Heals]: [null, null, full, full] },
            equipment: {},
        });
        night.step(1 / 60);
        const stacks = character.get(InventoryTrait)?.stacks ?? [];
        expect(stacks[healGroupFirstSlot]).toMatchObject(full);
        expect(stacks[healGroupFirstSlot + 1]).toMatchObject(full);
        expect(stacks[healGroupFirstSlot + 2]).toBeFalsy();
        expect(stacks[healGroupFirstSlot + 3]).toBeFalsy();
        expect(
            findSlotGroup(character, healGroupFirstSlot)?.unlockedSlots,
        ).toBe(2);
    });

    it("starts a newcomer with the revolver loaded on 1, the axe on 3, one pick on 4, the hammer on 5 and no counted rounds", async () => {
        const { character } = await joinNewcomer();
        expect(readSlot(character, 0)).toBe(WeaponId.Revolver);
        expect(readSlot(character, 2)).toBe(Tool.Axe);
        expect(readSlot(character, 3)).toBe(Tool.Pick);
        expect(countItem(character, Tool.Pick)).toBe(1);
        expect(readSlot(character, 4)).toBe(hammerItem);
        expect(readLoaded(character, WeaponId.Revolver)).toBe(6);
        for (const item of retiredRoundItems)
            expect(countItem(character, item), item).toBe(0);
    });

    it("lands a gun in the next free weapon slot and wood in the bag", async () => {
        const { character, authority } = await joinNewcomer();
        addItem(authority, character, { item: WeaponId.Rifle, count: 1 });
        addItem(authority, character, { item: Material.Wood, count: 4 });
        expect(readSlot(character, 1)).toBe(WeaponId.Rifle);
        const stacks = character.get(InventoryTrait)?.stacks ?? [];
        const wood = stacks.findIndex((stack) => stack?.item === Material.Wood);
        expect(findSlotGroup(character, wood)?.name).toBe("bag");
    });

    it("lands a pick made again on the tools slot the kit's left, 4, so the player takes it with its key", async () => {
        const { character, authority } = await joinNewcomer();
        removeItem(authority, character, { item: Tool.Pick, count: 1 });
        expect(readSlot(character, 3)).toBeNull();
        addItem(authority, character, { item: Tool.Pick, count: 1 });
        expect(readSlot(character, 3)).toBe(Tool.Pick);
    });

    it("loads a third saved weapon into the bag and the tools in their saved order, from a save of three weapon slots", async () => {
        const { night, character, player } = await joinNewcomer();
        const context = {
            world: night.world,
            player,
            target: character,
            entity: character,
            writer: requireAuthority(night.world),
        };
        bagSave.restore(context as never, {
            slots: [{ item: Material.Wood, count: 4 }],
            slotGroups: {
                [HotbarGroup.Weapons]: [
                    { item: WeaponId.Revolver, count: 1 },
                    { item: WeaponId.Rifle, count: 1 },
                    { item: WeaponId.SingleShotRifle, count: 1 },
                ],
                [HotbarGroup.Tools]: [
                    { item: Tool.Axe, count: 1 },
                    { item: hammerItem, count: 1 },
                    { item: Tool.Pick, count: 1 },
                ],
                [HotbarGroup.Heals]: [
                    { item: HealItem.Bandage, count: 5 },
                    null,
                    null,
                    null,
                ],
            },
            equipment: {},
        });
        night.step(1 / 60);
        expect(readSlot(character, 0)).toBe(WeaponId.Revolver);
        expect(readSlot(character, 1)).toBe(WeaponId.Rifle);
        expect([2, 3, 4].map((slot) => readSlot(character, slot))).toEqual([
            Tool.Axe,
            hammerItem,
            Tool.Pick,
        ]);
        expect(readSlot(character, healGroupFirstSlot)).toBe(HealItem.Bandage);
        const stacks = character.get(InventoryTrait)?.stacks ?? [];
        const third = stacks.findIndex(
            (stack) => stack?.item === WeaponId.SingleShotRifle,
        );
        expect(findSlotGroup(character, third)?.name).toBe("bag");
        expect(countItem(character, Material.Wood)).toBe(4);
    });

    it("keeps a saved third weapon in the free second slot where the save held two weapons apart", async () => {
        const { night, character, player } = await joinNewcomer();
        const context = {
            world: night.world,
            player,
            target: character,
            entity: character,
            writer: requireAuthority(night.world),
        };
        bagSave.restore(context as never, {
            slots: [],
            slotGroups: {
                [HotbarGroup.Weapons]: [
                    { item: WeaponId.Revolver, count: 1 },
                    null,
                    { item: WeaponId.Rifle, count: 1 },
                ],
            },
            equipment: {},
        });
        night.step(1 / 60);
        expect(readSlot(character, 0)).toBe(WeaponId.Revolver);
        expect(readSlot(character, 1)).toBe(WeaponId.Rifle);
    });

    it("joins a newcomer with the revolver drawn in the right hand, on 1", async () => {
        const { character } = await joinNewcomer();
        expect(readTrait(character, HotbarTrait)?.selectedHotbarSlot).toBe(0);
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(character.get(HeldWeaponsTrait)).toEqual([WeaponId.Revolver]);
    });

    it("arms the character with the gun in hand alone, and with none put away", async () => {
        const { night, character, player, authority } = await joinNewcomer();
        addItem(authority, character, { item: WeaponId.Rifle, count: 1 });
        night.step(1 / 60);
        expect(character.get(HeldWeaponsTrait)).toEqual([WeaponId.Revolver]);
        selectGun(night.world, { player, character }, WeaponId.Rifle);
        night.step(1 / 60);
        expect(character.get(ItemInHandTrait)?.right).toBe(WeaponId.Rifle);
        expect(character.get(HeldWeaponsTrait)).toEqual([WeaponId.Rifle]);
        selectGun(night.world, { player, character }, null);
        night.step(1 / 60);
        expect(character.get(HeldWeaponsTrait)).toEqual([]);
    });

    it("keeps every stack in the bag where a player drags it out of the window, as nothing is dropped", async () => {
        const { night, character, player } = await joinNewcomer();
        writeCommand(requireAuthority(night.world), player, {
            command: inventory.commands.drop,
            payload: { slot: 0, count: 1 },
            entity: character,
        });
        night.step(1 / 60);
        expect(readSlot(character, 0)).toBe(WeaponId.Revolver);
        expect(night.world.query(LootTrait)).toHaveLength(0);
    });
});
