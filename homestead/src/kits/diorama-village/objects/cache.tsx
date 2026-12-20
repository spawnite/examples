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
import { createMeshBuilder } from "../meshes";
import { tunnelDark } from "../painters/buildings";
import { crate, ironwork } from "../painters/furniture";

export const cacheFields = z.strictObject({
    open: z
        ._default(z.boolean(), false)
        .check(
            z.describe(
                "Opened: its lid stands back and its inside shows dark.",
            ),
        ),
});

//  Stardew Valley's treasure rooms, Dinkum's keyed rooms and Forager's
//  puzzle chests reward a walk with a chest: a plank box under iron bands
//  with a heavy lid, its front facing +z.
export const cacheProportions = {
    width: 0.9,
    depth: 0.6,
    body: 0.46,
    lid: 0.16,
    band: 0.06,
};

/** What the cache's build and view take. */
export type CacheShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof cacheFields>,
    "fields" | "readGroundHeight"
>;

/** The cache's faces by texture: its plank body and lid, the iron bands
 *  over them and its lock, and once open its dark inside. */
export function shapeCache({ fields, readGroundHeight }: CacheShapeOptions) {
    const { width, depth, body, lid, band } = cacheProportions;
    const ground = readGroundHeight(0, 0);
    const halfWidth = width / 2;
    const halfDepth = depth / 2;
    const top = ground + body;
    const builder = createMeshBuilder({ ground });
    builder.addBox(
        crate,
        [-halfWidth, ground, -halfDepth],
        [halfWidth, top, halfDepth],
        fields.open ? ["bottom", "top"] : ["bottom"],
    );
    for (const x of [-halfWidth + 0.12, halfWidth - 0.12 - band])
        builder.addBox(
            ironwork,
            [x, ground, -halfDepth - 0.01],
            [x + band, top, halfDepth + 0.01],
            ["bottom"],
        );
    if (fields.open) {
        builder.addBox(
            tunnelDark,
            [-halfWidth + 0.03, top - 0.3, -halfDepth + 0.03],
            [halfWidth - 0.03, top - 0.02, halfDepth - 0.03],
            ["bottom", "front", "back", "left", "right"],
        );
        //  The lid stands back on its hinge, its inside toward the room.
        builder.addBox(
            crate,
            [-halfWidth, top, -halfDepth - lid],
            [halfWidth, top + depth, -halfDepth],
            ["bottom"],
        );
        return builder.build();
    }
    builder.addBox(
        crate,
        [-halfWidth - 0.02, top, -halfDepth - 0.02],
        [halfWidth + 0.02, top + lid, halfDepth + 0.02],
        ["bottom"],
    );
    for (const x of [-halfWidth + 0.12, halfWidth - 0.12 - band])
        builder.addBox(
            ironwork,
            [x, top, -halfDepth - 0.03],
            [x + band, top + lid + 0.01, halfDepth + 0.03],
            ["bottom"],
        );
    builder.addBox(
        ironwork,
        [-0.07, top - 0.12, halfDepth],
        [0.07, top + 0.06, halfDepth + 0.04],
        ["back"],
    );
    return builder.build();
}

function CacheView({
    fields,
    readGroundHeight,
}: MapObjectViewProps<typeof cacheFields>) {
    const parts = useMemo(
        () => shapeCache({ fields, readGroundHeight }),
        [fields, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const cache = defineMapObject("cache", {
    category: "props",
    icon: { glyph: "▣", color: "#8c745b" },
    scales: false,
    help: "A chest under iron bands, shut or opened with its lid standing back, its front facing +z.",
    fields: cacheFields,
    build: ({ readGroundHeight }) => {
        const { width, depth, body, lid } = cacheProportions;
        const ground = readGroundHeight(0, 0);
        const height = body + Math.max(lid, depth) + 0.02;
        return {
            collider: {
                shape: box({ size: [width, body + lid, depth] }),
                offset: [0, ground + (body + lid) / 2, 0],
            },
            bounds: {
                size: [width + 0.06, height, depth + 2 * lid],
                offset: [0, ground + height / 2, -lid / 2],
            },
        };
    },
    view: CacheView,
});
