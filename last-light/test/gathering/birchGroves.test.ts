// @vitest-environment node
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { Matrix4, Vector3 } from "three";
import { expect, test, vi } from "vitest";
import {
    birchGroves,
    birchHeights,
    readStandCollider,
    readStandModel,
    spawnBirchGrove,
    standModels,
} from "../../src/forest/standTrees";
import {
    livingBirchFarModel,
    livingBirchModel,
    livingBirchTrunk,
} from "../../src/content/living-birch-shape";
import {
    listForestSites,
    listForestSitesOn,
    readBarkRadius,
    readNodeReach,
} from "../../src/gathering/forestSites";
import { isInsideLine } from "../../src/gathering/bands";
import { NodeKind } from "../../src/gathering/kinds";
import {
    forestEdgeValley,
    gameValley,
    valleySpawn,
} from "../../src/lantern/valley";
import forestEdgeMap from "../../src/maps/forest-edge.json";
import valleyMap from "../../src/maps/valley.json";
import models from "../../src/models.json";

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});

const sites = listForestSitesOn(
    createGroundSurface(heightfieldMapSchema.parse(valleyMap)),
);
const marked = sites.filter((site) => site.kind === NodeKind.MarkedTree);
const edgeSurface = createGroundSurface(
    heightfieldMapSchema.parse(forestEdgeMap),
);
const standsAs = (site: (typeof sites)[number]) =>
    readStandModel({ ...site.tree!, x: site.x, z: site.z }).name;
const birches = marked.filter((site) => standsAs(site) === livingBirchModel);
const inSpawnGrove = (site: { x: number; z: number }) =>
    Math.hypot(site.x - spawnBirchGrove.x, site.z - spawnBirchGrove.z) <
    spawnBirchGrove.radius;
/** The Woods' full-grown stand: every marked tree inside the line. */
const woods = marked.filter((site) => isInsideLine(site.x, site.z));

/** The birches as groves: each birch joined to every other within
 *  `link` metres, a crown or two apart. */
function listGroups(link: number) {
    const groups: (typeof birches)[] = [];
    const left = new Set(birches);
    for (const first of birches) {
        if (!left.has(first)) continue;
        left.delete(first);
        const group = [first];
        for (let index = 0; index < group.length; index++)
            for (const other of left)
                if (
                    Math.hypot(
                        other.x - group[index].x,
                        other.z - group[index].z,
                    ) < link
                ) {
                    left.delete(other);
                    group.push(other);
                }
        groups.push(group);
    }
    return groups;
}

test("the spawn's grove stands 40 m ahead of the spawn as the leafed birch, each chopping on its first strike", () => {
    const grove = marked.filter(inSpawnGrove);
    expect(
        grove.filter((site) => standsAs(site) === livingBirchModel).length,
    ).toBeGreaterThanOrEqual(5);
});

test("the forest edge's old slice stands no grove, though the rules read the valley", () => {
    const edge = listForestSites(
        {
            readHeight: (x, z) => edgeSurface.readHeightAt({ x, z }),
            readSlope: (x, z) => edgeSurface.readSlopeAt({ x, z }),
            readNormal: (x, z, out) => edgeSurface.readNormalAt({ x, z }, out),
            half: edgeSurface.size / 2,
        },
        edgeSurface.sea,
        forestEdgeValley,
    ).filter((site) => site.kind === NodeKind.MarkedTree);
    expect(edge.length).toBeGreaterThan(100);
    expect(edge.some((site) => site.tree?.isBirch)).toBe(false);
});

test("every birch chops for plain wood on its first strike, inside the line", () => {
    expect(birches.length).toBeGreaterThan(0);
    for (const site of birches) {
        expect(isInsideLine(site.x, site.z)).toBe(true);
        expect(site.struckFirst?.yield).toBeGreaterThan(0);
    }
});

test("the birches stand in groves of 5 to 12, never singly", () => {
    const groups = listGroups(birchGroves.link);
    expect(groups.length).toBeGreaterThan(10);
    for (const group of groups) {
        expect(group.length).toBeGreaterThanOrEqual(birchGroves.trees.min);
        expect(group.length).toBeLessThanOrEqual(birchGroves.trees.max);
    }
});

test("the groves hold 2 to 4% of the Woods' full-grown stand", () => {
    const share = birches.length / woods.length;
    expect(share).toBeGreaterThanOrEqual(0.02);
    expect(share).toBeLessThanOrEqual(0.04);
});

test("groves stand across the whole Woods band, in every quarter and out to the line", () => {
    const pineDistance = (site: { x: number; z: number }) =>
        Math.hypot(site.x - gameValley.pine.x, site.z - gameValley.pine.z);
    const groups = listGroups(birchGroves.link);
    for (const quarter of [0, 1, 2, 3]) {
        const inQuarter = groups.filter(([site]) => {
            const bearing = Math.atan2(
                site.z - gameValley.pine.z,
                site.x - gameValley.pine.x,
            );
            return (
                Math.floor((bearing + Math.PI) / (Math.PI / 2)) % 4 === quarter
            );
        });
        expect(inQuarter.length).toBeGreaterThanOrEqual(2);
    }
    expect(groups.some(([site]) => pineDistance(site) > 450)).toBe(true);
});

/** Whether a straight walk of `length` metres from `from` along `bearing`,
 *  as a map's bearing from +x toward +z, passes a birch: one ahead of
 *  its start and before its end, within `passing` metres of the way. */
const passesBirch = (
    from: { x: number; z: number },
    bearing: number,
    length: number,
    passing: number,
) =>
    birches.some((site) => {
        const x = site.x - from.x;
        const z = site.z - from.z;
        const along = x * Math.cos(bearing) + z * Math.sin(bearing);
        const aside = -x * Math.sin(bearing) + z * Math.cos(bearing);
        return along > 0 && along <= length && Math.abs(aside) < passing;
    });

test("every first walk out from the spawn, away from the Pine, passes a grove within 150 m", () => {
    const [x, , z] = valleySpawn.position;
    //  The facing as a map bearing: the spawn looks along -sin, -cos.
    const ahead = Math.atan2(
        -Math.cos(valleySpawn.facing),
        -Math.sin(valleySpawn.facing),
    );
    for (let turn = -90; turn <= 90; turn += 30) {
        const bearing = ahead + (turn * Math.PI) / 180;
        //  A grove beside the way, a few trunks into the stand.
        expect(passesBirch({ x, z }, bearing, 150, 40), `turned ${turn}`).toBe(
            true,
        );
    }
});

test("every road out from the plaza passes a grove within 150 m of the plaza's edge", () => {
    for (const bearing of gameValley.roadBearings) {
        const from = {
            x: gameValley.pine.x + Math.cos(bearing) * gameValley.plazaRadius,
            z: gameValley.pine.z + Math.sin(bearing) * gameValley.plazaRadius,
        };
        //  The north-west road crosses thin stand, a tree to 400 square
        //  metres against the Woods' 180, where a grove 60 m off the road
        //  shows across open ground.
        expect(passesBirch(from, bearing, 150, 60)).toBe(true);
    }
});

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const levels = new Map<string, ReturnType<typeof io.read>>();
/** A birch level's file, read once. */
const readLevel = (model: string) => {
    const path = (models as Record<string, { path: string }>)[model].path;
    if (!levels.has(model))
        levels.set(
            model,
            io.read(
                fileURLToPath(new URL(`../../public/${path}`, import.meta.url)),
            ),
        );
    return levels.get(model)!;
};

/** A birch level's trunk cut by the level plane at `height`: where each
 *  trunk triangle within 0.5 m of its vertical axis crosses the plane,
 *  each corner placed by its node's world matrix. A limb or a twig sways
 *  about its own base, its `_BOUGH_PIVOT`, and the trunk about the
 *  origin, so a triangle with a pivot off the origin is left out. */
async function readTrunkRing(model: string, height: number) {
    const document = await readLevel(model);
    const ring: [number, number][] = [];
    const corners = [new Vector3(), new Vector3(), new Vector3()];
    for (const node of document.getRoot().listNodes()) {
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
            const local = primitive.getAttribute("POSITION")!.getArray()!;
            const pivot = primitive.getAttribute("_BOUGH_PIVOT")?.getArray();
            const indices = primitive.getIndices()?.getArray();
            const count = indices?.length ?? local.length / 3;
            for (let first = 0; first < count; first += 3) {
                const vertices = [0, 1, 2].map(
                    (k) => indices?.[first + k] ?? first + k,
                );
                if (
                    pivot &&
                    vertices.some((vertex) =>
                        [0, 1, 2].some((k) => pivot[3 * vertex + k] !== 0),
                    )
                )
                    continue;
                corners.forEach((corner, k) =>
                    corner
                        .fromArray(local, 3 * vertices[k])
                        .applyMatrix4(world),
                );
                if (corners.some(({ x, z }) => Math.hypot(x, z) >= 0.5))
                    continue;
                for (let k = 0; k < 3; k++) {
                    const a = corners[k];
                    const b = corners[(k + 1) % 3];
                    if ((a.y - height) * (b.y - height) > 0 || a.y === b.y)
                        continue;
                    const t = (height - a.y) / (b.y - a.y);
                    ring.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]);
                }
            }
        }
    }
    return ring;
}

/** A ring's width across each bearing, every 15 degrees. */
const measureWidths = (ring: readonly [number, number][]) =>
    Array.from({ length: 12 }, (_, step) => {
        const angle = (step * Math.PI) / 12;
        const across = ring.map(
            ([x, z]) => x * Math.cos(angle) + z * Math.sin(angle),
        );
        return Math.max(...across) - Math.min(...across);
    });

/** The heights a blade meets the trunk at, on a slope. */
const lowHeights = [0.6, 1, 1.5, 2];
/** The heights in the model a body behind the trunk hides at, crouched or
 *  standing to 1.8 m, on the smallest copy. */
const smallest = Math.min(
    ...birches.map(
        (site) =>
            readStandModel({ ...site.tree!, x: site.x, z: site.z }).scale[1],
    ),
);
const coverHeights = [0.3, 0.6, 1, 1.4, 1.8].map((height) => height / smallest);

test("the birch's solid wraps its exported trunk where a body meets it", async () => {
    const [x, , z] = livingBirchTrunk.offset;
    for (const height of lowHeights) {
        const ring = await readTrunkRing(livingBirchModel, height);
        expect(ring.length).toBeGreaterThanOrEqual(12);
        //  The ring's corners, each side's farthest point from the axis.
        const radii = ring.map(([rx, rz]) => Math.hypot(rx - x, rz - z));
        expect(
            Math.abs(Math.max(...radii) - livingBirchTrunk.shape.radius),
        ).toBeLessThan(0.025);
        const [cx, cz] = ring
            .reduce(([sx, sz], [rx, rz]) => [sx + rx, sz + rz], [0, 0])
            .map((sum) => sum / ring.length);
        expect(Math.hypot(cx - x, cz - z)).toBeLessThan(0.01);
    }
});

test("the birch's far trunk keeps its near trunk's width from every bearing where a body hides", async () => {
    for (const height of coverHeights) {
        const near = measureWidths(
            await readTrunkRing(livingBirchModel, height),
        );
        const far = measureWidths(
            await readTrunkRing(livingBirchFarModel, height),
        );
        far.forEach((width, bearing) =>
            expect(Math.abs(width / near[bearing] - 1)).toBeLessThan(0.02),
        );
    }
});

test("the birch's far trunk keeps its width across each seam of its bark's tiles", async () => {
    //  A seam whose rings differ leaves the trunk open there. Its step
    //  in from the twelve sides at `SHARED_TO`, 3.2 m, is bridged.
    for (let height = 3.25; height < 12; height += 0.05) {
        const below = measureWidths(
            await readTrunkRing(livingBirchFarModel, height - 0.002),
        );
        const above = measureWidths(
            await readTrunkRing(livingBirchFarModel, height + 0.002),
        );
        above.forEach((width, bearing) =>
            expect(
                Math.abs(width / below[bearing] - 1),
                `at ${height.toFixed(2)} m`,
            ).toBeLessThan(0.01),
        );
    }
});

test("a birch's reach meets its exported bark from every side where a blade meets it", async () => {
    //  The reach reads the bark round the placement: the exported trunk
    //  stands plumb on the origin there. Its bark is the trunk's at 1 m,
    //  0.228 m, and the trunk tapers from 0.248 m at 0.6 m to 0.209 m at
    //  2 m, so the reach misses the bark by at most 2 cm at the tree's scale.
    for (const height of lowHeights) {
        const ring = await readTrunkRing(livingBirchModel, height);
        const radii = ring.map(([x, z]) => Math.hypot(x, z));
        expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.01);
        for (const site of birches) {
            const { scale } = readStandModel({
                ...site.tree!,
                x: site.x,
                z: site.z,
            });
            const bark = readBarkRadius({
                kind: site.kind,
                reach: readNodeReach(site),
            });
            expect(Math.abs(bark - Math.max(...radii) * scale[0])).toBeLessThan(
                0.021 * scale[0],
            );
        }
    }
});

test("the birch stands on its trunk's cylinder, living alone", () => {
    expect(readStandCollider(livingBirchModel)).toBe(livingBirchTrunk);
    expect(
        standModels.filter((name) => name.startsWith(livingBirchModel)),
    ).toEqual([livingBirchModel]);
});

test("the birches stand at their own heights, under the spruces whose places they take", () => {
    const fileHeight = models[livingBirchModel].bounds.max[1];
    const heights = birches.map((site) => {
        const { scale } = readStandModel({
            ...site.tree!,
            x: site.x,
            z: site.z,
        });
        return { height: scale[1] * fileHeight, stand: site.tree!.height };
    });
    //  A birch tops out under a spruce of its age, and under a silver
    //  birch's own height beside the tallest spruces.
    for (const { height, stand } of heights) {
        const under = Math.min(stand, birchHeights.tallestStand);
        expect(height / under).toBeGreaterThanOrEqual(0.7 - 1e-9);
        expect(height / under).toBeLessThanOrEqual(0.92 + 1e-9);
    }
    //  A grove of one file reads as several trees only when each birch
    //  draws its own share of its stand tree, past the stand's own spread.
    const shares = heights.map(
        ({ height, stand }) =>
            height / Math.min(stand, birchHeights.tallestStand),
    );
    expect(Math.max(...shares) - Math.min(...shares)).toBeGreaterThan(0.15);
});
