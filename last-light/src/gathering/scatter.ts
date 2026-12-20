import {
    createQuery,
    defineTrait,
    Reach,
    GroundTrait,
    hash32,
    readEach,
    requireHeightfieldSurface,
    type DeepReadonly,
    type GroundSurface,
    type World,
} from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import type { NodeSite } from "./bands";
import {
    hasNodeSolid,
    listForestSitesOn,
    placeSite,
    readNodeInteractRadius,
    type PlacedSite,
} from "./forestSites";

//  The scatter: every node site a scene places, from the map's rule and by
//  hand, indexed by cell. Read from the world alone, its ground and the
//  sites `GatherSitesTrait` names, so the room's step and a checkpoint's
//  restore build the same list; it is never saved. The sites stay on the
//  room, and each page builds its own from the scene's props.

/** A site a scene places by hand, beside the map's own, such as a
 *  playtest's tree by the spawn; a marked tree's `tree` gives the spruce
 *  the gathering draws there. */
export type HandPlacedSite = NodeSite &
    Pick<PlacedSite, "tree" | "struckFirst">;

/** On the world, while a scene's gathering stands: the sites it places by
 *  hand. Its presence is what makes the map's nodes; a scene with no
 *  gathering, such as the night's, places none. */
export const GatherSitesTrait = defineTrait(
    "gatherSites",
    { sites: (): HandPlacedSite[] => [] },
    { reach: Reach.Authority },
);

/** Metres a cell of the scatter's index spans. */
export const scatterCellSize = 16;

/** Every site of a world's scene, by id and by cell. */
export interface NodeScatter {
    readonly sites: readonly PlacedSite[];
    /** A hash of every site's id, in any order: a record of node states
     *  made on another set of sites, such as before an edit of the map or
     *  of its rules, names another key, and its states do not carry over. */
    readonly key: string;
    /** Each site's index in `sites`, by its id. */
    readonly indexById: ReadonlyMap<string, number>;
    /** Each cell's site indices, in the list's order, by `readCellKey`. */
    readonly cells: ReadonlyMap<number, readonly number[]>;
    /** The same of the nodes that stand a solid alone, the Deep's trunks
     *  and the ore and sulfur rocks, which stand to the far radius whatever
     *  their state, so a pass reads them apart. */
    readonly solidCells: ReadonlyMap<number, readonly number[]>;
}

//  Cells a side the key packs; the valley's 2.4 km map spans 150.
const cellSpan = 1 << 15;

/** A cell's key from its column and row, whole numbers within half the
 *  span of 0. */
function readCellKey(column: number, row: number) {
    return (column + cellSpan / 2) * cellSpan + (row + cellSpan / 2);
}

/** The scatter of `sites`: the list as given, with its indices. Throws on
 *  two sites of one id, since a node's state names its site by id. */
export function createNodeScatter(sites: readonly PlacedSite[]): NodeScatter {
    const indexById = new Map<string, number>();
    const cells = new Map<number, number[]>();
    const solidCells = new Map<number, number[]>();
    sites.forEach((site, index) => {
        if (indexById.has(site.id))
            throw new Error(
                `The gathering's scatter places two nodes at ${site.id}: give each site a place of its own, since a struck node's state finds it by its id.`,
            );
        indexById.set(site.id, index);
        // Prepare the hull bound with the rest of the static site data.
        readNodeInteractRadius(site);
        const key = readCellKey(
            Math.floor(site.x / scatterCellSize),
            Math.floor(site.z / scatterCellSize),
        );
        const cell = cells.get(key);
        if (cell) cell.push(index);
        else cells.set(key, [index]);
        if (!hasNodeSolid(site.kind)) return;
        const solids = solidCells.get(key);
        if (solids) solids.push(index);
        else solidCells.set(key, [index]);
    });
    return { sites, indexById, cells, solidCells, key: hashSiteIds(sites) };
}

/** The engine's 32-bit hash of every site's id, sorted, each closed by a
 *  `|`, as eight hex digits: the same set of sites in another order keys
 *  the same. */
function hashSiteIds(sites: readonly PlacedSite[]): string {
    return hash32(
        sites
            .map(({ id }) => `${id}|`)
            .sort()
            .join(""),
    )
        .toString(16)
        .padStart(8, "0");
}

const grounds = createQuery(GroundTrait);

/** What a world's scatter was built from, and the scatter. */
interface HeldScatter {
    surface: DeepReadonly<GroundSurface> | undefined;
    handPlaced: readonly HandPlacedSite[];
    scatter: NodeScatter;
}

//  By world, which goes with its world.
const scatters = new WeakMap<World, HeldScatter>();

/** `world`'s scatter: the map's sites on its heightfield and the hand-
 *  placed ones on its ground, or at 0 where it has none, as a test's
 *  floor; undefined where its scene has no gathering. Built once for each
 *  ground and list of hand-placed sites. */
export function readWorldScatter(world: World): NodeScatter | undefined {
    const handPlaced = world.get(GatherSitesTrait)?.sites;
    if (!handPlaced) return undefined;
    //  A record, which the reads' callback writes and no narrowing pins.
    const first: { surface?: DeepReadonly<GroundSurface> } = {};
    readEach(world, grounds, ([trait]) => {
        first.surface ??= trait.surface;
    });
    const ground = first.surface;
    const held = scatters.get(world);
    if (held && held.surface === ground && held.handPlaced === handPlaced)
        return held.scatter;
    //  The forest stands on a heightfield, whose size the biome spans.
    const surface = ground && requireHeightfieldSurface(ground);
    const listed = surface ? listForestSitesOn(surface) : [];
    const placed = handPlaced.map((site) =>
        placeSite(site, (x, z) => surface?.readHeightAt({ x, z }) ?? 0),
    );
    const scatter = createNodeScatter([...listed, ...placed]);
    scatters.set(world, { surface: ground, handPlaced, scatter });
    return scatter;
}

//  On a page, the scatter `GatheringNodes` lists for its looks, since the
//  sites' trait is the room's alone. By world, which goes with its world.
const pageScatters = new WeakMap<World, NodeScatter>();

/** Keeps `scatter` as `world`'s on a page, until the returned call. */
export function keepPageScatter(world: World, scatter: NodeScatter) {
    pageScatters.set(world, scatter);
    return () => {
        if (pageScatters.get(world) === scatter) pageScatters.delete(world);
    };
}

/** The scatter a page's gathering keeps for `world`, none in a room or
 *  before the page lists it. */
export function findKeptPageScatter(world: World): NodeScatter | undefined {
    return pageScatters.get(world);
}

/** `world`'s scatter as a rule reads it: the world's own where it holds
 *  the sites, as the room's step does, else the page's from its
 *  gathering's looks, so a page reads a rule's outcome as the room will. */
export function readRuleScatter(world: World): NodeScatter | undefined {
    return readWorldScatter(world) ?? pageScatters.get(world);
}

/** `world`'s scatter wherever it is read: the page's from its gathering's
 *  looks, else the world's own, as the room's step reads it. */
export function readPageScatter(world: World): NodeScatter | undefined {
    return pageScatters.get(world) ?? readWorldScatter(world);
}

/** Puts into `into` the index of every site of `scatter` within `range`
 *  metres of one of `from` on the ground, each once, of those `cells`
 *  holds, every site by default; answers `into`. A step's scratch: clears
 *  it first, and makes no array. */
export function collectSitesNear(
    scatter: NodeScatter,
    from: readonly { x: number; z: number }[],
    range: number,
    into: Set<number>,
    cells: NodeScatter["cells"] = scatter.cells,
): Set<number> {
    if (into.size > 0) into.clear();
    const reach = Math.ceil(range / scatterCellSize);
    const rangeSquared = range * range;
    for (const { x, z } of from) {
        const column = Math.floor(x / scatterCellSize);
        const row = Math.floor(z / scatterCellSize);
        for (let columnOffset = -reach; columnOffset <= reach; columnOffset++)
            for (let rowOffset = -reach; rowOffset <= reach; rowOffset++) {
                const cell = cells.get(
                    readCellKey(column + columnOffset, row + rowOffset),
                );
                if (!cell) continue;
                for (const index of cell) {
                    const site = scatter.sites[index];
                    const dx = site.x - x;
                    const dz = site.z - z;
                    if (dx * dx + dz * dz <= rangeSquared) into.add(index);
                }
            }
    }
    return into;
}

/** Some of a scatter's sites by cell, as `NodeScatter.cells` holds them
 *  all, for `collectSitesNear`, written in place each pass. */
export interface SiteGrid {
    cells: Map<number, number[]>;
    spare: number[][];
}

/** A grid of no site, to fill with `indexSiteCells`. */
export const createSiteGrid = (): SiteGrid => ({ cells: new Map(), spare: [] });

/** Fills `grid` with the sites of `scatter` at `indices`, emptying it
 *  first; answers its cells. */
export function indexSiteCells(
    scatter: NodeScatter,
    indices: readonly number[],
    grid: SiteGrid,
): NodeScatter["cells"] {
    for (const cell of grid.cells.values()) {
        cell.length = 0;
        grid.spare.push(cell);
    }
    //  A new map each index rather than the old one emptied, whose table
    //  would be written into the old generation.
    grid.cells = new Map();
    for (const index of indices) {
        const site = scatter.sites[index];
        const key = readCellKey(
            Math.floor(site.x / scatterCellSize),
            Math.floor(site.z / scatterCellSize),
        );
        let cell = grid.cells.get(key);
        if (!cell) grid.cells.set(key, (cell = grid.spare.pop() ?? []));
        cell.push(index);
    }
    return grid.cells;
}

/** The site of `scatter` whose id is `id`, or undefined. */
export function findSite(
    scatter: NodeScatter,
    id: string,
): PlacedSite | undefined {
    const index = scatter.indexById.get(id);
    return index === undefined ? undefined : scatter.sites[index];
}

/** Metres past a site's reach, from a character's feet, within which a
 *  page aims at a site whose node the room has not sent: the room's press
 *  slack of 1 m, short of what its body check takes, so the aim never
 *  picks a site the room would refuse over one it would take. The room's
 *  own check reads an entity's Interact, which no such site has. */
export const aimSlack = 1;

/** Whether a character whose feet stand at `at` may aim at `site`, whose
 *  node the room has not sent: within its reach plus `aimSlack`, in three
 *  dimensions. */
export function isSiteAimable(
    at: Vector3Like,
    site: Parameters<typeof readNodeInteractRadius>[0],
): boolean {
    const reach = readNodeInteractRadius(site) + aimSlack;
    return (
        (at.x - site.x) * (at.x - site.x) +
            (at.y - site.y) * (at.y - site.y) +
            (at.z - site.z) * (at.z - site.z) <=
        reach * reach
    );
}
