import {
    box,
    createSeededRandom,
    defineMapObject,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { drawBetween } from "../palette";
import { caveRockTop, caveWall } from "../painters/cave";

export const rubbleFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(0.8), z.lte(4)), 1.8)
        .check(z.describe("Metres across the heap, along x.")),
    height: z
        ._default(z.number().check(z.gte(0.5), z.lte(2.5)), 1.2)
        .check(z.describe("Metres from the floor to the heap's top.")),
});

//  Forager's and Stardew Valley's rubble seals a passage with a heap of
//  broken rock a few swings clear. The kit's heap is blocks of the cave's
//  rock, smaller and fewer toward its top, that shut its width.
export const rubbleProportions = {
    /** Metres the heap reaches along z, before and behind its line. */
    depth: 1,
    courses: 4,
};

/** What the heap's build and view take. */
export type RubbleShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof rubbleFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The heap's faces by texture: its blocks' sides in the wall's rock,
 *  their tops broken stone. */
export function shapeRubble({
    fields,
    seed,
    readGroundHeight,
}: RubbleShapeOptions) {
    const random = createSeededRandom(seed);
    const ground = readGroundHeight(0, 0);
    const builder = createMeshBuilder({ ground });
    const { depth, courses } = rubbleProportions;
    const step = fields.height / courses;
    for (let course = 0; course < courses; course += 1) {
        //  Each course narrower than the one under it.
        const share = 1 - course / (courses + 0.5);
        const span = fields.width * share;
        const deep = depth * share;
        const blocks = Math.max(1, Math.round(span / 0.45));
        for (let index = 0; index < blocks; index += 1) {
            const size = (span / blocks) * drawBetween(random, 0.8, 1.15);
            const x =
                -span / 2 +
                ((index + 0.5) * span) / blocks +
                drawBetween(random, -0.06, 0.06);
            const z = drawBetween(random, -0.12, 0.12);
            const bottom = ground - 0.04 + course * step;
            const top = bottom + step * drawBetween(random, 1, 1.4);
            const min = [x - size / 2, bottom, z - deep / 2] as const;
            const max = [x + size / 2, top, z + deep / 2] as const;
            builder.addBox(caveWall, min, max, ["bottom", "top"]);
            builder.addBox(caveRockTop, min, max, [
                "bottom",
                "front",
                "back",
                "left",
                "right",
            ]);
        }
    }
    return builder.build();
}

function RubbleView({
    fields,
    seed,
    readGroundHeight,
}: MapObjectViewProps<typeof rubbleFields>) {
    const parts = useMemo(
        () => shapeRubble({ fields, seed, readGroundHeight }),
        [fields, seed, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const rubble = defineMapObject("rubble", {
    category: "nature",
    icon: { glyph: "▲", color: "#615869" },
    scales: false,
    help: "A heap of broken rock that shuts a passage across its width.",
    fields: rubbleFields,
    build: ({ fields, readGroundHeight }) => {
        const ground = readGroundHeight(0, 0);
        const { depth } = rubbleProportions;
        //  A course's blocks may stand up to 0.4 of a step over its share
        //  and a few centimetres past its line.
        const top = fields.height * 1.1;
        return {
            collider: {
                shape: box({ size: [fields.width, fields.height, depth] }),
                offset: [0, ground + fields.height / 2, 0],
            },
            bounds: {
                size: [fields.width * 1.2 + 0.15, top + 0.05, depth + 0.3],
                offset: [0, ground + top / 2 - 0.05, 0],
            },
        };
    },
    view: RubbleView,
});
