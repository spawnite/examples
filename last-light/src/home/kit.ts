import { homePressTolerance } from "./pressTolerance";
import {
    box,
    Faction,
    findCharacter,
    InteractTrait,
    readPlayerId,
    Refusal,
    TargetableTrait,
    type BoxShape,
    type ColliderOptions,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import type { EntityViewProps } from "@spawnite/engine";
import {
    BuildAction,
    building,
    BuildRefusal,
    definePiece,
    findPlaceRefusal,
    PieceSlot,
    PieceTrait,
    type BuildAccessContext,
    type BuildRefusalResult,
    type Cell,
    type PieceHandle,
    type PlaceContext,
} from "@spawnite/engine/building";
import type { ComponentType } from "react";
import { HomeWallTrait } from "../night/shades";
import { judgeHomeCap, readHomePieceScope, valleyPieceMost } from "./allowance";
import { createDoorTraits, doorLeafCollider, gateLeafCollider } from "./doors";
import { withHomeFade } from "./HomeFadeViews";
import {
    ChestTrait,
    HomeHeldTrait,
    KilnRecordTrait,
    kilnLanesMost,
    KilnTrait,
    RoofOwnerTrait,
    TableRecordTrait,
    TableTierTrait,
    TableWorkTrait,
} from "./traits";
import {
    cellMetres,
    levelMetres,
    pieceShapes,
    PieceKind,
    roofLift,
    roofPitch,
    type PlacedPiece,
} from "./layout";
import { findShortMaterialNeed, takeCost } from "./materials";
import { readHealInUse, usingLine } from "../deep/heals";
import {
    doorFitsRefusal,
    doorTakeOutRefusal,
    formatMissingMaterialLine,
    TakeDownRefusalLine,
    TurnRefusalLine,
} from "./refusals";
import {
    findHomeTakeDownRefusal,
    findHomeTurnRefusal,
    handleHomePieceRemove,
    readTurnSupport,
    TurnSupport,
} from "./takedown";
import { isSameStand, isTurnable, listPieceTurns } from "./turn";
import { tableSize } from "./TableView";
import { TablePrompt } from "./TablePrompt";
import { gardenBedSize } from "./GardenBedView";
import { findUncoveredTable, TableShelterTrait, tableUser } from "./tables";
import {
    tableReach,
    TableRefusal,
    tableRefusalLines,
    TableTier,
} from "./table";
import {
    DoorLiveView,
    facingColors,
    gableBoard,
    gableEndSteps,
    gablePitch,
    GateLiveView,
    KilnLiveView,
    LargeKilnLiveView,
    TorchLiveView,
} from "./PieceViews";
import {
    emptyPieceDraws,
    facedPieceMaterials,
    rampLift,
    rampPitch,
    readHomePieceDraws,
    roofPieceMaterials,
} from "./pieceDraws";
import { Facing, findFacingRow, HomePiece, pieceRows } from "./pieces";
import {
    HomeRefusal,
    homeRefusalLines,
    judgeHomePiece,
    isNearAnyPost,
    isRoofBlocked,
    readFacing,
    readHomePiece,
    readPlacedFromEntity,
} from "./rules";

//  The home's building kit: each piece a prefab on the engine's building
//  system, on a 2 m lattice half a metre tall, with the home's rules in
//  its hooks. Nothing here names Last Light's lantern but the rules, so a
//  template could take the kit with its own rules.

/** A home piece's collider: a box, turned by Euler angles, the one kind
 *  the return's search for a clear place reads, and never one-way, which
 *  the sweep could not turn to a trigger. */
export type HomeCollider = ColliderOptions & {
    shape: BoxShape;
    rotation?: readonly [number, number, number];
    oneWay?: false;
};

/** A box collider `size` metres across at `offset`, turned about x. */
function solid(
    size: [number, number, number],
    offset: [number, number, number],
    pitch = 0,
): HomeCollider {
    return {
        shape: box({ size }),
        offset,
        ...(pitch !== 0 && { rotation: [-pitch, 0, 0] as const }),
    };
}

/** A doorway's frame: two jambs and a lintel, so a player walks through
 *  its middle. */
const frame = [
    solid([0.2, 3, 1.4], [0, 1.5, -1.3]),
    solid([0.2, 3, 1.4], [0, 1.5, 1.3]),
    solid([0.2, 0.8, 1.2], [0, 2.6, 0]),
];

/** The variants a faced piece takes: blackwood, its colour. Wood is
 *  the piece's own look. */
const facings = {
    [Facing.Blackwood]: facingColors[Facing.Blackwood],
};

/** Each piece's slot, its colliders, its optional live-only view beside its
 *  rows, and its own traits. */
const pieceDeclarations: Record<
    HomePiece,
    {
        collider: HomeCollider | HomeCollider[];
        /** Mounted beside the kit's static rows. Left out on static-only
         *  kinds so `definePiece` sets `view: false`. */
        liveView?: ComponentType<EntityViewProps>;
        traits?: readonly (
            | ReturnType<typeof createDoorTraits>[number]
            | ReturnType<typeof InteractTrait>
            | ReturnType<typeof ChestTrait>
            | ReturnType<typeof KilnTrait>
            | ReturnType<typeof KilnRecordTrait>
            | ReturnType<typeof RoofOwnerTrait>
            | ReturnType<typeof TableShelterTrait>
            | ReturnType<typeof TableTierTrait>
            | ReturnType<typeof TableWorkTrait>
            | ReturnType<typeof TableRecordTrait>
        )[];
    }
> = {
    [HomePiece.Floor]: {
        collider: solid([4, 0.25, 4], [0, -0.125, 0]),
    },
    [HomePiece.Roof]: {
        collider: solid([4.2, 0.15, 4.5], [0, roofLift, 0], roofPitch),
    },
    //  Two slopes, each a box of the boards' size along its fall, rising
    //  to the ridge over the block's middle line along x.
    [HomePiece.GableRoof]: {
        collider: [
            solid(
                gableBoard.size,
                [0, gableBoard.height, -gableBoard.across],
                gablePitch,
            ),
            solid(
                gableBoard.size,
                [0, gableBoard.height, gableBoard.across],
                -gablePitch,
            ),
        ],
        traits: [RoofOwnerTrait({ owner: "" })],
    },
    [HomePiece.Wall]: {
        collider: solid([0.2, 3, 4], [0, 1.5, 0]),
    },
    [HomePiece.LowWall]: {
        collider: solid([0.2, 1.5, 4], [0, 0.75, 0]),
    },
    //  The triangle as three boxes stepping in toward its peak.
    [HomePiece.GableEnd]: {
        collider: gableEndSteps.map(({ length, height }) =>
            solid([0.2, 0.5, length], [0, height, 0]),
        ),
    },
    [HomePiece.Doorway]: { collider: frame },
    [HomePiece.Window]: {
        collider: [
            solid([0.2, 1.2, 4], [0, 0.6, 0]),
            solid([0.2, 0.8, 4], [0, 2.6, 0]),
            solid([0.2, 1, 1.4], [0, 1.7, -1.3]),
            solid([0.2, 1, 1.4], [0, 1.7, 1.3]),
        ],
    },
    [HomePiece.Door]: {
        collider: [...frame, solid([0.1, 2.2, 1.2], [0, 1.1, 0])],
        liveView: DoorLiveView,
        traits: createDoorTraits(doorLeafCollider),
    },
    [HomePiece.Fence]: {
        collider: solid([0.15, 1.2, 4], [0, 0.6, 0]),
    },
    [HomePiece.Gate]: {
        collider: [
            solid([0.2, 1.6, 0.2], [0, 0.8, -1.9]),
            solid([0.2, 1.6, 0.2], [0, 0.8, 1.9]),
            solid([0.1, 1.4, 3.6], [0, 0.75, 0]),
        ],
        liveView: GateLiveView,
        traits: createDoorTraits(gateLeafCollider),
    },
    [HomePiece.Ramp]: {
        collider: solid([4, 0.2, 5], [0, rampLift, 0], rampPitch),
    },
    [HomePiece.Torch]: {
        collider: solid([0.2, 2, 0.2], [0, 1, 0]),
        liveView: TorchLiveView,
    },
    [HomePiece.Chest]: {
        collider: solid([1.2, 0.8, 0.8], [0, 0.4, 0]),
        traits: [
            InteractTrait({
                prompt: "Open",
                radius: 2,
                distanceTolerance: homePressTolerance,
            }),
            ChestTrait(),
        ],
    },
    //  A clay kiln on a 2 m cell, chest-high to its crown.
    [HomePiece.Kiln]: {
        collider: solid([1.4, 1.6, 1.4], [0, 0.8, 0]),
        liveView: KilnLiveView,
        traits: [
            InteractTrait({
                prompt: "Open",
                radius: 2,
                distanceTolerance: homePressTolerance,
            }),
            KilnTrait(),
            KilnRecordTrait(),
        ],
    },
    //  The large kiln on a 4 m block, its three mouths burning at once.
    [HomePiece.LargeKiln]: {
        collider: solid([3.2, 2, 2.4], [0, 1, 0]),
        liveView: LargeKilnLiveView,
        traits: [
            InteractTrait({
                prompt: "Open",
                radius: 2.8,
                distanceTolerance: homePressTolerance,
            }),
            KilnTrait({ lanes: kilnLanesMost }),
            KilnRecordTrait(),
        ],
    },
    //  A bench on a 2 m cell, waist high, its top the whole collider.
    [HomePiece.CraftingTable]: {
        collider: solid(
            [tableSize.width, tableSize.height, tableSize.depth],
            [0, tableSize.height / 2, 0],
        ),
        liveView: TablePrompt,
        traits: [
            InteractTrait({
                prompt: "Craft",
                radius: tableReach,
                targets: [tableUser],
                distanceTolerance: homePressTolerance,
            }),
            TableShelterTrait(),
            TableTierTrait(),
            TableWorkTrait(),
            TableRecordTrait(),
        ],
    },
    //  A raised bed on a 2 m cell, knee high.
    [HomePiece.GardenBed]: {
        collider: solid(
            [gardenBedSize.side, gardenBedSize.height, gardenBedSize.side],
            [0, gardenBedSize.height / 2, 0],
        ),
    },
};

/** The pieces the forest floor grows round, as a fence stands in its
 *  grass; every other piece parts the cover under it. */
const piecesWithCover: ReadonlySet<HomePiece> = new Set([
    HomePiece.Fence,
    HomePiece.Gate,
    HomePiece.Torch,
]);

const slots: Record<PieceKind, PieceSlot> = {
    [PieceKind.Deck]: PieceSlot.Floor,
    [PieceKind.Wall]: PieceSlot.Wall,
    [PieceKind.Inside]: PieceSlot.Inside,
};

//  Each piece's colliders as a list, read once.
const listedColliders = new Map<HomePiece, readonly HomeCollider[]>();

/** `piece`'s colliders as a list, as its kit declares them. */
export function readHomeColliders(piece: HomePiece): readonly HomeCollider[] {
    let listed = listedColliders.get(piece);
    if (!listed) {
        listed = [pieceDeclarations[piece].collider].flat();
        listedColliders.set(piece, listed);
    }
    return listed;
}

/** The view a home piece mounts on a page beside its rows: its live-only
 *  view, or none for a static-only kind. */
export function readHomePieceView(
    piece: HomePiece,
): ComponentType<EntityViewProps> | undefined {
    return pieceDeclarations[piece].liveView;
}

function defineHomePiece(piece: HomePiece): PieceHandle {
    const shape = pieceShapes[piece];
    const declared = pieceDeclarations[piece];
    const isFaced = Object.keys(pieceRows[piece].facings).length > 1;
    const view = readHomePieceView(piece);
    const common = {
        slot: slots[shape.kind],
        footprint: shape.footprint,
        height: shape.levels,
        ...(isFaced && { variants: facings }),
        clearsCover: !piecesWithCover.has(piece),
        collider: declared.collider,
        ...(view && { view: withHomeFade(view) }),
        traits: [
            //  A wall piece is where a night's route stops short,
            //  on the players' side.
            ...(shape.kind === PieceKind.Wall
                ? [
                      HomeWallTrait(),
                      TargetableTrait({
                          faction: Faction.Friendly,
                      }),
                  ]
                : []),
            ...(declared.traits ?? []),
        ],
    };
    if (piece === HomePiece.GableRoof) {
        return definePiece(piece, {
            ...common,
            draws: {
                reads: [HomeHeldTrait, RoofOwnerTrait] as const,
                materials: roofPieceMaterials,
                draw: (record, read) =>
                    read(HomeHeldTrait)
                        ? emptyPieceDraws
                        : readHomePieceDraws(HomePiece.GableRoof, {
                              record,
                              roofOwner:
                                  read(RoofOwnerTrait)?.owner ||
                                  record.placedBy,
                          }),
            },
        });
    }
    if (piece === HomePiece.CraftingTable) {
        return definePiece(piece, {
            ...common,
            draws: {
                reads: [HomeHeldTrait, TableTierTrait] as const,
                draw: (record, read) =>
                    read(HomeHeldTrait)
                        ? emptyPieceDraws
                        : readHomePieceDraws(HomePiece.CraftingTable, {
                              record,
                              tableTier:
                                  read(TableTierTrait)?.tier ?? TableTier.One,
                          }),
            },
        });
    }
    return definePiece(piece, {
        ...common,
        draws: {
            reads: [HomeHeldTrait] as const,
            ...(isFaced && { materials: facedPieceMaterials }),
            draw: (record, read) =>
                read(HomeHeldTrait)
                    ? emptyPieceDraws
                    : readHomePieceDraws(piece, { record }),
        },
    });
}

/** Every piece's handle, by its name. */
export const homePieces: Readonly<Record<HomePiece, PieceHandle>> =
    Object.fromEntries(
        Object.values(HomePiece).map((piece) => [
            piece,
            defineHomePiece(piece),
        ]),
    ) as Record<HomePiece, PieceHandle>;

/** The cells a home may fill: a kilometre each way, from 100 m under the
 *  map's zero to 250 m over it. */
const bounds = {
    min: [-512, -200, -512],
    max: [512, 500, 512],
} as const;

/** Metres from the player's character the hammer reaches. */
export const hammerReach = 12;

/** What the building kit's hook reads as a placed piece. */
function readPlacedOf(
    context: Pick<PlaceContext, "piece" | "cell" | "quarterTurns">,
): PlacedPiece {
    return {
        piece: readHomePiece(context.piece.name),
        cell: context.cell,
        quarterTurns: context.quarterTurns,
    };
}

/** The kit's refusal for a home judgement. */
export function readHomeRefusal(
    judged: NonNullable<ReturnType<typeof judgeHomePiece>>,
): BuildRefusalResult {
    switch (judged.refusal) {
        case HomeRefusal.OutsideLight:
            return {
                refusal: BuildRefusal.NotAllowed,
                detail: homeRefusalLines[judged.refusal],
            };
        case HomeRefusal.LevelTooLow:
            return {
                refusal: BuildRefusal.Invalid,
                detail: `Your lantern needs level ${judged.level ?? "?"}`,
            };
        case HomeRefusal.NightUnderWay:
            return {
                refusal: BuildRefusal.NotAllowed,
                detail: homeRefusalLines[judged.refusal],
            };
        case HomeRefusal.LargeKilnBuilt:
        case HomeRefusal.Unsupported:
        case HomeRefusal.RoofUnheld:
        case HomeRefusal.PostClear:
        case HomeRefusal.TooHigh:
        case HomeRefusal.StairsTooHigh:
        case HomeRefusal.RoofBlocked:
        case HomeRefusal.Retired:
        case HomeRefusal.Buried:
        case HomeRefusal.TooSteep:
            return {
                refusal: BuildRefusal.Invalid,
                detail: homeRefusalLines[judged.refusal],
            };
        case HomeRefusal.TooFewMaterials:
            return {
                refusal: Refusal.NoResource,
                detail: judged.short
                    ? formatMissingMaterialLine(judged.short)
                    : homeRefusalLines[judged.refusal],
            };
    }
}

/** A player's new crafting table where no cover of its home stands over
 *  it, in the words the table's own prompt uses. */
const tableUncovered: BuildRefusalResult = {
    refusal: BuildRefusal.Invalid,
    detail: tableRefusalLines[TableRefusal.NoCover],
};

const staysPut: BuildRefusalResult = {
    refusal: BuildRefusal.Invalid,
    detail: "A piece stays where it stands",
};

/** The refusal of every building action while a heal runs. */
const whileHealing: BuildRefusalResult = {
    refusal: BuildRefusal.NotAllowed,
    detail: usingLine,
};

/** Judges a player's move of a placed piece, which the home allows only
 *  as a turn where it stands: the same cells, a new angle and the same
 *  look, on a piece a turn changes, the turned piece held up and nothing
 *  it holds dropped, read by the rules standing pieces keep. As Rust's and
 *  Valheim's hammers rotate a placed piece in place, and move none. */
function judgeTurn(context: PlaceContext): BuildRefusalResult | null {
    const { world, entity } = context;
    const placed = entity ? readPlacedFromEntity(entity) : null;
    const record = entity?.get(PieceTrait);
    if (!entity || !placed || !record) return staysPut;
    const turned = readPlacedOf(context);
    if (!isTurnable(placed.piece))
        return {
            refusal: BuildRefusal.Invalid,
            detail: TurnRefusalLine.Unturned,
        };
    if (!isSameStand(placed, turned))
        return {
            refusal: BuildRefusal.Invalid,
            detail: TurnRefusalLine.InPlace,
        };
    //  The look is the placement's, met and paid for then.
    if (
        (context.variant ?? "") !== record.variant ||
        (turned.quarterTurns & 3) === (placed.quarterTurns & 3)
    )
        return {
            refusal: BuildRefusal.Invalid,
            detail: TurnRefusalLine.TurnOnly,
        };
    if (isRoofBlocked(world, turned))
        return readHomeRefusal({ refusal: HomeRefusal.RoofBlocked });
    switch (readTurnSupport(world, entity, turned)) {
        case TurnSupport.Held:
            return null;
        case TurnSupport.Unheld:
            return readHomeRefusal({
                refusal:
                    turned.piece === HomePiece.Roof ||
                    turned.piece === HomePiece.GableRoof
                        ? HomeRefusal.RoofUnheld
                        : HomeRefusal.Unsupported,
            });
        case TurnSupport.DropsOthers:
            return {
                refusal: BuildRefusal.Invalid,
                detail: TurnRefusalLine.HoldsPieces,
            };
    }
}

/** The move R in take-down sends for `entity`: the first turn round from
 *  where it stands that keeps its cells and that `player` may make there,
 *  judged as the room judges the move; null where none is. */
export function readTurnMove(
    world: World,
    player: PlayerEntity,
    entity: Entity,
): { cell: Cell; quarterTurns: number; variant: string } | null {
    const placed = readPlacedFromEntity(entity);
    const record = entity.get(PieceTrait);
    if (!placed || !record || record.isStored) return null;
    const piece = homePieces[placed.piece];
    for (const turned of listPieceTurns(placed)) {
        const [x, y, z] = turned.cell;
        const move = {
            cell: [x, y, z] as Cell,
            quarterTurns: turned.quarterTurns,
            variant: record.variant,
        };
        if (!findPlaceRefusal(world, { player, piece, entity, ...move }))
            return move;
    }
    return null;
}

/** The refusal of `request`, a player's placement, as the page shows it:
 *  the kit's, with a piece whose space meets a lantern's post, which the
 *  kit refuses as blocked before the home's rules run, named as the
 *  post's. */
export function findHomePlaceRefusal(
    world: World,
    request: Parameters<typeof findPlaceRefusal>[1],
): BuildRefusalResult | null {
    const refused = findPlaceRefusal(world, request);
    if (refused?.refusal !== BuildRefusal.Blocked || refused.detail != null)
        return refused;
    return isNearAnyPost(world, readPlacedOf(request))
        ? readHomeRefusal({ refusal: HomeRefusal.PostClear })
        : refused;
}

/** Who may act on a piece: anyone places, where the rules then judge the
 *  light; a piece stays where it stands; the lantern's group alone takes
 *  one down, subject to the home's night lock, contents and support veto.
 *  The building kit refuses a knocked-out player `downed` before this
 *  runs. */
function checkHomeAccess(
    context: BuildAccessContext,
): boolean | BuildRefusalResult {
    //  A heal's use keeps the hands: the building kit's refusals are its
    //  own, so the heal's reads as not allowed, with the heal's line.
    const builder = findCharacter(context.world, context.player);
    if (builder && readHealInUse(builder)) return whileHealing;
    switch (context.action) {
        case BuildAction.Place:
            return true;
        case BuildAction.Retrieve:
            return staysPut;
        case BuildAction.Move:
            //  A move is a turn where the piece stands, the home's members'
            //  alone, outside its night (`judgeTurn`).
            return context.entity
                ? (findHomeTurnRefusal(
                      context.world,
                      context.player,
                      context.entity,
                  ) ?? true)
                : staysPut;
        default: {
            //  Type guard: `readRemovalAccess` passes the demolished entity.
            if (!context.entity)
                return {
                    refusal: BuildRefusal.Invalid,
                    detail: TakeDownRefusalLine.NotAPiece,
                };
            //  A door comes out of its doorway through the home's take-out,
            //  which leaves the doorway and gives back the door's share.
            if (context.piece.name === HomePiece.Door)
                return doorTakeOutRefusal;
            return (
                findHomeTakeDownRefusal(
                    context.world,
                    context.player,
                    context.entity,
                ) ?? true
            );
        }
    }
}

/** The home's building: the kit's pieces on the home's lattice, judged by
 *  the home's rules on the page and the room, and paid from the bag. */
export const homeBuilding = building({
    pieces: Object.values(homePieces),
    cellSize: cellMetres,
    levelHeight: levelMetres,
    bounds,
    reach: hammerReach,
    //  No cap for each player: a home's cap, counted by its lantern, is
    //  the game's own rule, and the kit counts each home's pieces.
    scopeOf: readHomePieceScope,
    //  The valley's most, which the seats' reserve is taken from, so the
    //  kit's wall and the reserve read one number.
    maxPieces: valleyPieceMost,
    checkAccess: checkHomeAccess,
    checkPlace: (context) => {
        //  A system's move, such as a sweep's, finds every piece fixed.
        if (context.action === BuildAction.Move)
            return context.player ? judgeTurn(context) : staysPut;
        if (context.action !== BuildAction.Place) return staysPut;
        const placed = readPlacedOf(context);
        //  A player's door goes only into a standing doorway, through the
        //  home's fit (`doorFit.ts`).
        if (context.player && placed.piece === HomePiece.Door)
            return doorFitsRefusal;
        const capped =
            context.player &&
            judgeHomeCap(context.world, { player: context.player, placed });
        if (capped) return capped;
        const judged = judgeHomePiece(context.world, {
            player: context.player,
            placed,
            facing: readFacing(context.variant),
        });
        //  A player's new table stands under its home's cover, judged
        //  before the bag so the wood is gathered for a place that works.
        if (
            context.player &&
            placed.piece === HomePiece.CraftingTable &&
            (!judged || judged.refusal === HomeRefusal.TooFewMaterials) &&
            findUncoveredTable(
                context.world,
                placed,
                readPlayerId(context.player),
            )
        )
            return tableUncovered;
        return judged ? readHomeRefusal(judged) : null;
    },
    onPiecePlace: (context) => {
        const { step, player, action, piece, variant } = context;
        //  A turn costs nothing.
        if (action === BuildAction.Move) return null;
        if (action !== BuildAction.Place) return staysPut;
        if (player) {
            const row = findFacingRow(
                readHomePiece(piece.name),
                readFacing(variant),
            );
            const holder = findCharacter(step.world, player);
            if (!row || !holder || !takeCost(step, holder, row.cost)) {
                const short =
                    row && holder
                        ? findShortMaterialNeed(holder, row.cost)
                        : null;
                return {
                    refusal: Refusal.NoResource,
                    detail: short
                        ? formatMissingMaterialLine(short)
                        : homeRefusalLines[HomeRefusal.TooFewMaterials],
                };
            }
        }
        return null;
    },
    onPieceRemove: handleHomePieceRemove,
});
