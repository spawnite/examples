// @vitest-environment node
import { NodeIO } from "@gltf-transform/core";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { packFarModel, PackModel } from "../../src/woodsman/Pack";
import { packGlowU } from "../../src/forest/propMaterials";

/** A part's corners in the rucksack's file, in the file's axes: x his
 *  right, y up from the load's foot, z out from his back, with its
 *  triangles as triples of corners. */
interface Corner {
    at: number[];
    uv: number[];
    normal: number[];
    colour: number[];
}

/** A part of the rucksack's one slot: the canvas and bedroll, which lay
 *  the weave along their faces, the leather, iron and thread, which stand
 *  at one spot of it, and the vents' embers, which stand past every other
 *  face's UVs where the emission lights them. */
type Part = "canvas" | "leather" | "glow";

/** Metres from the bedroll's middle to the rim of each end, half its
 *  `roll_length` in `models/pack_kit.py`. An end's dish and the round's
 *  last rings stand within 1.5 cm of it. */
const rollHalf = 0.19;
/** Where an end's faces start along the roll. */
const endStart = rollHalf - 0.015;

/** The UV a corner's `part` is read from: the most corners stand at the
 *  leather's spot, and the embers far along u. */
function readPartOf(corners: Corner[]) {
    const counts = new Map<string, number>();
    for (const { uv } of corners) {
        const key = uv.join();
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const [spot] = [...counts].sort((a, b) => b[1] - a[1])[0];
    return (corner: Corner): Part =>
        corner.uv[0] > 50
            ? "glow"
            : corner.uv.join() === spot
              ? "leather"
              : "canvas";
}

async function readSurface(part: Part) {
    const { corners, triangles } = await readFile();
    const partOf = readPartOf(corners);
    const own = triangles.filter((triangle) =>
        triangle.every((corner) => partOf(corner) === part),
    );
    return { corners: [...new Set(own.flat())], triangles: own };
}

async function readFile(model: string = PackModel.Rucksack) {
    const file = await new NodeIO().read(
        join(import.meta.dirname, `../../public/assets/${model}.glb`),
    );
    const corners: Corner[] = [];
    const triangles: Corner[][] = [];
    for (const mesh of file.getRoot().listMeshes())
        for (const primitive of mesh.listPrimitives()) {
            const points = primitive.getAttribute("POSITION");
            const uvs = primitive.getAttribute("TEXCOORD_0");
            const normals = primitive.getAttribute("NORMAL");
            const colours = primitive.getAttribute("COLOR_0");
            const indices = primitive.getIndices();
            const own: Corner[] = [];
            for (let index = 0; index < (points?.getCount() ?? 0); index++)
                own.push({
                    at: points?.getElement(index, [0, 0, 0]) ?? [0, 0, 0],
                    uv: uvs?.getElement(index, [0, 0]) ?? [0, 0],
                    normal: normals?.getElement(index, [0, 0, 0]) ?? [0, 0, 0],
                    colour: colours?.getElement(index, [0, 0, 0]) ?? [0, 0, 0],
                });
            for (let k = 0; k + 2 < (indices?.getCount() ?? 0); k += 3)
                triangles.push(
                    [0, 1, 2].map(
                        (corner) => own[indices?.getScalar(k + corner) ?? 0],
                    ),
                );
            corners.push(...own);
        }
    return { corners, triangles };
}

/** Each edge of a triangle: its length in metres, and the tiles of the
 *  weave it lays per metre. A stretched face lays few along one edge, a
 *  crowded one many. */
function readEdges(triangle: Corner[]) {
    return triangle.map((from, corner) => {
        const to = triangle[(corner + 1) % 3];
        const metres = Math.hypot(
            ...to.at.map((value, axis) => value - from.at[axis]),
        );
        const tiles = Math.hypot(to.uv[0] - from.uv[0], to.uv[1] - from.uv[1]);
        return { metres, tilesPerMetre: tiles / metres };
    });
}

/** The pieces a material's triangles join into, corners welded where
 *  they stand at the same place, each piece as its corners and its
 *  triangles. */
function readPieces({
    corners,
    triangles,
}: Awaited<ReturnType<typeof readSurface>>) {
    const place = new Map<string, number>();
    const at = (corner: Corner) => {
        const key = corner.at.map((value) => Math.round(value * 1e4)).join();
        if (!place.has(key)) place.set(key, place.size);
        return place.get(key) ?? 0;
    };
    corners.forEach(at);
    const parent = [...place.values()];
    const find = (index: number): number =>
        parent[index] === index ? index : (parent[index] = find(parent[index]));
    for (const triangle of triangles) {
        const [first, ...rest] = triangle.map((corner) => find(at(corner)));
        for (const other of rest) parent[find(other)] = find(first);
    }
    const pieces = new Map<
        number,
        { corners: Corner[]; triangles: Corner[][] }
    >();
    const pieceOf = (corner: Corner) => {
        const root = find(at(corner));
        const piece = pieces.get(root) ?? { corners: [], triangles: [] };
        pieces.set(root, piece);
        return piece;
    };
    for (const corner of corners) pieceOf(corner).corners.push(corner);
    for (const triangle of triangles)
        pieceOf(triangle[0]).triangles.push(triangle);
    return [...pieces.values()];
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

/** The bedroll: the canvas's one piece wholly over the body's top, 0.5 m
 *  over the load's foot, where the body and its flap reach below. */
async function readBedroll() {
    const rolls = readPieces(await readSurface("canvas")).filter(
        ({ corners }) => corners.every(({ at }) => at[1] > 0.5),
    );
    expect(rolls).toHaveLength(1);
    return rolls[0];
}

describe("the rucksack's surface", () => {
    it("stands each vent's ember at the game's glow u plus its heat, and every other face short of it", async () => {
        const { corners } = await readFile();
        const glow = corners.filter(({ uv }) => uv[0] >= packGlowU);
        expect(glow.length).toBeGreaterThan(0);
        for (const { uv, colour } of glow) {
            expect(uv[0]).toBeLessThanOrEqual(packGlowU + 1);
            //  Black, so the lit slot adds no light of its own to the
            //  emission.
            expect(colour).toEqual([0, 0, 0]);
        }
        const rest = corners.filter(({ uv }) => uv[0] < packGlowU);
        expect(Math.max(...rest.map(({ uv }) => Math.abs(uv[0])))).toBeLessThan(
            packGlowU / 10,
        );
    });

    it("keeps every vent whole on the far level, so its glow does not go out past the switch", async () => {
        //  Each vent triangle by where its corners stand and their heat, in
        //  any order of faces, so a moved, turned or reheated vent fails.
        const readVents = async (model: string) => {
            const vents = (await readFile(model)).triangles.filter((triangle) =>
                triangle.every(({ uv }) => uv[0] >= packGlowU),
            );
            for (const { colour } of vents.flat())
                expect(colour, model).toEqual([0, 0, 0]);
            const key = (values: number[]) =>
                values.map((value) => value.toFixed(4)).join(",");
            //  Each triangle turned to start at its least corner, keeping
            //  its winding, since the canvas draws one side only.
            return vents
                .map((triangle) => {
                    const corners = triangle.map(
                        ({ at, uv }) => `${key(at)}|${key(uv)}`,
                    );
                    const first = corners.indexOf([...corners].sort()[0]);
                    return [
                        ...corners.slice(first),
                        ...corners.slice(0, first),
                    ].join(" ");
                })
                .sort();
        };
        const near = await readVents(PackModel.Rucksack);
        expect(near.length).toBeGreaterThan(0);
        expect(await readVents(packFarModel)).toEqual(near);
    });

    it("lays the canvas's weave round the bedroll, so the roll reads woven and not as clay", async () => {
        //  Its wool takes the canvas's weave: 0.38 m long and about 0.44 m
        //  round, so over 3 tiles of 12 cm each way.
        const { corners } = await readBedroll();
        expect(spread(corners.map(({ uv }) => uv[0]))).toBeGreaterThan(3);
        expect(spread(corners.map(({ uv }) => uv[1]))).toBeGreaterThan(3);
    });

    it("lays the weave at the canvas's own size on every face of the bedroll, its dished ends included", async () => {
        //  A 12 cm tile is 8.3 tiles a metre. A face that stretches or
        //  crowds it past a factor of two reads as a smear or a moire.
        const { triangles } = await readBedroll();
        expect(triangles.length).toBeGreaterThan(1000);
        //  The outer turn's lip steps 7 mm out from the roll, where the
        //  weave runs round the roll and not up the step, so its short
        //  edges are left out of the stretch's floor.
        const edges = triangles.flatMap(readEdges);
        expect(
            Math.max(...edges.map(({ tilesPerMetre }) => tilesPerMetre)),
        ).toBeLessThan(8.3 * 2);
        expect(
            Math.min(
                ...edges
                    .filter(({ metres }) => metres > 0.01)
                    .map(({ tilesPerMetre }) => tilesPerMetre),
            ),
        ).toBeGreaterThan(8.3 / 2);
    });

    it("spreads the weave over every face of the bedroll, so no face folds it to a line", async () => {
        //  Edges alone pass a face whose UVs fall on one line. Its weave's
        //  area over its own, square-rooted, reads tiles a metre and holds
        //  within a factor of two of 8.3 on every face, the lip's included.
        const area = (corners: number[][]) => {
            const [a, b, c] = corners.map((point) => [...point, 0, 0]);
            const u = [0, 1, 2].map((axis) => b[axis] - a[axis]);
            const w = [0, 1, 2].map((axis) => c[axis] - a[axis]);
            return (
                Math.hypot(
                    u[1] * w[2] - u[2] * w[1],
                    u[2] * w[0] - u[0] * w[2],
                    u[0] * w[1] - u[1] * w[0],
                ) / 2
            );
        };
        const { triangles } = await readBedroll();
        const tilesPerMetre = triangles.map((triangle) =>
            Math.sqrt(
                area(triangle.map(({ uv }) => uv)) /
                    area(triangle.map(({ at }) => at)),
            ),
        );
        expect(Math.min(...tilesPerMetre)).toBeGreaterThan(8.3 / 2);
        expect(Math.max(...tilesPerMetre)).toBeLessThan(8.3 * 2);
    });

    it("shades the bedroll's round evenly along it but under its straps, so no dark band stands near its ends", async () => {
        //  Each ring round the roll, by its place along it, reads its
        //  corners' mean luminance. Away from the straps (0.088 m out,
        //  their pinch and bunching 4.5 cm either side) and the ends'
        //  rounding, every ring holds within a fifth of the rings' median:
        //  a painted band near each end read a third of it.
        const { corners } = await readBedroll();
        const rings = new Map<number, number[]>();
        for (const { at, colour } of corners) {
            const along = Math.abs(at[0]);
            if (along > rollHalf - 0.02 || Math.abs(along - 0.088) < 0.045)
                continue;
            const key = Math.round(at[0] * 1000);
            const luminance =
                0.2126 * colour[0] + 0.7152 * colour[1] + 0.0722 * colour[2];
            rings.set(key, [...(rings.get(key) ?? []), luminance]);
        }
        const means = [...rings.values()]
            .filter((values) => values.length >= 12)
            .map((values) => values.reduce((a, b) => a + b, 0) / values.length);
        expect(means.length).toBeGreaterThan(8);
        const median = [...means].sort((a, b) => a - b)[
            Math.floor(means.length / 2)
        ];
        for (const mean of means) {
            expect(mean / median).toBeGreaterThan(0.8);
            expect(mean / median).toBeLessThan(1.2);
        }
    });

    it("meets each end of the bedroll at a crisp edge, so the round does not shade soft into its end", async () => {
        //  At the round's last ring the file holds each corner twice, once
        //  for the round and once for the end, their normals more than 45
        //  degrees apart. One shared normal blends the two faces' light.
        const { corners } = await readBedroll();
        for (const side of [-1, 1]) {
            const rim = corners.filter(
                ({ at }) => Math.abs(side * at[0] - rollHalf) < 0.0005,
            );
            const places = new Map<string, number[][]>();
            for (const { at, normal } of rim) {
                const key = at.map((value) => Math.round(value * 1e4)).join();
                places.set(key, [...(places.get(key) ?? []), normal]);
            }
            const outer = [...places.values()].filter(
                (normals) => normals.length >= 2,
            );
            expect(outer.length, `side ${side}`).toBeGreaterThan(12);
            for (const normals of outer) {
                const turn = Math.max(
                    ...normals.flatMap((a) =>
                        normals.map(
                            (b) =>
                                (Math.acos(
                                    Math.min(
                                        1,
                                        a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
                                    ),
                                ) *
                                    180) /
                                Math.PI,
                        ),
                    ),
                );
                expect(turn, `side ${side}`).toBeGreaterThan(45);
            }
        }
    });

    it("faces each end of the bedroll outward, so neither end is culled from outside", async () => {
        //  An end's faces stand past `endStart` along the roll, its dish 6
        //  mm in and its middle 8 mm out of the rim at `rollHalf`. Each one's
        //  winding turns it away from the roll's middle.
        const { triangles } = await readBedroll();
        for (const side of [-1, 1]) {
            const ends = triangles.filter((triangle) =>
                triangle.every(({ at }) => side * at[0] > endStart),
            );
            expect(ends.length, `side ${side}`).toBeGreaterThan(200);
            const inward = ends.filter(([a, b, c]) => {
                const u = [0, 1, 2].map((axis) => b.at[axis] - a.at[axis]);
                const w = [0, 1, 2].map((axis) => c.at[axis] - a.at[axis]);
                return side * (u[1] * w[2] - u[2] * w[1]) < 0;
            });
            expect(inward, `side ${side}`).toHaveLength(0);
        }
    });

    it("faces the bedroll's round outward from the roll's axis, so no face of it is culled from outside", async () => {
        //  The round's faces stand inside `endStart` along the roll, which
        //  runs along x. The bake turns each face away from the roll's
        //  axis (`models/pack_kit.py`), so any face pointing toward it at
        //  all is wound inward, a shallow one beside the outer lip too.
        const { corners, triangles } = await readBedroll();
        const middle = [1, 2].map(
            (axis) =>
                (Math.max(...corners.map(({ at }) => at[axis])) +
                    Math.min(...corners.map(({ at }) => at[axis]))) /
                2,
        );
        const round = triangles.filter((triangle) =>
            triangle.every(({ at }) => Math.abs(at[0]) < endStart),
        );
        expect(round.length).toBeGreaterThan(200);
        const inward = round.filter(([a, b, c]) => {
            const u = [0, 1, 2].map((axis) => b.at[axis] - a.at[axis]);
            const w = [0, 1, 2].map((axis) => c.at[axis] - a.at[axis]);
            const normal = [
                u[1] * w[2] - u[2] * w[1],
                u[2] * w[0] - u[0] * w[2],
                u[0] * w[1] - u[1] * w[0],
            ];
            const out = [1, 2].map(
                (axis, k) =>
                    (a.at[axis] + b.at[axis] + c.at[axis]) / 3 - middle[k],
            );
            const facing =
                (normal[1] * out[0] + normal[2] * out[1]) /
                (Math.hypot(...normal) * Math.hypot(...out));
            return facing < 0;
        });
        expect(inward).toHaveLength(0);
    });

    it("faces each rim of the bedroll outward, and reads every face of the roll as an end, the round or a rim", async () => {
        //  A rim face spans the `endStart` line between an end and the round,
        //  so its outward way lies between the two: away from the roll's
        //  middle point, which a face wound inward points back toward.
        const { corners, triangles } = await readBedroll();
        const middle = [0, 1, 2].map((axis) =>
            axis === 0
                ? 0
                : (Math.max(...corners.map(({ at }) => at[axis])) +
                      Math.min(...corners.map(({ at }) => at[axis]))) /
                  2,
        );
        const isEnd = (triangle: Corner[]) =>
            [-1, 1].some((side) =>
                triangle.every(({ at }) => side * at[0] > endStart),
            );
        const isRound = (triangle: Corner[]) =>
            triangle.every(({ at }) => Math.abs(at[0]) < endStart);
        const rims = triangles.filter(
            (triangle) => !isEnd(triangle) && !isRound(triangle),
        );
        expect(rims.length).toBeGreaterThan(0);
        expect(
            triangles.filter(isEnd).length +
                triangles.filter(isRound).length +
                rims.length,
        ).toBe(triangles.length);
        const inward = rims.filter(([a, b, c]) => {
            const u = [0, 1, 2].map((axis) => b.at[axis] - a.at[axis]);
            const w = [0, 1, 2].map((axis) => c.at[axis] - a.at[axis]);
            const normal = [
                u[1] * w[2] - u[2] * w[1],
                u[2] * w[0] - u[0] * w[2],
                u[0] * w[1] - u[1] * w[0],
            ];
            const out = [0, 1, 2].map(
                (axis) =>
                    (a.at[axis] + b.at[axis] + c.at[axis]) / 3 - middle[axis],
            );
            const facing =
                normal.reduce(
                    (sum, value, axis) => sum + value * out[axis],
                    0,
                ) /
                (Math.hypot(...normal) * Math.hypot(...out));
            return facing < 0;
        });
        expect(inward).toHaveLength(0);
    });

    it("pipes each side's back corner in one leather strip up the body, so the sides read as sewn panels", async () => {
        //  The piping runs from 3 cm over the body's foot, 0.17 m, to 3 cm
        //  under its top, 0.6 m, a hand's width out to each side and
        //  within 2 cm of his back. A strap or a buckle across the side
        //  is short; the shoulder straps stand inside 0.11 m.
        const pieces = readPieces(await readSurface("leather"));
        for (const side of [-1, 1]) {
            const strips = pieces
                .map(({ corners }) => corners.map(({ at }) => at))
                .filter((points) =>
                    points.every(
                        ([x, , z]) => side * x > 0.12 && z > 0 && z < 0.02,
                    ),
                )
                .map((points) => points.map(([, y]) => y));
            const reaching = strips.filter(
                (heights) =>
                    Math.min(...heights) < 0.21 && Math.max(...heights) > 0.56,
            );
            expect(reaching, `side ${side}`).toHaveLength(1);
        }
    });
});
