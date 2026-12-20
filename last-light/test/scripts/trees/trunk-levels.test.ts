// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import models from "../../../src/models.json";

//  A painted tree's far level and its impostor draw the near level's trunk
//  at the near level's width, so the switch changes the bark's detail and
//  never the trunk's thickness, as SpeedTree's and Unreal's level sets keep
//  a silhouette. Each level's trunk is cut at three or four heights and its width
//  read from every bearing (a far trunk 1.3 to 1.5 times as wide
//  read as a step at the 50 m switch).
const forest = join(import.meta.dirname, "../../../public");
const manifest = models as Record<string, { path: string }>;
const species = Object.keys(manifest).filter(
    (id) =>
        /^(spruce|sapling-spruce)-.*-v2$/.test(id) && `${id}-far` in manifest,
);

type Point = readonly [number, number];
interface Primitive {
    material: string;
    /** Each corner in the scene's frame, after its node's world matrix. */
    positions: Float32Array;
    /** Each corner's texture coordinates, the bark map's tiles on a trunk. */
    uvs: Float32Array;
    indices: Uint16Array | Uint32Array;
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** Each primitive of a GLB as the scene draws it: its material's name, its
 *  corners placed by its node's world matrix, and its triangles' indices. */
async function readPrimitives(file: string): Promise<Primitive[]> {
    const document = await io.read(file);
    return document
        .getRoot()
        .listNodes()
        .flatMap((node) => {
            const mesh = node.getMesh();
            if (!mesh) return [];
            const world = new Matrix4().fromArray(node.getWorldMatrix());
            return mesh.listPrimitives().map((primitive) => {
                const local = primitive.getAttribute("POSITION")!.getArray()!;
                const positions = new Float32Array(local.length);
                const corner = new Vector3();
                for (let index = 0; index < local.length; index += 3) {
                    corner.fromArray(local, index).applyMatrix4(world);
                    corner.toArray(positions, index);
                }
                return {
                    material: primitive.getMaterial()?.getName() ?? "",
                    positions,
                    uvs: primitive
                        .getAttribute("TEXCOORD_0")!
                        .getArray() as Float32Array,
                    indices: primitive.getIndices()!.getArray() as
                        Uint16Array | Uint32Array,
                };
            });
        });
}

const readLevel = (id: string) =>
    readPrimitives(join(forest, manifest[id].path));
const findTrunk = (primitives: Primitive[]) =>
    primitives.find(
        ({ material }) => material === "bark" || material === "far-bark",
    );

/** Where a trunk's surface crosses the height `y`, as points across x and
 *  z, leaving out a dead stub's points past half again the median reach. */
function cutTrunk({ positions, indices }: Primitive, y: number): Point[] {
    const points: [number, number][] = [];
    for (let corner = 0; corner < indices.length; corner += 3)
        for (let edge = 0; edge < 3; edge++) {
            const a = indices[corner + edge] * 3;
            const b = indices[corner + ((edge + 1) % 3)] * 3;
            const [ay, by] = [positions[a + 1], positions[b + 1]];
            if (ay === by || (ay - y) * (by - y) > 0) continue;
            const share = (y - ay) / (by - ay);
            points.push([
                positions[a] + (positions[b] - positions[a]) * share,
                positions[a + 2] +
                    (positions[b + 2] - positions[a + 2]) * share,
            ]);
        }
    const centre = points.reduce(
        (sum, [x, z]) => [
            sum[0] + x / points.length,
            sum[1] + z / points.length,
        ],
        [0, 0],
    );
    const reach = ([x, z]: Point) => Math.hypot(x - centre[0], z - centre[1]);
    const median = points.map(reach).sort((a, b) => a - b)[points.length >> 1];
    return points.filter((point) => reach(point) <= 1.5 * median);
}

/** A cut's width seen from each whole degree of bearing. */
function measureWidths(points: Point[]) {
    return Array.from({ length: 180 }, (_, degree) => {
        const [x, z] = [
            Math.cos((degree * Math.PI) / 180),
            Math.sin((degree * Math.PI) / 180),
        ];
        const along = points.map(([px, pz]) => px * x + pz * z);
        return Math.max(...along) - Math.min(...along);
    });
}
const calculateMean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;

/** The highest or lowest height a level's primitive of `material` reaches. */
function readHeight(
    level: Primitive[],
    material: string,
    pick: "top" | "foot",
) {
    const primitive = level.find((one) => one.material === material)!;
    const heights = primitive.positions.filter((_, index) => index % 3 === 1);
    return pick === "top" ? Math.max(...heights) : Math.min(...heights);
}

/** Whether a tree's impostor carries its trunk as geometry: a tree whose
 *  limbs leave the trunk above 3.5 m, as painted_spruce_impostor.py
 *  decides; the rest, and a sapling with no limb at all, paint the trunk on
 *  the cards. */
const carriesTrunk = (near: Primitive[]) =>
    near.some(({ material }) => material === "limb") &&
    readHeight(near, "limb", "foot") > 3.5;

/** The heights a player reads a trunk at: on an adult its foot, breast
 *  height, under its crown where the crown leaves room, and where its lowest
 *  limb leaves it, which an impostor's trunk stops just over; a young tree's
 *  stem at shares of its height. */
function listHeights(near: Primitive[]) {
    const top = readHeight(near, "bark", "top");
    if (top < 6) return [0.1, 0.3, 0.6].map((share) => share * top);
    const underCrown = readHeight(near, "foliage", "foot") - 1.5;
    const limbFoot = readHeight(near, "limb", "foot");
    return [0.6, 1.3, underCrown, limbFoot].filter(
        (height, index) => index < 2 || height > 1.3,
    );
}

describe("the painted trees' trunks across their levels", () => {
    it("finds all 14 painted spruces with far levels", () => {
        expect(species).toHaveLength(14);
    });

    it.each(species)("%s's far trunk is its near trunk's width", async (id) => {
        const near = await readLevel(id);
        const nearTrunk = findTrunk(near)!;
        for (const level of [`${id}-far`, `${id}-impostor`]) {
            const trunk = findTrunk(await readLevel(level));
            //  An impostor that paints its trunk on its cards draws none.
            if (level.endsWith("-impostor") && !carriesTrunk(near)) {
                expect(trunk, level).toBeUndefined();
                continue;
            }
            expect(trunk, level).toBeDefined();
            for (const height of listHeights(near)) {
                const where = `${level} at ${height.toFixed(1)} m`;
                const nearWidths = measureWidths(cutTrunk(nearTrunk, height));
                //  An impostor's trunk stops just over the lowest limb,
                //  the highest height read.
                const cut = cutTrunk(trunk!, height);
                expect(cut.length, where).toBeGreaterThan(0);
                const widths = measureWidths(cut);
                expect(
                    Math.abs(
                        calculateMean(widths) / calculateMean(nearWidths) - 1,
                    ),
                    where,
                ).toBeLessThan(0.03);
                widths.forEach((width, bearing) =>
                    expect(
                        Math.abs(width / nearWidths[bearing] - 1),
                        `${where}, ${bearing} degrees`,
                    ).toBeLessThan(0.05),
                );
            }
        }
    });

    //  A corner's bark tile follows its bearing round the trunk, so a far
    //  ring turned onto the root lobes lays the map where the near ring
    //  lays it, and the swap moves no plate.
    it.each(species)(
        "%s's far trunk lays the near trunk's bark",
        async (id) => {
            const near = findTrunk(await readLevel(id))!;
            const far = findTrunk(await readLevel(`${id}-far`))!;
            //  Each near ring's corners, by height, each counted once (the
            //  seam's corner is written twice), as its bearing and its tile.
            const rings = new Map<
                string,
                { x: number; z: number; u: number }[]
            >();
            const counted = new Set<string>();
            for (let index = 0; index < near.positions.length; index += 3) {
                const [x, y, z] = near.positions.slice(index, index + 3);
                const corner = `${x.toFixed(4)} ${y.toFixed(3)} ${z.toFixed(4)}`;
                if (counted.has(corner)) continue;
                counted.add(corner);
                const key = y.toFixed(3);
                rings.set(key, [
                    ...(rings.get(key) ?? []),
                    { x, z, u: near.uvs[(index / 3) * 2] },
                ]);
            }
            /** The difference of two tiles' phases, from minus half a tile
             *  to half a tile: the bark map repeats every tile, so the
             *  levels agree where their phases do, whatever their origin. */
            const wrapTiles = (difference: number) =>
                ((((difference + 0.5) % 1) + 1) % 1) - 0.5;
            let read = 0;
            for (let index = 0; index < far.positions.length; index += 3) {
                const ring = rings.get(far.positions[index + 1].toFixed(3));
                if (!ring) continue;
                read++;
                const centre = ring.reduce(
                    (sum, { x, z }) => [
                        sum[0] + x / ring.length,
                        sum[1] + z / ring.length,
                    ],
                    [0, 0],
                );
                const bearingOf = (x: number, z: number) =>
                    Math.atan2(z - centre[1], x - centre[0]);
                const corners = ring
                    .map((corner) => ({
                        ...corner,
                        bearing: bearingOf(corner.x, corner.z),
                    }))
                    .sort((a, b) => a.bearing - b.bearing);
                //  The near ring's tile at the far corner's bearing, read
                //  between the two near corners either side of it.
                const bearing = bearingOf(
                    far.positions[index],
                    far.positions[index + 2],
                );
                const after = corners.findIndex(
                    (corner) => corner.bearing >= bearing,
                );
                const next = corners[after === -1 ? 0 : after];
                const before =
                    corners[
                        ((after === -1 ? corners.length : after) -
                            1 +
                            corners.length) %
                            corners.length
                    ];
                const span =
                    (next.bearing - before.bearing + 2 * Math.PI) %
                        (2 * Math.PI) || 2 * Math.PI;
                const share =
                    ((bearing - before.bearing + 2 * Math.PI) % (2 * Math.PI)) /
                    span;
                const nearTile =
                    before.u + wrapTiles(next.u - before.u) * share;
                expect(
                    Math.abs(wrapTiles(far.uvs[(index / 3) * 2] - nearTile)),
                    `${id}-far at ${far.positions[index + 1].toFixed(2)} m`,
                ).toBeLessThan(0.05);
            }
            expect(read).toBeGreaterThan(0);
        },
    );
});
