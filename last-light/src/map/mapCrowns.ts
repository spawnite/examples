import type { MapImage } from "@spawnite/engine";
import { measureLength } from "@spawnite/engine";
import { MathUtils } from "three";
import { findForestCanopy } from "../forest/forestCanopy";

//  The forest's crowns on the map: one soft dark disc a trunk, lit on its
//  north-west side as the hills are, as Enshrouded and Rust draw their
//  trees from above. A wood then reads as trees at every zoom, where an
//  average of the canopy drew a dense one as one dark mass a player took
//  for water. The whole valley's picture and the sharper ground round the
//  home both draw them.

/** A crown as the canopy lists it. */
export interface Crown {
    readonly center: readonly [x: number, z: number];
    readonly radius: number;
}

/** Metres a crown's radius is at least to draw: a young tree's speck would
 *  be a pixel or two. */
export const leastCrown = 1.2;
/** The share of its own green a crown draws, and how far its lit and its
 *  shaded side stand from its middle's light. */
const crownShare = 0.82;
const crownRelief = 0.16;
/** The share of its radius a crown's disc is whole within. */
const crownCore = 0.5;

/** Each pixel's cover by its closest crown, 0 to 255, and that crown's
 *  light there, 128 its middle's, over a picture's bounds. */
export interface CrownMask {
    width: number;
    height: number;
    bounds: MapImage["bounds"];
    pixelsPerMetre: number;
    covers: Uint8Array;
    lights: Uint8Array;
}

/** The canopy's crowns, none before the forest is planted. */
export function readCrowns(): readonly Crown[] {
    const options = findForestCanopy()?.options as
        { crowns?: readonly Crown[] } | undefined;
    return options?.crowns ?? [];
}

/** An empty mask of `width` by `height` pixels over `bounds`. */
export function createCrownMask({
    width,
    height,
    bounds,
}: Pick<CrownMask, "width" | "height" | "bounds">): CrownMask {
    return {
        width,
        height,
        bounds,
        pixelsPerMetre: width / (bounds.maxX - bounds.minX),
        covers: new Uint8Array(width * height),
        lights: new Uint8Array(width * height),
    };
}

/** Whether `crown` draws on `mask`: large enough, and over its bounds. */
export function isCrownOn(mask: CrownMask, { center, radius }: Crown) {
    const { bounds } = mask;
    return (
        radius >= leastCrown &&
        center[0] + radius > bounds.minX &&
        center[0] - radius < bounds.maxX &&
        center[1] + radius > bounds.minZ &&
        center[1] - radius < bounds.maxZ
    );
}

/** Draws one crown into `mask`: whole at its core, soft to its edge, and
 *  lit on its north-west side. */
export function drawCrown(mask: CrownMask, { center, radius }: Crown) {
    const { width, height, bounds, pixelsPerMetre, covers, lights } = mask;
    const middleX = (center[0] - bounds.minX) * pixelsPerMetre - 0.5;
    const middleZ = (center[1] - bounds.minZ) * pixelsPerMetre - 0.5;
    const reach = radius * pixelsPerMetre;
    const fromRow = Math.max(0, Math.ceil(middleZ - reach));
    const toRow = Math.min(height - 1, Math.floor(middleZ + reach));
    const fromColumn = Math.max(0, Math.ceil(middleX - reach));
    const toColumn = Math.min(width - 1, Math.floor(middleX + reach));
    for (let row = fromRow; row <= toRow; row++)
        for (let column = fromColumn; column <= toColumn; column++) {
            const x = (column - middleX) / reach;
            const z = (row - middleZ) / reach;
            const cover =
                255 *
                (1 - MathUtils.smoothstep(measureLength(x, z), crownCore, 1));
            const at = row * width + column;
            if (cover <= covers[at]) continue;
            covers[at] = cover;
            lights[at] = 128 - 90 * (x + z) * Math.SQRT1_2;
        }
}

/** The woods' share at a point of `mask`, and that green's light, as the
 *  ground's paint takes them. */
export function readCrownWood(mask: CrownMask, x: number, z: number) {
    const { width, height, bounds, pixelsPerMetre, covers, lights } = mask;
    const column = Math.floor((x - bounds.minX) * pixelsPerMetre);
    const row = Math.floor((z - bounds.minZ) * pixelsPerMetre);
    if (column < 0 || row < 0 || column >= width || row >= height)
        return { wood: 0, woodLight: 1 };
    const at = row * width + column;
    return {
        wood: (crownShare * covers[at]) / 255,
        woodLight: 1 + (crownRelief * (lights[at] - 128)) / 90,
    };
}
