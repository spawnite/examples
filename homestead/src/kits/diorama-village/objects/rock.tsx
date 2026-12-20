import {
    cylinder,
    defineMapObject,
    type PixelTexture,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    createTurn,
    type MeshBuilder,
    type Point,
} from "../meshes";
import { boulderMoss, boulderStone } from "../painters/nature";
import { drawBetween } from "../palette";
import { addStoneColumns, stoneFoot } from "./stoneColumns";

export const rockFields = z.strictObject({
    size: z
        ._default(z.number().check(z.gte(0.4), z.lte(3.5)), 1.4)
        .check(
            z.describe(
                "Metres across the main stone; from 1.4 a smaller stone leans on it, from 1.1 two pebbles lie beside it.",
            ),
        ),
    flat: z
        ._default(z.boolean(), false)
        .check(z.describe("A flatter top, as a stone to sit or step on.")),
});

type RockFields = z.output<typeof rockFields>;

//  The reference's rock is a scale: its main stone 0.7 of it across on
//  x, 0.62 up and deep, each roughened 0.85 to 1.15; its corners pushed
//  0.85 to 1.15 out, sunk 0.22 of its height into the ground and its top
//  pressed 0.12, or 0.3 flat. From a scale of 1 a stone half its size
//  leans on it, and from 0.8 two pebbles lie 0.2 m out. Ours sizes the
//  main stone's width, 1.4 times the reference's scale.
export const rockProportions = {
    sink: 0.22,
    press: 0.12,
    flatPress: 0.3,
    /** The share of a stone's height above which its tops wear moss. */
    mossAbove: 0.6,
};

/** One stone of a rock: its middle on the ground, its half-extents, its
 *  turn and the stream that roughens it. */
export interface Stone {
    center: Point;
    halfExtents: Point;
    yawRadians: number;
    seed: number;
}

/** A rock's stones and its turn, the same from one seed in the build and
 *  the view. */
export function measureRock(fields: RockFields, seed: number) {
    const random = createSeededRandom(seed);
    const scale = fields.size / 1.4;
    const main: Point = [
        0.7 * scale * drawBetween(random, 0.85, 1.15),
        0.62 * scale * drawBetween(random, 0.85, 1.1),
        0.62 * scale * drawBetween(random, 0.85, 1.15),
    ];
    const yawRadians = random() * Math.PI * 2;
    const nextSeed = () => Math.floor(random() * 2 ** 31);
    const mainStone: Stone = {
        center: [0, 0, 0],
        halfExtents: main,
        yawRadians,
        seed: nextSeed(),
    };
    let side: Stone | null = null;
    if (scale >= 1)
        side = {
            center: createTurn(yawRadians)([0.75 * main[0], 0, 0.55 * main[2]]),
            halfExtents: [0.5 * main[0], 0.55 * main[1], 0.5 * main[2]],
            yawRadians: random() * Math.PI * 2,
            seed: nextSeed(),
        };
    const pebbles: Stone[] = [];
    if (scale >= 0.8)
        for (let pebble = 0; pebble < 2; pebble += 1) {
            const angle = random() * Math.PI * 2;
            const reach = Math.max(main[0], main[2]) + 0.2;
            pebbles.push({
                center: [Math.cos(angle) * reach, 0, Math.sin(angle) * reach],
                halfExtents: [0.18 * scale, 0.12 * scale, 0.16 * scale],
                yawRadians: random() * Math.PI * 2,
                seed: nextSeed(),
            });
        }
    return { main: mainStone, side, pebbles };
}

//  Luminati's rocks are faceted; the farm's world is laid in texels, its
//  cover in blocky tufts and its ground in block steps, so a stone here
//  is a heap of columns on a grid of whole texels, axis-aligned with the
//  blocks, as Minecraft's and Dinkum's boulders are cubes.
/** A stone's grid: the metres of one column's side, from 1/16 m, a texel
 *  at the kit's 16 a metre, to about a tenth of the stone's width, in
 *  whole texels. */
export const measureStoneGrain = ({
    halfExtents,
}: Pick<Stone, "halfExtents">) =>
    Math.max(
        1,
        Math.round((Math.max(halfExtents[0], halfExtents[2]) * 2 * 16) / 10),
    ) / 16;

/** One column of a stone: its corner nearest the origin on the ground and
 *  its top, in the object's metres. */
export interface StoneColumn {
    x: number;
    z: number;
    top: number;
}

/** One stone's columns and their side: an ellipsoid turned by its yaw on
 *  the grid, its rim roughened by a few slow lobes, sunk and pressed as
 *  the reference's stone, each top snapped to the grid. The same in the
 *  build and the view. */
export function shapeStone(
    { center, halfExtents, yawRadians, seed }: Stone,
    flat = false,
) {
    const random = createSeededRandom(seed);
    const { sink, press, flatPress } = rockProportions;
    const grain = measureStoneGrain({ halfExtents });
    const [halfX, halfY, halfZ] = halfExtents;
    const height = halfY * 2 * (1 - sink);
    const cap = height * (1 - (flat ? flatPress : press));
    //  Three lobes round the rim, about 0.85 to 1.15 as the faceted
    //  stone's corners were.
    const lobes = [2, 3, 5].map((count) => ({
        count,
        phase: random() * Math.PI * 2,
        reach: 0.05 + random() * 0.04,
    }));
    const unturn = createTurn(-yawRadians);
    const reach = Math.max(halfX, halfZ) * 1.15;
    const columns: StoneColumn[] = [];
    const first = (value: number) => Math.floor((value - reach) / grain);
    const last = (value: number) => Math.ceil((value + reach) / grain);
    for (let column = first(center[0]); column < last(center[0]); column += 1)
        for (let row = first(center[2]); row < last(center[2]); row += 1) {
            const x = column * grain;
            const z = row * grain;
            const [across, , deep] = unturn([
                x + grain / 2 - center[0],
                0,
                z + grain / 2 - center[2],
            ]);
            const angle = Math.atan2(deep, across);
            const rough = lobes.reduce(
                (sum, { count, phase, reach: lobe }) =>
                    sum + lobe * Math.sin(count * angle + phase),
                1,
            );
            const spread = (across / halfX) ** 2 + (deep / halfZ) ** 2;
            const share = spread / (rough * rough);
            if (share >= 1) continue;
            //  A dome from the rim, so its sides step in all the way up
            //  rather than standing as a wall.
            let top = height * Math.sqrt(1 - share);
            if (top > cap) top = cap + (top - cap) * 0.3;
            top = Math.round(top / grain) * grain;
            if (top <= 0) continue;
            columns.push({ x, z, top: center[1] + top });
        }
    return { grain, columns };
}

/** The highest top `stone` draws over its centre, the main stone's flat
 *  where `flat`. */
export const measureStoneTop = (stone: Stone, flat = false) =>
    Math.max(
        0,
        ...shapeStone(stone, flat).columns.map(
            ({ top }) => top - stone.center[1],
        ),
    );

/** How `addStone` draws a stone: `flat` levels its top, `topTexture`
 *  paints every top instead of the moss and bare stone, such as a split
 *  stone's fresh face, and `texture` paints every face, such as an ore
 *  seam's stone. */
export type AddStoneOptions = {
    flat?: boolean;
    topTexture?: PixelTexture;
    texture?: PixelTexture;
};

/** One stone's columns into `builder`: moss on the tops in the upper part
 *  of the stone, bare stone on the lower tops and on every side, each side
 *  only where it stands past its neighbour. */
export function addStone(
    builder: MeshBuilder,
    stone: Stone,
    { flat = false, topTexture, texture }: AddStoneOptions = {},
) {
    const { grain, columns } = shapeStone(stone, flat);
    const highest = Math.max(...columns.map(({ top }) => top));
    const mossLine =
        stone.center[1] +
        (highest - stone.center[1]) * rockProportions.mossAbove;
    addStoneColumns(builder, {
        grain,
        columns,
        //  The tops stand from the stone's centre, so its foot does too.
        foot: stone.center[1] + stoneFoot,
        readTopTexture: ({ top }) =>
            texture ??
            topTexture ??
            (top >= mossLine ? boulderMoss : boulderStone),
        sideTexture: texture ?? boulderStone,
    });
}

/** What the rock's build and view take. */
export type RockShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof rockFields>,
    "fields" | "seed"
>;

/** What `shapeRock` takes: the rock's fields and seed, and the texture
 *  every face of its stones wears in place of the moss and bare stone,
 *  as `addStone`'s `texture`. */
export interface ShapeRockOptions extends RockShapeOptions {
    texture?: PixelTexture;
}

/** The rock's faces by texture. */
export function shapeRock({ fields, seed, texture }: ShapeRockOptions) {
    const { main, side, pebbles } = measureRock(fields, seed);
    const builder = createMeshBuilder();
    addStone(builder, main, { flat: fields.flat, texture });
    for (const stone of [...(side ? [side] : []), ...pebbles])
        addStone(builder, stone, { texture });
    return builder.build();
}

/** The rock's colliders, in its own metres: a cylinder about the main
 *  stone and one about its side stone; pebbles are stepped over. */
export function measureRockCollider({
    fields,
    seed,
}: RockShapeOptions): ColliderOptions[] {
    const { main, side } = measureRock(fields, seed);
    const heightOf = (stone: Stone) =>
        measureStoneTop(stone, stone === main && fields.flat);
    //  Roughened corners reach 1.15 of a stone's half-extents, and the
    //  reference's collider 0.95 of that.
    return [main, ...(side ? [side] : [])].map((stone) => ({
        shape: cylinder({
            radius:
                0.95 *
                (Math.max(stone.halfExtents[0], stone.halfExtents[2]) * 1.15),
            height: heightOf(stone),
        }),
        offset: [stone.center[0], heightOf(stone) / 2, stone.center[2]],
    }));
}

function RockView({ fields, seed }: MapObjectViewProps<typeof rockFields>) {
    const parts = useMemo(() => shapeRock({ fields, seed }), [fields, seed]);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const rock = defineMapObject("rock", {
    category: "nature",
    icon: { glyph: "◆", color: "#767e8d" },
    scales: false,
    //  Its seed turns it, as the reference's does.
    rotates: false,
    help: "A mossy boulder of stone columns on a texel grid, a smaller stone leaning on a large one and pebbles beside it.",
    fields: rockFields,
    build: ({ fields, seed }) => {
        const { main, side, pebbles } = measureRock(fields, seed);
        const heightOf = (stone: Stone) =>
            measureStoneTop(stone, stone === main && fields.flat);
        const collider = measureRockCollider({ fields, seed });
        let reach = 0;
        let top = 0;
        for (const stone of [main, ...(side ? [side] : []), ...pebbles]) {
            const { grain, columns } = shapeStone(
                stone,
                stone === main && fields.flat,
            );
            for (const { x, z } of columns)
                reach = Math.max(
                    reach,
                    Math.abs(x),
                    Math.abs(z),
                    Math.abs(x + grain),
                    Math.abs(z + grain),
                );
            top = Math.max(top, heightOf(stone));
        }
        return {
            collider,
            bounds: {
                size: [reach * 2, top + 0.05, reach * 2],
                offset: [0, (top - 0.05) / 2, 0],
            },
        };
    },
    view: RockView,
});
