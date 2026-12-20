import type { CanopyOptions, MapCanopy } from "@spawnite/engine";
import type { BiomeGround, CanopyCrown, CanopyRead, StandTree } from "./biome";
import type { Clearing } from "../gathering/clearing";
import type { CanopyKept, CanopyTexelsResult } from "./canopyTexels";

//  The forest's canopy is drawn on a page alone, from the trees the
//  dressing plants on both ends. The page's entry, `src/app/app.tsx`, fills
//  this slot as it loads; a room loads the scene alone, never that module,
//  so its slot stays empty and it builds no canopy, as the engine's page
//  slots keep a page's drawing out of a room. ponytail: use a game slot until the engine
//  exposes a page slot.

/** A tree whose crown the canopy reads: its map point and height. */
export type CanopyTree = Pick<StandTree, "x" | "z" | "height">;

/** What the canopy is written from: the dressing's planting. */
export interface CanopySource {
    ground: Pick<BiomeGround, "readHeight">;
    /** Whether a map point stands out of the lake. */
    isDry: (x: number, z: number) => boolean;
    /** Every tree whose crown the canopy reads, the stand's first. */
    trees: readonly CanopyTree[];
    /** Each tree's crown, in `trees`' order. */
    crowns: readonly CanopyCrown[];
    /** The index of the first young tree in `trees`, past the stand. */
    youngFrom: number;
    /** The index past the last young tree a home's land clears: the
     *  regeneration's, the bowl's pines' and the thickets', which the
     *  dressing draws as regeneration. */
    youngTo: number;
    /** Half the metres the floor's cover spans along each side. */
    half: number;
    /** The floor's cover from those crowns and then the clearing's, as
     *  `createCanopy` sums them over `half`: a felled crown's cells are
     *  summed again from the crowns over them, in the same order. */
    readFloorCanopy: CanopyRead;
}

/** A felled tree of the stand, whose crown leaves the canopy until it
 *  stands again: its map point. */
export type FelledTree = Pick<CanopyTree, "x" | "z">;

/** The forest's canopy, which only a page draws: what the scene hands its
 *  Landscape, how the dressing writes it, and how a felled tree's crown
 *  leaves it. */
export interface ForestCanopy {
    /** The canopy the Landscape lights by and the map bakes from. */
    options: CanopyOptions & MapCanopy;
    /** Writes the whole canopy from a planting, the trees at `felled`
     *  and the young trees on `clearings` left out. */
    write: (
        source: CanopySource,
        felled: readonly FelledTree[],
        clearings?: readonly Clearing[],
    ) => void;
    /** Shows a canopy a worker wrote from the planting `kept`, the trees
     *  at `felled` and the young trees on `clearings` left out. */
    install: (
        written: CanopyTexelsResult,
        kept: CanopyKept,
        felled: readonly FelledTree[],
        clearings?: readonly Clearing[],
    ) => void;
    /** Leaves the trees at `felled` and the young trees on `clearings`
     *  out of the canopy and puts back those no longer out, writing only
     *  the texels over them and handing them to the renderer as the
     *  texture's update ranges. */
    setFelled: (
        felled: readonly FelledTree[],
        clearings?: readonly Clearing[],
    ) => void;
    /** Writes again the texels over up to `maxCones` of the crowns a
     *  change since the canopy's last whole write left out or put back. */
    bakeQueued: (maxCones: number) => void;
}

let filled: ForestCanopy | undefined;
/** The dressing's last planting, kept on a development page alone, so a
 *  hot update's canopy, which the dressing does not plant again, is
 *  written from it at once. */
let lastPlanting:
    | { source: CanopySource }
    | { written: CanopyTexelsResult; kept: CanopyKept }
    | undefined;
/** The felled trees as the gathering last handed them over, which a
 *  planting written after reads, such as a save's spent trees. */
let felledTrees: readonly FelledTree[] = [];
/** The homes' lands as the dressing last handed them over. */
let canopyClearings: readonly Clearing[] = [];

/** The page's canopy, or undefined in a room, which loads no page entry. */
export function findForestCanopy(): ForestCanopy | undefined {
    return filled;
}

/** Fills the slot with the page's canopy, as the page's entry loads. A
 *  later fill, a hot update's, replaces it and is written from the last
 *  planting. */
export function fillForestCanopy(canopy: ForestCanopy): void {
    filled = canopy;
    if (!lastPlanting) return;
    if ("source" in lastPlanting)
        canopy.write(lastPlanting.source, felledTrees, canopyClearings);
    else
        canopy.install(
            {
                ...lastPlanting.written,
                texels: lastPlanting.written.texels.slice(),
            },
            lastPlanting.kept,
            felledTrees,
            canopyClearings,
        );
}

/** Writes the page's canopy from the dressing's planting. A room, whose
 *  slot stays empty, writes and keeps nothing. */
export function writeForestCanopy(source: CanopySource): void {
    if (!filled) return;
    if (import.meta.env.DEV) lastPlanting = { source };
    filled.write(source, felledTrees, canopyClearings);
}

/** Shows the canopy the forest's worker wrote from the planting `kept`. A
 *  room, whose slot stays empty, shows and keeps nothing. */
export function installForestCanopy(
    written: CanopyTexelsResult,
    kept: CanopyKept,
): void {
    if (!filled) return;
    //  A copy of the texels for a hot update's canopy, since a fell writes
    //  into the ones the texture shows.
    if (import.meta.env.DEV)
        lastPlanting = {
            written: { ...written, texels: written.texels.slice() },
            kept,
        };
    filled.install(written, kept, felledTrees, canopyClearings);
}

/** Leaves the felled trees of the stand out of the page's canopy until
 *  they stand again, handing the renderer the texels over each. A room,
 *  whose slot stays empty, keeps nothing. */
export function setFelledCanopy(felled: readonly FelledTree[]): void {
    if (!filled) return;
    felledTrees = felled;
    filled.setFelled(felled, canopyClearings);
}

/** Writes again the texels over up to `maxCones` crowns a fell or a land
 *  changed, a few a frame. A room keeps nothing. */
export function bakeFelledCanopy(maxCones: number): void {
    filled?.bakeQueued(maxCones);
}

/** Leaves the young trees on the homes' `clearings` out of the page's
 *  canopy while the homes stand. A room keeps nothing. */
export function setCanopyClearings(clearings: readonly Clearing[]): void {
    if (!filled) return;
    canopyClearings = clearings;
    filled.setFelled(felledTrees, clearings);
}
