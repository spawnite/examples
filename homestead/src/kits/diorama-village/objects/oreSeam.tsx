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
import { createMeshBuilder } from "../meshes";
import { caveWall, OreLook, oreTextures } from "../painters/cave";
import { addNuggets, measureWallFoot } from "./caveShapes";

export const oreSeamFields = z.strictObject({
    ore: z
        ._default(z.enum(OreLook), OreLook.Copper)
        .check(z.describe("The ore it shows: copper, coal or iron.")),
    width: z
        ._default(z.number().check(z.gte(0.6), z.lte(2)), 1)
        .check(z.describe("Metres across the seam's face.")),
    height: z
        ._default(z.number().check(z.gte(0.6), z.lte(2.4)), 1.1)
        .check(z.describe("Metres from the floor to the face's top.")),
});

//  Stardew Valley's and Sun Haven's ore nodes, and the seams Graveyard
//  Keeper sets into its corridors' walls, show their ore as bright lumps
//  proud of the rock, so a seam reads from across the room. The kit's
//  seam is a face of rock set out from the wall, studded with its ore.
export const oreSeamProportions = {
    /** Metres the face stands out from the wall. */
    face: 0.14,
    /** Metres a seam the camera sees side on stands out, as deep as its
     *  collider, so its end toward the camera carries ore and a character
     *  against it never stands in its rock. */
    sideFace: 0.28,
    /** Lumps a square metre of face holds. */
    perSquareMetre: 16,
    /** Metres the face sinks into the floor, so no gap shows at its foot. */
    sink: 0.05,
};

/** What the seam's build and view take, and the share of its lumps it
 *  lays, as `addNuggets` takes it. */
export interface OreSeamShapeOptions extends Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof oreSeamFields>,
    "fields" | "seed" | "readGroundHeight"
> {
    /** @defaultValue `1` */
    lumpShare?: number;
    /** The yaw the seam stands turned by, which says whether the camera
     *  sees its face or its end.
     *  @defaultValue `0` */
    yawRadians?: number;
}

//  Stardew Valley's and Core Keeper's ore reads from any side, as a lump
//  of rock with ore on every face the camera meets. A seam here keeps its
//  face flat to the wall where the camera sees that face, and where it
//  sees the seam's end, on a wall that faces east or west, the seam
//  stands deeper with ore on that end too.
//  ponytail: the play camera looks north, as the kit's camera does; a
//  game that turns its camera would pass the camera's yaw beside the
//  seam's.
/** The side of the seam along its own x that the camera sees, 1 or -1,
 *  where the seam turned by `yawRadians` stands side on to it, or 0
 *  where the camera sees its face. */
function readCameraSide(yawRadians: number) {
    //  A yaw turns the seam's own x by (cos, -sin), so the world's +z,
    //  toward the camera, lies along -sin of it.
    const across = -Math.sin(yawRadians);
    return Math.abs(across) > Math.SQRT1_2 ? Math.sign(across) : 0;
}

/** Metres a seam turned by `yawRadians` stands out from its wall. */
export const measureOreSeamFace = (yawRadians = 0) =>
    readCameraSide(yawRadians) === 0
        ? oreSeamProportions.face
        : oreSeamProportions.sideFace;

/** What the seam stands in the way with: its face's box, from `foot` up,
 *  out from the wall. */
export function measureOreSeamCollider(
    fields: Pick<OreSeamShapeOptions["fields"], "width" | "height">,
    foot: number,
): ColliderOptions {
    const depth = oreSeamProportions.sideFace;
    return {
        shape: box({ size: [fields.width, fields.height, depth] }),
        offset: [0, foot + fields.height / 2, depth / 2],
    };
}

/** The seam's faces by texture: its rock face and its ore's lumps. */
export function shapeOreSeam({
    fields,
    seed,
    readGroundHeight,
    lumpShare = 1,
    yawRadians = 0,
}: OreSeamShapeOptions) {
    const { perSquareMetre, sink } = oreSeamProportions;
    const face = measureOreSeamFace(yawRadians);
    const foot = measureWallFoot(readGroundHeight);
    const half = fields.width / 2;
    const top = foot + fields.height;
    const builder = createMeshBuilder({ ground: foot });
    builder.addBox(
        caveWall,
        [-half, foot - sink, 0],
        [half, top, face],
        ["back", "bottom"],
    );
    addNuggets(builder, oreTextures[fields.ore], {
        from: [-half + 0.06, foot + 0.08],
        to: [half - 0.06, top - 0.06],
        face,
        perSquareMetre,
        seed,
        share: lumpShare,
    });
    const side = readCameraSide(yawRadians);
    if (side === 0) return builder.build();
    //  Laid across the end as on a face, then turned a quarter onto it:
    //  across runs back toward the wall, out runs along x.
    addNuggets(builder, oreTextures[fields.ore], {
        from: [side > 0 ? 0.04 - face : 0.04, foot + 0.08],
        to: [side > 0 ? -0.04 : face - 0.04, top - 0.06],
        face: half,
        perSquareMetre,
        seed: seed + 1,
        share: lumpShare,
        transform: ([across, up, out]) => [side * out, up, -side * across],
    });
    //  The play camera looks down on the top as well, so ore crowns it:
    //  laid as on a face, then tipped back onto it, out running up.
    addNuggets(builder, oreTextures[fields.ore], {
        from: [-half + 0.06, 0.04 - face],
        to: [half - 0.06, -0.04],
        face: top,
        perSquareMetre,
        seed: seed + 2,
        share: lumpShare,
        transform: ([across, back, out]) => [across, out, -back],
    });
    return builder.build();
}

function OreSeamView({
    fields,
    seed,
    readGroundHeight,
}: MapObjectViewProps<typeof oreSeamFields>) {
    const parts = useMemo(
        () => shapeOreSeam({ fields, seed, readGroundHeight }),
        [fields, seed, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const oreSeam = defineMapObject("ore-seam", {
    category: "nature",
    icon: { glyph: "◆", color: "#d4432e" },
    scales: false,
    help: "A seam of copper, coal or iron set into a cave's wall: a face of rock studded with its ore. Place it at the wall's foot, its back to the wall.",
    fields: oreSeamFields,
    build: ({ fields, readGroundHeight }) => {
        const foot = measureWallFoot(readGroundHeight);
        const depth = oreSeamProportions.face + 0.14;
        return {
            collider: measureOreSeamCollider(fields, foot),
            bounds: {
                size: [
                    fields.width,
                    fields.height + oreSeamProportions.sink,
                    depth,
                ],
                offset: [
                    0,
                    foot + (fields.height - oreSeamProportions.sink) / 2,
                    depth / 2,
                ],
            },
        };
    },
    view: OreSeamView,
});
