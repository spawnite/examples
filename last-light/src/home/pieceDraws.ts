import type { ModelMaterial, ModelName } from "@spawnite/engine";
import type { PieceDraw, PieceTrait } from "@spawnite/engine/building";
import type { TraitRecord } from "@spawnite/engine/core";
import type { ColorRepresentation } from "three";
import { blackwoodProp, readRoofProp } from "../forest/propMaterials";
import { readWallDraw } from "./draws";
import { roofLift, roofPitch, roofSink } from "./layout";
import { readRoofColor, roofColors } from "./look";
import { Facing, HomePiece, readPieceFacing } from "./pieces";
import { tableModels, TableTier } from "./table";

//  Each home piece's static geometry as a pure draw list in the piece's own
//  axes at rest. Material references are cached at module scope so equal
//  inputs share one batch.

/** A read-only 3-component position, Euler rotation, or scale tuple. */
export type DrawTuple = readonly [number, number, number];

/** One static model draw of a home piece in the piece's own axes at rest,
 *  narrowing the engine's `PieceDraw` transform fields to 3-tuples so
 *  `<HomePieceDraws>` can spread them directly onto `<group>`. */
export type HomePieceDraw = Omit<
    PieceDraw,
    "position" | "rotation" | "scale"
> & {
    readonly position?: DrawTuple;
    readonly rotation?: DrawTuple;
    readonly scale?: DrawTuple;
};

/** The piece record fields a home piece's static draws read. */
export type HomePieceRecord = Pick<
    TraitRecord<typeof PieceTrait>,
    "x" | "y" | "z" | "quarterTurns" | "variant" | "placedBy"
>;

/** Inputs for reading one home piece's static draw list. */
export interface HomePieceDrawContext {
    readonly record?: HomePieceRecord;
    /** The roof's owner id: lantern planter when linked, else placedBy. */
    readonly roofOwner?: string;
    /** The crafting table's tier from its home's lantern, defaulting to tier I. */
    readonly tableTier?: TableTier;
}

/** A pure reader of one home piece kind's static draws. */
export type HomePieceDrawReader = (
    context?: HomePieceDrawContext,
) => readonly HomePieceDraw[];

/** A ramp's slope: rising toward +z, 3 m over its 4 m. */
export const rampPitch = Math.atan2(3, 4);

/** Swinging leaf models and hinge offsets for split pieces whose live leaf
 *  rotates 90 degrees when opened (`Door`, `Gate`). Shared by live views and
 *  conservative sweep reach calculation so opening a door or gate between
 *  sweeps never exceeds its cached reach. */
export interface SwingLeafSpec {
    readonly model: ModelName;
    readonly hingeZ: number;
    readonly y: number;
}

export const doorLeafSpec: SwingLeafSpec = {
    model: "home-door-leaf",
    hingeZ: -0.6,
    y: 0,
};

export const gateLeafSpec: SwingLeafSpec = {
    model: "home-gate-leaf",
    hingeZ: -1.8,
    y: 0.05,
};

export const swingLeafSpecs: Readonly<
    Partial<Record<HomePiece, SwingLeafSpec>>
> = {
    [HomePiece.Door]: doorLeafSpec,
    [HomePiece.Gate]: gateLeafSpec,
};

/** Metres over its plane a ramp's collider pivots about. */
export const rampLift = 1.5;

/** The gable roof's lowest point under the wall tops, its bargeboards'
 *  foot, as the model file's bounds have it. */
export const gableFoot = -0.502;

/** Metres between the large kiln's three mouths, and the scale each
 *  stands at, so the three fill its 4 m block. */
export const largeKilnMouths = { apart: 1.3, scale: 0.9 } as const;

/** Where each of the large kiln's three mouths stands, left to right. */
export const largeKilnSides = [-1, 0, 1] as const;

const halfTurn: DrawTuple = [0, Math.PI, 0];

/** Prebuilt draws for a piece with wood and blackwood facings and no
 *  per-place seed variation. */
function createFacedDraws(
    model: string,
    position?: DrawTuple,
): HomePieceDrawReader {
    const wood: readonly HomePieceDraw[] = [
        position ? { model, position } : { model },
    ];
    const blackwood: readonly HomePieceDraw[] = [
        position
            ? { model, position, material: blackwoodProp }
            : { model, material: blackwoodProp },
    ];
    return (context) =>
        readPieceFacing(context?.record?.variant ?? "") === Facing.Blackwood
            ? blackwood
            : wood;
}

interface SeededFacingDraws {
    readonly straight: readonly HomePieceDraw[];
    readonly turned: readonly HomePieceDraw[];
}

interface SeededWallDraws {
    readonly wood: SeededFacingDraws;
    readonly blackwood: SeededFacingDraws;
}

/** Prebuilt draws for a log wall whose seed and end-for-end turn follow its
 *  cell, across both facings. */
function createSeededWallDraws(seeds: readonly string[]): HomePieceDrawReader {
    const table: readonly SeededWallDraws[] = seeds.map((model) => ({
        wood: {
            straight: [{ model }],
            turned: [{ model, rotation: halfTurn }],
        },
        blackwood: {
            straight: [{ model, material: blackwoodProp }],
            turned: [{ model, rotation: halfTurn, material: blackwoodProp }],
        },
    }));
    return (context) => {
        const record = context?.record;
        const { index, isTurned } = record
            ? readWallDraw(record, seeds.length)
            : { index: 0, isTurned: false };
        const facing =
            readPieceFacing(record?.variant ?? "") === Facing.Blackwood
                ? table[index].blackwood
                : table[index].wood;
        return isTurned ? facing.turned : facing.straight;
    };
}

/** Constant draws for a kind whose static geometry never varies by record. */
function createStaticDraws(
    draws: readonly HomePieceDraw[],
): HomePieceDrawReader {
    return () => draws;
}

const gableRoofDrawsByColor = new Map<
    ColorRepresentation,
    readonly HomePieceDraw[]
>();

function readGableRoofDraws(
    context?: HomePieceDrawContext,
): readonly HomePieceDraw[] {
    const owner = context?.roofOwner || context?.record?.placedBy || "";
    const color = readRoofColor(owner);
    let cached = gableRoofDrawsByColor.get(color);
    if (!cached) {
        cached = [
            {
                model: "home-roof-gable",
                position: [0, gableFoot, 0],
                material: readRoofProp(color),
            },
        ];
        gableRoofDrawsByColor.set(color, cached);
    }
    return cached;
}

//  Nested `<group position-y={lift} rotation-x={-pitch}><group position-y={-sink}>`
//  folds into a single rotated translation because `R_x(-pitch) * (0, -sink, 0)`
//  equals `(0, -sink * cos(pitch), sink * sin(pitch))`.
const roofDraws: readonly HomePieceDraw[] = [
    {
        model: "home-roof",
        position: [
            0,
            roofLift - roofSink * Math.cos(roofPitch),
            roofSink * Math.sin(roofPitch),
        ],
        rotation: [-roofPitch, 0, 0],
    },
];

const rampDraws: readonly HomePieceDraw[] = [{ model: "home-stairs" }];

const largeKilnDraws: readonly HomePieceDraw[] = largeKilnSides.map((side) => ({
    model: "home-kiln",
    position: [side * largeKilnMouths.apart, 0, 0],
    scale: [
        largeKilnMouths.scale,
        largeKilnMouths.scale,
        largeKilnMouths.scale,
    ],
}));

/** The log wall seeds `models/home_kit.py` builds, shared with warm copies. */
const wallSeeds = ["home-wall", "home-wall-b", "home-wall-c"] as const;
const lowWallSeeds = [
    "home-wall-low",
    "home-wall-low-b",
    "home-wall-low-c",
] as const;

/** Piece kinds whose facing picks their material and whose place picks their
 *  seeded draw where they have several. */
export type FacedHomePiece =
    | HomePiece.Floor
    | HomePiece.Wall
    | HomePiece.LowWall
    | HomePiece.Doorway
    | HomePiece.Window
    | HomePiece.Door;

/** Distinct seeded draws per faced piece kind, derived from the same seed lists
 *  the draw readers use so warm copies stay in step with the readers. */
export const facedDrawCounts: Readonly<Record<FacedHomePiece, number>> = {
    [HomePiece.Floor]: 1,
    [HomePiece.Wall]: wallSeeds.length,
    [HomePiece.LowWall]: lowWallSeeds.length,
    [HomePiece.Doorway]: 1,
    [HomePiece.Window]: 1,
    [HomePiece.Door]: 1,
};

const craftingTableDraws: Readonly<
    Record<TableTier, readonly HomePieceDraw[]>
> = {
    [TableTier.One]: [{ model: tableModels[TableTier.One] }],
    [TableTier.Two]: [{ model: tableModels[TableTier.Two] }],
    [TableTier.Three]: [{ model: tableModels[TableTier.Three] }],
};

function readCraftingTableDraws(
    context?: HomePieceDrawContext,
): readonly HomePieceDraw[] {
    return craftingTableDraws[context?.tableTier ?? TableTier.One];
}

/** Every home piece kind's static draw reader. */
export const pieceDrawReaders: Readonly<
    Record<HomePiece, HomePieceDrawReader>
> = {
    [HomePiece.Wall]: createSeededWallDraws(wallSeeds),
    [HomePiece.Floor]: createFacedDraws("home-floor", [0, -0.25, 0]),
    [HomePiece.GableRoof]: readGableRoofDraws,
    [HomePiece.GableEnd]: createStaticDraws([{ model: "home-gable-end" }]),
    [HomePiece.Doorway]: createFacedDraws("home-doorway"),
    [HomePiece.Window]: createFacedDraws("home-window"),
    [HomePiece.Fence]: createStaticDraws([{ model: "home-fence" }]),
    [HomePiece.Chest]: createStaticDraws([{ model: "home-chest" }]),
    [HomePiece.Roof]: createStaticDraws(roofDraws),
    [HomePiece.Ramp]: createStaticDraws(rampDraws),
    //  The doorway's frame, faced as the doorway was; the leaf is live.
    [HomePiece.Door]: createFacedDraws("home-doorway"),
    [HomePiece.Gate]: createStaticDraws([{ model: "home-gate-posts" }]),
    [HomePiece.Torch]: createStaticDraws([{ model: "home-torch" }]),
    [HomePiece.Kiln]: createStaticDraws([{ model: "home-kiln" }]),
    [HomePiece.LargeKiln]: createStaticDraws(largeKilnDraws),
    [HomePiece.LowWall]: createSeededWallDraws(lowWallSeeds),
    [HomePiece.CraftingTable]: readCraftingTableDraws,
    [HomePiece.GardenBed]: createStaticDraws([{ model: "home-garden-bed" }]),
};

/** Static draws for `piece` given its record and roof owner. */
export function readHomePieceDraws(
    piece: HomePiece,
    context?: HomePieceDrawContext,
): readonly HomePieceDraw[] {
    return pieceDrawReaders[piece](context);
}

/** Empty draw list returned when `HomeHeldTrait` holds a piece gone. */
export const emptyPieceDraws: readonly PieceDraw[] = Object.freeze([]);

/** Paint overrides faced home pieces (`Floor`, `Wall`, `LowWall`, `Doorway`,
 *  `Window`, `Door`) can return from `draws`. */
export const facedPieceMaterials: readonly ModelMaterial[] = Object.freeze([
    blackwoodProp,
]);

/** Paint overrides `GableRoof` can return from `draws`, one per roof colour. */
export const roofPieceMaterials: readonly ModelMaterial[] = Object.freeze(
    roofColors.map(readRoofProp),
);

/** One distinct `(model, material)` pair a row-drawn home piece can wear,
 *  used to warm its dissolve twin ahead of the first bell. */
export interface RowWarmDraw {
    readonly key: string;
    readonly model: ModelName;
    readonly material?: ModelMaterial;
    /** Whether any row of the pair casts, as the kit's rows read a draw's
     *  `castShadow`: a casting row also builds its shadow programs. */
    readonly castShadow: boolean;
}

const materialIds = new WeakMap<ModelMaterial, number>();
let nextMaterialId = 1;

/** Stable key for one `(model, material)` draw pair. */
export function readRowDrawWarmKey(
    model: string,
    material?: ModelMaterial,
): string {
    if (!material) return model;
    let id = materialIds.get(material);
    if (id === undefined) {
        id = nextMaterialId++;
        materialIds.set(material, id);
    }
    return `${model}@${id}`;
}

/** Adds each of `draws`' `(model, material)` pairs to `seen` once, by its
 *  key, casting where any of its draws casts. */
function addRowWarmDraws(
    seen: Map<string, RowWarmDraw>,
    draws: readonly HomePieceDraw[],
) {
    for (const draw of draws) {
        const key = readRowDrawWarmKey(draw.model, draw.material);
        const castShadow = draw.castShadow ?? true;
        const known = seen.get(key);
        if (!known)
            seen.set(key, {
                key,
                model: draw.model,
                ...(draw.material && { material: draw.material }),
                castShadow,
            });
        else if (castShadow && !known.castShadow)
            seen.set(key, { ...known, castShadow });
    }
}

/** The distinct `(model, material)` pairs of one piece's `draws`. */
export function readRowWarmDraws(
    draws: readonly HomePieceDraw[],
): RowWarmDraw[] {
    const seen = new Map<string, RowWarmDraw>();
    addRowWarmDraws(seen, draws);
    return [...seen.values()];
}

let cachedRowWarmDraws: readonly RowWarmDraw[] | undefined;

/** Every distinct `(model, material)` pair any row-drawn home piece kind can
 *  draw across all seeded variants, facings (Wood and Blackwood), roof stain
 *  colours, and crafting table tiers. */
export function listRowWarmDraws(): readonly RowWarmDraw[] {
    if (cachedRowWarmDraws) return cachedRowWarmDraws;
    const seen = new Map<string, RowWarmDraw>();
    const addDraws = (draws: readonly HomePieceDraw[]) =>
        addRowWarmDraws(seen, draws);
    const baseRecord: HomePieceRecord = {
        x: 0,
        y: 0,
        z: 0,
        quarterTurns: 0,
        variant: Facing.Wood,
        placedBy: "",
    };
    for (const piece of Object.values(HomePiece)) {
        if (piece === HomePiece.GableRoof) {
            //  Cover every cached roof colour regardless of owner string.
            for (const color of roofColors) {
                addDraws([
                    {
                        model: "home-roof-gable",
                        material: readRoofProp(color),
                    },
                ]);
            }
            continue;
        }
        if (piece === HomePiece.CraftingTable) {
            for (const tier of [
                TableTier.One,
                TableTier.Two,
                TableTier.Three,
            ]) {
                addDraws(
                    readHomePieceDraws(HomePiece.CraftingTable, {
                        tableTier: tier,
                    }),
                );
            }
            continue;
        }
        const seeds = (facedDrawCounts as Partial<Record<HomePiece, number>>)[
            piece
        ];
        if (seeds) {
            for (const variant of Object.values(Facing)) {
                for (let x = 0; x < seeds; x++) {
                    addDraws(
                        readHomePieceDraws(piece, {
                            record: { ...baseRecord, variant, x },
                        }),
                    );
                }
            }
            continue;
        }
        addDraws(readHomePieceDraws(piece, { record: baseRecord }));
    }
    cachedRowWarmDraws = Object.freeze([...seen.values()]);
    return cachedRowWarmDraws;
}
