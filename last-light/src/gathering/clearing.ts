import {
    createQuery,
    readEach,
    TransformTrait,
    type World,
} from "@spawnite/engine/core";
import { GroupTrait } from "../group/group";
import {
    LanternTrait,
    readLanternLights,
    reservationRadius,
} from "../lantern/lantern";
import type { PlacedSite } from "./forestSites";

//  A planted home clears its land, so a piece never meets a sapling or a
//  node where the player builds: every node but a large tree, the
//  stand's small trees among them, and the dressing's young growth and
//  saplings go, and stay gone while the home stands, since nothing
//  gathered stands or grows back on a planted claim. An ore or sulfur
//  rock stays whole and solid as cover, and takes no pick. The large
//  trees stay, and fell, and a felled one waits there until the home
//  packs. A
//  clearing is read from the home lanterns alone, which every page holds
//  whatever the distance, so the room and every page agree with nothing
//  sent and nothing saved.

/** A home's land, which the small growth gives way to. */
export interface Clearing {
    x: number;
    z: number;
    radius: number;
}

/** Metres tall a tree of the stand stands under to be small growth, which
 *  a home's land clears: the stand's young cohorts, short of a full-grown
 *  valley spruce's 24 m. An estimate the play check tunes. */
export const smallTreeHeight = 16;

/** Each standing home's land on `world`, in the lanterns' order. */
export function readHomeClearings(world: World): Clearing[] {
    const clearings: Clearing[] = [];
    for (const light of readLanternLights(world))
        clearings.push({
            x: light.position.x,
            z: light.position.z,
            radius: light.landRadius,
        });
    return clearings;
}

const lanterns = createQuery(LanternTrait, TransformTrait);

/** Whether `clearings` are `world`'s home lands as they stand, read in
 *  place, with nothing allocated: what a step that keeps them checks
 *  before it reads them again. A change of the lanterns' order reads as a
 *  change. */
export function isEachHomeClearing(
    world: World,
    clearings: readonly Clearing[],
): boolean {
    let index = 0;
    let isSame = true;
    readEach(world, lanterns, ([record, transform]) => {
        if (
            !isSame ||
            //  A held group, as a light needs: a read of its whole record
            //  for its level would copy it.
            !record.group?.has(GroupTrait)
        )
            return;
        const kept = clearings[index++];
        isSame =
            kept !== undefined &&
            kept.x === transform.position.x &&
            kept.z === transform.position.z &&
            kept.radius === reservationRadius;
    });
    return isSame && index === clearings.length;
}

/** One string for `clearings`, the same for the same lands, so a view
 *  reads a change of them as a change of one value. */
export function writeClearingsKey(clearings: readonly Clearing[]): string {
    return clearings
        .map(({ x, z, radius }) => `${x.toFixed(1)},${z.toFixed(1)},${radius}`)
        .join(";");
}

/** Whether the point at `x`, `z` lies on one of `clearings`, `margin`
 *  metres past its edge counted in, such as a crown's reach. */
export function isInClearing(
    x: number,
    z: number,
    clearings: readonly Clearing[],
    margin = 0,
): boolean {
    for (const clearing of clearings) {
        const reach = clearing.radius + margin;
        const dx = x - clearing.x;
        const dz = z - clearing.z;
        if (dx * dx + dz * dz <= reach * reach) return true;
    }
    return false;
}

/** The cells `metres` a side that `clearing` reaches, as `[fromColumn,
 *  toColumn, fromRow, toRow]`, read a millimetre past its edge, so a point
 *  `isInClearing` counts in by its rounding is never in a cell left
 *  unread. A grid of a land's points reads these, then `isInClearing`. */
export function readClearingCells(
    clearing: Clearing,
    metres: number,
): [fromColumn: number, toColumn: number, fromRow: number, toRow: number] {
    const reach = Math.abs(clearing.radius) + 0.001;
    return [
        Math.floor((clearing.x - reach) / metres),
        Math.floor((clearing.x + reach) / metres),
        Math.floor((clearing.z - reach) / metres),
        Math.floor((clearing.z + reach) / metres),
    ];
}

/** Whether a tree of the stand `height` metres tall is small growth, which
 *  a home's land clears. */
export function isSmallTree(height: number): boolean {
    return height < smallTreeHeight;
}

/** Whether a home's land clears the node at `site`: any node on one of
 *  `clearings` but a large tree of the stand. */
export function isClearedSite(
    site: Pick<PlacedSite, "x" | "z" | "tree" | "struckFirst">,
    clearings: readonly Clearing[],
): boolean {
    return isClearableSite(site) && isInClearing(site.x, site.z, clearings);
}

/** Whether a home's land can clear the node at `site`: every node but a
 *  large tree of the stand. */
function isClearableSite(site: Pick<PlacedSite, "tree" | "struckFirst">) {
    return site.tree === undefined || isSmallTree(site.tree.height);
}

/** Metres across a cell `fileSites` files the sites in: about a land's
 *  radius, so a land reads a few cells. */
const siteCell = 16;

/** Sites filed by the cell they stand in, with their order, which
 *  `listClearedSites` reads. */
export interface FiledSites<Site> {
    sites: readonly Site[];
    cells: Map<number, Map<number, number[]>>;
}

/** Files `sites` by cell, once a list. */
export function fileSites<Site extends Pick<PlacedSite, "x" | "z">>(
    sites: readonly Site[],
): FiledSites<Site> {
    const cells = new Map<number, Map<number, number[]>>();
    sites.forEach((site, index) => {
        const column = Math.floor(site.x / siteCell);
        const row = Math.floor(site.z / siteCell);
        let rows = cells.get(column);
        if (!rows) cells.set(column, (rows = new Map()));
        const cell = rows.get(row);
        if (cell) cell.push(index);
        else rows.set(row, [index]);
    });
    return { sites, cells };
}

/** The ids of the filed sites `clearings` clear, as `isClearedSite`
 *  reads each, in the sites' order, reading only the cells a land
 *  reaches. */
export function listClearedSites<
    Site extends Pick<PlacedSite, "id" | "x" | "z" | "tree" | "struckFirst">,
>({ sites, cells }: FiledSites<Site>, clearings: readonly Clearing[]) {
    const found = new Set<number>();
    for (const clearing of clearings) {
        const [fromColumn, toColumn, fromRow, toRow] = readClearingCells(
            clearing,
            siteCell,
        );
        const read = (cell: number[] | undefined) => {
            for (const index of cell ?? [])
                if (isClearedSite(sites[index], [clearing])) found.add(index);
        };
        //  A land wider than the filed sites reads the filed cells instead.
        if (
            (toColumn - fromColumn + 1) * (toRow - fromRow + 1) >
            sites.length
        ) {
            for (const [column, rows] of cells)
                if (column >= fromColumn && column <= toColumn)
                    for (const [row, cell] of rows)
                        if (row >= fromRow && row <= toRow) read(cell);
            continue;
        }
        for (let column = fromColumn; column <= toColumn; column++) {
            const rows = cells.get(column);
            if (rows)
                for (let row = fromRow; row <= toRow; row++)
                    read(rows.get(row));
        }
    }
    return new Set(
        [...found].sort((a, b) => a - b).map((index) => sites[index].id),
    );
}

/** `isClearedSite` against `world`'s homes, read only for a site a home
 *  can clear, so a check over many sites reads them for few. */
export function isClearedOn(
    world: World,
    site: Pick<PlacedSite, "x" | "z" | "tree" | "struckFirst">,
): boolean {
    return (
        isClearableSite(site) && isClearedSite(site, readHomeClearings(world))
    );
}
