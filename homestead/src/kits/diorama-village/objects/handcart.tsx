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
import { canvas, crust } from "../painters/props";
import { addRod } from "./boat";

/** What a handcart's bed carries. */
export enum HandcartGoods {
    /** Loaves in rows, as a baker's cart carries them. */
    Loaves = "loaves",
    /** Sacks lying side by side, as a miller's cart carries them. */
    Sacks = "sacks",
}

export const handcartFields = z.strictObject({
    goods: z
        ._default(z.enum(HandcartGoods), HandcartGoods.Loaves)
        .check(z.describe("What its bed carries: loaves or sacks.")),
    cargo: z
        ._default(z.number().check(z.gte(0), z.lte(1)), 0)
        .check(
            z.describe(
                "The share of its bed loaded, rounded to the nearest piece: an empty bed at 0, twelve loaves in two layers of six or six sacks in two rows at 1.",
            ),
        ),
});

type HandcartFields = z.output<typeof handcartFields>;

//  A two-wheeled cart a villager pulls by its shafts, as a carter in
//  Stardew Valley's and Graveyard Keeper's villages pulls one: a plank
//  bed 1.1 m long and 0.8 m across on a pair of wheels 0.3 m in radius
//  under its back half, its shafts reaching 0.9 m forward, toward -z, to
//  a puller's hands. Its bed stands at a wheel's height, so its load
//  reads over its sides from the play camera.
export const handcartProportions = {
    length: 1.1,
    width: 0.8,
    floor: 0.34,
    floorThickness: 0.06,
    side: 0.2,
    sideThickness: 0.04,
    wheelRadius: 0.3,
    wheelWidth: 0.07,
    hubRadius: 0.07,
    /** Metres behind the bed's middle the axle stands. */
    axleBack: 0.15,
    shaft: { reach: 0.9, apart: 0.5, rise: 0.3, radius: 0.03 },
    /** A loaded bed's cloth: how far it folds out over the sides' tops,
     *  and how thick it lies. */
    cloth: { over: 0.03, thickness: 0.015 },
    loaf: { across: 0.3, up: 0.2, along: 0.3, rows: 2, perRow: 3, layers: 2 },
    sack: {
        across: 0.34,
        up: 0.22,
        along: 0.42,
        rows: 2,
        perRow: 3,
        layers: 1,
    },
} as const;

/** The pieces a bed at `cargo` shows, of `most`: none at 0, every one at
 *  1, rounded to the nearest. */
export const countHandcartPieces = (cargo: number, most: number) =>
    Math.round(Math.min(1, Math.max(0, cargo)) * most);

/** One wheel, its axis along x, at `x` across. */
function addWheel(builder: MeshBuilder, x: number) {
    const { wheelRadius, wheelWidth, hubRadius, axleBack } =
        handcartProportions;
    const center: Point = [x, wheelRadius, axleBack];
    const sides = 12;
    builder.addRings(trimWood, {
        rings: [
            {
                center: [x - wheelWidth / 2, wheelRadius, axleBack],
                radius: wheelRadius,
            },
            {
                center: [x + wheelWidth / 2, wheelRadius, axleBack],
                radius: wheelRadius,
            },
        ],
        sides,
    });
    for (const side of [-1, 1]) {
        builder.addDisc(planks, {
            center: [x + (side * wheelWidth) / 2, center[1], center[2]],
            normal: [side, 0, 0],
            radius: wheelRadius * 0.92,
            sides,
        });
        builder.addDisc(trimWood, {
            center: [x + side * (wheelWidth / 2 + 0.01), center[1], center[2]],
            normal: [side, 0, 0],
            radius: hubRadius,
            sides: 6,
            shade: 0.8,
        });
    }
}

/** The bed's load: loaves in rows along it, or sacks lying across it. */
function addLoad(builder: MeshBuilder, { goods, cargo }: HandcartFields) {
    const { floor, floorThickness, length, width } = handcartProportions;
    const piece =
        goods === HandcartGoods.Loaves
            ? handcartProportions.loaf
            : handcartProportions.sack;
    const texture = goods === HandcartGoods.Loaves ? crust : canvas;
    const perLayer = piece.rows * piece.perRow;
    const shown = countHandcartPieces(cargo, perLayer * piece.layers);
    const top = floor + floorThickness;
    //  A loaded baker's cart is lined with a pale cloth folded over its
    //  sides, so golden loaves read against it rather than dark wood.
    if (goods === HandcartGoods.Loaves && shown > 0) {
        const { side, sideThickness } = handcartProportions;
        const rim = top + side;
        const [x0, x1, z0, z1] = [
            -width / 2,
            width / 2,
            -length / 2,
            length / 2,
        ];
        const { over, thickness } = handcartProportions.cloth;
        builder.addBox(canvas, [x0, top, z0], [x1, top + 0.01, z1], ["bottom"]);
        for (const [min, max] of [
            [
                [x0 - over, rim, z0 - over],
                [x0 + sideThickness, rim + thickness, z1 + over],
            ],
            [
                [x1 - sideThickness, rim, z0 - over],
                [x1 + over, rim + thickness, z1 + over],
            ],
            [
                [x0, rim, z0 - over],
                [x1, rim + thickness, z0 + sideThickness],
            ],
            [
                [x0, rim, z1 - sideThickness],
                [x1, rim + thickness, z1 + over],
            ],
        ] satisfies [Point, Point][])
            builder.addBox(canvas, min, max, ["bottom"]);
    }
    const pitchAcross = (width - 0.08) / piece.rows;
    const pitchAlong = (length - 0.08) / piece.perRow;
    for (let index = 0; index < shown; index += 1) {
        //  Filled from the front, row by row across, so a part load sits
        //  over the axle's front, where the shafts take its weight.
        //  A full layer before the next goes on top of it, so a full
        //  load stands over the sides where the play camera meets it.
        const layer = Math.floor(index / perLayer);
        const row = (index % perLayer) % piece.rows;
        const along = Math.floor((index % perLayer) / piece.rows);
        const bottom = top + layer * piece.up;
        const x = (row - (piece.rows - 1) / 2) * pitchAcross;
        const z = -length / 2 + 0.04 + (along + 0.5) * pitchAlong;
        builder.addBox(
            texture,
            [x - piece.across / 2, bottom, z - piece.along / 2],
            [x + piece.across / 2, bottom + piece.up, z + piece.along / 2],
            ["bottom"],
        );
    }
}

/** What the handcart's build and view take. */
export type HandcartShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof handcartFields>,
    "fields"
>;

/** The handcart's faces by texture: its bed, its sides, its wheels, its
 *  shafts and its load. */
export function shapeHandcart({ fields }: HandcartShapeOptions) {
    const {
        length,
        width,
        floor,
        floorThickness,
        side,
        sideThickness,
        wheelRadius,
        shaft,
    } = handcartProportions;
    const builder = createMeshBuilder();
    const [x0, x1] = [-width / 2, width / 2];
    const [z0, z1] = [-length / 2, length / 2];
    const top = floor + floorThickness;
    builder.addBox(planks, [x0, floor, z0], [x1, top, z1]);
    //  Its four sides, each a board on the bed's edge.
    builder.addBox(
        crateTexture,
        [x0, top, z0],
        [x0 + sideThickness, top + side, z1],
        ["bottom"],
    );
    builder.addBox(
        crateTexture,
        [x1 - sideThickness, top, z0],
        [x1, top + side, z1],
        ["bottom"],
    );
    builder.addBox(
        crateTexture,
        [x0, top, z0],
        [x1, top + side, z0 + sideThickness],
        ["bottom"],
    );
    builder.addBox(
        crateTexture,
        [x0, top, z1 - sideThickness],
        [x1, top + side, z1],
        ["bottom"],
    );
    for (const x of [x0 - 0.06, x1 + 0.06]) addWheel(builder, x);
    addRod(
        builder,
        trimWood,
        [x0 - 0.06, wheelRadius, handcartProportions.axleBack],
        [x1 + 0.06, wheelRadius, handcartProportions.axleBack],
        0.025,
    );
    for (const across of [-1, 1])
        addRod(
            builder,
            trimWood,
            [(across * shaft.apart) / 2, floor, z0 + 0.1],
            [(across * shaft.apart) / 2, floor + shaft.rise, z0 - shaft.reach],
            shaft.radius,
        );
    addLoad(builder, fields);
    return builder.build();
}

function HandcartView({ fields }: MapObjectViewProps<typeof handcartFields>) {
    const parts = useMemo(() => shapeHandcart({ fields }), [fields]);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const handcart = defineMapObject("handcart", {
    category: "props",
    icon: { glyph: "⛀", color: "#8a5a32" },
    scales: false,
    help: "A two-wheeled handcart with its shafts forward, its bed carrying loaves or sacks by its cargo's share.",
    fields: handcartFields,
    build: () => {
        const { length, width, floor, floorThickness, side, shaft, cloth } =
            handcartProportions;
        const across = width + 0.3;
        const height = floor + floorThickness + side;
        const reach = shaft.reach + 2 * shaft.radius;
        return {
            //  The bed and the wheels: the shafts are a puller's to step
            //  between.
            collider: {
                shape: box({ size: [across, height, length] }),
                offset: [0, height / 2, 0],
            },
            //  The shafts reach forward of the bed, their girth past it,
            //  and a loaded bed's cloth folds out past its back.
            bounds: {
                size: [across, height + 0.25, length + reach + cloth.over],
                offset: [0, (height + 0.25) / 2, (cloth.over - reach) / 2],
            },
        };
    },
    view: HandcartView,
});
