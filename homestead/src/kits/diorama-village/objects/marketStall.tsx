import {
    box,
    colorField,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type PixelTexture,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    measureFooting,
    measureSlopeUnderside,
} from "../meshes";
import { planks } from "../painters/buildings";
import { bread, canvas, pottery, produce } from "../painters/props";

/** What a stall lays out on its counter. */
export enum StallGoods {
    Produce = "produce",
    Bread = "bread",
    Pottery = "pottery",
    None = "none",
}

const goodsTextures: Record<
    Exclude<StallGoods, StallGoods.None>,
    PixelTexture
> = {
    [StallGoods.Produce]: produce,
    [StallGoods.Bread]: bread,
    [StallGoods.Pottery]: pottery,
};

export const marketStallFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(1.5), z.lte(4)), 2.5)
        .check(z.describe("Metres along the counter.")),
    stripeColor: colorField({ default: "#c0392b" }).check(
        z.describe(
            "The awning's coloured stripes, and the cloth over the counter's front; the other stripes stay cream.",
        ),
    ),
    goods: z
        ._default(z.enum(StallGoods), StallGoods.Produce)
        .check(z.describe("What the crates on the counter hold.")),
});

//  Read from the reference's square: a counter 0.95 m high and 0.6 m deep
//  under an awning that slopes from 2.45 m at the back to 1.95 m over the
//  front, striped every quarter metre, its front edge hanging a valance.
export const stallProportions = {
    counter: 0.95,
    back: -0.75,
    front: 0.95,
    high: 2.45,
    low: 1.95,
    stripe: 0.25,
};

/** What the stall's build and view take. */
export type MarketStallShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof marketStallFields>,
    "fields" | "readGroundHeight"
>;

/** The lowest ground under the stall's posts and counter. */
const measureStallFooting = ({
    fields,
    readGroundHeight,
}: MarketStallShapeOptions) =>
    measureFooting({
        width: fields.width,
        depth: 1.7,
        centreZ: 0.1,
        readGroundHeight,
    });

/** The stall's faces, its plain parts and its coloured ones apart, the
 *  coloured ones carrying the stripe's tint. */
export function shapeMarketStall({
    fields,
    readGroundHeight,
}: MarketStallShapeOptions) {
    const { counter, back, front, high, low, stripe } = stallProportions;
    const ground = measureStallFooting({ fields, readGroundHeight });
    const plain = createMeshBuilder({ ground });
    const coloured = createMeshBuilder({ ground });
    const half = fields.width / 2;
    const awning = { eave: { y: low, z: front }, ridge: { y: high, z: back } };
    //  The posts, front and back, at the corners, each up to the awning's
    //  underside at its back face, the higher.
    for (const x of [-half + 0.05, half - 0.05])
        for (const [near, far] of [
            [front - 0.35, front - 0.25],
            [back + 0.1, back + 0.2],
        ])
            plain.addBox(
                planks,
                [x - 0.05, ground, near],
                [x + 0.05, measureSlopeUnderside(awning, near), far],
            );
    //  The counter: a plank box with a cloth hung over its front.
    plain.addBox(
        planks,
        [-half + 0.1, ground, -0.05],
        [half - 0.1, counter, 0.55],
    );
    coloured.addQuad(canvas, {
        corners: [
            [-half + 0.12, 0.12, 0.56],
            [half - 0.12, 0.12, 0.56],
            [half - 0.12, counter - 0.06, 0.56],
            [-half + 0.12, counter - 0.06, 0.56],
        ],
        from: [-half, 0],
        to: [half, counter],
    });
    //  The awning in quarter-metre stripes, and the valance under its
    //  front edge, every other stripe coloured.
    const count = Math.max(2, Math.round((fields.width + 0.3) / stripe));
    const width = (fields.width + 0.3) / count;
    for (let index = 0; index < count; index += 1) {
        const left = -half - 0.15 + width * index;
        const builder = index % 2 === 0 ? coloured : plain;
        builder.addSlope({
            ...awning,
            top: canvas,
            under: canvas,
            span: [left, left + width],
            thickness: 0.04,
        });
        builder.addQuad(canvas, {
            corners: [
                [left, low - 0.24, front + 0.01],
                [left + width, low - 0.24, front + 0.01],
                [left + width, low, front + 0.01],
                [left, low, front + 0.01],
            ],
            from: [left, 0],
            to: [left + width, 0.24],
        });
    }
    //  Crates of goods along the counter.
    if (fields.goods !== StallGoods.None) {
        const goods = goodsTextures[fields.goods];
        //  Crates 0.48 m wide, laid at least 0.5 m apart.
        const crates = Math.max(1, Math.floor((fields.width - 0.6) / 0.5));
        for (let index = 0; index < crates; index += 1) {
            const x =
                -half + 0.3 + ((fields.width - 0.6) * (index + 0.5)) / crates;
            plain.addBox(
                planks,
                [x - 0.24, counter, 0.0],
                [x + 0.24, counter + 0.18, 0.42],
                ["top", "bottom"],
            );
            plain.addQuad(goods, {
                corners: [
                    [x - 0.22, counter + 0.16, 0.4],
                    [x + 0.22, counter + 0.16, 0.4],
                    [x + 0.22, counter + 0.16, 0.02],
                    [x - 0.22, counter + 0.16, 0.02],
                ],
                from: [x - 0.22, -0.4],
                to: [x + 0.22, -0.02],
            });
        }
    }
    return {
        plain: plain.build(),
        coloured: coloured
            .build()
            .map((part) => ({ ...part, tint: fields.stripeColor })),
    };
}

function MarketStallView({
    fields,
    readGroundHeight,
}: MapObjectViewProps<typeof marketStallFields>) {
    const { plain, coloured } = useMemo(
        () => shapeMarketStall({ fields, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, readGroundHeight],
    );
    return (
        <group>
            {plain.map((part) => (
                <KitMesh key={part.texture.name} {...part} />
            ))}
            {coloured.map((part) => (
                <KitMesh key={part.texture.name} {...part} />
            ))}
        </group>
    );
}

export const marketStall = defineMapObject("market-stall", {
    category: "props",
    icon: { glyph: "▤", color: "#c0392b" },
    scales: false,
    help: "A counter under a striped awning, with crates of goods laid on it.",
    fields: marketStallFields,
    build: (options) => {
        //  The counter's collider reaches the lowest ground under the
        //  stall, as its posts do.
        const footing = measureStallFooting(options);
        const { counter, high } = stallProportions;
        const { width } = options.fields;
        const top = high + 0.1;
        return {
            collider: {
                shape: box({ size: [width - 0.2, counter - footing, 0.6] }),
                offset: [0, (counter + footing) / 2, 0.25],
            },
            bounds: {
                size: [width + 0.3, top - footing, 1.8],
                offset: [0, (top + footing) / 2, 0.1],
            },
        };
    },
    view: MarketStallView,
});
