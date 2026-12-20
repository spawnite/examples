import { scaleStoredBag } from "./unitScale";
import { markBagRecord } from "./bagUnits";
import {
    addRecordEntity,
    createQuery,
    defineSave,
    defineTrait,
    destroy,
    findCharacterPlayer,
    findOwner,
    InteractedEvent,
    readEach,
    readEvents,
    Reach,
    setOwner,
    spawn,
    type AuthoritativeStep,
    type Entity,
    type JoinStep,
    type PlayerEntity,
    setTrait,
    type World,
} from "@spawnite/engine/core";
import { PluginSaveKey, pluginSaveSchemas, z } from "@spawnite/schema";
import {
    addInventory,
    bagSave,
    openStorage,
    restoreInventory,
} from "@spawnite/engine/inventory";
import { pinePosition } from "../lantern/claims";
import { pineYardSpot } from "../pine/bossRules";
import { OpenRefusal, tellOpenRefused } from "../inventory/openRefused";
import { dropRetiredRounds } from "../weapons/arms";
import { dropRetiredItems } from "./kinds";

//  The stash: a chest at the spawn's home and one at the Pine, which every
//  player opens for a bag of their own, so a run into the Deep ends with a
//  deposit. Each player's stash is an entity of its own with the engine's
//  inventory, owned by the player, so a room streams its bag to that player
//  alone. The player's record in the world keeps it through `stashSave`,
//  apart from the character's bag, so what a player stores in one world
//  stays in that world while the bag goes everywhere.

/** Slots a stash holds: 24, the design page's stash row. */
export const stashSlots = 24;

/** Where the chests stand. At home: against the back wall of the home the
 *  forest edge places beside the pool, 6.8 m east of the spawn and 3.3 m
 *  north, a stand-in for each player's home lantern until homes bind. At
 *  the Pine: on the plaza opposite the bell, past the Warden's body where
 *  it strikes the tree. */
export const stashChestPositions = {
    home: { x: 6.8, z: -3.3 },
    pine: { x: pinePosition.x, z: pinePosition.z - pineYardSpot },
} as const;

/** Metres a body opens the chest within. */
export const stashReach = 2.5;

/** On each player's stash. Its reach is the owner's, so a page holds its
 *  own player's stash alone. */
export const StashTrait = defineTrait(
    "stash",
    {
        /** Whether the player has opened the stash at the Pine in this
         *  world, the starter chain's last step (B-29). */
        hasOpenedAtPine: false,
    },
    { reach: Reach.Owner },
);

/** Where a stash's chest stands: at the spawn's home, at the Pine, or
 *  at a road post. */
export type StashChestPlace = keyof typeof stashChestPositions | "road-post";

/** On the chest a scene places, which every player opens, and where it
 *  stands, which the starter chain's Pine step reads. */
export const StashChestTrait = defineTrait("stashChest", {
    place: "home",
});

/** Makes `player`'s stash, empty, as the player joins: the player's
 *  record in the world then restores its bag through `stashSave`. */
export function spawnStash(step: JoinStep, player: PlayerEntity) {
    const stash = spawn(step, { traits: [StashTrait] });
    addInventory(step, stash, stashSlots);
    setOwner(step, stash, player);
    //  The player's record in the world keeps it, as `stashSave` is, so
    //  its save's read may reach it.
    addRecordEntity(step, player, stash, { perWorld: true });
    return stash;
}

const stashes = createQuery(StashTrait);

/** `player`'s own stash, or null. */
export function findStash(world: World, player: Entity): Entity | null {
    let found: Entity | null = null;
    readEach(world, stashes, (_traits, stash) => {
        if (!found && findOwner(world, stash) === player) found = stash;
    });
    return found;
}

/** Takes away each stash whose player has left, a step after the leave,
 *  once the player's record has kept it. */
export function reapStashes(step: AuthoritativeStep) {
    left.length = 0;
    readEach(step.world, stashes, (_traits, stash) => {
        if (!findOwner(step.world, stash)) left.push(stash);
    });
    for (const stash of left) destroy(step, stash);
}

//  Scratch, written in place each step.
const left: Entity[] = [];

/** The stash's bag in the player's record in the world, kept as the
 *  inventory's own bag save keeps a bag, its versions and its stacks set
 *  aside for items no longer registered included. Per world, so what a
 *  player stores in one world stays in that world, as the design page's
 *  stash row sets it. */
export const stashSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: bagSave.version + 1,
    migrations: {
        ...bagSave.migrations,
        //  The bag's versions, then the step that scales a stash kept before
        //  each material took its unit.
        [bagSave.version + 1]: scaleStoredBag,
    },
    //  The engine's bag, and the game's own flag beside it: left out of a
    //  record kept before it, which reads as never opened.
    schema: z.extend(pluginSaveSchemas[PluginSaveKey.Bag].schema, {
        hasOpenedAtPine: z.optional(z.boolean()),
    }),
    read: (context) => {
        //  Among what the player's record keeps: a pass over every stash
        //  would read other players', which a player's read may not.
        const stash = context.entities.find((entity) => entity.has(StashTrait));
        if (!stash)
            throw new Error(
                "The player's stash was gone at a save's read: it is made as the player joins and goes a step after the leave.",
            );
        return {
            ...bagSave.read({ ...context, target: stash }),
            hasOpenedAtPine: stash.get(StashTrait)?.hasOpenedAtPine ?? false,
        };
    },
    restore: ({ world, writer, player }, saved) => {
        //  Every record of the player in this world holds the stash, so
        //  the player's bag came back from a record too.
        markBagRecord(writer, player);
        const stash = findStash(world, player);
        if (!stash) return;
        //  As the bag save restores a bag: a stack of an item no longer
        //  registered is set aside, where the read above finds it. The
        //  retired rounds and items are left out as nothing.
        const slots = dropRetiredItems(dropRetiredRounds(saved.slots));
        //  A stash saved larger keeps every slot up to its last stack.
        let held = slots.length;
        while (held > 0 && !slots[held - 1]) held--;
        const size = Math.max(stashSlots, held);
        restoreInventory(writer, stash, slots.slice(0, size));
        addInventory(writer, stash, size);
        setTrait(writer, stash, StashTrait, {
            hasOpenedAtPine: saved.hasOpenedAtPine ?? false,
        });
    },
});

/** Opens each player's own stash, a bag with no place in the world, at
 *  the stash chest the player's character pressed E on: the session
 *  stands while the character stays within the chest's reach. */
export function openPressedStashChests(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        if (!entity?.has(StashChestTrait) || !record.by) continue;
        const player = findCharacterPlayer(step.world, record.by);
        const stash = player && findStash(step.world, player);
        if (!stash) continue;
        if (!openStorage(step, record.by, stash, { at: entity })) {
            tellOpenRefused(step, entity, {
                by: record.by,
                reason: OpenRefusal.OutOfRange,
            });
            continue;
        }
        if (
            entity.get(StashChestTrait)?.place === "pine" &&
            !stash.get(StashTrait)?.hasOpenedAtPine
        )
            setTrait(step, stash, StashTrait, { hasOpenedAtPine: true });
    }
}
