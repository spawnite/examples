import {
    addOrSetTrait,
    defineSave,
    defineTrait,
    editList,
    findCharacter,
    readPlayers,
    Reach,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type JoinStep,
} from "@spawnite/engine/core";
import { InventoryTrait } from "@spawnite/engine/inventory";
import { z } from "@spawnite/schema";
import { scaleStoredCount } from "./unitScale";

//  The player's bag is the inventory's own save, which the game cannot
//  give a step, so the bag a record kept before the materials took their
//  units is scaled once here, on the first step its character stands
//  after the join, and the player's record keeps that it was. The stash's
//  save, which every player's record in a world holds beside the bag,
//  marks that the player came back with a record: a new player's bag is
//  never scaled, whatever it holds by the first step.

/** Whether the player's bag in this world holds each material in its
 *  unit, and whether the player joined with a record of this world. */
export const BagUnitsTrait = defineTrait(
    "bagUnits",
    { isScaled: false, hasRecord: false },
    { reach: Reach.Authority },
);

/** That the player's bag holds its materials in their units, per world
 *  beside the bag. A record from before it has none, so its bag is
 *  scaled once. */
export const bagUnitsSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({ isScaled: z.boolean() }),
    read: ({ player }) => ({
        isScaled: player.get(BagUnitsTrait)?.isScaled ?? false,
    }),
    restore: ({ writer, player }, saved) =>
        addOrSetTrait(writer, player, BagUnitsTrait, {
            isScaled: saved.isScaled,
            hasRecord: player.get(BagUnitsTrait)?.hasRecord ?? false,
        }),
});

/** Marks that `player` joined with a record of this world, from a save
 *  every such record holds, so `scaleOldBags` scales a bag with no mark
 *  of its own. */
export function markBagRecord(writer: Authority | JoinStep, player: Entity) {
    addOrSetTrait(writer, player, BagUnitsTrait, {
        isScaled: player.get(BagUnitsTrait)?.isScaled ?? false,
        hasRecord: true,
    });
}

/** Whether `player`'s bag already holds its materials in their units, so
 *  a count in the units may go into it without the once-only scaling
 *  multiplying it again. */
export function isBagInUnits(player: Entity | null): boolean {
    return player?.get(BagUnitsTrait)?.isScaled === true;
}

/** Scales once the bag of each player whose record kept it before the
 *  units, once the player's character stands, and marks a new player's
 *  bag as in its units. */
export function scaleOldBags(step: AuthoritativeStep) {
    for (const player of readPlayers(step.world)) {
        const units = player.get(BagUnitsTrait);
        if (units?.isScaled) continue;
        const character = findCharacter(step.world, player);
        const stacks = character?.get(InventoryTrait)?.stacks;
        if (!character || !stacks) continue;
        //  ponytail: bags saved before the stash save are not rescaled.
        //  A restore hook on the inventory would distinguish them.
        if (units?.hasRecord) {
            const edit = editList(
                step,
                character,
                InventoryTrait.fields.stacks,
            );
            for (const [slot, stack] of stacks.entries()) {
                if (!stack) continue;
                const count = scaleStoredCount(stack.item, stack.count);
                if (count !== stack.count) edit.set(slot, { ...stack, count });
            }
        }
        addOrSetTrait(step, player, BagUnitsTrait, {
            isScaled: true,
            hasRecord: units?.hasRecord ?? false,
        });
    }
}
