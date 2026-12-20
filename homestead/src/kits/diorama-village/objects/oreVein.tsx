import {
    box,
    createSeededRandom,
    defineMapObject,
    PointLight,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type PointLightObject,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo, useRef } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder } from "../meshes";
import { drawBetween } from "../palette";
import {
    amethystCrystal,
    caveWall,
    OreLook,
    oreTextures,
} from "../painters/cave";
import { addCrystal, addNuggets, measureWallFoot } from "./caveShapes";

export const oreVeinFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(1.5), z.lte(5)), 3)
        .check(z.describe("Metres across the vein's face.")),
    height: z
        ._default(z.number().check(z.gte(1.2), z.lte(3.5)), 2.2)
        .check(z.describe("Metres from the floor to the face's top.")),
    spent: z
        ._default(z.boolean(), false)
        .check(
            z.describe(
                "Cut out: bare dark rock, its ore and its gems gone, and its glint out.",
            ),
        ),
});

//  The landmark at a room's far end, as Stardew Valley's Quarry Mine ends
//  at its statue and Roots of Pacha's gem rooms at theirs: a broad face
//  of rock thick with copper and studded with amethyst, which glints
//  while it is whole and stands bare and dark once cut out.
export const oreVeinProportions = {
    face: 0.2,
    perSquareMetre: 18,
    crystals: 7,
    glow: { night: 0.9, day: 0.9, color: "#b878ff" },
    light: { intensity: 4, distance: 5, flicker: 0, priority: 1 },
};

/** What the vein's build and view take. */
export type OreVeinShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof oreVeinFields>,
    "fields" | "seed" | "readGroundHeight"
>;

/** The vein's faces by texture: its rock face, and while whole its
 *  copper's lumps and its amethyst crystals. */
export function shapeOreVein({
    fields,
    seed,
    readGroundHeight,
}: OreVeinShapeOptions) {
    const { face, perSquareMetre, crystals } = oreVeinProportions;
    const foot = measureWallFoot(readGroundHeight);
    const half = fields.width / 2;
    const builder = createMeshBuilder({ ground: foot });
    builder.addBox(
        caveWall,
        [-half, foot - 0.05, 0],
        [half, foot + fields.height, face],
        ["back", "bottom"],
    );
    if (fields.spent) return builder.build();
    addNuggets(builder, oreTextures[OreLook.Copper], {
        from: [-half + 0.08, foot + 0.1],
        to: [half - 0.08, foot + fields.height - 0.08],
        face,
        perSquareMetre,
        seed,
    });
    const random = createSeededRandom(seed + 1);
    for (let index = 0; index < crystals; index += 1) {
        const x = drawBetween(random, -half + 0.25, half - 0.25);
        const y = foot + drawBetween(random, 0.3, fields.height - 0.4);
        const length = drawBetween(random, 0.25, 0.5);
        addCrystal(builder, {
            foot: [x, y, face - 0.02],
            length,
            radius: length * 0.2,
            lean: [drawBetween(random, -0.4, 0.4), 0.9],
        });
    }
    return builder.build();
}

function OreVeinView({
    fields,
    seed,
    readGroundHeight,
}: MapObjectViewProps<typeof oreVeinFields>) {
    const lampRef = useRef<PointLightObject>(null);
    const parts = useMemo(
        () => shapeOreVein({ fields, seed, readGroundHeight }),
        [fields, seed, readGroundHeight],
    );
    const foot = measureWallFoot(readGroundHeight);
    const { glow, light } = oreVeinProportions;
    return (
        <>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                    {...(texture === amethystCrystal && {
                        glow: { ...glow, light: lampRef },
                    })}
                />
            ))}
            {!fields.spent && (
                <PointLight
                    ref={lampRef}
                    position={[0, foot + fields.height * 0.5, 1]}
                    color={glow.color}
                    {...light}
                />
            )}
        </>
    );
}

export const oreVein = defineMapObject("ore-vein", {
    category: "nature",
    icon: { glyph: "❖", color: "#eab532" },
    scales: false,
    help: "A broad vein set into a cave's back wall, thick with copper and studded with glinting amethyst; spent, it stands bare and dark. Place it at the wall's foot, its back to the wall.",
    fields: oreVeinFields,
    build: ({ fields, readGroundHeight }) => {
        const foot = measureWallFoot(readGroundHeight);
        const depth = oreVeinProportions.face + 0.5;
        return {
            collider: {
                shape: box({
                    size: [
                        fields.width,
                        fields.height,
                        oreVeinProportions.face + 0.15,
                    ],
                }),
                offset: [
                    0,
                    foot + fields.height / 2,
                    (oreVeinProportions.face + 0.15) / 2,
                ],
            },
            bounds: {
                size: [fields.width + 0.4, fields.height + 0.6, depth],
                offset: [0, foot + fields.height / 2 + 0.25, depth / 2],
            },
        };
    },
    view: OreVeinView,
});
