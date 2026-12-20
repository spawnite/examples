import {
    box,
    defineMapObject,
    LeafCards,
    MapObjectPlacement,
    usePixelTexture,
    type LeafCard,
    type Position,
    type MapObjectBuildContext,
    type MapObjectViewProps,
    type PixelTexture,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import {
    createMeshBuilder,
    measureBoundsBetween,
    measureGroundRange,
    type MeshBuilder,
} from "../meshes";
import { planks } from "../painters/buildings";
import { dirtPath } from "../painters/ground";
import {
    cabbage,
    flowerClump,
    sprout,
    tilledSoil,
    wheat,
} from "../painters/nature";
import { youngWheat } from "../painters/crops";
import { addStone } from "./rock";

/** What edges a bed. */
export enum BedBorder {
    None = "none",
    Planks = "planks",
    Stone = "stone",
}

/** What a garden bed grows. */
export enum GardenCrop {
    Sprouts = "sprouts",
    Cabbage = "cabbage",
    Wheat = "wheat",
    Seedlings = "seedlings",
}

const border = z
    ._default(z.enum(BedBorder), BedBorder.Planks)
    .check(z.describe("What edges the bed: nothing, a plank frame or stones."));

export const flowerBedFields = z.strictObject({
    border,
    density: z
        ._default(z.number().check(z.gte(0.25), z.lte(2)), 1)
        .check(
            z.describe(
                "Clumps of flowers, three a square metre at 1; a bed past 2,000 is refused.",
            ),
        ),
});

export const gardenBedFields = z.strictObject({
    border,
    crop: z
        ._default(z.enum(GardenCrop), GardenCrop.Sprouts)
        .check(z.describe("What grows in the rows.")),
});

//  The reference has neither bed: it paints its flowers and its farmland
//  into the ground, three flower clumps to a flowery tile and crop rows
//  every half metre. Ours raises a bed level at the highest ground under
//  it, its border down to the lowest, so it neither floats nor sinks on a
//  step; its rows run along its own x.
export const bedProportions = {
    border: {
        [BedBorder.None]: 0.02,
        [BedBorder.Planks]: 0.2,
        [BedBorder.Stone]: 0.18,
    },
    inset: 0.1,
    //  Each plant sways from its root, as the crop plot's wheat does, a
    //  little under the ground cover's flowers at 1.1.
    windWeight: 0.7,
    clumpsPerSquareMetre: 3,
    ceiling: 2000,
    rowSpacing: 0.5,
    crops: {
        [GardenCrop.Sprouts]: { spacing: 0.25, size: 0.4 },
        [GardenCrop.Cabbage]: { spacing: 0.45, size: 0.45 },
        [GardenCrop.Wheat]: { spacing: 0.12, size: 0.9 },
        //  The reference field's young crop: a green tuft about a metre apart
        //  along its rows.
        [GardenCrop.Seedlings]: { spacing: 0.9, size: 0.6 },
    },
};

const cropTextures: Record<GardenCrop, PixelTexture> = {
    [GardenCrop.Sprouts]: sprout,
    [GardenCrop.Cabbage]: cabbage,
    [GardenCrop.Wheat]: wheat,
    [GardenCrop.Seedlings]: youngWheat,
};

/** What a bed's build and view take. */
type BedShapeOptions<
    Fields extends typeof flowerBedFields | typeof gardenBedFields,
> = Pick<
    MapObjectBuildContext<MapObjectPlacement.Rectangle, Fields>,
    "fields" | "seed" | "placement" | "readGroundHeight"
>;
export type FlowerBedShapeOptions = BedShapeOptions<typeof flowerBedFields>;
export type GardenBedShapeOptions = BedShapeOptions<typeof gardenBedFields>;

/** A bed's soil height, the lowest ground under it and the planted area
 *  inside its border, from the ground under every half metre. */
function measureBed({
    fields,
    placement,
    readGroundHeight,
}: BedShapeOptions<typeof flowerBedFields | typeof gardenBedFields>) {
    const [width, depth] = placement.size;
    const { lowest, highest } = measureGroundRange({
        width,
        depth,
        readGroundHeight,
    });
    const inset =
        fields.border === BedBorder.None ? 0.05 : bedProportions.inset;
    const inner = {
        minX: -width / 2 + inset,
        maxX: width / 2 - inset,
        minZ: -depth / 2 + inset,
        maxZ: depth / 2 - inset,
    };
    const isPlanted = inner.maxX > inner.minX && inner.maxZ > inner.minZ;
    return {
        soil: highest + bedProportions.border[fields.border],
        lowest,
        inner,
        isPlanted,
    };
}

/** Refuses a bed with more cards than the ceiling, naming the fix. */
function requireCardCount(kind: string, count: number, fix: string) {
    // ponytail: one draw per bed; a batch across beds would lift the
    // ceiling.
    if (count > bedProportions.ceiling)
        throw new Error(
            `${kind}: ${count.toLocaleString("en-US")} cards, past ${bedProportions.ceiling.toLocaleString("en-US")}: ${fix}`,
        );
}

/** A flower bed's soil and its clumps, the same from one seed in the build
 *  and the view. */
export function measureFlowerBed(options: FlowerBedShapeOptions) {
    const bed = measureBed(options);
    const { soil, inner, isPlanted } = bed;
    const random = createSeededRandom(options.seed);
    const area = isPlanted
        ? (inner.maxX - inner.minX) * (inner.maxZ - inner.minZ)
        : 0;
    const count = Math.round(
        bedProportions.clumpsPerSquareMetre * options.fields.density * area,
    );
    requireCardCount(
        "flower-bed",
        count,
        "lower its density or split it into smaller beds",
    );
    const cards: LeafCard[] = Array.from({ length: count }, () => {
        const size = 0.5 + random() * 0.25;
        const position: Position = [
            inner.minX + random() * (inner.maxX - inner.minX),
            soil + size * 0.45,
            inner.minZ + random() * (inner.maxZ - inner.minZ),
        ];
        return {
            position,
            crownCenter: [...position],
            size,
            rollRadians: (random() - 0.5) * 0.2,
            windWeight: bedProportions.windWeight,
            rooted: true,
        };
    });
    return { ...bed, cards };
}

/** A garden bed's soil, its rows across its depth and the plants along
 *  each, the same from one seed in the build and the view. */
export function measureGardenBed(options: GardenBedShapeOptions) {
    const bed = measureBed(options);
    const { soil, inner, isPlanted } = bed;
    const random = createSeededRandom(options.seed);
    const { spacing, size } = bedProportions.crops[options.fields.crop];
    const { rowSpacing } = bedProportions;
    const depth = inner.maxZ - inner.minZ;
    const rowCount = isPlanted ? Math.floor(depth / rowSpacing) : 0;
    const first =
        inner.minZ + (depth - rowCount * rowSpacing) / 2 + rowSpacing / 2;
    const rows = Array.from(
        { length: rowCount },
        (_, index) => first + index * rowSpacing,
    );
    const cards: LeafCard[] = [];
    const width = inner.maxX - inner.minX;
    const perRow = isPlanted ? Math.floor(width / spacing) : 0;
    requireCardCount(
        "garden-bed",
        rows.length * perRow,
        "pick a crop with fewer plants a row or split it into smaller beds",
    );
    for (const z of rows)
        for (let index = 0; index < perRow; index += 1) {
            const position: Position = [
                inner.minX +
                    (width - perRow * spacing) / 2 +
                    (index + 0.5) * spacing +
                    (random() - 0.5) * spacing * 0.4,
                soil + size * 0.45,
                z + (random() - 0.5) * 0.04,
            ];
            cards.push({
                position,
                crownCenter: [...position],
                size: size * (0.85 + random() * 0.3),
                windWeight: bedProportions.windWeight,
                rooted: true,
            });
        }
    return { ...bed, rows, cards };
}

/** What `addBed` lays: the bed's rectangle, its soil's height, the
 *  lowest ground under it, its soil's texture, its border and the seed
 *  that sets its stones. */
interface BedLayout {
    size: readonly [number, number];
    soil: number;
    lowest: number;
    top: PixelTexture;
    border: BedBorder;
    seed: number;
}

/** A bed's raised soil, its sides down to the lowest ground, and its
 *  border, into `builder`. */
function addBed(
    builder: MeshBuilder,
    { size: [width, depth], soil, lowest, top, border: edge, seed }: BedLayout,
) {
    const [halfWidth, halfDepth] = [width / 2 - 0.03, depth / 2 - 0.03];
    builder.addBox(
        dirtPath,
        [-halfWidth, lowest - 0.05, -halfDepth],
        [halfWidth, soil, halfDepth],
        ["top", "bottom"],
    );
    builder.addQuad(top, {
        corners: [
            [-halfWidth, soil, halfDepth],
            [halfWidth, soil, halfDepth],
            [halfWidth, soil, -halfDepth],
            [-halfWidth, soil, -halfDepth],
        ],
        from: [-halfWidth, -halfDepth],
        to: [halfWidth, halfDepth],
    });
    if (edge === BedBorder.Planks) {
        const rim = soil + 0.04;
        const [x, z] = [width / 2, depth / 2];
        for (const [min, max] of [
            [
                [-x, lowest - 0.05, z - 0.06],
                [x, rim, z],
            ],
            [
                [-x, lowest - 0.05, -z],
                [x, rim, -z + 0.06],
            ],
            [
                [-x, lowest - 0.05, -z + 0.06],
                [-x + 0.06, rim, z - 0.06],
            ],
            [
                [x - 0.06, lowest - 0.05, -z + 0.06],
                [x, rim, z - 0.06],
            ],
        ] as const)
            builder.addBox(planks, min, max, ["bottom"]);
    } else if (edge === BedBorder.Stone) {
        const random = createSeededRandom(seed ^ 0x5eed);
        const perimeter = 2 * (width + depth);
        const count = Math.max(4, Math.round(perimeter / 0.4));
        for (let index = 0; index < count; index += 1) {
            //  Round the rectangle's edge, a stone every 0.4 m.
            let along = ((index + 0.5) / count) * perimeter;
            const [x, z] =
                along < width
                    ? [-width / 2 + along, depth / 2]
                    : (along -= width) < depth
                      ? [width / 2, depth / 2 - along]
                      : (along -= depth) < width
                        ? [width / 2 - along, -depth / 2]
                        : [-width / 2, -depth / 2 + (along - width)];
            addStone(builder, {
                center: [x * 0.97, soil - 0.12, z * 0.97],
                halfExtents: [0.16, 0.14, 0.14],
                yawRadians: random() * Math.PI * 2,
                seed: Math.floor(random() * 2 ** 31),
            });
        }
    }
}

/** The flower bed's soil and border faces by texture. */
export function shapeFlowerBed(options: FlowerBedShapeOptions) {
    const { soil, lowest } = measureFlowerBed(options);
    const builder = createMeshBuilder({ ground: lowest });
    addBed(builder, {
        size: options.placement.size,
        soil,
        lowest,
        top: dirtPath,
        border: options.fields.border,
        seed: options.seed,
    });
    return builder.build();
}

/** The garden bed's soil and border faces by texture. */
export function shapeGardenBed(options: GardenBedShapeOptions) {
    const { soil, lowest } = measureGardenBed(options);
    const builder = createMeshBuilder({ ground: lowest });
    addBed(builder, {
        size: options.placement.size,
        soil,
        lowest,
        top: tilledSoil,
        border: options.fields.border,
        seed: options.seed,
    });
    return builder.build();
}

/** A bed's plants as lit sprite cards, as the meadow's cover draws them. */
export interface BedCardsProps {
    cards: readonly LeafCard[];
    texture: PixelTexture;
}

export function BedCards({ cards, texture }: BedCardsProps) {
    const { map } = usePixelTexture(texture);
    if (cards.length === 0) return null;
    return (
        <LeafCards
            cards={cards}
            map={map}
            upNormalBlend={0.6}
            rootDarkening={0.35}
        />
    );
}

function FlowerBedView(
    props: MapObjectViewProps<
        typeof flowerBedFields,
        MapObjectPlacement.Rectangle
    >,
) {
    const { fields, seed, placement, readGroundHeight } = props;
    const { parts, cards } = useMemo(() => {
        const options = { fields, seed, placement, readGroundHeight };
        return {
            parts: shapeFlowerBed(options),
            cards: measureFlowerBed(options).cards,
        };
    }, [fields, seed, placement, readGroundHeight]);
    return (
        <group>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            <BedCards cards={cards} texture={flowerClump} />
        </group>
    );
}

function GardenBedView(
    props: MapObjectViewProps<
        typeof gardenBedFields,
        MapObjectPlacement.Rectangle
    >,
) {
    const { fields, seed, placement, readGroundHeight } = props;
    const { parts, cards } = useMemo(() => {
        const options = { fields, seed, placement, readGroundHeight };
        return {
            parts: shapeGardenBed(options),
            cards: measureGardenBed(options).cards,
        };
    }, [fields, seed, placement, readGroundHeight]);
    return (
        <group>
            {parts.map(({ texture, geometry }) => (
                <KitMesh
                    key={texture.name}
                    texture={texture}
                    geometry={geometry}
                />
            ))}
            <BedCards cards={cards} texture={cropTextures[fields.crop]} />
        </group>
    );
}

/** A bed's colliders and bounds: one box from its lowest ground to its
 *  soil, which a character climbs as a step, and bounds round its border's
 *  stones and every card's corners as it turns to the camera. */
function measureBedBuild(
    [width, depth]: readonly [number, number],
    {
        soil,
        lowest,
        cards,
    }: Pick<ReturnType<typeof measureFlowerBed>, "soil" | "lowest" | "cards">,
) {
    const cardReach = cards.map(({ position, size = 2 }) => {
        const reach = (size / 2) * Math.SQRT2;
        return {
            min: [
                position[0] - reach,
                position[1] - reach,
                position[2] - reach,
            ],
            max: [
                position[0] + reach,
                position[1] + reach,
                position[2] + reach,
            ],
        };
    });
    return {
        collider: {
            shape: box({ size: [width, soil - lowest, depth] }),
            offset: [0, (soil + lowest) / 2, 0] as const,
        },
        bounds: measureBoundsBetween(
            {
                min: [-width / 2 - 0.2, lowest - 0.05, -depth / 2 - 0.2],
                max: [width / 2 + 0.2, soil + 0.2, depth / 2 + 0.2],
            },
            ...cardReach,
        ),
    };
}

export const flowerBed = defineMapObject("flower-bed", {
    category: "nature",
    placement: MapObjectPlacement.Rectangle,
    icon: { glyph: "❀", color: "#f5a9c2" },
    help: "A raised bed of mixed flowers, edged with planks, stones or nothing; a character steps onto it from its highest ground.",
    fields: flowerBedFields,
    build: (options) => {
        return measureBedBuild(
            options.placement.size,
            measureFlowerBed(options),
        );
    },
    view: FlowerBedView,
});

export const gardenBed = defineMapObject("garden-bed", {
    category: "nature",
    placement: MapObjectPlacement.Rectangle,
    icon: { glyph: "≡", color: "#5d4029" },
    help: "A raised bed of tilled soil with crop rows along its width; a character steps onto it from its highest ground.",
    fields: gardenBedFields,
    build: (options) => {
        return measureBedBuild(
            options.placement.size,
            measureGardenBed(options),
        );
    },
    view: GardenBedView,
});
