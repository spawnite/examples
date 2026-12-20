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
import { createMeshBuilder, type MeshBuilder, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import { crate as crateTexture, trimWood } from "../painters/furniture";
import { canvas } from "../painters/props";
import {
    addHull,
    addRod,
    BoatPaint,
    boatProportions,
    hullTextures,
    measureSection,
    sectionAt,
    type HullProportions,
} from "./boat";

/** How a ship's sail stands. */
export enum ShipSail {
    /** Rolled along its boom, as a ship lies at a quay. */
    Furled = "furled",
    /** Spread between its mast and its boom, as a ship comes and goes. */
    Set = "set",
}

export const shipFields = z.strictObject({
    length: z
        ._default(z.number().check(z.gte(7), z.lte(11)), 9)
        .check(z.describe("Metres from stern to bow, the bow at its front.")),
    paint: z
        ._default(z.enum(BoatPaint), BoatPaint.Blue)
        .check(z.describe("The paint on its hull's planks.")),
    sail: z
        ._default(z.enum(ShipSail), ShipSail.Furled)
        .check(
            z.describe(
                "Its sail rolled along its boom, as at a quay, or set between its mast and its boom.",
            ),
        ),
    cargo: z
        ._default(z.number().check(z.gte(0), z.lte(1)), 0)
        .check(
            z.describe(
                "The share of its hold's six crates on its deck, rounded to the nearest crate: none at 0, all six at 1, two abreast in three rows.",
            ),
        ),
});

//  A coastal trader, as Township's and Hay Day's ships stand at a quay:
//  one mast, a boom, a bowsprit, and a hatch with crates over it
//  forward of the mast, clear of the furled sail over the boom aft. The
//  hull is the kit's rowing boat's planks at a ship's size, 0.3 of its
//  length in the beam, 1.2 m from keel to deck amidships, drawing 0.4 m.
//  Its mast stands 5 m over the deck, so from the play camera its top
//  covers the water behind it and not the quay beyond.
export const shipProportions = {
    ...boatProportions,
    beamShare: 0.3,
    depth: 1.2,
    draught: 0.4,
    sheer: { bow: 0.45, stern: 0.25 },
    bilge: { across: 0.8, up: 0.4 },
    keelRise: 0.4,
    rail: 0.06,
    //  The deck, under the gunwale, its planks stained darker than a
    //  pier's, so the deck reads apart from the boards it lies beside.
    deck: 0.95,
    deckStain: 0.68,
    mast: { share: 0.55, height: 5, radius: 0.09 },
    boom: { height: 1.4, share: 0.08, radius: 0.06 },
    //  The furled sail's roll along the boom.
    roll: 0.16,
    bowsprit: { length: 1.6, rise: 0.35, radius: 0.06 },
    //  A deckhouse aft, its roof planked, the helm's cover.
    deckhouse: { from: 0.1, to: 0.28, half: 0.32, height: 0.9 },
    //  The hold's crates: two abreast in three rows forward of the mast,
    //  each a share of the half beam, so the rows fit inside the bow's
    //  narrowing at every length; metres of gap, and from the mast.
    crates: { share: 0.44, across: 2, along: 3, gap: 0.06, from: 0.3 },
} as const satisfies HullProportions & Record<string, unknown>;

/** What the ship's shape takes: its fields, its seed, and the height of
 *  the water it floats on, from its origin. */
export interface ShipShapeOptions extends Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof shipFields>,
    "fields"
> {
    waterHeight: number;
}

/** Where the ship floats: its keel under the water by its draught, its
 *  half beam, and a point over its keel placed in its own frame. */
export function measureShip({ fields, waterHeight }: ShipShapeOptions) {
    const { length } = fields;
    const halfBeam = (length * shipProportions.beamShare) / 2;
    const keel = waterHeight - shipProportions.draught;
    const place = ([x, y, z]: Point): Point => [x, keel + y, z];
    return { length, halfBeam, keel, place };
}

/** Two faces of a flat sheet, one each way, so it reads from both sides. */
function addSheet(
    builder: MeshBuilder,
    corners: readonly [Point, Point, Point],
) {
    const uvs = [
        [0, 0],
        [corners[1][2] - corners[0][2], 0],
        [0, corners[2][1] - corners[0][1]],
    ] as const;
    builder.addTriangle(canvas, corners, uvs);
    builder.addTriangle(
        canvas,
        [corners[0], corners[2], corners[1]],
        [uvs[0], uvs[2], uvs[1]],
    );
}

/** The ship's faces by texture: its hull, deck, mast, boom, sail,
 *  bowsprit and the crates on its hatch. */
export function shapeShip(options: ShipShapeOptions) {
    const { fields } = options;
    const measured = measureShip(options);
    const { length, halfBeam, keel, place } = measured;
    const builder = createMeshBuilder({ ground: keel });
    const proportions = shipProportions;
    const skin = addHull(builder, {
        ...measured,
        proportions,
        paint: fields.paint,
        rail: proportions.rail,
    });
    const zAt = (share: number) => -length / 2 + share * length;
    //  The deck, level under the gunwale: the outline where its height
    //  cuts the skin, laid as a fan from its middle.
    const outline = measureSection(skin, proportions.deck);
    const [middleX, middleZ] = outline
        .reduce(([x, z], [cutX, cutZ]) => [x + cutX, z + cutZ], [0, 0])
        .map((sum) => sum / outline.length);
    const at = ([x, z]: readonly [number, number]) =>
        place([x, proportions.deck, z]);
    const stain = proportions.deckStain;
    for (let index = 0; index < outline.length; index += 1) {
        const from = outline[index];
        const to = outline[(index + 1) % outline.length];
        builder.addTriangle(
            planks,
            [at([middleX, middleZ]), at(to), at(from)],
            [
                [middleZ, middleX],
                [to[1], to[0]],
                [from[1], from[0]],
            ],
            [stain, stain, stain],
        );
    }
    const deck = proportions.deck;
    //  The mast, from the deck, and the boom aft from it.
    const { mast, boom, bowsprit } = proportions;
    const mastZ = zAt(mast.share);
    const mastFoot = place([0, deck, mastZ]);
    const mastTop = place([0, deck + mast.height, mastZ]);
    addRod(builder, trimWood, mastFoot, mastTop, mast.radius, 6);
    const boomFrom = place([0, deck + boom.height, mastZ]);
    const boomTo = place([0, deck + boom.height, zAt(boom.share)]);
    addRod(builder, trimWood, boomFrom, boomTo, boom.radius, 6);
    if (fields.sail === ShipSail.Furled)
        builder.addRings(canvas, {
            rings: [
                {
                    center: place([0, deck + boom.height + 0.12, mastZ - 0.2]),
                    radius: proportions.roll,
                },
                {
                    center: place([
                        0,
                        deck + boom.height + 0.1,
                        zAt(boom.share) + 0.3,
                    ]),
                    radius: proportions.roll * 0.7,
                },
            ],
            sides: 6,
        });
    else
        addSheet(builder, [
            boomTo,
            boomFrom,
            place([0, deck + mast.height - 0.3, mastZ]),
        ]);
    //  The bowsprit, out and up from the bow's top.
    const bowTop = sectionAt(1, halfBeam, proportions).top - proportions.stem;
    addRod(
        builder,
        trimWood,
        place([0, bowTop, length / 2 - 0.4]),
        place([0, bowTop + bowsprit.rise, length / 2 + bowsprit.length]),
        bowsprit.radius,
        6,
    );
    //  A stay from the bowsprit's end to the mast's top.
    addRod(
        builder,
        canvas,
        place([0, bowTop + bowsprit.rise, length / 2 + bowsprit.length]),
        mastTop,
        0.015,
        3,
    );
    //  The deckhouse aft, its walls the hull's paint and its roof planks.
    const { deckhouse } = proportions;
    const houseHalf = halfBeam * deckhouse.half * 2;
    builder.addBox(
        hullTextures[fields.paint],
        [-houseHalf, deck, zAt(deckhouse.from)],
        [houseHalf, deck + deckhouse.height, zAt(deckhouse.to)],
        ["bottom", "top"],
        place,
    );
    builder.addBox(
        planks,
        [
            -houseHalf - 0.08,
            deck + deckhouse.height,
            zAt(deckhouse.from) - 0.08,
        ],
        [
            houseHalf + 0.08,
            deck + deckhouse.height + 0.08,
            zAt(deckhouse.to) + 0.08,
        ],
        ["bottom"],
        place,
    );
    //  The hold's crates on the hatch forward of the mast, as many as its
    //  cargo's share, filled from the mast forward.
    const { crates } = proportions;
    const size = halfBeam * crates.share;
    const step = size + crates.gap;
    const shown = Math.round(fields.cargo * crates.across * crates.along);
    for (let index = 0; index < shown; index += 1) {
        const row = Math.floor(index / crates.across);
        const side = index % crates.across;
        const x = (side - (crates.across - 1) / 2) * step;
        const z = mastZ + crates.from + row * step + size / 2;
        const half = size / 2;
        builder.addBox(
            crateTexture,
            [x - half, deck, z - half],
            [x + half, deck + size, z + half],
            ["bottom"],
            place,
        );
    }
    return builder.build();
}

/** The ship, drawn where a scene stands it rather than a map, such as a
 *  ship a game sails in and out. */
export function Ship({ fields, waterHeight }: ShipShapeOptions) {
    const parts = useMemo(
        () => shapeShip({ fields, waterHeight }),
        [fields, waterHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** The water under the ship's middle, or the ground where there is none,
 *  so a ship placed on land stands on it. */
const readWaterHeight = ({
    findWaterHeight,
    readGroundHeight,
}: Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof shipFields>,
    "findWaterHeight" | "readGroundHeight"
>) => findWaterHeight(0, 0) ?? readGroundHeight(0, 0) + shipProportions.draught;

function ShipView(props: MapObjectViewProps<typeof shipFields>) {
    const waterHeight = readWaterHeight(props);
    return <Ship fields={props.fields} waterHeight={waterHeight} />;
}

export const ship = defineMapObject("ship", {
    category: "water",
    icon: { glyph: "⛵", color: "#3f6489" },
    scales: false,
    help: "A one-masted cargo ship afloat, its sail furled along its boom or set, with crates on its deck.",
    fields: shipFields,
    build: (options) => {
        const { length, halfBeam, keel } = measureShip({
            fields: options.fields,
            waterHeight: readWaterHeight(options),
        });
        const { depth, mast, deck, rail } = shipProportions;
        //  The rods round the mast's top reach past it by their radius.
        const height = deck + mast.height + mast.radius;
        return {
            collider: [
                {
                    shape: box({ size: [halfBeam * 2, depth, length] }),
                    offset: [0, keel + depth / 2, 0],
                },
            ],
            bounds: {
                size: [(halfBeam + rail) * 2, height, length + 2],
                offset: [0, keel + height / 2, 0.8],
            },
            //  Afloat, nobody walks to it.
            approachPoint: null,
        };
    },
    view: ShipView,
});
