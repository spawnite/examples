// The tower, ring, and road post mark a site from a distance.
import type { DetailLevel } from "@spawnite/engine";

/** Metres from the camera within which a yard's taller piece draws, such
 *  as the hut, the cart or the lean-to. Each can hide a crouching
 *  character, so it draws whole far past the room's 60 m interest
 *  radius, where a page holds no other player, and the engine culls it
 *  at once rather than dithering it; a hut 2.1 m tall stands about 6 px
 *  at 1080p here, where it comes and goes. */
export const pieceReach = 350;

/** Metres from the camera within which a yard's bead of light draws: the
 *  fire pit's ember, 0.44 m across, stands 2 px at 1080p here, and the
 *  hut lantern's glass under 1 px, whose glow sprite keeps the point. */
export const beadReach = 200;

/** The valley snag that carries the cache's cloth. */
export const cacheMarkerModel = "spruce-valley-a-v2-snag";

/** Each file a yard draws and its reach in metres, or `null` where it
 *  draws at any distance as part of what marks the place. */
export const yardReaches = {
    //  What marks the place: the tower and its lamp's cab, the palisade
    //  ring with its gate, and the road post's lit lantern.
    watchpost: null,
    "watchpost-palisade": null,
    "watchpost-gate": null,
    "road-post": null,
    //  The pieces that can hide a crouching character.
    "watchpost-hut": pieceReach,
    "camp-cart": pieceReach,
    "camp-lean-to": pieceReach,
    "log-fallen": pieceReach,
    "rock-painted-b": pieceReach,
    "working-hoist": pieceReach,
    // A stump can hide a crouching character from downhill.
    "stump-cut": pieceReach,
    "rock-painted-e": pieceReach,
    [cacheMarkerModel]: pieceReach,
    // The pit marks the yard at the same reach as the taller modules.
    "watchpost-fire": pieceReach,
    //  The camp's woodpile, crate and barrel can hide a crouching
    //  character. Its bedrolls and sacks draw as far, as the camp's own.
    "watchpost-woodpile": pieceReach,
    "watchpost-crate": pieceReach,
    "watchpost-barrel": pieceReach,
    "watchpost-bedroll": pieceReach,
    "cargo-sack": pieceReach,
    "pack-rucksack": pieceReach,
    "home-chest": pieceReach,
} as const satisfies Partial<
    Record<keyof typeof import("../models.json"), number | null>
>;

/** A file a yard may draw: one the reach table names, so a prop added
 *  with no reach fails to compile where it is declared. */
export type YardModelId = keyof typeof yardReaches;

/** Metres within which `model`'s copies in a yard draw, or `undefined`
 *  where they draw at any distance. A file the table leaves out fails the
 *  typecheck, and is refused where a cast slips one past it, so a new prop
 *  takes its reach where it is added. */
export function readYardReach(model: YardModelId): number | undefined {
    const reach = (yardReaches as Partial<Record<string, number | null>>)[
        model
    ];
    if (reach === undefined)
        throw new Error(
            `The yards draw "${model}" with no reach: add it to yardReaches in src/landmarks/yardReach.ts.`,
        );
    return reach ?? undefined;
}

/** The files a yard draws plainer from a distance: each one's far level,
 *  the same outline in a tenth or so of its triangles and the same one
 *  material, and the metres from which a copy draws it. Each swaps past
 *  where the room still keeps a character a page holds, 1.4 times
 *  `interestRadius`, its hold on the way in, its fade at a sprint, the
 *  knocked-out camera and the run's own length included, so a far level
 *  never stands between two characters that can see each other. The tower's is
 *  where its far braces stop reading cleaner than the near ones', both
 *  under a pixel wide at 3440 by 1440. */
export const yardLevels: Partial<Record<YardModelId, DetailLevel[]>> = {
    watchpost: [{ model: "watchpost-far", distance: 200 }],
    "watchpost-palisade": [{ model: "watchpost-palisade-far", distance: 105 }],
};

/** `model`'s far levels in a yard, or `undefined` where it has none. */
export function readYardLevels(model: YardModelId): DetailLevel[] | undefined {
    return yardLevels[model];
}
