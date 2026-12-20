import type {
    HotbarOptions,
    SlotGroupOptions,
    StartingItem,
} from "@spawnite/engine/inventory";
import { handTag, Tool } from "../gathering/resources";
import { hammerItem } from "../home/materials";
import { WeaponId, weaponTag } from "../weapons/arms";
import { healTag, maxHealSlots, readHealSlots } from "../deep/heals";

//  Last Light's hotbar on the engine's slot groups: Arc Raiders' two weapon
//  slots and a tools group of 3, then a heal group of up to 4, before a bag
//  of 24. Tune the slot counts together with the starting items.

/** A hotbar group, by the name the bag's record keeps it under. */
export enum HotbarGroup {
    /** The two guns, on 1 and 2, which the wheel cycles. */
    Weapons = "weapons",
    /** The axe, the pick and the hammer, on 3 to 5. */
    Tools = "tools",
    /** The bandages and the tonics, taken in hand by quick use. */
    Heals = "heals",
}

/** The two hotbar groups and the heal group, filled first, so a gun or a
 *  tool lands on the hotbar, a heal on the belt, and wood, ore and
 *  rounds in the bag. The heal group is off the hotbar: quick use takes a
 *  heal in hand from wherever the bag holds it (`quickUse/`). It opens
 *  two slots, and the group's level opens the rest (`deep/healSlots.ts`).
 *  An older bag loads with its heals in the bag group, where they work as
 *  they do on the belt. A bag saved with three weapon slots loads its third
 *  weapon into the free weapon slot or else the bag. */
export const slotGroups: readonly SlotGroupOptions[] = [
    {
        name: HotbarGroup.Weapons,
        slots: 2,
        accepts: weaponTag,
        hotbar: true,
        displayName: "Weapons",
    },
    {
        name: HotbarGroup.Tools,
        slots: 3,
        accepts: handTag,
        hotbar: true,
        displayName: "Tools",
    },
    {
        name: HotbarGroup.Heals,
        slots: maxHealSlots,
        accepts: healTag,
        unlockedSlots: readHealSlots(1),
        displayName: "Heals",
    },
];

/** The bag slot the heal group starts at, after the hotbar's 5. */
export const healGroupFirstSlot = 5;

/** The hotbar's options: the wheel cycles the weapons alone, as Arc
 *  Raiders' does. A keeper joins and stands again with 1 drawn, the start
 *  revolver, as Arc Raiders and Hunt: Showdown spawn the player with the
 *  weapon out. The game's own trigger fires a gun and the
 *  hammer's own click builds, so a click uses nothing, and the game draws
 *  its own held weapons and tools. */
export const hotbar: HotbarOptions = {
    wheel: [HotbarGroup.Weapons],
    initialHotbarSlot: 0,
    clickToUse: false,
    drawInHand: false,
};

/** The bag group's slots beside the hotbar's 5 and the heals' 4, as
 *  Rust's main of 24 sits beside its belt of 6: an estimate for the
 *  balance pass. */
export const bagSlots = 24;

/** What a new character starts with, by group and place: the single-action
 *  revolver on 1, loaded with its plain rounds, which never run out
 *  (N1-08), the axe on 3, the pick on 4 and the hammer on 5, the design's
 *  level-1 kit. The rifle and the crafted rounds come from the bench. */
export const startingItems: readonly StartingItem[] = [
    {
        item: WeaponId.Revolver,
        count: 1,
        group: HotbarGroup.Weapons,
        groupSlot: 0,
    },
    { item: Tool.Axe, count: 1, group: HotbarGroup.Tools, groupSlot: 0 },
    { item: Tool.Pick, count: 1, group: HotbarGroup.Tools, groupSlot: 1 },
    { item: hammerItem, count: 1, group: HotbarGroup.Tools, groupSlot: 2 },
];
