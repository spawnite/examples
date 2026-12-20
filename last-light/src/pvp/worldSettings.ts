import { z } from "@spawnite/schema";

//  A world's settings. Every world is PvE with its PvP zone, and no world
//  plays by its mode any more.

/** The settings a world is made with: a mode that nothing reads.
 *  ponytail: kept unread because the publish check refuses a version that
 *  drops a declared setting while any world row of the game exists, whatever
 *  the rows store. It can go when the game has no world rows, or when the
 *  check lets an unstored field go. */
export const worldSettings = z.object({
    mode: z._default(z.enum(["pve", "pvp"]), "pve"),
});
