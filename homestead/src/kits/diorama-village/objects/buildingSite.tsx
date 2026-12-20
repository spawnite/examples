import {
    box,
    createSeededRandom,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh, KitStillContext } from "../kitMesh";
import {
    createMeshBuilder,
    createTurn,
    type MeshBuilder,
    type Point,
} from "../meshes";
import { planks, stoneWall } from "../painters/buildings";
import { trimWood } from "../painters/furniture";
import { dirtPath } from "../painters/ground";
import { straw } from "../painters/nature";
import { WallTexture, wallTextures } from "./house";
import { addStone } from "./rock";
import { windmillProportions } from "./windmill";

/** The ground plan a site is laid out on. */
export enum SiteFootprint {
    /** Four sides, `width` across its front and `depth` deep, under a
     *  gable roof's rafters along its width, as a house is. */
    Rectangle = "rectangle",
    /** Eight sides, `width` across its faces at the foot and narrowing
     *  to the eaves as the kit's windmill does, under rafters that meet
     *  over its middle. */
    Octagon = "octagon",
}

/** How far a site has risen, each stage over the last. */
export enum SiteStage {
    /** Stakes at its corners and along its sides, twine between them. */
    Pegs = "pegs",
    /** A course of stone round its foot, a timber sill on it. */
    Sill = "sill",
    /** A post at each corner and along its sides, to the eaves. */
    Posts = "posts",
    /** A beam round the posts' tops and the roof's rafters over them. */
    Frame = "frame",
    /** Its walls between the posts, a doorway in the front. */
    Walls = "walls",
}

/** The stages in the order a site rises through them, so the stage a
 *  workshop's deliveries have raised it to is `siteStages[stage]`. */
export const siteStages: readonly SiteStage[] = [
    SiteStage.Pegs,
    SiteStage.Sill,
    SiteStage.Posts,
    SiteStage.Frame,
    SiteStage.Walls,
];

/** Whether a site at `stage` has risen to `least`. */
const hasRisen = (stage: SiteStage, least: SiteStage) =>
    siteStages.indexOf(stage) >= siteStages.indexOf(least);

export const buildingSiteFields = z
    .strictObject({
        width: z
            ._default(z.number().check(z.gte(2), z.lte(14)), 5)
            .check(
                z.describe(
                    "Metres across the front of what will stand; across its faces for an octagon.",
                ),
            ),
        depth: z
            ._default(z.number().check(z.gte(2), z.lte(9)), 4)
            .check(
                z.describe(
                    "Metres from its front to its back. An octagon takes its width.",
                ),
            ),
        footprint: z
            ._default(z.enum(SiteFootprint), SiteFootprint.Rectangle)
            .check(z.describe("Its ground plan: four sides or eight.")),
        stage: z
            ._default(z.enum(SiteStage), SiteStage.Frame)
            .check(
                z.describe(
                    "How far it has risen: pegs and twine, its sill, its posts, its frame and roof beams, or its walls.",
                ),
            ),
        height: z
            ._default(z.number().check(z.gte(1.5), z.lte(8)), 2.4)
            .check(z.describe("Metres from the ground to its eaves.")),
        roofHeight: z
            ._default(z.number().check(z.gte(0.5), z.lte(4)), 1.2)
            .check(z.describe("Metres from its eaves to its rafters' peak.")),
        plinth: z
            ._default(z.number().check(z.gte(0), z.lte(5)), 0.5)
            .check(z.describe("Metres of stone at its walls' foot.")),
        wall: z
            ._default(z.enum(WallTexture), WallTexture.Plaster)
            .check(z.describe("Its walls over the stone.")),
        doorOffset: z
            ._default(z.number().check(z.gte(-6), z.lte(6)), 0)
            .check(
                z.describe("Metres from its front's middle to its doorway."),
            ),
    })
    .check(
        z.refine(
            //  Only the walls draw a doorway.
            (fields) =>
                fields.stage !== SiteStage.Walls ||
                Math.abs(fields.doorOffset) +
                    buildingSiteProportions.doorWidth / 2 <=
                    measureFrontLength(fields) / 2 - doorMargin,
            {
                message:
                    "doorOffset puts the doorway past the front wall's end: keep it within half the front, less half the doorway and 0.05",
                path: ["doorOffset"],
            },
        ),
    );

/** Metres of wall a doorway keeps beside it at the least. */
const doorMargin = 0.05;

/** The front side's length at the foot, on the sill's middle line. */
function measureFrontLength({
    footprint,
    width,
}: {
    footprint: SiteFootprint;
    width: number;
}) {
    const foot = width - buildingSiteProportions.footingWidth;
    return footprint === SiteFootprint.Octagon
        ? foot * Math.tan(Math.PI / 8)
        : foot;
}

type BuildingSiteFields = z.output<typeof buildingSiteFields>;

//  Stardew Valley's and Animal Crossing's plots for a building to come
//  are marked ground with stakes at the corners; Hay Day's site is a
//  fenced patch with timber and stone stacked on it under a frame of
//  scaffolding, and Stardew's Robin builds behind a scaffold over days.
//  Here: bare ground over the footprint staked and twined, then a stone
//  course and a sill, posts, a beam round their tops under the rafters,
//  and the walls, as a timber-framed building goes up; planks and stones
//  piled beside it, fewer as it rises.
export const buildingSiteProportions = {
    stakeHeight: 0.62,
    stakeWidth: 0.08,
    stakeSpacing: 1.8,
    twineHeight: 0.46,
    twineThickness: 0.03,
    plankLength: 1.7,
    plankWidth: 0.26,
    plankThickness: 0.08,
    frameWidth: 0.14,
    footingHeight: 0.22,
    footingWidth: 0.32,
    sillHeight: 0.14,
    sillWidth: 0.2,
    postSpacing: 1.8,
    wallThickness: 0.12,
    doorWidth: 1,
    doorHeight: 2,
    /** The rafters' share of the way along a side, apart. */
    rafterSpacing: 1.2,
    /** An octagon's eaves over its foot, the windmill's own. */
    octagonTaper:
        windmillProportions.eaveRadius / windmillProportions.footRadius,
};

/** What the site's build and view take. */
export type BuildingSiteShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof buildingSiteFields>,
    "fields" | "seed"
>;

/** A corner of the footprint at a height, which an octagon's walls lean
 *  in toward its eaves. */
type Corner = (y: number) => Point;

/** The footprint's corners from the front left, so its first side is
 *  its front, left to right as the camera sees it, each `inset` metres
 *  in from its edge. */
function layOutCorners(
    { footprint, width, depth, height }: BuildingSiteFields,
    inset: number,
): Corner[] {
    if (footprint === SiteFootprint.Rectangle) {
        const [x, z] = [width / 2 - inset, depth / 2 - inset];
        return (
            [
                [-x, z],
                [x, z],
                [x, -z],
                [-x, -z],
            ] as const
        ).map(([cx, cz]) => (y: number): Point => [cx, y, cz]);
    }
    //  A face looks along +z, so its corners sit half an eighth either
    //  side of it, as the windmill's do.
    const sides = 8;
    const face = Math.PI / sides;
    const { octagonTaper } = buildingSiteProportions;
    return Array.from({ length: sides }, (_, side) => {
        const angle = -face + (side * 2 * Math.PI) / sides;
        return (y: number): Point => {
            const foot = width / 2 - inset;
            const apothem =
                foot * (1 + (octagonTaper - 1) * Math.min(1, y / height));
            const radius = apothem / Math.cos(face);
            return [Math.sin(angle) * radius, y, Math.cos(angle) * radius];
        };
    });
}

/** A side from corner `from` to corner `to`: its foot's length, and a
 *  turn of a box laid along local +x from 0 to that length, its local +z
 *  out from the footprint's middle, onto the side at every height. */
function measureSide(from: Corner, to: Corner) {
    const [ax, , az] = from(0);
    const [bx, , bz] = to(0);
    const length = Math.hypot(bx - ax, bz - az);
    const onSide = ([x, y, z]: Point): Point => {
        const [px, , pz] = from(y);
        const [qx, , qz] = to(y);
        const share = x / length;
        const [dx, dz] = [qx - px, qz - pz];
        const run = Math.hypot(dx, dz) || 1;
        //  Out from the middle: the side's direction turned a quarter.
        let [nx, nz] = [dz / run, -dx / run];
        if (nx * (px + qx) + nz * (pz + qz) < 0) [nx, nz] = [-nx, -nz];
        return [px + dx * share + nx * z, y, pz + dz * share + nz * z];
    };
    return { length, onSide };
}

/** A square beam `size` across from `from` to `to`, at any slant. */
function addBeam(builder: MeshBuilder, from: Point, to: Point, size: number) {
    const along = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(...along);
    const d = along.map((each) => each / length);
    //  Across the beam, level, and up from it.
    const flat = Math.hypot(d[0], d[2]);
    const across = flat > 1e-6 ? [-d[2] / flat, 0, d[0] / flat] : [1, 0, 0];
    const up = [
        across[1] * d[2] - across[2] * d[1],
        across[2] * d[0] - across[0] * d[2],
        across[0] * d[1] - across[1] * d[0],
    ];
    const half = size / 2;
    builder.addBox(
        trimWood,
        [0, -half, -half],
        [length, half, half],
        [],
        ([x, y, z]) => [
            from[0] + d[0] * x + up[0] * y + across[0] * z,
            from[1] + d[1] * x + up[1] * y + across[1] * z,
            from[2] + d[2] * x + up[2] * y + across[2] * z,
        ],
    );
}

/** The stakes round a footprint, a stake at each corner and more between,
 *  each a little askew, from the front left round. */
function layOutStakes(fields: BuildingSiteFields, seed: number) {
    const random = createSeededRandom(seed);
    const { stakeSpacing } = buildingSiteProportions;
    const corners = layOutCorners(fields, 0).map((corner) => corner(0));
    const stakes: { at: Point; lean: number }[] = [];
    corners.forEach((from, index) => {
        const to = corners[(index + 1) % corners.length];
        const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
        const count = Math.max(1, Math.round(length / stakeSpacing));
        for (let step = 0; step < count; step += 1) {
            const share = step / count;
            stakes.push({
                at: [
                    from[0] + (to[0] - from[0]) * share,
                    0,
                    from[2] + (to[2] - from[2]) * share,
                ],
                lean: (random() - 0.5) * 0.16,
            });
        }
    });
    return stakes;
}

/** The stakes and the twine between them. */
function addPegs(
    builder: MeshBuilder,
    fields: BuildingSiteFields,
    seed: number,
) {
    const { stakeHeight, stakeWidth, twineHeight, twineThickness } =
        buildingSiteProportions;
    const stakes = layOutStakes(fields, seed);
    stakes.forEach(({ at, lean }, index) => {
        const half = stakeWidth / 2;
        builder.addBox(
            trimWood,
            [at[0] - half, 0, at[2] - half],
            [at[0] + half, stakeHeight, at[2] + half],
            ["bottom"],
            ([x, y, z]) => [x + y * lean, y, z + y * lean * 0.5],
        );
        //  The twine to the next stake, straight, a little under its top.
        const next = stakes[(index + 1) % stakes.length].at;
        const run = Math.hypot(next[0] - at[0], next[2] - at[2]);
        const turn = createTurn(
            Math.atan2(-(next[2] - at[2]), next[0] - at[0]),
            at,
        );
        const thin = twineThickness / 2;
        builder.addBox(
            straw,
            [at[0], twineHeight - thin, at[2] - thin],
            [at[0] + run, twineHeight + thin, at[2] + thin],
            ["bottom"],
            turn,
        );
    });
}

/** The posts' places along each side: its corners and, on a side longer
 *  than the spacing, between them; the share of the way along each. */
function layOutPosts(length: number) {
    const count = Math.max(
        1,
        Math.round(length / buildingSiteProportions.postSpacing),
    );
    return Array.from({ length: count }, (_, step) => step / count);
}

/** The rafters over the plates, from `top` up `roofHeight`: pairs along
 *  a rectangle's width meeting at its ridge, or one from each of an
 *  octagon's corners to its middle. */
function addRafters(
    builder: MeshBuilder,
    fields: BuildingSiteFields,
    corners: readonly Corner[],
) {
    const { frameWidth, rafterSpacing } = buildingSiteProportions;
    const { height, roofHeight } = fields;
    const peak = height + roofHeight;
    if (fields.footprint === SiteFootprint.Octagon) {
        for (const corner of corners)
            addBeam(builder, corner(height), [0, peak, 0], frameWidth);
        builder.addBox(
            trimWood,
            [-0.16, peak - 0.2, -0.16],
            [0.16, peak + 0.12, 0.16],
        );
        return;
    }
    const [frontLeft, frontRight] = [corners[0](height), corners[1](height)];
    const [x, z] = [frontRight[0], frontLeft[2]];
    const pairs = Math.max(1, Math.round((2 * x) / rafterSpacing));
    for (let pair = 0; pair <= pairs; pair += 1) {
        const px = -x + (2 * x * pair) / pairs;
        addBeam(builder, [px, height, z], [px, peak, 0], frameWidth);
        addBeam(builder, [px, height, -z], [px, peak, 0], frameWidth);
    }
    addBeam(builder, [-x - 0.1, peak, 0], [x + 0.1, peak, 0], frameWidth);
}

/** The walls between the corners' posts, stone to the plinth and the
 *  wall's texture over it, the front's doorway left open. */
function addWalls(
    builder: MeshBuilder,
    fields: BuildingSiteFields,
    corners: readonly Corner[],
) {
    const { wallThickness, doorWidth, doorHeight, footingHeight, sillHeight } =
        buildingSiteProportions;
    const { height, plinth, doorOffset } = fields;
    const foot = footingHeight + sillHeight;
    const half = wallThickness / 2;
    const upper = wallTextures[fields.wall];
    corners.forEach((from, index) => {
        const { length, onSide } = measureSide(
            from,
            corners[(index + 1) % corners.length],
        );
        //  Each run of the side, a doorway's width left out of the front.
        const door = length / 2 + doorOffset;
        const runs: [number, number, number][] =
            index === 0
                ? [
                      [0, door - doorWidth / 2, foot],
                      [door + doorWidth / 2, length, foot],
                      [door - doorWidth / 2, door + doorWidth / 2, doorHeight],
                  ]
                : [[0, length, foot]];
        for (const [start, end, bottom] of runs) {
            if (end - start < 0.05) continue;
            const stoneTop = Math.min(height, Math.max(bottom, plinth));
            if (stoneTop > bottom)
                builder.addBox(
                    stoneWall,
                    [start, bottom, -half],
                    [end, stoneTop, half],
                    [],
                    onSide,
                );
            if (height > stoneTop)
                builder.addBox(
                    upper,
                    [start, stoneTop, -half],
                    [end, height, half],
                    [],
                    onSide,
                );
        }
    });
}

/** The planks and stones piled beside the site, fewer as it rises. */
function addMaterials(
    builder: MeshBuilder,
    { width, depth, footprint, stage }: BuildingSiteFields,
    random: () => number,
) {
    const { plankLength, plankWidth, plankThickness } = buildingSiteProportions;
    const front = (footprint === SiteFootprint.Octagon ? width : depth) / 2;
    //  Planks at the front left, outside the walls to come.
    const plankFoot: Point = [-width / 2 - 0.2, 0, front + 0.6];
    const courses = hasRisen(stage, SiteStage.Frame) ? 1 : 2;
    for (let course = 0; course < courses; course += 1)
        for (let board = 0; board < 3 - course; board += 1) {
            const turn = createTurn((random() - 0.5) * 0.2, plankFoot);
            const x = plankFoot[0] - plankLength / 2;
            const z =
                plankFoot[2] + (board - 1 + course * 0.5) * (plankWidth + 0.03);
            const y = course * plankThickness;
            builder.addBox(
                planks,
                [x, y, z - plankWidth / 2],
                [x + plankLength, y + plankThickness, z + plankWidth / 2],
                ["bottom"],
                turn,
            );
        }
    //  Stones heaped at the front right.
    const heap: Point = [width / 2 + 0.3, 0, front + 0.6];
    const stones = Math.max(2, 6 - siteStages.indexOf(stage));
    for (let index = 0; index < stones; index += 1) {
        const size = 0.24 + random() * 0.1;
        addStone(builder, {
            center: [
                heap[0] + (random() - 0.5) * 0.8,
                index > 3 ? 0.26 : 0,
                heap[2] + (random() - 0.5) * 0.6,
            ],
            halfExtents: [size, size * 0.8, size],
            yawRadians: random() * Math.PI,
            seed: Math.floor(random() * 10_000),
        });
    }
}

/** The site's faces by texture, up to its stage. */
export function shapeBuildingSite({ fields, seed }: BuildingSiteShapeOptions) {
    const { frameWidth, footingHeight, footingWidth, sillHeight, sillWidth } =
        buildingSiteProportions;
    const { width, depth, footprint, stage, height } = fields;
    const random = createSeededRandom(seed * 31 + 7);
    const builder = createMeshBuilder();
    //  The cleared ground, over the grass and over the block map's fringes,
    //  which lie up to 24 mm over a top where grass spills onto a path:
    //  at 20 mm the ground fought the fringe for depth along its edge.
    const groundDepth = footprint === SiteFootprint.Octagon ? width : depth;
    const groundLift = 0.03;
    builder.addQuad(dirtPath, {
        corners: [
            [-width / 2 - 0.3, groundLift, groundDepth / 2 + 0.3],
            [width / 2 + 0.3, groundLift, groundDepth / 2 + 0.3],
            [width / 2 + 0.3, groundLift, -groundDepth / 2 - 0.3],
            [-width / 2 - 0.3, groundLift, -groundDepth / 2 - 0.3],
        ],
        from: [0, 0],
        to: [width + 0.6, groundDepth + 0.6],
    });
    addMaterials(builder, fields, random);
    if (!hasRisen(stage, SiteStage.Posts)) addPegs(builder, fields, seed);
    if (!hasRisen(stage, SiteStage.Sill)) return builder.build();
    //  The frame stands on the sill's middle line, inside the footing.
    const corners = layOutCorners(fields, footingWidth / 2);
    const foot = footingHeight + sillHeight;
    corners.forEach((from, index) => {
        const { length, onSide } = measureSide(
            from,
            corners[(index + 1) % corners.length],
        );
        //  Each course runs past its corners, so the corners close.
        const [start, end] = [-footingWidth / 2, length + footingWidth / 2];
        builder.addBox(
            stoneWall,
            [start, 0, -footingWidth / 2],
            [end, footingHeight, footingWidth / 2],
            ["bottom"],
            onSide,
        );
        builder.addBox(
            trimWood,
            [start + 0.05, footingHeight, -sillWidth / 2],
            [end - 0.05, foot, sillWidth / 2],
            [],
            onSide,
        );
        if (!hasRisen(stage, SiteStage.Posts)) return;
        const half = frameWidth / 2;
        for (const share of layOutPosts(length))
            builder.addBox(
                trimWood,
                [share * length - half, foot, -half],
                [share * length + half, height, half],
                [],
                onSide,
            );
        if (!hasRisen(stage, SiteStage.Frame)) return;
        builder.addBox(
            trimWood,
            [-half, height - frameWidth, -half],
            [length + half, height, half],
            [],
            onSide,
        );
    });
    if (hasRisen(stage, SiteStage.Frame)) addRafters(builder, fields, corners);
    if (hasRisen(stage, SiteStage.Walls)) addWalls(builder, fields, corners);
    return builder.build();
}

/** The site's height: its rafters' peak, its posts' tops, or its stakes'. */
function measureSiteHeight({ stage, height, roofHeight }: BuildingSiteFields) {
    if (hasRisen(stage, SiteStage.Frame)) return height + roofHeight;
    if (hasRisen(stage, SiteStage.Posts)) return height;
    return buildingSiteProportions.stakeHeight;
}

//  Past the footprint: the plank pile's 1.7 m boards turned a little at
//  the front left, the stones' heap at the front right, and over the
//  rafters' peak, a beam's thickness and an octagon's hub.
/** Metres the site draws past its footprint and its height. */
const siteReach = {
    left: 1.3,
    right: 1.2,
    front: 1.4,
    back: 0.4,
    top: 0.3,
    //  The heaped stones sit a little into the ground.
    bottom: 0.1,
};

/** The box the site draws within, from its middle on the ground. */
export function measureSiteBounds(fields: BuildingSiteFields) {
    const { width, depth, footprint } = fields;
    const halfDepth = (footprint === SiteFootprint.Octagon ? width : depth) / 2;
    const [left, right] = [
        -width / 2 - siteReach.left,
        width / 2 + siteReach.right,
    ];
    const [back, front] = [
        -halfDepth - siteReach.back,
        halfDepth + siteReach.front,
    ];
    const top = measureSiteHeight(fields) + siteReach.top;
    const bottom = -siteReach.bottom;
    return {
        size: [right - left, top - bottom, front - back] as const,
        offset: [
            (left + right) / 2,
            (top + bottom) / 2,
            (back + front) / 2,
        ] as const,
    };
}

/** A site for a building to come, risen to its stage, for a scene that
 *  draws one outside a map, such as a workshop not yet built. */
export function BuildingSite({ fields, seed }: BuildingSiteShapeOptions) {
    const parts = useMemo(
        () => shapeBuildingSite({ fields, seed }),
        [fields, seed],
    );
    //  A site rises a stage on each strike, its parts made anew.
    return (
        <KitStillContext value={false}>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
        </KitStillContext>
    );
}

export const buildingSite = defineMapObject("building-site", {
    category: "buildings",
    icon: { glyph: "⌗", color: "#a08a6a" },
    scales: false,
    help: "A building going up, four-sided or eight: staked ground, then its sill, posts, frame and roof beams and walls, with planks and stones piled beside it.",
    fields: buildingSiteFields,
    build: ({ fields }) => {
        const depth =
            fields.footprint === SiteFootprint.Octagon
                ? fields.width
                : fields.depth;
        const { size, offset } = measureSiteBounds(fields);
        return {
            collider: {
                shape: box({ size: [fields.width, 0.8, depth] }),
                offset: [0, 0.4, 0],
            },
            bounds: { size: [...size], offset: [...offset] },
        };
    },
    view: BuildingSite,
});
