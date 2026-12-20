import {
    defineMapObject,
    MapObjectPlacement,
    type MapObjectBuildContext,
    type MapObjectViewProps,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type Point } from "../meshes";
import { ironwork } from "../painters/furniture";
import { mineTimber } from "../painters/cave";

export const timberSetFields = z.strictObject({
    height: z
        ._default(z.number().check(z.gte(1.2), z.lte(4)), 2.4)
        .check(z.describe("Metres from the floor to the cap beam's top.")),
    spacing: z
        ._default(z.number().check(z.gte(1.2), z.lte(5)), 2.4)
        .check(
            z.describe(
                "Metres between posts, at most: the line is split evenly.",
            ),
        ),
    braces: z
        ._default(z.boolean(), true)
        .check(z.describe("A knee brace from each post up to the beam.")),
});

//  Stardew Valley's, Sun Haven's and Graveyard Keeper's mines line their
//  walls with square timber sets, posts under a cap beam with knee
//  braces and iron plates at the joints, which read as a mine at a
//  glance. The kit's frame runs along its line with the wall behind it,
//  on its own -z side, out along +z.
export const timberSetProportions = {
    timber: 0.2,
    beam: 0.22,
    /** Metres the beam runs past the end posts. */
    overhang: 0.15,
    brace: { reach: 0.55, thickness: 0.1 },
    plate: 0.24,
    sink: 0.05,
};

/** What the frame's build and view take. */
export type TimberSetShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Line, typeof timberSetFields>,
    "fields" | "placement" | "readGroundHeight"
>;

/** Where the frame's posts stand along its line: its ends, and evenly
 *  between at most `spacing` apart. */
export function measureTimberPosts({
    fields,
    placement,
}: Pick<TimberSetShapeOptions, "fields" | "placement">) {
    const spans = Math.max(
        1,
        Math.ceil(placement.length / fields.spacing - 1e-6),
    );
    return Array.from(
        { length: spans + 1 },
        (_, index) => (index / spans) * placement.length,
    );
}

/** The frame's faces by texture: its posts and cap beam with their
 *  braces, and an iron plate at each post's head. */
export function shapeTimberSet({
    fields,
    placement,
    readGroundHeight,
}: TimberSetShapeOptions) {
    const { timber, beam, overhang, brace, plate, sink } = timberSetProportions;
    const posts = measureTimberPosts({ fields, placement });
    const floors = posts.map((x) => readGroundHeight(x, timber));
    const top = Math.max(...floors) + fields.height;
    const builder = createMeshBuilder({ ground: Math.min(...floors) });
    const half = timber / 2;
    posts.forEach((x, index) => {
        builder.addBox(
            mineTimber,
            [x - half, floors[index] - sink, 0],
            [x + half, top - beam, timber],
            ["back", "bottom"],
        );
        builder.addBox(
            ironwork,
            [x - plate / 2, top - beam - plate * 0.3, timber],
            [x + plate / 2, top - beam + plate * 0.7, timber + 0.02],
            ["back"],
        );
        //  A brace reaches its post's half and its own reach into the bay
        //  beside it, so a bay too short for two leaves both out.
        const bay = posts.length > 1 ? posts[1] - posts[0] : 0;
        if (!fields.braces || bay < 2 * (half + brace.reach)) return;
        for (const side of [-1, 1]) {
            if (
                (side < 0 && index === 0) ||
                (side > 0 && index === posts.length - 1)
            )
                continue;
            //  A strut from the post's side to the beam's underside, at 45
            //  degrees, its middle half way along.
            const foot: Point = [
                x + side * half,
                top - beam - brace.reach,
                timber / 2,
            ];
            const head: Point = [
                x + side * (half + brace.reach),
                top - beam,
                timber / 2,
            ];
            const middle: Point = [
                (foot[0] + head[0]) / 2,
                (foot[1] + head[1]) / 2,
                timber / 2,
            ];
            const length = Math.hypot(head[0] - foot[0], head[1] - foot[1]);
            const turn = (side * Math.PI) / 4;
            builder.addBox(
                mineTimber,
                [-length / 2, -brace.thickness / 2, -brace.thickness / 2],
                [length / 2, brace.thickness / 2, brace.thickness / 2],
                [],
                ([px, py, pz]) => [
                    middle[0] + px * Math.cos(turn) - py * Math.sin(turn),
                    middle[1] + px * Math.sin(turn) + py * Math.cos(turn),
                    middle[2] + pz,
                ],
            );
        }
    });
    builder.addBox(
        mineTimber,
        [-overhang, top - beam, 0],
        [placement.length + overhang, top, timber + 0.04],
        ["back"],
    );
    return builder.build();
}

function TimberSetView(
    props: MapObjectViewProps<typeof timberSetFields, MapObjectPlacement.Line>,
) {
    const { fields, placement, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeTimberSet({ fields, placement, readGroundHeight }),
        [fields, placement, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const timberSet = defineMapObject("timber-set", {
    category: "buildings",
    placement: MapObjectPlacement.Line,
    icon: { glyph: "⊓", color: "#8c745b" },
    help: "A mine's timber set along a wall: posts under a cap beam, with knee braces and iron plates. Draw its line along the wall's foot, the wall on its -z side.",
    fields: timberSetFields,
    build: ({ fields, placement, readGroundHeight }) => {
        const { timber, overhang, sink } = timberSetProportions;
        const floors = measureTimberPosts({ fields, placement }).map((x) =>
            readGroundHeight(x, timber),
        );
        const bottom = Math.min(...floors) - sink;
        const top = Math.max(...floors) + fields.height;
        const depth = timber + 0.04;
        return {
            bounds: {
                size: [placement.length + 2 * overhang, top - bottom, depth],
                offset: [placement.length / 2, (top + bottom) / 2, depth / 2],
            },
        };
    },
    view: TimberSetView,
});
