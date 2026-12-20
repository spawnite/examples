import {
    cylinder,
    defineMapObject,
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
    measureBoundsBetween,
    type Point,
    type Ring,
} from "../meshes";
import { trimWood } from "../painters/furniture";
import { straw } from "../painters/nature";
import { drawBetween } from "../palette";

export const haystackFields = z.strictObject({
    count: z
        ._default(z.int().check(z.gte(1), z.lte(4)), 1)
        .check(
            z.describe(
                "How many stacks: one, or a group of up to four round it, each its own size by the seed.",
            ),
        ),
});

type HaystackFields = z.output<typeof haystackFields>;

//  Luminati's haystack: a round mound of straw 0.7 to 1 m across, laid in
//  layers, with a pole through its middle and a loose skirt at its foot,
//  alone or up to four together. Ours stands each about as tall as it is
//  wide, five layers each stepped in at its top, and spreads a group's
//  stacks 0.9 to 1.3 m from the first.
export const haystackProportions = {
    across: [0.7, 1],
    //  Each layer's top as a share of the stack's height and its radius
    //  as a share of the stack's; a layer's foot steps out past the top of
    //  the one under it, so the courses read.
    layers: [
        [0.24, 1],
        [0.46, 0.96],
        [0.66, 0.84],
        [0.82, 0.64],
        [0.94, 0.36],
    ],
    tall: 1.05,
    pole: 0.05,
    poleOut: 0.28,
    skirt: 1.2,
    sides: 10,
    spread: [0.9, 1.3],
} as const;

/** One stack of a group: where its foot's middle stands and its size. */
export interface PlacedHaystack {
    foot: Point;
    radius: number;
    height: number;
}

/** Where each stack of a group stands, the same from one seed in the build
 *  and the view: the first at the origin, the rest round it. */
export function layOutHaystacks(fields: HaystackFields, seed: number) {
    const random = createSeededRandom(seed);
    const { across, tall, spread } = haystackProportions;
    const start = random() * Math.PI * 2;
    return Array.from({ length: fields.count }, (_, index): PlacedHaystack => {
        const radius = drawBetween(random, across[0], across[1]) / 2;
        const angle =
            start + (index * Math.PI * 2) / 3 + drawBetween(random, -0.4, 0.4);
        const out = index === 0 ? 0 : drawBetween(random, spread[0], spread[1]);
        return {
            foot: [Math.cos(angle) * out, 0, Math.sin(angle) * out],
            radius,
            height: radius * 2 * tall * drawBetween(random, 0.9, 1.1),
        };
    });
}

/** What the haystack's build and view take. */
export type HaystackShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof haystackFields>,
    "fields" | "seed"
>;

/** The group's faces by texture: each stack's layers, its skirt and its
 *  pole. */
export function shapeHaystacks({ fields, seed }: HaystackShapeOptions) {
    const builder = createMeshBuilder();
    const { layers, pole, poleOut, skirt, sides } = haystackProportions;
    for (const { foot, radius, height } of layOutHaystacks(fields, seed)) {
        const at = (y: number, share: number, shade = 1): Ring => ({
            center: [foot[0], foot[1] + y, foot[2]],
            radius: radius * share,
            shade,
        });
        //  The skirt: loose straw spread past the foot, darker under.
        builder.addRings(straw, {
            rings: [at(-0.02, skirt, 0.7), at(0.1, 1.04, 0.85)],
            sides,
        });
        let below = 0.1;
        let width = 1.04;
        for (const [top, share] of layers) {
            //  A layer's foot a hair wider than the top under it, its top
            //  stepped in and lit.
            builder.addRings(straw, {
                rings: [
                    at(below, Math.max(width, share) * 1.03, 0.82),
                    at(top * height, share, 1.05),
                ],
                sides,
            });
            below = top * height;
            width = share;
        }
        builder.addRings(straw, {
            rings: [at(below, width, 1.05), at(height, 0.05, 1.1)],
            sides,
        });
        builder.addBox(
            trimWood,
            [foot[0] - pole / 2, foot[1] - 0.05, foot[2] - pole / 2],
            [
                foot[0] + pole / 2,
                foot[1] + height + poleOut,
                foot[2] + pole / 2,
            ],
            ["bottom"],
        );
    }
    return builder.build();
}

function HaystackView(props: MapObjectViewProps<typeof haystackFields>) {
    const { fields, seed } = props;
    const parts = useMemo(
        () => shapeHaystacks({ fields, seed }),
        [fields, seed],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const haystack = defineMapObject("haystack", {
    category: "props",
    icon: { glyph: "▲", color: "#d09a32" },
    scales: false,
    help: "A round, layered mound of straw on a pole, alone or in a group of up to four.",
    fields: haystackFields,
    build: ({ fields, seed }) => {
        const stacks = layOutHaystacks(fields, seed);
        const { skirt, poleOut } = haystackProportions;
        const collider: ColliderOptions[] = stacks.map(
            ({ foot, radius, height }) => ({
                shape: cylinder({ radius: radius * 0.95, height }),
                offset: [foot[0], height / 2, foot[2]],
            }),
        );
        return {
            collider,
            bounds: measureBoundsBetween(
                ...stacks.map(({ foot, radius, height }) => {
                    const reach = radius * skirt + 0.05;
                    return {
                        min: [foot[0] - reach, -0.1, foot[2] - reach],
                        max: [
                            foot[0] + reach,
                            height + poleOut + 0.05,
                            foot[2] + reach,
                        ],
                    };
                }),
            ),
        };
    },
    view: HaystackView,
});
