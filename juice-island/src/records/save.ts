import { defineSave } from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import {
    mostStamps,
    readStamps,
    stampNameLength,
    writeStamps,
} from "./islandRecord";

/** A world's settings, set by its owner when making it. */
export const islandSettings = z.object({
    /** Whether a visitor places decorations on a public island; the
     *  visitor does where the world names none. */
    visitorsBuild: z.optional(z.boolean()),
});

/** The player's record: the player's passport stamps, which an older
 *  record has none of. Version 3 drops the plot upgrades a version 2
 *  record kept waiting, since the game sells none. */
export const playerState = defineSave({
    scopes: ["player"],
    version: 3,
    migrations: {
        2: (saved) => saved,
        3: ({ pending: _, ...saved }: { pending: unknown }) => saved,
    },
    schema: z.object({
        stamps: z.optional(
            z
                .array(
                    z.object({
                        world: z.string().check(z.maxLength(64)),
                        name: z.string().check(z.maxLength(stampNameLength)),
                        atSeconds: z.number(),
                    }),
                )
                .check(z.maxLength(mostStamps)),
        ),
    }),
    read: ({ player }) => ({ stamps: readStamps(player) }),
    restore: ({ writer, player }, saved) => {
        writeStamps(writer, player, saved.stamps ?? []);
    },
});
