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
import { caveWall, crackedRock } from "../painters/cave";
import { measureWallFoot } from "./caveShapes";

export const crackedWallFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(1), z.lte(3)), 1.6)
        .check(z.describe("Metres across the cracked face.")),
    height: z
        ._default(z.number().check(z.gte(1.2), z.lte(3)), 2)
        .check(z.describe("Metres from the floor to the face's top.")),
    open: z
        ._default(z.boolean(), false)
        .check(
            z.describe(
                "Broken open: a dark niche in the rock behind a frame of broken stone, with no wall across it.",
            ),
        ),
});

//  Forager's cracked walls and Stardew Valley's breakable rocks hide a
//  room behind a face that reads as weaker than the rock round it. The
//  kit's crack runs from a point near the middle, and once broken the
//  face is a dark niche.
export const crackedWallProportions = {
    face: 0.16,
    /** Metres the niche sinks into the rock once open. */
    niche: 0.45,
    frame: 0.18,
};

/** What the wall's build and view take. */
export type CrackedWallShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof crackedWallFields>,
    "fields" | "readGroundHeight"
>;

/** The wall's faces by texture: its cracked face, or once open a frame
 *  of the wall's rock round a dark niche. */
export function shapeCrackedWall({
    fields,
    readGroundHeight,
}: CrackedWallShapeOptions) {
    const { face, frame } = crackedWallProportions;
    const foot = measureWallFoot(readGroundHeight);
    const half = fields.width / 2;
    const top = foot + fields.height;
    const builder = createMeshBuilder({ ground: foot });
    if (!fields.open) {
        builder.addBox(
            crackedRock,
            [-half, foot - 0.05, 0],
            [half, top, face],
            ["back", "bottom"],
        );
        return builder.build();
    }
    //  The niche's back a hand in front of the wall's plane, and a frame
    //  of rock round the opening, as broken stone.
    builder.addBox(
        tunnelDark,
        [-half + frame, foot, 0.01],
        [half - frame, top - frame, 0.03],
        ["back", "left", "right", "top", "bottom"],
    );
    for (const side of [-1, 1])
        builder.addBox(
            caveWall,
            [Math.min(side * half, side * (half - frame)), foot - 0.05, 0],
            [Math.max(side * half, side * (half - frame)), top, face],
            ["back", "bottom"],
        );
    builder.addBox(
        caveWall,
        [-half, top - frame, 0],
        [half, top, face],
        ["back"],
    );
    return builder.build();
}

function CrackedWallView({
    fields,
    readGroundHeight,
}: MapObjectViewProps<typeof crackedWallFields>) {
    const parts = useMemo(
        () => shapeCrackedWall({ fields, readGroundHeight }),
        [fields, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const crackedWall = defineMapObject("cracked-wall", {
    category: "nature",
    icon: { glyph: "⌇", color: "#615869" },
    scales: false,
    help: "A cracked face in a cave's wall that a pickaxe can break, or once open a dark niche in the rock. Place it at the wall's foot, its back to the wall.",
    fields: crackedWallFields,
    build: ({ fields, readGroundHeight }) => {
        const foot = measureWallFoot(readGroundHeight);
        const { face } = crackedWallProportions;
        return {
            //  Broken open, the niche behind it is reached through it.
            ...(!fields.open && {
                collider: {
                    shape: box({ size: [fields.width, fields.height, face] }),
                    offset: [0, foot + fields.height / 2, face / 2],
                },
            }),
            bounds: {
                size: [fields.width, fields.height + 0.05, face],
                offset: [0, foot + (fields.height - 0.05) / 2, face / 2],
            },
        };
    },
    view: CrackedWallView,
});
