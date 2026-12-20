import {
    box,
    defineMapObject,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createLean, createMeshBuilder, measureFooting } from "../meshes";
import { planks, stoneWall } from "../painters/buildings";
import { trimWood } from "../painters/furniture";

export const benchFields = z.strictObject({
    length: z
        ._default(z.number().check(z.gte(1), z.lte(3)), 1.8)
        .check(z.describe("Metres along the seat.")),
    back: z
        ._default(z.boolean(), true)
        .check(z.describe("A backrest behind the seat.")),
});

//  The reference's bench: two stone feet 0.2 by 0.42 by 0.44 m, 0.25 m in
//  from each end; two seat planks 0.1 thick and 0.24 deep, their tops at
//  0.52, at z +0.1 and -0.15; with a back, two uprights 0.7 high at
//  z -0.26 and a plank 0.22 high at z -0.3 centred 1 m up, both leaning
//  back 0.12 radians.
export const benchProportions = {
    footInset: 0.25,
    seat: 0.52,
    leanRadians: 0.12,
};

/** What the bench's build and view take. */
export type BenchShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof benchFields>,
    "fields" | "readGroundHeight"
>;

/** The lowest ground under the bench's feet. */
const measureBenchFooting = ({ fields, readGroundHeight }: BenchShapeOptions) =>
    measureFooting({ width: fields.length, depth: 0.5, readGroundHeight });

/** The bench's faces by texture, its feet down to the lowest ground. */
export function shapeBench(options: BenchShapeOptions) {
    const { length, back } = options.fields;
    const ground = measureBenchFooting(options);
    const builder = createMeshBuilder({ ground });
    const half = length / 2;
    for (const side of [-1, 1]) {
        const x = side * (half - benchProportions.footInset);
        builder.addBox(
            stoneWall,
            [x - 0.1, ground, -0.22],
            [x + 0.1, 0.42, 0.22],
        );
    }
    for (const z of [0.1, -0.15])
        builder.addBox(planks, [-half, 0.42, z - 0.12], [half, 0.52, z + 0.12]);
    if (back) {
        const lean = createLean(benchProportions.leanRadians, 0.45);
        for (const side of [-1, 1]) {
            const x = side * (half - benchProportions.footInset);
            builder.addBox(
                trimWood,
                [x - 0.05, 0.45, -0.31],
                [x + 0.05, 1.15, -0.21],
                ["bottom"],
                lean,
            );
        }
        builder.addBox(
            planks,
            [-half + 0.05, 0.89, -0.335],
            [half - 0.05, 1.11, -0.265],
            [],
            lean,
        );
    }
    return builder.build();
}

function BenchView(props: MapObjectViewProps<typeof benchFields>) {
    const { fields, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeBench({ fields, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const bench = defineMapObject("bench", {
    category: "props",
    icon: { glyph: "⊓", color: "#9b7f60" },
    scales: false,
    help: "A plank bench on two stone feet, with or without a back.",
    fields: benchFields,
    build: (options) => {
        const { length, back } = options.fields;
        const footing = measureBenchFooting(options);
        const { seat, leanRadians } = benchProportions;
        //  The seat from the footing, and the back as a thin slab leaning
        //  with it, so no character walks through the backrest. The seat
        //  stands under the controller's default step of 0.6 m, so each
        //  refuses the step: a walk stops at the bench rather than
        //  standing on its seat.
        const collider: ColliderOptions[] = [
            {
                shape: box({ size: [length, seat - footing, 0.5] }),
                offset: [0, (seat + footing) / 2, -0.025],
                characterStepUp: false,
            },
        ];
        if (back)
            collider.push({
                shape: box({ size: [length - 0.1, 0.66, 0.1] }),
                offset: [0, 0.8, -0.3 - 0.35 * Math.tan(leanRadians)],
                rotation: [-leanRadians, 0, 0],
                characterStepUp: false,
            });
        const top = back ? 1.15 : seat;
        const backReach = back ? 0.34 + 0.7 * Math.tan(leanRadians) : 0.27;
        return {
            collider,
            bounds: {
                size: [length, top - footing, 0.22 + backReach],
                offset: [0, (top + footing) / 2, (0.22 - backReach) / 2],
            },
        };
    },
    view: BenchView,
});
