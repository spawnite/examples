import {
    addOrSetTrait,
    defineSave,
    defineTrait,
    Reach,
    type Authority,
    type Entity,
    type JoinStep,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";

//  The purse: a player's banked embers in a world, a number on the player
//  and never an item, so nothing drops it and a knockout keeps it. Every
//  price, the fuel and the stake spend from it and from the embers carried
//  in the bag, through the materials' door (`materials.ts`). The carried
//  embers are an ordinary stack, which the player moves here by hand in a
//  light that banks (`banking.ts`).

/** On a player, that player's page and the room alone: the embers the
 *  player has banked in this world. */
export const PurseTrait = defineTrait(
    "purse",
    {
        embers: 0,
        /** The embers of every haul the player has banked in this world,
         *  spent or not: the first says the rule on the HUD, and the
         *  first trip's card counts them. */
        banked: 0,
    },
    { reach: Reach.Owner },
);

/** The embers in `player`'s purse. */
export const readPurse = (player: Entity): number =>
    player.get(PurseTrait)?.embers ?? 0;

/** The embers of every haul `player` has banked in this world. */
export const readBanked = (player: Entity): number =>
    player.get(PurseTrait)?.banked ?? 0;

function writePurse(
    writer: Authority | JoinStep,
    player: Entity,
    purse: { embers: number; banked: number },
) {
    addOrSetTrait(writer, player, PurseTrait, purse);
}

/** Puts `embers` in `player`'s purse. */
export function addToPurse(
    writer: Authority | JoinStep,
    player: Entity,
    embers: number,
) {
    if (embers > 0)
        writePurse(writer, player, {
            embers: readPurse(player) + embers,
            banked: readBanked(player),
        });
}

/** Puts a haul of `embers` in `player`'s purse, and answers whether it is
 *  the first the player banked in this world. */
export function bankIntoPurse(
    writer: Authority,
    player: Entity,
    embers: number,
): boolean {
    const isFirst = readBanked(player) === 0;
    writePurse(writer, player, {
        embers: readPurse(player) + embers,
        banked: readBanked(player) + embers,
    });
    return isFirst;
}

/** Takes `embers` from `player`'s purse; false, taking nothing, where it
 *  holds too few. */
export function takeFromPurse(
    writer: Authority,
    player: Entity,
    embers: number,
): boolean {
    const held = readPurse(player);
    if (held < embers) return false;
    if (embers > 0)
        writePurse(writer, player, {
            embers: held - embers,
            banked: readBanked(player),
        });
    return true;
}

/** The purse in the player's record in each world, so one world's embers
 *  never reach another's prices. The gathering lists it among its saves. */
export const purseSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({
        embers: z.int().check(z.nonnegative()),
        banked: z.optional(z.int().check(z.nonnegative())),
    }),
    read: ({ player }) => ({
        embers: readPurse(player),
        banked: readBanked(player),
    }),
    restore: ({ player, writer }, { embers, banked = 0 }) => {
        if (embers > 0 || banked > 0)
            writePurse(writer, player, { embers, banked });
    },
});
