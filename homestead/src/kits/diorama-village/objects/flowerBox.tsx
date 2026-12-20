import {
    box,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    measureFooting,
    measureWallMount,
    type MeshBuilder,
    type Point,
} from "../meshes";
import { trimWood } from "../painters/furniture";
import { flowerBoxFace } from "../painters/nature";

export const flowerBoxFields = z.strictObject({
    length: z
        ._default(z.number().check(z.gte(0.6), z.lte(2.4)), 1.2)
        .check(z.describe("Metres along the box.")),
    mountHeight: z
        ._default(z.nullable(z.number().check(z.gte(0.3), z.lte(4))), null)
        .check(
            z.describe(
                "Null: it stands on short legs. A number: it hangs on a wall that many metres over the ground 0.6 m in front of the wall, its back against the wall behind its position, its front along +z.",
            ),
        ),
});

//  The reference's flower box: 0.34 m deep, lifted 0.22 on legs 0.07
//  square and 0.27 high, inset 0.06 from its ends; its faces cards a
//  metre high with the planter in their lower 7/16 and flowers above, a
//  middle card of flowers from 0.05 under the planter's top, and soil
//  0.06 down shaded 0.38. A box hung on a wall has no legs and no
//  collider.
export const flowerBoxProportions = {
    depth: 0.34,
    lift: 0.22,
    planter: 7 / 16,
    card: 1,
    soilShade: 0.38,
};

/** Where a flower box's planter starts and how far it reaches back and
 *  forward: under a wall, from the wall at z 0 outward. */
export interface FlowerBoxPlacement {
    length: number;
    bottom: number;
    back: number;
    /** Metres from its back to its front.
     *  @defaultValue the standing box's 0.34 */
    depth?: number;
    /** Moves each corner, such as onto a house's side wall. */
    transform?: (corner: Point) => Point;
}

/** A flower box's planter, soil and flower cards into `builder`. */
export function addFlowerBox(
    builder: MeshBuilder,
    {
        length,
        bottom,
        back,
        depth = flowerBoxProportions.depth,
        transform,
    }: FlowerBoxPlacement,
) {
    const move = transform ?? ((corner: Point) => corner);
    const lay = (
        texture: Parameters<MeshBuilder["addQuad"]>[0],
        quad: Parameters<MeshBuilder["addQuad"]>[1],
    ) => {
        const [a, b, c, d] = quad.corners;
        builder.addQuad(texture, {
            ...quad,
            corners: [move(a), move(b), move(c), move(d)],
        });
    };
    const { planter, card, soilShade } = flowerBoxProportions;
    const [left, right] = [-length / 2, length / 2];
    const front = back + depth;
    const top = bottom + card;
    const face = (
        corners: Parameters<MeshBuilder["addQuad"]>[1]["corners"],
        from: readonly [number, number],
        to: readonly [number, number],
    ) => lay(flowerBoxFace, { corners, from, to });
    //  Front, back and the two ends, each a card from the box's bottom.
    face(
        [
            [left, bottom, front],
            [right, bottom, front],
            [right, top, front],
            [left, top, front],
        ],
        [left, 0],
        [right, card],
    );
    face(
        [
            [right, bottom, back],
            [left, bottom, back],
            [left, top, back],
            [right, top, back],
        ],
        [-right, 0],
        [-left, card],
    );
    for (const [x, near, far] of [
        [right, front, back],
        [left, back, front],
    ] as const)
        face(
            [
                [x, bottom, near],
                [x, bottom, far],
                [x, top, far],
                [x, top, near],
            ],
            [0, 0],
            [depth, card],
        );
    //  The middle card, flowers only, from just under the planter's top.
    const middle = back + depth / 2;
    const flowerFoot = planter - 0.05;
    face(
        [
            [left, bottom + flowerFoot, middle],
            [right, bottom + flowerFoot, middle],
            [right, top, middle],
            [left, top, middle],
        ],
        [left, flowerFoot],
        [right, card],
    );
    const soil = bottom + planter - 0.06;
    lay(trimWood, {
        corners: [
            [left + 0.01, soil, front - 0.01],
            [right - 0.01, soil, front - 0.01],
            [right - 0.01, soil, back + 0.01],
            [left + 0.01, soil, back + 0.01],
        ],
        from: [left, -front],
        to: [right, -back],
        shade: soilShade,
    });
    lay(trimWood, {
        corners: [
            [left, bottom, back],
            [right, bottom, back],
            [right, bottom, front],
            [left, bottom, front],
        ],
        from: [left, back],
        to: [right, front],
    });
}

/** What the flower box's build and view take. */
export type FlowerBoxShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof flowerBoxFields>,
    "fields" | "readGroundHeight"
>;

/** The lowest ground under a standing box's legs. */
const measureFlowerBoxFooting = ({
    fields,
    readGroundHeight,
}: FlowerBoxShapeOptions) =>
    measureFooting({
        width: fields.length,
        depth: flowerBoxProportions.depth,
        readGroundHeight,
    });

/** The flower box's faces by texture: hung on its wall, or on its legs
 *  down to the lowest ground. */
export function shapeFlowerBox(options: FlowerBoxShapeOptions) {
    const { length, mountHeight } = options.fields;
    const { depth, lift } = flowerBoxProportions;
    if (mountHeight !== null) {
        const mount = measureWallMount(options.readGroundHeight, mountHeight);
        const builder = createMeshBuilder({ ground: mount });
        addFlowerBox(builder, { length, bottom: mount, back: 0 });
        return builder.build();
    }
    const ground = measureFlowerBoxFooting(options);
    const builder = createMeshBuilder({ ground });
    addFlowerBox(builder, { length, bottom: lift, back: -depth / 2 });
    for (const x of [-1, 1])
        for (const z of [-1, 1]) {
            const legX = x * (length / 2 - 0.06);
            const legZ = z * (depth / 2 - 0.05);
            builder.addBox(
                trimWood,
                [legX - 0.035, ground, legZ - 0.035],
                [legX + 0.035, lift + 0.05, legZ + 0.035],
                ["top"],
            );
        }
    return builder.build();
}

function FlowerBoxView(props: MapObjectViewProps<typeof flowerBoxFields>) {
    const { fields, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeFlowerBox({ fields, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh
            key={texture.name}
            texture={texture}
            geometry={geometry}
            cutout={texture === flowerBoxFace}
        />
    ));
}

export const flowerBox = defineMapObject("flower-box", {
    category: "props",
    icon: { glyph: "✿", color: "#e8504a" },
    scales: false,
    help: "A planter of flowers on short legs, or hung under a window.",
    fields: flowerBoxFields,
    build: (options) => {
        const { length, mountHeight } = options.fields;
        const { depth, lift, planter, card } = flowerBoxProportions;
        if (mountHeight !== null) {
            const mount = measureWallMount(
                options.readGroundHeight,
                mountHeight,
            );
            return {
                bounds: {
                    size: [length, card, depth],
                    offset: [0, mount + card / 2, depth / 2],
                },
            };
        }
        const footing = measureFlowerBoxFooting(options);
        const planterTop = lift + planter;
        return {
            collider: {
                shape: box({ size: [length, planterTop - footing, depth] }),
                offset: [0, (planterTop + footing) / 2, 0],
            },
            bounds: {
                size: [length, lift + card - footing, depth],
                offset: [0, (lift + card + footing) / 2, 0],
            },
        };
    },
    view: FlowerBoxView,
});
