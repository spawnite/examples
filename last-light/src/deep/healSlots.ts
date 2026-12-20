import {
    ControlledTrait,
    createAdded,
    createChanged,
    createQuery,
    findCharacterPlayer,
    Or,
    readEach,
    readPlayerId,
    With,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    findSlotGroup,
    InventoryTrait,
    moveStack,
    setUnlockedSlots,
    SlotGroupsTrait,
} from "@spawnite/engine/inventory";
import { GroupTrait } from "../group/group";
import { healGroupFirstSlot, HotbarGroup } from "../inventory/hotbar";
import { maxHealSlots, readHealSlots } from "./heals";

//  The heal group's unlocked slots follow the player's group's level, as
//  Arc Raiders' augments give and take slots: two, three from level 6 and
//  four from level 10. It runs before the engine marks a new character in
//  play, so a character that joins at level 10 takes its four slots before
//  its saved heals are laid out. A slot that still holds a stack stays open
//  until it is emptied, since the engine refuses to lock a filled slot in
//  play. A stack past the level's slots first moves down into an empty one
//  below, so no open slot past the level's count stands empty. A restore
//  takes the same rule as a live fall: a save's stacks laid in slots the
//  level keeps locked pack down, and those that find no gap open again.

const keepers = createQuery(InventoryTrait, ControlledTrait);
const groups = createQuery(GroupTrait);
const Added = createAdded();
const Changed = createChanged();
//  The keepers whose bag, slot groups or control was written, or that
//  became keepers, since the last pass: the engine marks every write of a
//  trait, so this is the one place each says it changed. A character
//  changes player only by a join, which adds it, or by a control, which
//  writes `ControlledTrait`; a room that makes a player's entity again
//  keeps the player's id, and so the level.
const writtenKeepers = createQuery(
    Or(
        Added(InventoryTrait),
        Added(ControlledTrait),
        Added(SlotGroupsTrait),
        Changed(InventoryTrait),
        Changed(ControlledTrait),
        Changed(SlotGroupsTrait),
    ),
    With(InventoryTrait, ControlledTrait),
);
//  Each world's group levels by member at its last pass.
const lastLevels = new WeakMap<World, Map<string, number>>();

/** Moves each heal stack past `wanted` slots, open or locked, down into
 *  an empty slot below it, so the slots left open past `wanted` hold
 *  stacks and none is empty for a new stack to land in. */
function packHealSlots(
    step: AuthoritativeStep,
    character: Entity,
    group: { firstSlot: number },
    wanted: number,
) {
    const stacks = () => character.get(InventoryTrait)?.stacks ?? [];
    for (let place = maxHealSlots - 1; place >= wanted; place--) {
        if (!stacks()[group.firstSlot + place]) continue;
        for (let empty = 0; empty < place; empty++)
            if (!stacks()[group.firstSlot + empty]) {
                moveStack(step, character, {
                    from: group.firstSlot + place,
                    to: group.firstSlot + empty,
                });
                break;
            }
    }
}

/** The heal slots `group` keeps open for `wanted`: past it, up to the
 *  last slot, open or locked, that still holds a stack. */
function readOpenCount(
    character: Entity,
    group: { firstSlot: number },
    wanted: number,
) {
    const stacks = character.get(InventoryTrait)?.stacks ?? [];
    for (let place = maxHealSlots - 1; place >= wanted; place--)
        if (stacks[group.firstSlot + place]) return place + 1;
    return wanted;
}

/** Sets each player's character's heal slots from the group's level,
 *  writing only a change. A keeper's slots follow from its bag, its slot
 *  groups, its player and that player's group's level alone, so a pass
 *  settles every keeper where any member's level changed, a world's first
 *  pass included, and otherwise only the keepers `writtenKeepers` names:
 *  the same writes as a pass over all. */
export function keepHealSlots(step: AuthoritativeStep) {
    const world = step.world;
    const levels = readLevels(world);
    const last = lastLevels.get(world);
    lastLevels.set(world, levels);
    const keep = (_: unknown, character: Entity) =>
        keepKeeperHealSlots(step, character, levels);
    if (last && isSameLevels(last, levels)) {
        readEach(world, writtenKeepers, keep);
        return;
    }
    //  Read so the next pass's window starts here.
    readEach(world, writtenKeepers, () => undefined);
    keepEveryHealSlot(step, levels);
}

/** Sets every keeper's heal slots from `levels`, its player's group's
 *  level by member, writing only a change: the pass `keepHealSlots` runs
 *  where a level changed, and the whole recompute its skips match. */
export function keepEveryHealSlot(
    step: AuthoritativeStep,
    levels: ReadonlyMap<string, number> = readLevels(step.world),
) {
    readEach(step.world, keepers, (_, character) =>
        keepKeeperHealSlots(step, character, levels),
    );
}

/** Each group member's group's level, by player id. */
function readLevels(world: World) {
    const levels = new Map<string, number>();
    readEach(world, groups, ([group]) => {
        for (const member of group.members) levels.set(member, group.level);
    });
    return levels;
}

/** Whether two passes' levels by member match. */
function isSameLevels(
    last: ReadonlyMap<string, number>,
    levels: ReadonlyMap<string, number>,
) {
    if (last.size !== levels.size) return false;
    for (const [member, level] of levels)
        if (last.get(member) !== level) return false;
    return true;
}

/** Sets `character`'s heal slots from its player's group's level in
 *  `levels`, writing only a change. */
function keepKeeperHealSlots(
    step: AuthoritativeStep,
    character: Entity,
    levels: ReadonlyMap<string, number>,
) {
    const player = findCharacterPlayer(step.world, character);
    if (!player) return;
    const group = findSlotGroup(character, healGroupFirstSlot);
    if (group?.name !== HotbarGroup.Heals) return;
    const wanted = readHealSlots(levels.get(readPlayerId(player)) ?? 0);
    //  Open every slot a stack lies in first, since a stack moves only
    //  into an open slot, then pack, then close what packing emptied:
    //  one step settles a restore.
    const reached = readOpenCount(character, group, wanted);
    let open = group.unlockedSlots;
    if (reached === wanted && open === wanted) return;
    if (open < reached) {
        setUnlockedSlots(step, character, {
            group: HotbarGroup.Heals,
            count: reached,
        });
        open = reached;
    }
    packHealSlots(step, character, group, wanted);
    const count = readOpenCount(character, group, wanted);
    if (open === count) return;
    setUnlockedSlots(step, character, { group: HotbarGroup.Heals, count });
}
