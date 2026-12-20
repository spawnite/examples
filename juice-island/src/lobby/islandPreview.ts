import {
    addTrait,
    createQuery,
    defineKeyedSave,
    defineTrait,
    readEach,
    Reach,
    readTrait,
    type World,
} from "@spawnite/engine";
import { PieceTrait } from "@spawnite/engine/building";
import { CargoStoreTrait } from "@spawnite/engine/carrying";
import { z } from "@spawnite/schema";
import { palm } from "../land/building";
import { readBrand } from "../brand/brandRecord";
import { isPlotOpen } from "../juice/chain";
import { readJuicery, SocketTrait } from "../juice/stations";
import { isPressOpen, readIslandLevel } from "../juice/upgrades";
import { fullIslandLevel } from "../land/shores";
import { type Fruit, PlotCrop, plots, presses } from "../land/layout";
import { Palette } from "../brand/palettes";
import { pavilionStages, readPavilion } from "../juice/pavilion";

//  What the lobby draws of an island: which plots and presses stand, each
//  tree with its fruit and whether it bears, the pavilion's stage, and the
//  brand's colours. The island's room keeps it as a
//  keyed save of its world, which another island's room fetches for its
//  lobby, as Boom Beach draws each base on its map from a few numbers. It
//  holds no name and no text a player wrote, since any player whose lobby
//  lists the island reads it.

/** One tree a preview draws, by its socket in `layout.sockets`. */
const previewTree = z.object({
    socket: z.int().check(z.nonnegative()),
    fruit: z.enum([PlotCrop.Lime, PlotCrop.Orange, PlotCrop.Mango]),
    isBearing: z.boolean(),
});

/** The most placed palms a preview keeps, spread over the island's
 *  planting: with the ring palms that fill what they leave, a miniature
 *  draws 64, and nine islands' palms at most about 69,000 triangles of the
 *  phone's 200,000 at Low, where each already draws its far form. */
export const mostPreviewPalms = 64;

/** A placed palm's cell on the decoration grid, metres from the origin. */
const previewPalm = z.object({ x: z.int(), z: z.int() });

/** The shape a preview record keeps, which every load checks. */
export const previewSchema = z.object({
    /** The plots that stand, by their index in `layout.plots`. */
    plots: z.array(z.int().check(z.nonnegative())),
    /** The presses that stand, none at level 1. */
    presses: z.int().check(z.nonnegative()),
    trees: z.array(previewTree),
    /** The palms players placed, by their cell. */
    palms: z.array(previewPalm).check(z.maxLength(mostPreviewPalms)),
    /** The pavilion's stages built, from 0. */
    pavilion: z.int().check(z.nonnegative()),
    palette: z.enum(Palette),
    /** The island's level, whose shore the miniature draws. Left out in a
     *  record saved before it, which `readPreviewLevel` reads as the full
     *  island. */
    level: z.optional(z.int().check(z.gte(1), z.lte(fullIslandLevel))),
});

/** One tree of a preview. */
export interface PreviewTree {
    readonly socket: number;
    readonly fruit: Fruit;
    readonly isBearing: boolean;
}

/** One placed palm of a preview, by its cell. */
export interface PreviewPalm {
    readonly x: number;
    readonly z: number;
}

/** An island as the lobby draws it, as `previewSchema` keeps it. */
export interface IslandPreview {
    readonly plots: readonly number[];
    readonly presses: number;
    readonly trees: readonly PreviewTree[];
    readonly palms: readonly PreviewPalm[];
    readonly pavilion: number;
    readonly palette: Palette;
    readonly level?: number;
}

/** A fresh island's preview: its first plot, no press, no tree. */
export const freshIslandPreview: IslandPreview = {
    plots: plots.flatMap((plot, index) =>
        isPlotOpen(undefined, plot) ? [index] : [],
    ),
    //  A fresh island stands at level 1, whose fruit stand comes before
    //  the press.
    presses: 0,
    trees: [],
    palms: [],
    pavilion: 0,
    palette: Palette.Classic,
    level: 1,
};

/** The preview a key's entity holds while its room writes it: the room's
 *  alone, since a page reads another island's through its lobby's fetch
 *  and its own from its records. Each entity's starts as a copy of the
 *  fresh one, which a later write fills in place. */
export const IslandPreviewTrait = defineTrait(
    "islandPreview",
    {
        preview: (): IslandPreview => ({
            ...freshIslandPreview,
            plots: [...freshIslandPreview.plots],
            trees: [],
            palms: [],
        }),
    },
    { reach: Reach.Authority },
);

/** Each island's preview, one key in its world: `islandPreviews.for(world,
 *  islandPreviewKey)`. */
export const islandPreviews = defineKeyedSave({
    name: "island-preview",
    parent: "world",
    version: 1,
    schema: previewSchema,
    read: ({ entity }): z.infer<typeof previewSchema> => {
        const {
            plots: open,
            trees,
            palms,
            ...rest
        } = readTrait(entity, IslandPreviewTrait)?.preview ??
        freshIslandPreview;
        return {
            ...rest,
            plots: [...open],
            trees: trees.map((tree) => ({ ...tree })),
            palms: palms.map((placed) => ({ ...placed })),
        };
    },
    restore: ({ writer, entity }, saved) =>
        addTrait(writer, entity, IslandPreviewTrait, { preview: saved }),
});

/** The one key of each world's preview. */
export const islandPreviewKey = "preview";

const socketQuery = createQuery(SocketTrait);
const pieceQuery = createQuery(PieceTrait);

/** The island's preview, read from its own records: on its room, which
 *  keeps it, and on its page, whose lobby draws the island live. */
export function readIslandPreview(world: World): IslandPreview {
    const juicery = readJuicery(world);
    const trees: PreviewTree[] = [];
    readEach(world, socketQuery, ([socket], entity) => {
        if (socket.planted)
            trees.push({
                socket: socket.socket,
                fruit: socket.fruit,
                isBearing:
                    (readTrait(entity, CargoStoreTrait)?.items.length ?? 0) > 0,
            });
    });
    const palms: PreviewPalm[] = [];
    readEach(world, pieceQuery, ([piece]) => {
        if (!piece.isStored && piece.piece === palm.name)
            palms.push({ x: piece.x, z: piece.z });
    });
    return {
        plots: plots.flatMap((plot, index) =>
            isPlotOpen(juicery, plot) ? [index] : [],
        ),
        presses: presses.filter((_, index) => isPressOpen(juicery, index))
            .length,
        trees: trees.sort((first, second) => first.socket - second.socket),
        palms: spreadPalms(
            palms.sort(
                (first, second) => first.x - second.x || first.z - second.z,
            ),
        ),
        pavilion: Math.min(
            readPavilion(world)?.built ?? 0,
            pavilionStages.length,
        ),
        palette: readBrand(world)?.palette ?? Palette.Classic,
        level: readIslandLevel(juicery),
    };
}

/** The island's level as `preview` holds it. A record saved before it
 *  held one reads the full island, as every lobby drew it then, until its
 *  room writes the level it knows: what a record holds can name a lower
 *  level than its island's, and a placed palm would then stand in the sea. */
export function readPreviewLevel(preview: IslandPreview): number {
    return preview.level ?? fullIslandLevel;
}

/** At most `mostPreviewPalms` of `palms`, sorted by cell, taken at an even
 *  step through them, so an island planted past the limit keeps palms from
 *  its whole planting rather than its west side alone. */
function spreadPalms(palms: readonly PreviewPalm[]): PreviewPalm[] {
    if (palms.length <= mostPreviewPalms) return [...palms];
    return Array.from(
        { length: mostPreviewPalms },
        (_, index) =>
            palms[Math.floor((index * palms.length) / mostPreviewPalms)],
    );
}
