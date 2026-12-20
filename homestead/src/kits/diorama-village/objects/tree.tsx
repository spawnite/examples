import {
    cylinder,
    defineMapObject,
    defineTrait,
    Emitter,
    LeafCards,
    usePixelTexture,
    useTrait,
    windBendAttribute,
    type LeafCard,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type PixelTexture,
    type Position,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import {
    BufferAttribute,
    Color,
    MathUtils,
    type BufferGeometry,
    type ColorRepresentation,
} from "three";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    createTurn,
    type MeshBuilder,
    type Point,
    type Ring,
} from "../meshes";
import { drawBetween, drawWhole, palette } from "../palette";
import { fallingLeaves, fallingPetals, measureAreaRate } from "../particles";
import {
    autumnLeafCard,
    bark,
    appleCard,
    blossomLeafCard,
    pearCard,
    birchBark,
    greenLeafLitter,
    leafCard,
    leafLitter,
    needleLitter,
    pineNeedles,
} from "../painters/nature";
import { stumpTop } from "../painters/crops";

/** What a tree is. */
export enum TreeSpecies {
    Oak = "oak",
    Birch = "birch",
    Pine = "pine",
}

/** What colour a broadleaf tree's leaves are. */
export enum LeafColor {
    Green = "green",
    Autumn = "autumn",
    Blossom = "blossom",
}

/** What a broadleaf's crown bears. */
export enum TreeFruit {
    None = "none",
    Apple = "apple",
    Pear = "pear",
}

export const treeFields = z
    .strictObject({
        species: z
            ._default(z.enum(TreeSpecies), TreeSpecies.Oak)
            .check(z.describe("An oak, a birch or a pine.")),
        leaves: z
            ._default(z.enum(LeafColor), LeafColor.Green)
            .check(
                z.describe(
                    "Green, autumn or blossom leaves; a pine keeps its needles green.",
                ),
            ),
        fruit: z
            ._default(z.enum(TreeFruit), TreeFruit.None)
            .check(
                z.describe(
                    "Apples or pears hanging in clusters on its crown; a pine bears none.",
                ),
            ),
        height: z
            ._default(z.number().check(z.gte(2.5), z.lte(8)), 4.5)
            .check(
                z.describe(
                    "Metres to its top, give or take six in a hundred by its seed.",
                ),
            ),
        collider: z
            ._default(z.boolean(), true)
            .check(
                z.describe(
                    "A collider round its trunk; leave it out for a tree no character reaches.",
                ),
            ),
        fallenLeaves: z
            ._default(z.nullable(z.boolean()), null)
            .check(
                z.describe(
                    "Fallen leaves on the ground under it. Null: under autumn leaves only.",
                ),
            ),
        shedding: z
            ._default(z.nullable(z.boolean()), null)
            .check(
                z.describe(
                    "Leaves or petals falling from its crown, in its leaf colour. Null: autumn and blossom crowns shed. A pine sheds none.",
                ),
            ),
        //  Off, as every option a player's eye pays for; Stardew Valley
        //  fades a tree over its farmer.
        seeThrough: z
            ._default(z.boolean(), false)
            .check(
                z.describe(
                    "Opens a window in its crown round the character the camera follows, where the crown stands between them. Only for a tree that hides nobody, such as in a game played alone: it marks the tree decoration. A pine has no crown of cards to open.",
                ),
            ),
    })
    .check(
        z.refine(
            (fields) =>
                !(
                    fields.species === TreeSpecies.Pine &&
                    fields.leaves !== LeafColor.Green
                ),
            {
                message: "a pine keeps its needles: leave leaves green",
                path: ["leaves"],
            },
        ),
        z.refine(
            (fields) =>
                !(
                    fields.species === TreeSpecies.Pine &&
                    fields.fruit !== TreeFruit.None
                ),
            {
                message: "a pine bears no fruit: leave fruit none",
                path: ["fruit"],
            },
        ),
        z.refine(
            (fields) =>
                !(fields.species === TreeSpecies.Pine && fields.shedding),
            {
                message: "a pine sheds no leaves: leave shedding null or false",
                path: ["shedding"],
            },
        ),
        z.refine(
            (fields) =>
                !(fields.species === TreeSpecies.Pine && fields.seeThrough),
            {
                message:
                    "a pine's tiers are no leaf cards to open: leave seeThrough false",
                path: ["seeThrough"],
            },
        ),
    );

type TreeFields = z.output<typeof treeFields>;

//  Stardew Valley's and Animal Crossing's fruit trees show the fruit they
//  hold and stand bare once picked or shaken.
/** On a fruit tree: the share of its fruit clusters its crown shows, from
 *  0, bare, to 1, every cluster. A game that picks the tree writes it. */
export const TreeFruitTrait = defineTrait("treeFruit", { share: 1 });

//  The reference's trees, read as numbers. An oak's crown is 0.44 of its
//  height across, 0.8 as tall, centred 0.78 of that under its top less
//  0.2 m; its trunk 0.075 of its height thick, seven-sided, flared 1.75 at
//  its foot; 9 to 12 outer clusters of two cards, a top one and four
//  inner single cards, each card 2 m, 0.94 to 1.08 of it. A birch's crown
//  is 0.3 of its height, taller than wide, its trunk 0.036, 6 to 8 outer
//  clusters and two inner. Ours take two thirds of those clusters, an
//  oak three inner cards, and 2.5 m cards, since each of our cards paints
//  one mass rather than the reference's few clumps. A pine is 4 to 7
//  drooping tiers of twelve sides, the lowest 0.34 of its height across
//  at 0.19 of its height, each 0.78 narrower toward its top, its trunk
//  0.042 thick.
export const treeProportions = {
    heightJitter: 0.06,
    cardSize: 2.5,
    //  A cluster's card, three fruits of about 0.1 m on 16 texels.
    fruitCardSize: 0.36,
    sway: 0.3,
};

//  Luminati bends a broadleaf's trunk from 28% of its height and a pine's
//  from 25%, by the height share past it to the power 1.35, held at the
//  root, its shadow bent with it; Unity's and Unreal's foliage paint the
//  same weight by height. A share of 1 at the top moves as a crown card
//  of wind weight 1 does.
export const treeBendProportions = {
    from: { broadleaf: 0.28, pine: 0.25 },
    power: 1.35,
};

/** What a tree's bend is measured by: its species and its height in
 *  metres. */
export interface TreeBendOptions {
    species: TreeSpecies;
    height: number;
}

/** A tree's bend as its parts carry it: its measure and its one phase, in
 *  turns. */
interface TreeBend extends TreeBendOptions {
    phase: number;
}

/** A point's share of a tree's bend at `y` metres up a tree `height`
 *  tall, by its species: 0 to where the bend starts, 1 at its top. */
export function measureTreeBend(
    y: number,
    { species, height }: TreeBendOptions,
) {
    const start =
        height *
        (species === TreeSpecies.Pine
            ? treeBendProportions.from.pine
            : treeBendProportions.from.broadleaf);
    const share = MathUtils.clamp((y - start) / (height - start), 0, 1);
    return share ** treeBendProportions.power;
}

/** Writes each vertex's share of the bend and the tree's one phase onto
 *  `geometry`, as `WindBendMesh` reads them. */
function writeTreeBend(geometry: BufferGeometry, tree: TreeBend) {
    const position = geometry.getAttribute("position");
    const bend = new Float32Array(position.count * 2);
    for (let index = 0; index < position.count; index += 1)
        bend.set(
            [measureTreeBend(position.getY(index), tree), tree.phase],
            index * 2,
        );
    geometry.setAttribute(windBendAttribute, new BufferAttribute(bend, 2));
}

const broadleaves = {
    [TreeSpecies.Oak]: {
        crown: 0.44,
        crownHeight: 0.8,
        crownWidth: 1,
        crownDrop: 0.2,
        trunkStop: 0.25,
        trunk: 0.075,
        outer: [6, 8],
        inner: 3,
        rings: [
            { at: -0.12, flare: 1.75 },
            { at: 0.12, flare: 1.28 },
            { at: 0.45, flare: 1.04 },
            { share: 0.55, flare: 0.86 },
            { share: 1, flare: 0.66 },
            { past: 0.5, flare: 0.4 },
        ],
        bend: 0.25,
    },
    [TreeSpecies.Birch]: {
        crown: 0.3,
        crownHeight: 1.05,
        crownWidth: 0.78,
        crownDrop: 0.35,
        trunkStop: 0.1,
        trunk: 0.036,
        outer: [4, 6],
        inner: 2,
        rings: [
            { at: -0.1, flare: 1.45 },
            { at: 0.14, flare: 1.12 },
            { share: 0.35, flare: 1 },
            { share: 0.7, flare: 0.82 },
            { past: 0.4, flare: 0.55 },
        ],
        bend: 0.375,
    },
} as const;

/** One ring of a broadleaf trunk: at a height in metres, at a share of the
 *  trunk's top, or past it; flared by its share of the trunk's radius. */
type TrunkRing =
    | { at: number; flare: number }
    | { share: number; flare: number }
    | { past: number; flare: number };

/** A point as a leaf card holds it. */
const toPosition = ([x, y, z]: Point): Position => [x, y, z];

/** One tier of a pine: its rim's height, its height to its tip, its
 *  radius and its shade. */
export interface PineTier {
    base: number;
    height: number;
    radius: number;
    shade: number;
}

/** A tree's trunk rings, branches, crown cards, pine tiers and fallen
 *  leaves, the same from one seed in the build and the view, turned by
 *  the seed as the reference's are. */
export function measureTree(fields: TreeFields, seed: number) {
    const random = createSeededRandom(seed);
    const height =
        fields.height *
        drawBetween(
            random,
            1 - treeProportions.heightJitter,
            1 + treeProportions.heightJitter,
        );
    const yawRadians = random() * Math.PI * 2;
    const turn = createTurn(yawRadians);
    const trunk: Ring[] = [];
    const branches: Ring[][] = [];
    const cards: LeafCard[] = [];
    const tiers: PineTier[] = [];
    const fruits: LeafCard[] = [];
    let trunkRadius: number;
    let crownCenter: Point;
    //  Across the crown's middle, which its falling leaves start within.
    let crownRadius: number;
    if (fields.species === TreeSpecies.Pine) {
        trunkRadius = Math.max(0.14, 0.042 * height);
        for (const [share, flare] of [
            [-0.1, 1.5],
            [0.15, 1.1],
            [0.55 * height, 0.7],
            [0.8 * height, 0.3],
        ])
            trunk.push({ center: [0, share, 0], radius: trunkRadius * flare });
        const count = Math.min(7, Math.max(4, Math.round(height / 0.95)));
        const lowest = 0.19 * height;
        const sizes = Array.from({ length: count }, (_, index) => {
            const share = index / (count - 1);
            const radius =
                0.34 *
                height *
                (1 - 0.78 * share) *
                drawBetween(random, 0.95, 1.05);
            return { radius, tall: 1.12 * radius + 0.3, share };
        });
        const last = sizes[count - 1];
        const span = Math.max(0, height - last.tall - lowest);
        for (const { radius, tall, share } of sizes)
            tiers.push({
                base: lowest + span * share,
                height: tall,
                radius,
                shade: 0.74 + 0.26 * share,
            });
        crownCenter = [0, height * 0.55, 0];
        crownRadius = sizes[0].radius;
    } else {
        const shape = broadleaves[fields.species];
        const across = shape.crown * height;
        const radii: Point = [
            across * shape.crownWidth,
            across * shape.crownHeight,
            across * shape.crownWidth,
        ];
        crownCenter = [
            drawBetween(random, -0.12, 0.12),
            height - 0.78 * radii[1] - shape.crownDrop,
            drawBetween(random, -0.12, 0.12),
        ];
        crownRadius = radii[0];
        trunkRadius = Math.max(0.12, shape.trunk * height);
        const trunkTop = crownCenter[1] - shape.trunkStop * radii[1];
        const bend: Point = [
            drawBetween(random, -1, 1) * shape.bend,
            0,
            drawBetween(random, -1, 1) * shape.bend,
        ];
        for (const ring of shape.rings as readonly TrunkRing[]) {
            const { flare } = ring;
            const y =
                "at" in ring
                    ? ring.at
                    : "share" in ring
                      ? trunkTop * ring.share
                      : trunkTop + ring.past;
            const lean = Math.max(0, y / trunkTop) ** 2;
            trunk.push({
                center: [bend[0] * lean, y, bend[2] * lean],
                radius: trunkRadius * flare,
            });
        }
        //  Two or three branches from high on the trunk toward the crown's
        //  lower edge.
        const branchCount = random() < 0.5 ? 2 : 3;
        for (let index = 0; index < branchCount; index += 1) {
            const from = trunkTop * drawBetween(random, 0.72, 0.95);
            const angle =
                (index / branchCount) * Math.PI * 2 +
                drawBetween(random, -0.4, 0.4);
            const reach = radii[0] * 0.6;
            branches.push([
                { center: [0, from, 0], radius: trunkRadius * 0.46 },
                {
                    center: [
                        Math.cos(angle) * reach * 0.5,
                        from + 0.4,
                        Math.sin(angle) * reach * 0.5,
                    ],
                    radius: trunkRadius * 0.3,
                },
                {
                    center: [
                        Math.cos(angle) * reach,
                        crownCenter[1] - radii[1] * 0.3,
                        Math.sin(angle) * reach,
                    ],
                    radius: trunkRadius * 0.16,
                },
            ]);
        }
        //  Clusters on the crown's ellipsoid, from its top down to 0.8
        //  under its middle, on a Fibonacci spiral; the outer and top ones
        //  two cards each, the inner one each and shaded.
        const outer = drawWhole(random, shape.outer[0], shape.outer[1]);
        const card = (position: Point, shade: number, windWeight: number) => {
            //  Darker toward the crown's foot, as the light under a crown
            //  is shut out by the leaves over it.
            const rise = MathUtils.clamp(
                (position[1] - crownCenter[1]) / radii[1],
                -1,
                1,
            );
            const brightness =
                shade * (0.84 + 0.16 * rise) * drawBetween(random, 0.93, 1.07);
            const tint =
                fields.species === TreeSpecies.Birch
                    ? new Color(
                          1.1 * brightness,
                          1.15 * brightness,
                          0.72 * brightness,
                      )
                    : new Color(brightness, brightness, brightness);
            cards.push({
                position: toPosition(turn(position)),
                crownCenter: toPosition(turn(crownCenter)),
                size:
                    treeProportions.cardSize * drawBetween(random, 0.94, 1.08),
                rollRadians: drawBetween(random, -0.22, 0.22),
                color: tint,
                windWeight,
            });
        };
        const onCrown = (up: number, angle: number, out: number): Point => {
            const ring = Math.sqrt(Math.max(0, 1 - up * up));
            return [
                crownCenter[0] + Math.cos(angle) * ring * radii[0] * out,
                crownCenter[1] + up * radii[1] * out,
                crownCenter[2] + Math.sin(angle) * ring * radii[2] * out,
            ];
        };
        const golden = Math.PI * (3 - Math.sqrt(5));
        for (let index = 0; index < outer; index += 1) {
            const up = 1 - (1.8 * (index + 0.5)) / outer;
            const angle = index * golden + drawBetween(random, -0.3, 0.3);
            const at = onCrown(up, angle, drawBetween(random, 0.45, 0.82));
            card(at, 1, 1);
            const aside = drawBetween(random, 0.4, 0.6);
            card(
                [
                    at[0] + Math.cos(angle + Math.PI / 2) * aside,
                    at[1] - drawBetween(random, 0.2, 0.38),
                    at[2] + Math.sin(angle + Math.PI / 2) * aside,
                ],
                0.9,
                1,
            );
        }
        const top = onCrown(1, 0, 0.5);
        card(top, 1, 1);
        card([top[0] + 0.5, top[1] - 0.3, top[2]], 0.9, 1);
        //  Stardew Valley's fruit trees show three fruits on a grown
        //  crown and Hay Day's a dozen; the clusters hang on the crown's
        //  face, proud of its cards, from a stream of their own, so a
        //  fruit tree's leaves stand as the same tree's without fruit.
        if (fields.fruit !== TreeFruit.None) {
            const hang = createSeededRandom(seed ^ 0xf5a17);
            const count = 9;
            for (let index = 0; index < count; index += 1) {
                const up = 0.55 - (1.25 * (index + hang())) / count;
                const angle = index * golden * 1.3 + hang();
                fruits.push({
                    position: toPosition(
                        turn(onCrown(up, angle, 0.95 + 0.08 * hang())),
                    ),
                    crownCenter: toPosition(turn(crownCenter)),
                    size: treeProportions.fruitCardSize * (0.9 + 0.2 * hang()),
                    rollRadians: (hang() - 0.5) * 0.5,
                    windWeight: 1,
                });
            }
        }
        for (let index = 0; index < shape.inner; index += 1)
            card(
                onCrown(
                    drawBetween(random, -0.3, 0.5),
                    (index / shape.inner) * Math.PI * 2,
                    0.25,
                ),
                0.38,
                0.4,
            );
    }
    const isLittered =
        fields.fallenLeaves ?? fields.leaves === LeafColor.Autumn;
    const litter = isLittered
        ? [0.4, 1.1].map((reach, index) => {
              const angle = random() * Math.PI * 2;
              return {
                  center: turn([
                      crownCenter[0] +
                          Math.cos(angle) *
                              drawBetween(random, 0.4, reach + 0.4),
                      0.025 + index * 0.004,
                      crownCenter[2] +
                          Math.sin(angle) *
                              drawBetween(random, 0.4, reach + 0.4),
                  ]),
                  yawRadians: random() * Math.PI,
              };
          })
        : [];
    return {
        height,
        trunk: trunk.map((ring) => ({ ...ring, center: turn(ring.center) })),
        branches: branches.map((rings) =>
            rings.map((ring) => ({ ...ring, center: turn(ring.center) })),
        ),
        trunkRadius,
        cards,
        fruits,
        tiers,
        litter,
        crown: { center: turn(crownCenter), radius: crownRadius },
    };
}

/** What the tree's build and view take. */
export type TreeShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof treeFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** A tree's trunk, branches and pine tiers into `builder`, from its
 *  `measureTree`, its foot at `foot`: one tree's, or a forest's merged. */
export function addTreeWood(
    builder: MeshBuilder,
    { species }: Pick<TreeFields, "species">,
    { trunk, branches, tiers }: ReturnType<typeof measureTree>,
    foot: Point = [0, 0, 0],
) {
    const move = (rings: readonly Ring[]) =>
        rings.map(({ center, ...ring }) => ({
            ...ring,
            center: [
                center[0] + foot[0],
                center[1] + foot[1],
                center[2] + foot[2],
            ] as Point,
        }));
    const wood = species === TreeSpecies.Birch ? birchBark : bark;
    builder.addRings(wood, {
        rings: move(trunk),
        sides: species === TreeSpecies.Pine ? 6 : 7,
    });
    for (const rings of branches)
        builder.addRings(wood, { rings: move(rings), sides: 5 });
    for (const { base, height, radius, shade } of tiers) {
        //  Its rim droops under its own weight, more on the lower tiers.
        const droop = (0.34 - (0.14 * (shade - 0.74)) / 0.26) * radius * 0.3;
        builder.addRings(pineNeedles, {
            rings: move([
                { center: [0, base - droop, 0], radius, shade: 0.52 * shade },
                {
                    center: [0, base + 0.3 * height, 0],
                    radius: radius * 0.66,
                    shade,
                },
                {
                    center: [0, base + height, 0],
                    radius: 0.03,
                    shade: 1.12 * shade,
                },
            ]),
            sides: 12,
        });
    }
}

/** The tree's wood, its pine tiers and its fallen leaves by texture; its
 *  crown's cards are `measureTree`'s, which `LeafCards` draws. */
export function shapeTree({
    fields,
    seed,
    readGroundHeight,
}: TreeShapeOptions) {
    const measured = measureTree(fields, seed);
    const builder = createMeshBuilder();
    addTreeWood(builder, fields, measured);
    const { litter } = measured;
    const fallen = selectLitter(fields);
    for (const sheet of litter) {
        const corners = findLitterCorners(sheet, readGroundHeight);
        if (corners)
            builder.addQuad(fallen, { corners, from: [-1, -1], to: [1, 1] });
    }
    const parts = builder.build();
    for (const { texture, geometry } of parts)
        if (texture !== fallen)
            writeTreeBend(geometry, readTreeBend(fields, seed, measured));
    return parts;
}

/** The bend `writeTreeBend` writes onto a tree's wood. */
const readTreeBend = (
    { species }: Pick<TreeFields, "species">,
    seed: number,
    { height }: Pick<ReturnType<typeof measureTree>, "height">,
): TreeBend => ({
    species,
    height,
    //  Its own stream, so the phase moves nothing the seed lays out.
    phase: createSeededRandom(seed ^ 0xb3d)(),
});

/** What `shapeTreeTop` takes: the tree's fields and seed, and the metres
 *  over its foot it is cut at. */
export interface TreeTopShapeOptions extends Pick<
    TreeShapeOptions,
    "fields" | "seed"
> {
    cutHeight: number;
}

/** A felled tree's top: its wood above `cutHeight` as `shapeTree` draws
 *  it, closed at the cut by a sawn face, and the trunk's radius there,
 *  which the stump it leaves takes. Its fallen leaves stay on the ground,
 *  so it draws none. */
export function shapeTreeTop({ fields, seed, cutHeight }: TreeTopShapeOptions) {
    const measured = measureTree(fields, seed);
    const { trunk } = measured;
    const above = trunk.findIndex(({ center }) => center[1] >= cutHeight);
    if (above < 1)
        throw new Error(
            `A tree's top is cut at ${cutHeight} m, outside its trunk from ${trunk[0].center[1]} m to ${trunk.at(-1)?.center[1]} m: cut it between them.`,
        );
    const [below, over] = [trunk[above - 1], trunk[above]];
    const share =
        (cutHeight - below.center[1]) / (over.center[1] - below.center[1]);
    const between = (from: number, to: number) => from + (to - from) * share;
    const cut: Ring = {
        center: [
            between(below.center[0], over.center[0]),
            cutHeight,
            between(below.center[2], over.center[2]),
        ],
        radius: between(below.radius, over.radius),
    };
    const builder = createMeshBuilder();
    addTreeWood(builder, fields, {
        ...measured,
        trunk: [cut, ...trunk.slice(above)],
    });
    builder.addDisc(stumpTop, {
        center: cut.center,
        normal: [0, -1, 0],
        radius: cut.radius,
        sides: fields.species === TreeSpecies.Pine ? 6 : 7,
    });
    const parts = builder.build();
    for (const { geometry } of parts)
        writeTreeBend(geometry, readTreeBend(fields, seed, measured));
    return { parts, cutRadius: cut.radius };
}

/** Whether a tree's part bends: its wood and its tiers, not what lies
 *  under it. */
export const isTreeBending = (texture: PixelTexture, fields: TreeFields) =>
    texture !== selectLitter(fields);

/** What lies under a tree: its own leaves, or a pine's needles. */
const selectLitter = ({ species, leaves }: TreeFields) =>
    species === TreeSpecies.Pine
        ? needleLitter
        : leaves === LeafColor.Autumn
          ? leafLitter
          : greenLeafLitter;

//  How far the ground under a litter sheet may part from its corners', in
//  metres.
const litterFlatness = 0.02;

/** A litter sheet's four corners a hair over the ground, or null where the
 *  ground under it does not lie as its two triangles do, such as across a
 *  step's edge, where the sheet would float over the lower side and sink
 *  into the upper. A slope it folds along. It reads the ground every
 *  quarter metre across it, so no cell under it, a pit or a bump, hides
 *  between two reads unless it only clips the sheet's edge. */
function findLitterCorners(
    { center, yawRadians }: ReturnType<typeof measureTree>["litter"][number],
    readGroundHeight: (x: number, z: number) => number,
): [Point, Point, Point, Point] | null {
    const turn = createTurn(yawRadians, center);
    const readAt = (x: number, z: number) => {
        const [px, , pz] = turn([center[0] + x, 0, center[2] + z]);
        return { px, pz, ground: readGroundHeight(px, pz) };
    };
    const [frontLeft, frontRight, backRight, backLeft] = [
        readAt(-1, 1).ground,
        readAt(1, 1).ground,
        readAt(1, -1).ground,
        readAt(-1, -1).ground,
    ];
    //  The sheet's two triangles, split from its front left to its back
    //  right corner, as `addQuad` draws them.
    const readLying = (x: number, z: number) =>
        x + z >= 0
            ? frontRight +
              ((x - 1) / 2) * (frontRight - frontLeft) +
              ((z - 1) / 2) * (frontRight - backRight)
            : backLeft +
              ((x + 1) / 2) * (backRight - backLeft) +
              ((z + 1) / 2) * (frontLeft - backLeft);
    //  ponytail: a cell that clips a sheet's edge by under a quarter metre
    //  can pass between reads; the ground read names no cells to walk.
    for (let x = -1; x <= 1; x += 0.25)
        for (let z = -1; z <= 1; z += 0.25)
            if (
                Math.abs(readAt(x, z).ground - readLying(x, z)) > litterFlatness
            )
                return null;
    const at = (x: number, z: number): Point => {
        const { px, pz, ground } = readAt(x, z);
        return [px, ground + center[1], pz];
    };
    return [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)];
}

/** Each fruit's cluster card. */
const fruitCards = { apple: appleCard, pear: pearCard } as const;

/** Each leaf colour's crown cards. */
const crownCards: Record<LeafColor, PixelTexture> = {
    [LeafColor.Green]: leafCard,
    [LeafColor.Autumn]: autumnLeafCard,
    [LeafColor.Blossom]: blossomLeafCard,
};

/** What each leaf colour sheds: the effect, and the colour that replaces
 *  its greens, the crown's lit tone. Blossom keeps its petals' own pinks. */
export const treeShedding: Record<
    LeafColor,
    { effect: object; color?: ColorRepresentation }
> = {
    [LeafColor.Green]: {
        effect: fallingLeaves,
        color: palette.ramps.leaves[3],
    },
    [LeafColor.Autumn]: {
        effect: fallingLeaves,
        color: palette.ramps.leavesAutumn[3],
    },
    [LeafColor.Blossom]: { effect: fallingPetals },
};

/** Whether a tree sheds: as its field says, or for autumn and blossom
 *  crowns; a pine never does. */
export const isShedding = ({ species, leaves, shedding }: TreeFields) =>
    species !== TreeSpecies.Pine && (shedding ?? leaves !== LeafColor.Green);

function TreeView(props: MapObjectViewProps<typeof treeFields>) {
    const { entity, fields, seed, readGroundHeight } = props;
    const fruitShare = useTrait(entity, TreeFruitTrait)?.share ?? 1;
    const { parts, cards, fruits, crown } = useMemo(() => {
        const measured = measureTree(fields, seed);
        return {
            parts: shapeTree({ fields, seed, readGroundHeight }),
            cards: measured.cards,
            fruits: measured.fruits,
            crown: measured.crown,
        };
    }, [fields, seed, readGroundHeight]);
    const { map } = usePixelTexture(crownCards[fields.leaves]);
    const { map: fruitMap } = usePixelTexture(
        fruitCards[fields.fruit === TreeFruit.Pear ? "pear" : "apple"],
    );
    const shed = treeShedding[fields.leaves];
    //  Its fruit opens with its leaves, so no cluster hangs over the
    //  character in the window.
    const marks = fields.seeThrough
        ? ({ decoration: true, seeThrough: true } as const)
        : {};
    //  The square inside the crown's circle, so no leaf starts in the air
    //  past its edge, at the preset's count over each square metre.
    const shedSide = crown.radius * Math.SQRT2;
    const crownRate = measureAreaRate(shedSide, shedSide);
    return (
        <group>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    cutout={
                        texture === pineNeedles ||
                        texture === selectLitter(fields)
                    }
                    windBend={isTreeBending(texture, fields)}
                    seeThrough={fields.seeThrough}
                />
            ))}
            {cards.length > 0 && (
                <LeafCards cards={cards} map={map} {...marks} />
            )}
            {fruits.length > 0 && fruitShare > 0 && (
                <LeafCards
                    cards={fruits.slice(
                        0,
                        Math.round(fruits.length * fruitShare),
                    )}
                    map={fruitMap}
                    {...marks}
                />
            )}
            {isShedding(fields) && (
                <group position={crown.center}>
                    <Emitter
                        effect={shed.effect}
                        color={shed.color}
                        scale={[shedSide, crown.radius, shedSide]}
                        rateMultiplier={{
                            day: crownRate,
                            night: crownRate,
                            weather: "leaves",
                        }}
                    />
                </group>
            )}
        </group>
    );
}

export const tree = defineMapObject("tree", {
    category: "nature",
    icon: { glyph: "♣", color: "#357a4d" },
    scales: false,
    //  Its seed turns it, as the reference's does.
    rotates: false,
    help: "An oak, a birch or a pine, its crown of pixel leaf cards swaying in the wind.",
    fields: treeFields,
    build: ({ fields, seed, readGroundHeight }) => {
        const { height, trunkRadius, cards, tiers, litter } = measureTree(
            fields,
            seed,
        );
        const { sway } = treeProportions;
        let reach = trunkRadius * 2;
        let top = height;
        for (const { position, size = 2 } of cards) {
            const corner = (size / 2) * Math.SQRT2 + sway;
            reach = Math.max(
                reach,
                Math.hypot(position[0], position[2]) + corner,
            );
            top = Math.max(top, position[1] + corner);
        }
        for (const { radius } of tiers) reach = Math.max(reach, radius + 0.05);
        let bottom = -0.2;
        for (const sheet of litter) {
            const { center } = sheet;
            reach = Math.max(
                reach,
                Math.hypot(center[0], center[2]) + Math.SQRT2,
            );
            for (const [, y] of findLitterCorners(sheet, readGroundHeight) ??
                []) {
                bottom = Math.min(bottom, y - 0.05);
                top = Math.max(top, y + 0.05);
            }
        }
        const collider = fields.collider
            ? {
                  shape: cylinder({
                      radius:
                          (fields.species === TreeSpecies.Pine ? 1.2 : 1.1) *
                              trunkRadius +
                          0.12,
                      height: height * 0.6,
                  }),
                  offset: [0, height * 0.3, 0] as const,
              }
            : undefined;
        return {
            ...(collider && { collider }),
            ...(fields.fruit !== TreeFruit.None && {
                traits: [TreeFruitTrait],
            }),
            bounds: {
                size: [reach * 2, top - bottom, reach * 2],
                offset: [0, (top + bottom) / 2, 0],
            },
        };
    },
    view: TreeView,
});
