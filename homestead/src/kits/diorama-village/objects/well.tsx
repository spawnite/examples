import {
    cylinder,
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
    measureSlopeUnderside,
    type Point,
} from "../meshes";
import { planks } from "../painters/buildings";
import { fieldstone, wellWater } from "../painters/props";
import { RoofTexture, roofTextures } from "./house";

export const wellFields = z.strictObject({
    roof: z
        ._default(z.enum(RoofTexture), RoofTexture.Planks)
        .check(z.describe("What the little roof over the well is laid with.")),
});

//  Read from the reference's square: a ring of rough stone 1.7 m across
//  and 0.8 m high, two posts carrying a roof 1.7 m above it, and a beam
//  across them at 2.3 m with a bucket on its rope.
export const wellProportions = {
    radius: 0.85,
    innerRadius: 0.62,
    rim: 0.8,
    water: 0.35,
    beam: 2.3,
    eaves: 1.95,
    ridge: 2.5,
    sides: 8,
};

/** What the well's build and view take. */
export type WellShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof wellFields>,
    "fields" | "readGroundHeight"
>;

/** The lowest ground under the well's ring. */
const measureWellFooting = ({
    readGroundHeight,
}: Pick<WellShapeOptions, "readGroundHeight">) =>
    measureFooting({
        width: wellProportions.radius * 2,
        depth: wellProportions.radius * 2,
        readGroundHeight,
    });

/** The well's faces by texture: its ring down to the lowest ground under
 *  it, the water inside, the posts, the beam, the bucket on its rope and
 *  the roof. */
export function shapeWell({ fields, readGroundHeight }: WellShapeOptions) {
    const { radius, innerRadius, rim, water, beam, eaves, ridge, sides } =
        wellProportions;
    const ground = measureWellFooting({ readGroundHeight });
    const builder = createMeshBuilder({ ground });
    const at = (angleRadians: number, distance: number, y: number): Point => [
        distance * Math.sin(angleRadians),
        y,
        distance * Math.cos(angleRadians),
    ];
    const step = (Math.PI * 2) / sides;
    for (let side = 0; side < sides; side += 1) {
        const from = (side - 0.5) * step;
        const to = (side + 0.5) * step;
        const outer = [from * radius, to * radius] as const;
        builder.addQuad(fieldstone, {
            corners: [
                at(from, radius, ground),
                at(to, radius, ground),
                at(to, radius, rim),
                at(from, radius, rim),
            ],
            from: [outer[0], ground],
            to: [outer[1], rim],
        });
        builder.addQuad(fieldstone, {
            corners: [
                at(to, innerRadius, water),
                at(from, innerRadius, water),
                at(from, innerRadius, rim),
                at(to, innerRadius, rim),
            ],
            from: [-to * innerRadius, water],
            to: [-from * innerRadius, rim],
        });
        //  The rim's top, a trapezoid: each corner laid at its own x and
        //  -z, so the stone keeps its size all round the ring.
        const top = [
            at(from, radius, rim),
            at(to, radius, rim),
            at(to, innerRadius, rim),
            at(from, innerRadius, rim),
        ] as const;
        const planar = ([x, , z]: Point) => [x, -z] as const;
        builder.addTriangle(
            fieldstone,
            [top[0], top[1], top[2]],
            [planar(top[0]), planar(top[1]), planar(top[2])],
        );
        builder.addTriangle(
            fieldstone,
            [top[0], top[2], top[3]],
            [planar(top[0]), planar(top[2]), planar(top[3])],
        );
        const [ax, , az] = at(from, innerRadius, water);
        const [bx, , bz] = at(to, innerRadius, water);
        builder.addTriangle(
            wellWater,
            [
                [0, water, 0],
                at(from, innerRadius, water),
                at(to, innerRadius, water),
            ],
            [
                [0, 0],
                [ax, -az],
                [bx, -bz],
            ],
        );
    }
    //  The posts either side, up under the roof, the beam across them,
    //  and a bucket hung from the beam on its rope.
    const slopes = [-1, 1].map((side) => ({
        eave: { y: eaves, z: side * 0.85 },
        ridge: { y: ridge, z: 0 },
    }));
    //  At the post's ridge side, so no wedge of air shows through the
    //  open gables; the rest stays inside the slab.
    const postTop = measureSlopeUnderside(slopes[1], 0);
    for (const x of [-0.78, 0.78])
        builder.addBox(
            planks,
            [x - 0.07, rim - 0.05, -0.07],
            [x + 0.07, postTop, 0.07],
            ["bottom"],
        );
    builder.addBox(planks, [-0.85, beam - 0.12, -0.05], [0.85, beam, 0.05]);
    builder.addBox(planks, [-0.14, 1.15, -0.14], [0.14, 1.4, 0.14]);
    builder.addBox(
        planks,
        [-0.015, 1.4, -0.015],
        [0.015, beam - 0.12, 0.015],
        ["top", "bottom"],
    );
    for (const slope of slopes)
        builder.addSlope({
            ...slope,
            top: roofTextures[fields.roof],
            under: planks,
            span: [-1.05, 1.05],
            thickness: 0.1,
        });
    return builder.build();
}

function WellView({
    fields,
    readGroundHeight,
}: MapObjectViewProps<typeof wellFields>) {
    const parts = useMemo(
        () => shapeWell({ fields, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const well = defineMapObject("well", {
    category: "props",
    icon: { glyph: "◎", color: "#8d95a3" },
    scales: false,
    help: "A ring of stone with water inside, under a little roof on two posts.",
    fields: wellFields,
    build: ({ readGroundHeight }) => {
        //  The ring and its collider reach the lowest ground under it, so
        //  a well across a terrace's edge is stone all the way down.
        const footing = measureWellFooting({ readGroundHeight });
        const { radius, rim, ridge } = wellProportions;
        const top = ridge + 0.15;
        return {
            collider: {
                shape: cylinder({ radius, height: rim - footing }),
                offset: [0, (rim + footing) / 2, 0],
            },
            bounds: {
                size: [2.1, top - footing, 1.9],
                offset: [0, (top + footing) / 2, 0],
            },
        };
    },
    view: WellView,
});
