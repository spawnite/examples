import {
    cosine,
    hashNumbers,
    measureLength,
    sine,
} from "@spawnite/engine/core";
import {
    designMapValley,
    designValley,
    gameValley,
    isClearOfRoundBorder,
    type Valley,
} from "../lantern/valley";
import { isBeforeFullSmoke } from "../border/darkSteps";
import type { Circle } from "../pvp/light";
import { markedTreeShare, NodeKind } from "./kinds";

//  The Deep's bands: how far past the line a point lies, read as one of
//  four bands, which the lamp gates, the shades and the Deep's spawns read,
//  and which this stream places its nodes by. The line is the lantern's,
//  `lineRadius` from the Pine, and the bands scale with it to the map.

/** Where a point lies: in the woods inside the line, or in one of the
 *  Deep's four bands past it. */
export enum Band {
    Woods = 0,
    /** From the line to band 2: the burnt camps, the first nests. */
    First = 1,
    /** Blackwood and richer runs. */
    Second = 2,
    /** The giants, heartwood. */
    Third = 3,
    /** The corners' hearts and the boss's grove. */
    Fourth = 4,
}

/** A band past the line: one of the Deep's four depths. */
export type DeepBand = Band.First | Band.Second | Band.Third | Band.Fourth;

/** The Deep's depth names, from the line out, as the map and the HUD
 *  print them. */
export const bandNames: Readonly<Record<DeepBand, string>> = {
    [Band.First]: "Deep 1",
    [Band.Second]: "Deep 2",
    [Band.Third]: "Deep 3",
    [Band.Fourth]: "Deep 4",
};

/** The name the map and the HUD give `band`, or null for the woods. */
export function nameBand(band: Band): string | null {
    return band === Band.Woods ? null : bandNames[band];
}

/** Metres past the line at which each band past the first starts: the
 *  design's 150, 300 and 450 m, scaled to the map as the line is. A point
 *  exactly on an edge lies in the deeper band. */
export const bandStarts: Readonly<
    Record<Band.Second | Band.Third | Band.Fourth, number>
> = {
    [Band.Second]: designValley.bandStarts[0] * gameValley.scale,
    [Band.Third]: designValley.bandStarts[1] * gameValley.scale,
    [Band.Fourth]: designValley.bandStarts[2] * gameValley.scale,
};

/** Metres past the line at which the wedge starts: the design's 50 m,
 *  scaled to the map as the line is. */
export const wedgeSetback = designValley.wedgeSetback * gameValley.scale;

/** Metres from `valley`'s Pine at which its wedge starts: its line and the
 *  setback past it, at the valley's own scale. */
function readWedgeStart(valley: Valley): number {
    return (designValley.lineRadius + designValley.wedgeSetback) * valley.scale;
}

/** The band of the point at `x`, `z` on `valley`, its line and bands at
 *  the valley's own scale. */
export function readValleyBand(valley: Valley, x: number, z: number): Band {
    const depth = readDepthPastLine(x, z, valley);
    const [second, third, fourth] = designValley.bandStarts;
    const { scale } = valley;
    if (depth <= 0) return Band.Woods;
    if (depth < second * scale) return Band.First;
    if (depth < third * scale) return Band.Second;
    if (depth < fourth * scale) return Band.Third;
    return Band.Fourth;
}

/** Metres past `valley`'s line the point at `x`, `z` lies, its line at
 *  the valley's own scale: negative inside it. */
export function readDepthPastLine(
    x: number,
    z: number,
    valley: Valley = gameValley,
): number {
    return (
        measureLength(x - valley.pine.x, z - valley.pine.z) -
        designValley.lineRadius * valley.scale
    );
}

/** Whether the point is past the line on the launch Valley map. */
export function isValleyDeep(x: number, z: number, valley = gameValley) {
    return (
        valley === designMapValley && readValleyBand(valley, x, z) > Band.Woods
    );
}

/** Whether the stand's tree at `x`, `z` with `pick` is the gathering's
 *  to draw, fell and stand again, which the dressing leaves out of its
 *  own trees: every tree inside the line, as the design's valley gives
 *  wood from any tree, and past it every standing Valley trunk, short of
 *  the fully opaque smoke, behind which the dressing draws every tree. */
export function isFellableStandTree(
    tree: { x: number; z: number; pick: number },
    valley: Valley = gameValley,
): boolean {
    if (isValleyDeep(tree.x, tree.z, valley))
        return isBeforeFullSmoke(valley, tree.x, tree.z);
    return (
        isClearOfRoundBorder(valley, tree.x, tree.z) &&
        (isInsideLine(tree.x, tree.z, valley) ||
            (tree.pick * 31) % 1 < markedTreeShare)
    );
}

/** Whether the point at `x`, `z` lies inside `valley`'s line, where every
 *  tree of the stand fells: its line at the valley's own scale. */
export function isInsideLine(
    x: number,
    z: number,
    valley: Valley = gameValley,
): boolean {
    return readDepthPastLine(x, z, valley) < 0;
}

/** The band of the point at `x`, `z`: the woods on the line and inside it,
 *  the Deep's bands past it. */
export function readBand(x: number, z: number): Band {
    return readValleyBand(gameValley, x, z);
}

/** Whether the point at `x`, `z` lies in `valley`'s wedge: past its
 *  setback, between the wedge's two bearings from the Pine, either edge
 *  included. */
export function isInValleyWedge(valley: Valley, x: number, z: number): boolean {
    const dx = x - valley.pine.x;
    const dz = z - valley.pine.z;
    if (measureLength(dx, dz) <= readWedgeStart(valley)) return false;
    //  On the turn from the first edge and short of the second, read by the
    //  two cross products, which hold for a wedge under a half turn, and
    //  with the engine's own sine, so every end that steps it agrees.
    const [from, to] = valley.wedgeBearings;
    return (
        cosine(from) * dz - sine(from) * dx >= 0 &&
        dx * sine(to) - dz * cosine(to) >= 0
    );
}

/** Where a yard stands against a wedge: wholly in it, wholly out of it,
 *  or on its edge. */
export enum YardWedgeSide {
    In = "in",
    Out = "out",
    Edge = "edge",
}

/** Where a yard of `radius` metres round `x`, `z` stands against
 *  `valley`'s wedge. Inside, it clears the setback's arc, which the wedge
 *  leaves out, and may touch the two edges, which it includes. Outside, it
 *  touches nothing of the wedge. */
export function readYardWedgeSide(
    valley: Valley,
    { x, z, radius }: Circle,
): YardWedgeSide {
    const dx = x - valley.pine.x;
    const dz = z - valley.pine.z;
    const [from, to] = valley.wedgeBearings;
    if (
        measureLength(dx, dz) - radius > readWedgeStart(valley) &&
        cosine(from) * dz - sine(from) * dx >= radius &&
        dx * sine(to) - dz * cosine(to) >= radius
    )
        return YardWedgeSide.In;
    return measureToValleyWedge(valley, x, z) > radius
        ? YardWedgeSide.Out
        : YardWedgeSide.Edge;
}

/** Metres from the point at `x`, `z` to `valley`'s wedge, 0 inside it:
 *  to the setback's arc between the wedge's bearings, and beside them to
 *  the nearer edge, a ray from the setback outward. */
export function measureToValleyWedge(
    valley: Valley,
    x: number,
    z: number,
): number {
    if (isInValleyWedge(valley, x, z)) return 0;
    const dx = x - valley.pine.x;
    const dz = z - valley.pine.z;
    const start = readWedgeStart(valley);
    const [from, to] = valley.wedgeBearings;
    //  Between the bearings and short of the setback: the arc is nearest.
    if (
        cosine(from) * dz - sine(from) * dx >= 0 &&
        dx * sine(to) - dz * cosine(to) >= 0
    )
        return start - measureLength(dx, dz);
    return Math.min(
        ...[from, to].map((edge) => {
            const along = Math.max(start, dx * cosine(edge) + dz * sine(edge));
            return measureLength(
                dx - cosine(edge) * along,
                dz - sine(edge) * along,
            );
        }),
    );
}

/** Metres from the point at `x`, `z` to the game valley's wedge, 0
 *  inside it. */
export function measureToWedge(x: number, z: number): number {
    return measureToValleyWedge(gameValley, x, z);
}

/** Whether the point at `x`, `z` lies in the game valley's wedge, the
 *  third of the turn round the Pine where player damage is on in a PvE
 *  world. */
export function isInWedge(x: number, z: number): boolean {
    return isInValleyWedge(gameValley, x, z);
}

/** One edge of the wedge where it runs through the dark: from the
 *  setback out along its bearing to the map's side. */
export interface WedgeEdge {
    /** Its bearing from the Pine, in radians from +x toward +z. */
    bearing: number;
    from: { x: number; z: number };
    to: { x: number; z: number };
}

/** Metres from the Pine to the map's edge along `bearing`. */
export function readValleyReach(valley: Valley, bearing: number): number {
    if (valley.radius !== undefined) return valley.radius;
    const { halfSize, pine } = valley;
    const reach = (origin: number, direction: number) =>
        Math.abs(direction) < 1e-9
            ? Infinity
            : ((direction > 0 ? halfSize : -halfSize) - origin) / direction;
    return Math.min(
        reach(pine.x, cosine(bearing)),
        reach(pine.z, sine(bearing)),
    );
}

/** Each edge of `valley`'s wedge that runs through the dark, where the
 *  line of stones stands; none for a bearing that meets the map's side
 *  short of the setback. */
export function listWedgeEdges(valley: Valley): WedgeEdge[] {
    const start = readWedgeStart(valley);
    return valley.wedgeBearings.flatMap((bearing): WedgeEdge[] => {
        const way = { x: cosine(bearing), z: sine(bearing) };
        const out = readValleyReach(valley, bearing);
        if (out <= start) return [];
        const at = (metres: number) => ({
            x: valley.pine.x + way.x * metres,
            z: valley.pine.z + way.z * metres,
        });
        return [{ bearing, from: at(start), to: at(out) }];
    });
}

/** One kind a band's rule places: its share of the rule's cells. */
export interface BandNode {
    kind: NodeKind;
    /** The share of the band's cells that hold one. */
    share: number;
}

/** Premium trees by depth, as a share of the Deep lattice cells. */
export const bandNodes: Readonly<Record<Band, readonly BandNode[]>> = {
    [Band.Woods]: [],
    [Band.First]: [],
    [Band.Second]: [{ kind: NodeKind.Blackwood, share: 0.3 }],
    [Band.Third]: [{ kind: NodeKind.Heartwood, share: 0.25 }],
    [Band.Fourth]: [{ kind: NodeKind.Heartwood, share: 0.25 }],
};

/** Metres between the Deep rule's cells, and how far a node strays from
 *  its cell's middle, as a share of the cell. Chosen: a node every 30 to
 *  60 m in its band, a short walk from the next under a lamp. */
export const deepCell = { size: 30, stray: 0.35 };

/** A place a node stands, before the ground gives its height. */
export interface NodeSite {
    /** Its key in the scene, the same on every load of the same map. */
    id: string;
    kind: NodeKind;
    x: number;
    z: number;
}

/** The Deep's nodes on a map `half` metres from its middle to each side,
 *  by the bands' rule: each cell past the line and clear of `valley`'s
 *  border rolls once for each kind its band holds, and holds at most one
 *  node. `keep` drops a place the ground refuses, such as a cliff. */
export function listDeepSites(
    half: number,
    keep: (x: number, z: number) => boolean = () => true,
    valley: Valley = gameValley,
): NodeSite[] {
    const sites: NodeSite[] = [];
    const cells = Math.ceil(half / deepCell.size);
    for (let column = -cells; column < cells; column++)
        for (let row = -cells; row < cells; row++) {
            const x =
                (column +
                    0.5 +
                    (hashNumbers(column, row, 1) - 0.5) * 2 * deepCell.stray) *
                deepCell.size;
            const z =
                (row +
                    0.5 +
                    (hashNumbers(column, row, 2) - 0.5) * 2 * deepCell.stray) *
                deepCell.size;
            if (Math.abs(x) > half || Math.abs(z) > half) continue;
            if (!isClearOfRoundBorder(valley, x, z)) continue;
            const roll = hashNumbers(column, row, 3);
            let from = 0;
            const band = readValleyBand(valley, x, z);
            if (band === Band.Fourth && valley !== designMapValley) continue;
            for (const { kind, share } of bandNodes[band]) {
                if (roll >= from && roll < from + share) {
                    if (keep(x, z))
                        sites.push({ id: readSiteId(kind, x, z), kind, x, z });
                    break;
                }
                from += share;
            }
        }
    return sites;
}

/** A site's key: its kind and its place to the decimetre. */
export function readSiteId(kind: NodeKind, x: number, z: number): string {
    return `${kind}:${Math.round(x * 10)}:${Math.round(z * 10)}`;
}

/** The place a site's key holds, to the decimetre, or null for a key
 *  `readSiteId` did not write. */
export function readSitePlace(siteId: string): { x: number; z: number } | null {
    const parts = siteId.split(":");
    if (parts.length !== 3) return null;
    const x = Number(parts[1]);
    const z = Number(parts[2]);
    return Number.isFinite(x) && Number.isFinite(z)
        ? { x: x / 10, z: z / 10 }
        : null;
}
