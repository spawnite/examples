import {
    cylinder,
    defineMapObject,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useCallback, useMemo } from "react";
import { BreakableParts, shapeSplinters } from "../splinters";
import { createMeshBuilder, type MeshBuilder, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import { barrel as barrelTexture } from "../painters/furniture";

export const barrelFields = z.strictObject({
    height: z
        ._default(z.number().check(z.gte(0.6), z.lte(1.4)), 1)
        .check(z.describe("Metres from end to end.")),
    lying: z
        ._default(z.boolean(), false)
        .check(
            z.describe(
                "On its side, its length along its front: turn it to point it.",
            ),
        ),
});

//  The reference's barrel: 0.4 m in radius at its belly, ten staves,
//  rings at 0, 0.15, 0.5, 0.85 and 1 of its height bulging 0.86, 0.95, 1,
//  0.95 and 0.86, its lids sunk 0.04 m at 0.78 of the radius, shaded 0.8,
//  and a barrel on its side lifted 0.95 of its radius.
export const barrelProportions = {
    radius: 0.4,
    sides: 10,
    rings: [
        [0, 0.86],
        [0.15, 0.95],
        [0.5, 1],
        [0.85, 0.95],
        [1, 0.86],
    ],
    lidDrop: 0.04,
    lidRadius: 0.78,
    lidShade: 0.8,
} as const;

/** What `addBarrel` lays: where its foot's middle stands, its height, and
 *  whether it lies along z. */
export interface BarrelPlacement {
    foot: Point;
    height: number;
    lying: boolean;
}

/** A barrel's staves and its two lids into `builder`. */
export function addBarrel(
    builder: MeshBuilder,
    { foot, height, lying }: BarrelPlacement,
) {
    const { radius, sides, rings, lidDrop, lidRadius, lidShade } =
        barrelProportions;
    //  Upright, its axis runs up from its foot; lying, along z through the
    //  middle of its length, lifted to rest on its belly.
    const lift = lying ? radius * 0.95 : 0;
    const along = (share: number): Point =>
        lying
            ? [foot[0], foot[1] + lift, foot[2] + (share - 0.5) * height]
            : [foot[0], foot[1] + share * height, foot[2]];
    builder.addRings(barrelTexture, {
        rings: rings.map(([share, bulge]) => ({
            center: along(share),
            radius: radius * bulge,
        })),
        sides,
    });
    const axis: Point = lying ? [0, 0, 1] : [0, 1, 0];
    for (const end of [0, 1]) {
        const inset = end === 0 ? lidDrop / height : 1 - lidDrop / height;
        builder.addDisc(planks, {
            center: along(inset),
            normal: end === 0 ? [-axis[0], -axis[1], -axis[2]] : axis,
            radius: radius * rings[0][1] * lidRadius,
            sides,
            shade: lidShade,
        });
    }
}

/** What the barrel's build and view take. */
export type BarrelShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof barrelFields>,
    "fields"
>;

/** The barrel's faces by texture. */
export function shapeBarrel({ fields }: BarrelShapeOptions) {
    const builder = createMeshBuilder();
    addBarrel(builder, { foot: [0, 0, 0], ...fields });
    return builder.build();
}

/** The collider a barrel at `foot` stands with: a cylinder about its
 *  axis, a little wider than its belly. */
export function measureBarrelCollider({
    foot,
    height,
    lying,
}: BarrelPlacement): ColliderOptions {
    const radius = barrelProportions.radius + 0.04;
    const shape = cylinder({ radius, height });
    return lying
        ? {
              shape,
              offset: [
                  foot[0],
                  foot[1] + barrelProportions.radius * 0.95,
                  foot[2],
              ],
              //  A cylinder stands along y; a quarter turn about x lays it
              //  along z.
              rotation: [Math.PI / 2, 0, 0],
          }
        : { shape, offset: [foot[0], foot[1] + height / 2, foot[2]] };
}

function BarrelView({
    entity,
    fields,
    seed,
}: MapObjectViewProps<typeof barrelFields>) {
    const parts = useMemo(() => shapeBarrel({ fields }), [fields]);
    const broken = useCallback(
        () => shapeSplinters(barrelTexture, { seed, reach: 0.6 }),
        [seed],
    );
    return <BreakableParts entity={entity} parts={parts} broken={broken} />;
}

export const barrel = defineMapObject("barrel", {
    category: "props",
    icon: { glyph: "◍", color: "#694829" },
    scales: false,
    help: "A wooden barrel bound with iron hoops, standing or on its side.",
    fields: barrelFields,
    build: ({ fields }) => {
        const { radius } = barrelProportions;
        const across = 2 * (radius + 0.04);
        return {
            collider: measureBarrelCollider({ foot: [0, 0, 0], ...fields }),
            bounds: fields.lying
                ? {
                      size: [across, across, fields.height],
                      offset: [0, radius * 0.95, 0],
                  }
                : {
                      size: [across, fields.height, across],
                      offset: [0, fields.height / 2, 0],
                  },
        };
    },
    view: BarrelView,
});
