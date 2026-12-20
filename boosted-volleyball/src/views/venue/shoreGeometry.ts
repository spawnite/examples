import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    type Matrix4,
    Vector3,
} from "three";
import type { ArenaNumbers } from "../../arena/dimensions";
import {
    beachRun,
    ease,
    hashPair,
    measureGround,
    measureIslet,
    measureRoad,
    measureWaterline,
    sampleNoise,
    seaLevel,
    seaSide,
    waterline,
    worldReach,
} from "../../arena/coast";
import { isOpen, listRows } from "./hillside";
import { lobbyLight } from "../light/lobbyLight";
import { homeStage } from "../lobby/lobbyStage";
import { readPlain } from "./venueGeometry";

//  The shore's meshes: the land as a grid, the ranges that stand on it, the
//  woods on its hills, and the sea. Each corner holds what the shore's
//  materials read.

/** The `inland` every corner of bare rock and of a tree holds: past any the
 *  ground has, and what keeps the road's paint off them. */
const peakInland = 5000;
const treeInland = 6000;

/** A grid line's place, `t` from -1 to 1: close together near the court and
 *  far apart at the world's edge. */
function spread(t: number) {
    const u = Math.abs(t);
    return Math.sign(t) * (230 * u + (worldReach - 230) * u ** 3.2);
}

const palette = {
    sand: new Color("#b89672"),
    grass: new Color("#4d7a58"),
    wood: new Color("#2c5a52"),
    rock: new Color("#6d6a80"),
    islet: new Color("#383a5c"),
    leaf: new Color("#4f9468"),
};

// Turn the windrows across the view and curl the ends back. At the
// low home eye a ridge square to the camera hides its sunlit face.
function measureBank(numbers: ArenaNumbers, x: number, z: number) {
    if (x <= -43 || x >= -10 || z >= -32) return 0;
    const inland = measureWaterline(numbers, x) + z;
    // The wide row's last spot lies closer to the first friend's tires.
    // Centring the flat patch here clears both rows on the same mesh.
    const back = homeStage.wideLineups[3][3];
    const edge =
        ease(-43, -41.75, x) *
        ease(1.15, 1.9, Math.hypot(x - back.x, z - back.z)) *
        ease(-10, -13, x) *
        ease(-32, -36, z) *
        ease(3.03, 3.95, inland);
    if (!edge) return 0;
    const crest = (cx: number, cz: number, pitch: number, span: number) => {
        const s = z - cz;
        const t = x - cx;
        const drift = t - pitch * s + 0.29 * s * s;
        return (
            ease(-span, 0, drift) *
            ease(1.6 * span, 0, drift) *
            ease(-1.1, 0.12, s) *
            ease(2.55, 0.45, s)
        );
    };
    return (
        edge *
        Math.max(
            0.198 * crest(-38.71, -44.95, 1.08, 2.05),
            0.212 * crest(-38.4, -47.58, 1.18, 2.33),
            0.218 * crest(-31.8, -45.93, 1.4, 2.65),
            0.067 * crest(-25.8, -44.4, 0.91, 2.75),
            0.335 * crest(-14.1, -45.91, 1.2, 3.1),
        )
    );
}

/** The land, as a grid that thins with distance. Squares far under the sea
 *  are left out. */
export function buildLand(numbers: ArenaNumbers, cells: number, lobby = false) {
    const axis = Array.from({ length: cells + 1 }, (_, i) =>
        spread((i / cells) * 2 - 1),
    );
    // At Home space the columns 3 m apart under the low camera. The stretch
    // between the parked cars and the tower needs meter spacing.
    const columns = lobby
        ? [
              ...axis.filter((x) => x < -57),
              -56,
              -53,
              -50,
              -47,
              ...Array.from({ length: 20 }, (_, i) => i * 0.5 - 44),
              ...Array.from({ length: 18 }, (_, i) => i - 34),
              -15,
              -13,
              ...axis.filter((x) => x > -12),
          ]
        : axis;
    const line = columns.length;
    // Follow both breaks in the beach instead of spanning them with one
    // triangle. Past the home and the pier the original grid takes over
    // before the lighthouse rock and the headlands.
    const coast = Math.max(waterline.out, numbers.width / 2 + 15) * seaSide;
    const rows = lobby
        ? [
              ...axis.filter((z) => z < coast - 1),
              coast,
              coast + beachRun,
              ...Array.from(
                  { length: 12 },
                  (_, i) => coast + beachRun + 0.5 + i * 0.5,
              ),
              ...Array.from({ length: 7 }, (_, i) => coast + beachRun + 7 + i),
              ...axis.filter((z) => z > coast + beachRun + 14),
          ]
        : [
              ...axis.filter((z) => z < coast - 1),
              coast,
              coast + beachRun,
              ...axis.filter((z) => z > coast + beachRun + 1),
          ];
    // The court uses fewer columns, but the two rows at the water
    // and the top of the incline must follow the shore on both grids.
    const shift = columns.map(
        (x) =>
            (measureWaterline(numbers, x) * seaSide - coast) *
            ease(96, 66, Math.abs(x)),
    );
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const inland: number[] = [];
    const offshore: boolean[] = [];
    const cover: number[] = [];
    const tint = new Color();
    const height = (x: number, z: number) =>
        measureGround(numbers, x, z) + (lobby ? measureBank(numbers, x, z) : 0);
    for (const along of rows)
        for (let column = 0; column < line; column++) {
            const x = columns[column] ?? 0;
            const z =
                along +
                (shift[column] ?? 0) * ease(22, 4, Math.abs(along - coast));
            const from = measureWaterline(numbers, x) - z * seaSide;
            const y = height(x, z);
            const step =
                lobby && from > 4 && from < 22
                    ? 0.28
                    : 1 + Math.hypot(x, z) * 0.02;
            const slopeX = height(x + step, z) - height(x - step, z);
            const slopeZ = height(x, z + step) - height(x, z - step);
            const size = Math.hypot(slopeX, step * 2, slopeZ);
            const patch = sampleNoise(x * 0.06 + 5, z * 0.06);
            const broad = sampleNoise(x * 0.021, z * 0.021 + 8);
            //  How much grass, from sand at 0: the material draws its edge.
            cover.push(
                ease(34, 62, from + patch * 22 - 11) *
                    ease(
                        0.3,
                        0.75,
                        broad + ease(96, 150, Math.hypot(x, z)) * 0.5,
                    ),
            );
            //  The lighthouse's own rock, which is bare as a range's is.
            const isRock = y === measureIslet(x, z);
            if (isRock) tint.copy(palette.islet);
            else
                tint.copy(palette.sand)
                    .lerp(palette.wood, ease(8, 30, y + patch * 8))
                    .lerp(
                        palette.rock,
                        ease(0.35, 0.75, 1 - (step * 2) / size) * 0.8,
                    );
            if (lobby && x > -45 && x < -10 && z < -32 && from > beachRun) {
                // Look up the sunward slope at two distances. At the
                // foot of a ridge the inland shoulder also screens the
                // warm light bouncing off the sand. Leave the sky open.
                const [sx, , sz] = lobbyLight.sun.direction;
                const shoulder = Math.max(
                    measureBank(numbers, x + sx, z + sz),
                    measureBank(numbers, x + 2 * sx, z + 2 * sz) * 0.72,
                    measureBank(numbers, x + 1.9, z + 1.25) * 0.64,
                );
                const crest = ease(0.055, 0.16, y);
                const lee = ease(0.006, 0.09, shoulder - y) * (1 - crest);
                tint.r *= 1 + 0.17 * crest - 0.51 * lee;
                tint.g *= 1 + 0.09 * crest - 0.25 * lee;
                tint.b *= 1 + 0.65 * lee;
            }
            positions.push(x, y - 0.02, z);
            normals.push(-slopeX / size, (step * 2) / size, -slopeZ / size);
            colors.push(tint.r, tint.g, tint.b);
            inland.push(isRock ? peakInland : from);
            offshore.push(from < -24 && y < seaLevel);
        }
    const index: number[] = [];
    for (let row = 0; row < rows.length - 1; row++)
        for (let column = 0; column < line - 1; column++) {
            const a = row * line + column;
            const corners = [a, a + 1, a + line, a + line + 1];
            if (corners.every((at) => offshore[at])) continue;
            index.push(a, a + line, a + 1, a + 1, a + line, a + line + 1);
        }

    if (lobby) {
        // Short, irregular skirts in this draw. Their edges sink through
        // the grid so they can follow a post more closely than its spacing.
        const addDrift = (
            across: number,
            deep: number,
            point: (u: number, v: number) => readonly [number, number, number],
        ) => {
            const stride = deep + 1;
            const tangent = new Vector3();
            const normal = new Vector3();
            for (let i = 0; i <= across; i++)
                for (let j = 0; j <= deep; j++) {
                    const u = i / across;
                    const v = j / deep;
                    const [x, y, z] = point(u, v);
                    const a = point(u + 0.01, v);
                    const b = point(u, v + 0.01);
                    tangent.set(a[0] - x, a[1] - y, a[2] - z);
                    normal
                        .set(b[0] - x, b[1] - y, b[2] - z)
                        .cross(tangent)
                        .normalize();
                    const at = inland.length;
                    positions.push(x, y, z);
                    normals.push(normal.x, normal.y, normal.z);
                    inland.push(measureWaterline(numbers, x) + z);
                    // A drift covers even the paved apron at the wall.
                    cover.push(-1);
                    colors.push(palette.sand.r, palette.sand.g, palette.sand.b);
                    if (i < across && j < deep)
                        index.push(
                            at,
                            at + 1,
                            at + stride,
                            at + stride,
                            at + 1,
                            at + stride + 1,
                        );
                }
        };
        const collar = (x: number, z: number, span: number) => {
            addDrift(6, 6, (u, v) => {
                const dx = 2 * u - 1;
                const dz = 2 * v - 1;
                const px = x + span * dx * (1 - 0.28 * dx);
                const pz = z + span * dz * 0.76;
                const grain = sampleNoise(px * 3, pz * 3);
                const rise =
                    ease(1, 0.15, Math.hypot(dx, dz)) * (0.14 + grain * 0.07);
                return [px, measureGround(numbers, px, pz) - 0.044 + rise, pz];
            });
        };
        // Feet of the splayed lookout, ladder, leaning palm and ramp.
        for (const side of [-1, 1]) {
            for (const end of [-1, 1])
                collar(-14 + side * 2.69, -38 + end * 2.69, 0.9);
            collar(-14 + side * 0.51, -34.1, 0.65);
            collar(114.72 + side * 2.47, -41.22 + side * 1.21, 1.35);
        }
        collar(-19, -31.95, 1.1);
        // Drift down the seaward face and around the corner cut.
        const turn = -numbers.length / 2 + numbers.cornerCut;
        addDrift(56, 4, (u, v) => {
            const x = (u - 0.5) * numbers.length;
            // Carry sand beyond the whole paved strip. Short skirts
            // leave a straight dark seam across the wide view.
            const reach = 6.9 + 1.5 * sampleNoise(x * 0.4, 0.8);
            const z =
                -numbers.width / 2 +
                Math.max(0, turn - x) +
                reach * (v - 1) -
                0.02;
            const h = sampleNoise(x * 0.46, z * 0.8);
            const rise =
                ease(0, 0.94, v) *
                (0.15 + 0.16 * h + 0.14 * sampleNoise(x * 0.22, 1.8)) *
                ease(0, 0.05, Math.min(u, 1 - u));
            return [x, -0.04 + rise, z];
        });
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setAttribute("inland", new Float32BufferAttribute(inland, 1));
    geometry.setAttribute("cover", new Float32BufferAttribute(cover, 1));
    geometry.setIndex(index);
    return geometry;
}

/** A range's mesh placed in the world as the land's material reads it: its
 *  rock and, by its colour's alpha, its woods. */
export function placeRange(mesh: BufferGeometry, matrix: Matrix4) {
    const geometry = readPlain(mesh, matrix);
    const color = mesh.getAttribute("color");
    const corners = geometry.getAttribute("position").count;
    geometry.deleteAttribute("drift");
    geometry.setAttribute(
        "inland",
        new Float32BufferAttribute(
            Array.from({ length: corners }, (_, i) =>
                color.getW(i) > 0.5 ? treeInland : peakInland,
            ),
            1,
        ),
    );
    geometry.setAttribute(
        "cover",
        new Float32BufferAttribute(new Array(corners).fill(0), 1),
    );
    return geometry;
}

/** The woods on the hills past the town, as round crowns, from `count`
 *  tries. */
export function buildWoods(
    numbers: ArenaNumbers,
    count: number,
    distant = false,
) {
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const tint = new Color();
    const at = new Vector3();
    const normal = new Vector3();
    const grow = (foot: Vector3, size: number, seed: number) => {
        const sides = 5;
        const tall = size * (0.95 + hashPair(seed, 3) * 0.6);
        const corner = (side: number, ring: number) => {
            const angle = ((side + seed * 0.37) / sides) * Math.PI * 2;
            //  No two sides stand out alike, so none reads as a drawn shape.
            const uneven =
                0.72 + hashPair(seed * 5 + (side % sides), ring + 7) * 0.5;
            const wide = (ring === 0 ? 0.8 : ring === 1 ? 1 : 0) * uneven;
            at.set(
                Math.cos(angle) * wide * size,
                (ring === 0 ? -0.35 : ring === 1 ? 0.4 * uneven : 0.82) * tall,
                Math.sin(angle) * wide * size,
            );
            normal
                .copy(at)
                .setY(at.y * 1.4)
                .normalize();
            tint.copy(palette.wood)
                .lerp(palette.leaf, 0.25 + hashPair(seed, 5) * 0.5)
                .multiplyScalar(ring === 0 ? 0.8 : ring === 1 ? 1.15 : 1.35);
            at.add(foot);
            positions.push(at.x, at.y, at.z);
            normals.push(normal.x, normal.y, normal.z);
            colors.push(tint.r, tint.g, tint.b);
        };
        for (let side = 0; side < sides; side++) {
            corner(side + 1, 0);
            corner(side, 0);
            // From the court these crowns are over 140 m away. At Low
            // join each foot straight to its top, keeping every tree.
            if (distant) {
                corner(side, 2);
                continue;
            }
            corner(side, 1);
            corner(side + 1, 0);
            corner(side, 1);
            corner(side + 1, 1);
            corner(side + 1, 1);
            corner(side, 1);
            corner(side, 2);
        }
    };
    const foot = new Vector3();
    const rows = listRows(numbers);
    for (let i = 0; i < count; i++) {
        const bearing = hashPair(i, 31) * Math.PI * 2;
        const away = 168 + 330 * hashPair(i, 32);
        const x = Math.cos(bearing) * away * 1.14;
        const z = Math.sin(bearing) * away;
        if (!isOpen(numbers, x, z, 8)) continue;
        const isTown = away < 330;
        if (sampleNoise(x * 0.016 + 70, z * 0.016) < (isTown ? 0.3 : 0.4))
            continue;
        //  In the town they fill the ground between the rows, clear of the
        //  windows.
        const size = isTown
            ? 2.6 + hashPair(i, 34) * 2.6
            : 4 + hashPair(i, 34) * 4;
        const isIn = rows.some((row) => {
            const yaw = (row.turn * Math.PI) / 180;
            const dx = x - row.x;
            const dz = z - row.z;
            const along = dx * Math.cos(yaw) - dz * Math.sin(yaw);
            const ahead = dx * Math.sin(yaw) + dz * Math.cos(yaw);
            return (
                Math.abs(along) < 13 + size && ahead > -6 - size && ahead < 11
            );
        });
        if (isIn) continue;
        foot.set(x, measureGround(numbers, x, z), z);
        grow(foot, size, i);
    }
    //  Scrub and low boulders on the bare sand past both ends, up to the foot
    //  of the ranges.
    for (let i = 0; i < count / 3; i++) {
        const x = (i % 2 ? 1 : -1) * (150 + hashPair(i, 41) * 230);
        const from = 14 + hashPair(i, 42) ** 1.4 * 70;
        const z = seaSide * (measureWaterline(numbers, x) - from);
        if (Math.abs(z - measureRoad(x)) < 14) continue;
        if (sampleNoise(x * 0.05 + 20, z * 0.05) < 0.6) continue;
        foot.set(x, measureGround(numbers, x, z), z);
        grow(foot, 0.7 + hashPair(i, 43) * 1.1, i);
    }
    const corners = positions.length / 3;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    geometry.setAttribute(
        "inland",
        new Float32BufferAttribute(new Array(corners).fill(treeInland), 1),
    );
    geometry.setAttribute(
        "cover",
        new Float32BufferAttribute(new Array(corners).fill(0), 1),
    );
    geometry.setIndex(Array.from({ length: corners }, (_, i) => i));
    return geometry;
}

/** The sea, a strip along the waterline and out to the horizon, each point
 *  holding how far out from the waterline it is. It starts under the beach. */
export function buildSea(numbers: ArenaNumbers, cells: number, lobby = false) {
    // Half a metre across the short breakers. Along them, concentrate
    // columns on the stretch between the home camera and the pier.
    const rows = lobby
        ? [
              -6,
              ...Array.from({ length: 39 }, (_, i) => i / 2 - 1),
              19,
              20,
              23,
              26,
              32,
              44,
              80,
              160,
              330,
              620,
              960,
          ]
        : [-6, 0, 6, 14, 26, 44, 80, 160, 330, 620, 960];
    const grid = Array.from({ length: cells + 1 }, (_, i) =>
        spread((i / cells) * 2 - 1),
    );
    const columns = lobby
        ? [
              ...grid.filter((x) => x < -60),
              // Resolve the moving edge nearest the eye with the same
              // number of columns. Beyond the breakwater it is a band.
              ...Array.from({ length: 50 }, (_, i) => -60 + i * 0.6),
              ...Array.from({ length: 22 }, (_, i) => -30 + i * 1.5),
              ...Array.from({ length: 30 }, (_, i) => 3 + i * (88.5 / 29)),
              ...grid.filter((x) => x > 91.5),
          ]
        : grid;
    const positions: number[] = [];
    const offshore: number[] = [];
    for (const out of rows)
        for (const x of columns) {
            const line = measureWaterline(numbers, x);
            positions.push(
                x,
                seaLevel,
                seaSide * Math.min(line + out, Math.max(worldReach, line + 1)),
            );
            offshore.push(out);
        }
    const index: number[] = [];
    const line = columns.length;
    for (let row = 0; row < rows.length - 1; row++)
        for (let column = 0; column < line - 1; column++) {
            const a = row * line + column;
            index.push(a, a + 1, a + line, a + 1, a + line + 1, a + line);
        }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("offshore", new Float32BufferAttribute(offshore, 1));
    geometry.setIndex(index);
    return geometry;
}
