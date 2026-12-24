//  How deep a point sits inside a triangle soup, such as the keeper's
//  posed skin or his pack's file, for the pass-through measure: the
//  distance to the nearest face, where the point stands behind that face
//  and the soup winds round it.

/** A soup's points, three numbers each, and its triangles as three point
 *  indices each. */
export interface TriangleSoup {
    points: Float32Array;
    triangles: Uint32Array;
}

/** Metres the nearest-face search reaches: deeper than the torso's half,
 *  so a hand at his middle still finds its nearest face; a point inside
 *  and deeper than this reads as this. */
const reachMetres = 0.15;
/** Metres a cell of the triangles' grid spans. */
const cellMetres = 0.03;
/** Metres a cluster of faces spans, and the distance inside which a
 *  cluster's faces are summed whole rather than as one dipole: three
 *  cells, where the dipole's error stays under a few hundredths of a turn
 *  (Barill et al., "Fast Winding Numbers for Soups and Clouds", 2018). */
const clusterMetres = 0.05;
const nearClusterMetres = 0.15;

/** A cluster of faces for the winding number's far field: its
 *  area-weighted centroid and its faces' summed area along their normals. */
interface FaceCluster {
    centroid: [number, number, number];
    areaNormal: [number, number, number];
    area: number;
    faces: number[];
}

const cellOf = (metres: number, size = cellMetres) => Math.floor(metres / size);
const keyOf = (column: number, row: number, layer: number) =>
    (column + 512) * 1048576 + (row + 512) * 1024 + (layer + 512);

/** The point of a triangle nearest a point, written into `nearest`
 *  (Ericson, "Real-Time Collision Detection", 5.1.5). Each corner and the
 *  point are three numbers of `points` from their offsets. */
const nearest = new Float64Array(3);
function findNearestOnTriangle(
    points: Float32Array,
    first: number,
    second: number,
    third: number,
    point: readonly [number, number, number],
) {
    const [pointX, pointY, pointZ] = point;
    const ax = points[first],
        ay = points[first + 1],
        az = points[first + 2];
    const bx = points[second],
        by = points[second + 1],
        bz = points[second + 2];
    const cx = points[third],
        cy = points[third + 1],
        cz = points[third + 2];
    const set = (x: number, y: number, z: number) => {
        nearest[0] = x;
        nearest[1] = y;
        nearest[2] = z;
    };
    const abX = bx - ax,
        abY = by - ay,
        abZ = bz - az;
    const acX = cx - ax,
        acY = cy - ay,
        acZ = cz - az;
    const apX = pointX - ax,
        apY = pointY - ay,
        apZ = pointZ - az;
    const d1 = abX * apX + abY * apY + abZ * apZ;
    const d2 = acX * apX + acY * apY + acZ * apZ;
    if (d1 <= 0 && d2 <= 0) return set(ax, ay, az);
    const bpX = pointX - bx,
        bpY = pointY - by,
        bpZ = pointZ - bz;
    const d3 = abX * bpX + abY * bpY + abZ * bpZ;
    const d4 = acX * bpX + acY * bpY + acZ * bpZ;
    if (d3 >= 0 && d4 <= d3) return set(bx, by, bz);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
        const share = d1 / (d1 - d3);
        return set(ax + share * abX, ay + share * abY, az + share * abZ);
    }
    const cpX = pointX - cx,
        cpY = pointY - cy,
        cpZ = pointZ - cz;
    const d5 = abX * cpX + abY * cpY + abZ * cpZ;
    const d6 = acX * cpX + acY * cpY + acZ * cpZ;
    if (d6 >= 0 && d5 <= d6) return set(cx, cy, cz);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
        const share = d2 / (d2 - d6);
        return set(ax + share * acX, ay + share * acY, az + share * acZ);
    }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
        const share = (d4 - d3) / (d4 - d3 + (d5 - d6));
        return set(
            bx + share * (cx - bx),
            by + share * (cy - by),
            bz + share * (cz - bz),
        );
    }
    const scale = 1 / (va + vb + vc);
    const alongB = vb * scale;
    const alongC = vc * scale;
    return set(
        ax + abX * alongB + acX * alongC,
        ay + abY * alongB + acY * alongC,
        az + abZ * alongB + acZ * alongC,
    );
}

/** The dipoles' winding number under which a point is outside at one look:
 *  a point a few centimetres inside a closed surface reads near 1 by its
 *  dipoles alone, and one outside it near 0. */
const farOutside = 0.25;

/** A soup's triangles by the grid cells their bounds cover and by the
 *  clusters their centroids stand in, built once for one pose of it. */
export class SoupDepth {
    private readonly cells = new Map<number, number[]>();
    /** Each triangle's bounds, its low corner then its high one, six
     *  numbers in a row, filled with `cells`. */
    private bounds = new Float32Array(0);
    private readonly clusters: FaceCluster[];
    /** Each cluster's centroid and area normal, six numbers in a row, for
     *  the far field's loop over every cluster. */
    private readonly dipoles: Float64Array;
    private readonly low = [Infinity, Infinity, Infinity];
    private readonly high = [-Infinity, -Infinity, -Infinity];
    /** Each triangle's last query, so a query reads a triangle that spans
     *  several cells once. */
    private readonly seen: Uint32Array;
    private query = 0;
    /** The cosine to the nearest face's normal from the last point
     *  `readNearest` read, below 0 behind it. */
    private side = 0;
    private readonly point: [number, number, number] = [0, 0, 0];

    constructor(private readonly soup: TriangleSoup) {
        const { points, triangles } = soup;
        this.seen = new Uint32Array(triangles.length / 3);
        for (let offset = 0; offset < points.length; offset += 3)
            for (let axis = 0; axis < 3; axis++) {
                this.low[axis] = Math.min(
                    this.low[axis],
                    points[offset + axis],
                );
                this.high[axis] = Math.max(
                    this.high[axis],
                    points[offset + axis],
                );
            }
        this.clusters = this.gatherClusters();
        this.dipoles = new Float64Array(this.clusters.length * 6);
        this.clusters.forEach(({ centroid, areaNormal }, index) => {
            this.dipoles.set(centroid, index * 6);
            this.dipoles.set(areaNormal, index * 6 + 3);
        });
    }

    /** Files each face under the grid's cells its bounds cover: on the
     *  first nearest search alone, as the dipoles clear most points
     *  before one. */
    private fillCells() {
        const { points, triangles } = this.soup;
        this.bounds = new Float32Array(triangles.length * 2);
        for (let face = 0; face < triangles.length; face += 3) {
            const low = [Infinity, Infinity, Infinity];
            const high = [-Infinity, -Infinity, -Infinity];
            for (let corner = 0; corner < 3; corner++)
                for (let axis = 0; axis < 3; axis++) {
                    const value = points[triangles[face + corner] * 3 + axis];
                    low[axis] = Math.min(low[axis], value);
                    high[axis] = Math.max(high[axis], value);
                }
            this.bounds.set(low, face * 2);
            this.bounds.set(high, face * 2 + 3);
            for (
                let column = cellOf(low[0]);
                column <= cellOf(high[0]);
                column++
            )
                for (let row = cellOf(low[1]); row <= cellOf(high[1]); row++)
                    for (
                        let layer = cellOf(low[2]);
                        layer <= cellOf(high[2]);
                        layer++
                    ) {
                        const key = keyOf(column, row, layer);
                        const list = this.cells.get(key);
                        if (list) list.push(face);
                        else this.cells.set(key, [face]);
                    }
        }
    }

    /** How deep the point x, y, z sits inside the soup, metres: its
     *  distance to the nearest face where it stands behind that face and
     *  the soup winds round it, else 0, and `reachMetres` for a point
     *  deeper than that. The winding number has the last word because the
     *  coat's skirt and a strap are open sheets, whose back side is no
     *  inside; a pack's open sheets wind round points outside it, so the
     *  nearest face's side speaks first.
     *  ponytail: a point inside behind an inner sheet that faces it reads
     *  clear; a watertight body per prop would lift it.
     *
     *  A caller that keeps the deepest of many points passes the depth it
     *  holds as `over`: a point no deeper than that answers 0, and the
     *  search ends at the first face that near. */
    readDepth(x: number, y: number, z: number, over = 0) {
        if (this.isFarOutside(x, y, z)) return 0;
        this.point[0] = x;
        this.point[1] = y;
        this.point[2] = z;
        const distance = this.readNearest(over);
        if (over > 0 && distance <= over) return 0;
        if (distance < reachMetres && this.side >= 0) return 0;
        if (this.readWinding() <= 0.5) return 0;
        return Math.min(distance, reachMetres);
    }

    /** Whether the point x, y, z reads outside at one look, by the soup's
     *  bounds or its dipoles: `readDepth` answers 0 there. */
    isFarOutside(x: number, y: number, z: number) {
        const { low, high } = this;
        return (
            x < low[0] - reachMetres ||
            y < low[1] - reachMetres ||
            z < low[2] - reachMetres ||
            x > high[0] + reachMetres ||
            y > high[1] + reachMetres ||
            z > high[2] + reachMetres ||
            this.readFarWinding(x, y, z) < farOutside
        );
    }

    /** Metres from the point x, y, z to the soup's surface: the distance
     *  to the nearest face, up to `reachMetres`, or below 0 by its depth
     *  for a point `readDepth` reads inside. */
    readSignedDistance(x: number, y: number, z: number) {
        const depth = this.readDepth(x, y, z);
        if (depth > 0) return -depth;
        this.point[0] = x;
        this.point[1] = y;
        this.point[2] = z;
        return this.readNearest();
    }

    /** The distance from `point` to the nearest face, up to
     *  `reachMetres`, searching the grid's cells in shells outward, or the
     *  first distance found that is no more than `enough`. */
    private readNearest(enough = 0) {
        const [x, y, z] = this.point;
        const column = cellOf(x),
            row = cellOf(y),
            layer = cellOf(z);
        if (this.cells.size === 0) this.fillCells();
        const shells = Math.ceil(reachMetres / cellMetres);
        let best = reachMetres * reachMetres;
        const enoughSquared = enough * enough;
        this.side = 0;
        this.query += 1;
        for (let shell = 0; shell <= shells; shell++) {
            //  A shell's nearest point is a cell short of it.
            const near = Math.max(0, shell - 1) * cellMetres;
            if (near * near > best) break;
            for (
                let across = column - shell;
                across <= column + shell;
                across++
            )
                for (let up = row - shell; up <= row + shell; up++) {
                    //  The shell alone: two cells deep unless the column
                    //  stands on its edge.
                    const isEdge =
                        Math.abs(across - column) === shell ||
                        Math.abs(up - row) === shell;
                    const step = isEdge || shell === 0 ? 1 : 2 * shell;
                    for (
                        let deep = layer - shell;
                        deep <= layer + shell;
                        deep += step
                    ) {
                        const list = this.cells.get(keyOf(across, up, deep));
                        if (!list) continue;
                        for (const face of list) {
                            if (this.seen[face / 3] === this.query) continue;
                            this.seen[face / 3] = this.query;
                            if (this.isPast(face, best)) continue;
                            best = this.readFace(face, best);
                            if (best < enoughSquared) return Math.sqrt(best);
                        }
                    }
                }
        }
        return Math.sqrt(best);
    }

    /** Whether face `face`'s bounds alone stand farther from `point` than
     *  `best`, squared, by more than `readFace` counts as a tie. */
    private isPast(face: number, best: number) {
        const { bounds, point } = this;
        let squared = 0;
        for (let axis = 0; axis < 3; axis++) {
            const at = point[axis];
            const under = bounds[face * 2 + axis] - at;
            const over = at - bounds[face * 2 + 3 + axis];
            const gap = under > 0 ? under : over > 0 ? over : 0;
            squared += gap * gap;
        }
        return squared > best + 2e-10;
    }

    /** `best` or face `face`'s squared distance to `point` where nearer,
     *  keeping `side` as the nearest face's; at a shared edge or corner,
     *  the face most squarely facing the point says the side. */
    private readFace(face: number, best: number) {
        const { points, triangles } = this.soup;
        const first = triangles[face] * 3,
            second = triangles[face + 1] * 3,
            third = triangles[face + 2] * 3;
        findNearestOnTriangle(points, first, second, third, this.point);
        const awayX = this.point[0] - nearest[0],
            awayY = this.point[1] - nearest[1],
            awayZ = this.point[2] - nearest[2];
        const squared = awayX * awayX + awayY * awayY + awayZ * awayZ;
        if (squared > best + 1e-10) return best;
        const uX = points[second] - points[first],
            uY = points[second + 1] - points[first + 1],
            uZ = points[second + 2] - points[first + 2];
        const vX = points[third] - points[first],
            vY = points[third + 1] - points[first + 1],
            vZ = points[third + 2] - points[first + 2];
        //  The face's normal, its corners turning counter-clockwise to its
        //  front, as glTF's do.
        const normalX = uY * vZ - uZ * vY,
            normalY = uZ * vX - uX * vZ,
            normalZ = uX * vY - uY * vX;
        const scale = Math.sqrt(
            (normalX * normalX + normalY * normalY + normalZ * normalZ) *
                squared,
        );
        const side =
            scale > 0
                ? (normalX * awayX + normalY * awayY + normalZ * awayZ) / scale
                : 0;
        const isTie = squared > best - 1e-10;
        if (isTie && Math.abs(side) <= Math.abs(this.side)) return best;
        this.side = side;
        return Math.min(best, squared);
    }

    /** The soup's winding number about x, y, z from every cluster's
     *  dipole alone: cheap, and rough within a cluster's size of a face. */
    private readFarWinding(x: number, y: number, z: number) {
        const { dipoles } = this;
        let total = 0;
        for (let offset = 0; offset < dipoles.length; offset += 6) {
            const towardX = dipoles[offset] - x,
                towardY = dipoles[offset + 1] - y,
                towardZ = dipoles[offset + 2] - z;
            const squared =
                towardX * towardX + towardY * towardY + towardZ * towardZ;
            total +=
                (dipoles[offset + 3] * towardX +
                    dipoles[offset + 4] * towardY +
                    dipoles[offset + 5] * towardZ) /
                (squared * Math.sqrt(squared) + 1e-9);
        }
        return total / (4 * Math.PI);
    }

    /** The soup's winding number about `point`: about 1 inside a surface
     *  closed round it, 0 outside. A cluster near the point adds its
     *  faces' solid angles whole, by Van Oosterom and Strackee's formula,
     *  and a farther one as a dipole. */
    private readWinding() {
        const { points, triangles } = this.soup;
        const [x, y, z] = this.point;
        let total = 0;
        for (const { centroid, areaNormal, faces } of this.clusters) {
            const towardX = centroid[0] - x,
                towardY = centroid[1] - y,
                towardZ = centroid[2] - z;
            const squared =
                towardX * towardX + towardY * towardY + towardZ * towardZ;
            if (squared > nearClusterMetres * nearClusterMetres) {
                total +=
                    (areaNormal[0] * towardX +
                        areaNormal[1] * towardY +
                        areaNormal[2] * towardZ) /
                    (squared * Math.sqrt(squared));
                continue;
            }
            for (const face of faces) {
                const first = triangles[face] * 3,
                    second = triangles[face + 1] * 3,
                    third = triangles[face + 2] * 3;
                const ax = points[first] - x,
                    ay = points[first + 1] - y,
                    az = points[first + 2] - z;
                const bx = points[second] - x,
                    by = points[second + 1] - y,
                    bz = points[second + 2] - z;
                const cx = points[third] - x,
                    cy = points[third + 1] - y,
                    cz = points[third + 2] - z;
                const lengthA = Math.sqrt(ax * ax + ay * ay + az * az),
                    lengthB = Math.sqrt(bx * bx + by * by + bz * bz),
                    lengthC = Math.sqrt(cx * cx + cy * cy + cz * cz);
                const triple =
                    ax * (by * cz - bz * cy) -
                    ay * (bx * cz - bz * cx) +
                    az * (bx * cy - by * cx);
                const under =
                    lengthA * lengthB * lengthC +
                    (ax * bx + ay * by + az * bz) * lengthC +
                    (ax * cx + ay * cy + az * cz) * lengthB +
                    (bx * cx + by * cy + bz * cz) * lengthA;
                total += 2 * Math.atan2(triple, under);
            }
        }
        return total / (4 * Math.PI);
    }

    /** The faces gathered by the cluster cell their centroids stand in. */
    private gatherClusters() {
        const { points, triangles } = this.soup;
        const byCell = new Map<number, FaceCluster>();
        for (let face = 0; face < triangles.length; face += 3) {
            const first = triangles[face] * 3,
                second = triangles[face + 1] * 3,
                third = triangles[face + 2] * 3;
            const middleX =
                    (points[first] + points[second] + points[third]) / 3,
                middleY =
                    (points[first + 1] +
                        points[second + 1] +
                        points[third + 1]) /
                    3,
                middleZ =
                    (points[first + 2] +
                        points[second + 2] +
                        points[third + 2]) /
                    3;
            const uX = points[second] - points[first],
                uY = points[second + 1] - points[first + 1],
                uZ = points[second + 2] - points[first + 2];
            const vX = points[third] - points[first],
                vY = points[third + 1] - points[first + 1],
                vZ = points[third + 2] - points[first + 2];
            //  Half the cross product: the face's area along its normal.
            const normalX = (uY * vZ - uZ * vY) / 2,
                normalY = (uZ * vX - uX * vZ) / 2,
                normalZ = (uX * vY - uY * vX) / 2;
            const area = Math.sqrt(
                normalX * normalX + normalY * normalY + normalZ * normalZ,
            );
            const key = keyOf(
                cellOf(middleX, clusterMetres),
                cellOf(middleY, clusterMetres),
                cellOf(middleZ, clusterMetres),
            );
            let cluster = byCell.get(key);
            if (!cluster) {
                cluster = {
                    centroid: [0, 0, 0],
                    areaNormal: [0, 0, 0],
                    area: 0,
                    faces: [],
                };
                byCell.set(key, cluster);
            }
            cluster.centroid[0] += middleX * area;
            cluster.centroid[1] += middleY * area;
            cluster.centroid[2] += middleZ * area;
            cluster.areaNormal[0] += normalX;
            cluster.areaNormal[1] += normalY;
            cluster.areaNormal[2] += normalZ;
            cluster.area += area;
            cluster.faces.push(face);
        }
        for (const cluster of byCell.values())
            for (let axis = 0; axis < 3; axis++)
                cluster.centroid[axis] /= cluster.area || 1;
        return [...byCell.values()];
    }
}
