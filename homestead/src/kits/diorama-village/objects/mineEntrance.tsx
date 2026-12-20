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
import { tunnelDark } from "../painters/buildings";
import { trimWood } from "../painters/furniture";
import { addStone } from "./rock";

export const mineEntranceFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(1.6), z.lte(3.2)), 2.2)
        .check(z.describe("Metres between the posts' outer faces.")),
    height: z
        ._default(z.number().check(z.gte(2), z.lte(3)), 2.4)
        .check(z.describe("Metres from the ground to the lintel's top.")),
});

//  Stardew Valley's, Sun Haven's and Minecraft's mineshafts frame a dark
//  opening in a cliff with square timber sets: two posts under a cap
//  beam. The kit's mouth stands against a cliff's face, its back at the
//  object's origin and its frame out along +z, so a map places it on the
//  face's foot, turned to the face's outward side.
export const mineEntranceProportions = {
    /** A post's and the lintel's square side. */
    timber: 0.22,
    /** Metres the frame stands out from the face. */
    depth: 0.3,
    /** Metres the lintel reaches past each post. */
    overhang: 0.18,
    /** Metres the posts sink into the ground, so no seam shows at a
     *  slope's foot. */
    sink: 0.05,
    /** A fallen stone at each post's foot: its centre's metres out past
     *  the post and ahead of the frame, and its half sizes. */
    stone: { outset: 0.25, ahead: 0.1, half: [0.22, 0.16, 0.2] as const },
};

/** What the mouth's build and view take. */
export type MineEntranceShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof mineEntranceFields>,
    "fields" | "seed"
>;

/** The mouth's faces by texture: the dark opening on the face, its two
 *  posts and lintel, and fallen stones at the posts' feet. */
export function shapeMineEntrance({ fields, seed }: MineEntranceShapeOptions) {
    const { timber, depth, overhang, sink, stone } = mineEntranceProportions;
    const { width, height } = fields;
    const half = width / 2;
    const random = createSeededRandom(seed);
    const builder = createMeshBuilder();
    //  The opening a hand in front of the face, between the posts.
    builder.addBox(
        tunnelDark,
        [-half + timber, 0, 0.01],
        [half - timber, height - timber, 0.03],
        ["back", "left", "right", "top", "bottom"],
    );
    for (const side of [-1, 1]) {
        const inner = side * (half - timber);
        const outer = side * half;
        builder.addBox(
            trimWood,
            [Math.min(inner, outer), -sink, 0],
            [Math.max(inner, outer), height - timber, depth],
            ["back", "bottom"],
        );
    }
    builder.addBox(
        trimWood,
        [-half - overhang, height - timber, 0],
        [half + overhang, height, depth],
        ["back"],
    );
    for (const side of [-1, 1])
        addStone(builder, {
            center: [side * (half + stone.outset), 0, depth + stone.ahead],
            halfExtents: stone.half,
            yawRadians: random() * Math.PI * 2,
            seed: Math.floor(random() * 2 ** 31),
        });
    return builder.build();
}

function MineEntranceView({
    fields,
    seed,
}: MapObjectViewProps<typeof mineEntranceFields>) {
    const parts = useMemo(
        () => shapeMineEntrance({ fields, seed }),
        [fields, seed],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const mineEntrance = defineMapObject("mine-entrance", {
    category: "buildings",
    icon: { glyph: "⛏", color: "#4a3f3b" },
    scales: false,
    help: "A mine's mouth against a cliff's face: a dark opening between two timber posts under a lintel, stones fallen at its feet. Place it at the face's foot, its back to the face.",
    fields: mineEntranceFields,
    build: ({ fields }) => {
        const { depth, overhang, sink, stone } = mineEntranceProportions;
        const reach = fields.width / 2 + overhang;
        //  A stone turns by its seed, so its corners reach its half
        //  sizes' diagonal from its centre.
        const stoneReach = Math.hypot(stone.half[0], stone.half[2]);
        const side = Math.max(
            reach,
            fields.width / 2 + stone.outset + stoneReach,
        );
        const front = depth + stone.ahead + stoneReach;
        //  The posts and the opening shut the mouth: the cliff behind it
        //  is solid, and a mine's inside is no place a character walks.
        return {
            collider: {
                shape: box({ size: [reach * 2, fields.height, depth] }),
                offset: [0, fields.height / 2, depth / 2],
            },
            bounds: {
                size: [side * 2, fields.height + sink, front],
                offset: [0, (fields.height - sink) / 2, front / 2],
            },
        };
    },
    view: MineEntranceView,
});
