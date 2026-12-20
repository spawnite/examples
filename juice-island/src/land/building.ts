import {
    createQuery,
    createScoreId,
    definePlugin,
    defineSystem,
    destroy,
    Phase,
    readEach,
    readHeldWorld,
    readTrait,
    Refusal,
    reportSystemFailure,
    setTrait,
    submitScore,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    BuildAction,
    BuildAreaAccess,
    BuildAreaTrait,
    building,
    BuildRefusal,
    definePiece,
    PieceTrait,
    readBuildAccess,
    movePiece,
    PieceStorage,
    storePiece,
    spawnBuildArea,
    type BuildAccessContext,
    type Cell,
} from "@spawnite/engine/building";
import type { Vector3 } from "three";
import { isPlotOpen, plotPurchases } from "../juice/chain";
import { readJuicery, TreasuryTrait } from "../juice/stations";
import { isFeatureOpen } from "../juice/upgrades";
import { findTreasury } from "../juice/treasury";
import { IslandAction, writeIslandLog } from "../records/islandRecord";
import { findOpeningLevel, IslandFeature } from "./levels";
import {
    bookShelfZone,
    counterZone,
    expansionLand,
    isInZone,
    paths,
    pavilion,
    trailFootprint,
    workZones,
    type Zone,
} from "./layout";
import { leaderboards } from "../leaderboards";
import { islandSettings } from "../records/save";

//  The island's decoration through the engine's building kit, on a one
//  metre grid: a piece stands on the ground wherever it rises, never in a
//  working place, on the expansion land, on a path or in the sea. Those are closed
//  areas, which the build tool draws while the player builds, matched to
//  the layout each time a room opens the island.
//  The owner and members place, turn, move, store and take out, from the
//  island's one storage. A visitor places a new piece only on a public
//  island whose settings let visitors build, and moves, stores or takes
//  out none, so what stands stays. Nothing is demolished, so nothing
//  placed is lost.

/** The island's palm, the one decoration today. Its model is the palm's
 *  file turned half a turn at its root, which the kit's own half turn to
 *  face -z brings back, so a placed palm leans the way it always has. */
export const palm = definePiece("palm", {
    model: "palm-piece",
    height: 7,
    grounded: true,
});

/** Coins a palm costs the treasury, the low end of the 40 to
 *  400 a decoration costs, paid as it is set down. */
export const palmPrice = 40;

/** The catalog, in the order the shop's Decor tab shows it. */
export const decorations = [palm];

/** What the player reads where a ghost stands on a working place, the
 *  expansion land or a path, or in the sea. */
export const workingPlaceLine =
    "Keep the plots, groves, presses, dock and paths clear";
export const seaLine = "Not in the sea";
/** What the player reads where the island's level does not open
 *  decoration yet. */
const decorLevelLine = `Decoration opens at level ${findOpeningLevel(IslandFeature.Island)}`;

const areaQuery = createQuery(BuildAreaTrait, TransformTrait);
const pieceQuery = createQuery(PieceTrait);

/** The zones closed to building, in the layout's order: the working
 *  places, the expansion land, the paths and the mangrove trail. A plot for
 *  sale is open ground until the island buys it. */
const closedZones: Zone[] = [
    ...workZones,
    ...expansionLand,
    ...paths,
    ...trailFootprint,
];
/** Which of `closedZones` a closed area already stands on, this step. */
const isZoneClosed: boolean[] = closedZones.map(() => false);

/** The index of the closed zone an area stands on, or -1. */
function findClosedZone(
    { x, z }: Pick<Vector3, "x" | "z">,
    size: readonly number[],
) {
    let zone = 0;
    for (const { centre, size: zoneSize } of closedZones) {
        if (
            Math.abs(centre[0] - x) < 1e-6 &&
            Math.abs(centre[1] - z) < 1e-6 &&
            Math.abs(zoneSize[0] - size[0]) < 1e-6 &&
            Math.abs(zoneSize[1] - size[1]) < 1e-6
        )
            return zone;
        zone++;
    }
    return -1;
}

/** Closes the working places and the paths to building, and keeps the
 *  island's closed areas on the layout: an area the island closed that the
 *  layout no longer has goes, and a place the layout adds closes, so an
 *  island made before a layout change opens on the new one. */
function closeWorkingPlaces(step: AuthoritativeStep) {
    const juicery = readJuicery(step.world);
    isZoneClosed.fill(false);
    readEach(step.world, areaQuery, ([area, transform], entity) => {
        if (area.access !== BuildAreaAccess.Closed || area.owner !== null)
            return;
        const zone = area.shape.size
            ? findClosedZone(transform.position, area.shape.size)
            : -1;
        if (
            zone === -1 ||
            isZoneClosed[zone] ||
            !isPlotOpen(juicery, closedZones[zone])
        )
            destroy(step, entity);
        else isZoneClosed[zone] = true;
    });
    closedZones.forEach((closed, zone) => {
        if (isZoneClosed[zone] || !isPlotOpen(juicery, closed)) return;
        const { centre, size } = closed;
        //  A palm on the expansion land stays until someone lifts it out, but
        //  none may stand through the pavilion's deck, the book's shelf, the
        //  counter's stall or a plot the island just bought.
        if (
            closed === pavilion ||
            closed === bookShelfZone ||
            closed === counterZone ||
            plotPurchases.has(closed)
        )
            movePiecesOut(step, closed);
        spawnBuildArea(step, {
            position: [centre[0], 0, centre[1]],
            shape: { size },
            access: BuildAreaAccess.Closed,
            owner: null,
            guests: [],
        });
    });
}

/** The most cells out from a zone's edge a piece is moved to. */
const mostMoveCells = 8;

/** Moves each piece standing in `zone` to the nearest free cell outside
 *  it, as the layout closes it: a palm placed on the sand the beach
 *  pavilion now stands on. One with no free cell near goes into the
 *  island's storage, so a placed piece is never lost. */
function movePiecesOut(step: AuthoritativeStep, zone: Zone) {
    stranded.length = 0;
    readEach(step.world, pieceQuery, ([piece], entity) => {
        if (!piece.isStored && isInZone(zone, piece.x, piece.z))
            stranded.push(entity);
    });
    for (const entity of stranded) {
        const piece = readTrait(entity, PieceTrait)!;
        const cells = listCellsAround(zone).sort(
            (a, b) =>
                Math.hypot(a[0] - piece.x, a[2] - piece.z) -
                Math.hypot(b[0] - piece.x, b[2] - piece.z),
        );
        const isMoved = cells.some(
            (cell) =>
                movePiece(step, entity, {
                    cell,
                    quarterTurns: piece.quarterTurns,
                }).entity !== undefined,
        );
        if (isMoved) continue;
        const stored = storePiece(step, entity);
        if (stored.refusal)
            reportSystemFailure(step.world, {
                message: `juice-island: a ${piece.piece} in a closing zone found no free cell and was not stored (${stored.refusal}), so it stands in the zone.`,
                key: "juice-island-stranded-piece",
            });
    }
}

/** The pieces a closing zone moves out, gathered before any moves. */
const stranded: Entity[] = [];

/** The whole cells within `mostMoveCells` of `zone`, outside every closed
 *  zone: the system's move skips the access check that keeps a player's
 *  piece off them. */
function listCellsAround({ centre, size }: Zone): Cell[] {
    const cells: Cell[] = [];
    const halfX = size[0] / 2 + mostMoveCells;
    const halfZ = size[1] / 2 + mostMoveCells;
    for (let x = Math.ceil(centre[0] - halfX); x <= centre[0] + halfX; x++)
        for (let z = Math.ceil(centre[1] - halfZ); z <= centre[1] + halfZ; z++)
            if (!closedZones.some((zone) => isInZone(zone, x, z, 0.5)))
                cells.push([x, 0, z]);
    return cells;
}

export const workingPlaces = definePlugin(() => ({
    name: "working-places",
    systems: [
        defineSystem({
            name: "close",
            phase: Phase.Rules,
            run: closeWorkingPlaces,
        }),
    ],
}))();

/** Whether visitors build in the world the room holds: they do unless
 *  its settings say not. */
export function isVisitorBuilding(world: World) {
    const parsed = islandSettings.safeParse(readHeldWorld(world)?.settings);
    return !parsed.success || parsed.data.visitorsBuild !== false;
}

function isClosedArea(area: Entity) {
    return area.get(BuildAreaTrait)?.access === BuildAreaAccess.Closed;
}

/** The kit's access, with the island's line on a closed area, and a
 *  visitor's new piece on a public island that lets them. A closed area
 *  keeps its ground clear, so it refuses a piece set down in it, and a
 *  piece lifted out of one, such as a palm that stood there before the
 *  area did, is judged as on open ground. */
function checkAccess(context: BuildAccessContext) {
    const { action, areas } = context;
    if (action === BuildAction.Demolish) return false;
    const isAdding =
        action === BuildAction.Place || action === BuildAction.Retrieve;
    if (
        isAdding &&
        !isFeatureOpen(readJuicery(context.world), IslandFeature.Island)
    )
        return { refusal: BuildRefusal.NotAllowed, detail: decorLevelLine };
    if (isAdding && areas.some(isClosedArea))
        return { refusal: BuildRefusal.NotAllowed, detail: workingPlaceLine };
    const openAreas = isAdding
        ? areas
        : areas.filter((area) => !isClosedArea(area));
    if (
        readBuildAccess({
            ...context,
            areas: openAreas,
            isOutsideAny:
                context.isOutsideAny || openAreas.length < areas.length,
        })
    )
        return true;
    return (
        action === BuildAction.Place &&
        readHeldWorld(context.world)?.isCreatorOwned === true &&
        isVisitorBuilding(context.world)
    );
}

export const decoration = building({
    pieces: decorations,
    cellSize: 1,
    //  One storage every builder of the island shares; Store and Take out
    //  are free.
    storage: PieceStorage.World,
    checkAccess,
    checkPlace: ({ cells }) => {
        //  A grounded piece's level is the ground's, so a level below the
        //  sea's at 0 is the sea bed.
        if (cells.some(([, level]) => level < 0))
            return { refusal: BuildRefusal.Invalid, detail: seaLine };
        return null;
    },
    onPieceRemove: ({ step, player, action, piece }) => {
        //  A system's store, such as a palm a closing zone could not move,
        //  is nobody's to log.
        if (player && action === BuildAction.Store)
            writeIslandLog(step, step.world, {
                player,
                action: IslandAction.Stored,
                thing: piece.name,
            });
        return null;
    },
    onPiecePlace: ({ step, player, action, piece }) => {
        if (action !== BuildAction.Place) {
            if (player)
                writeIslandLog(step, step.world, {
                    player,
                    action: IslandAction.Moved,
                    thing: piece.name,
                });
            return null;
        }
        //  A new piece is bought from the treasury as it is set down; a
        //  move or a piece taken back from storage costs nothing. The
        //  access already keeps a visitor's pieces to a public island,
        //  whose treasury a visitor spends.
        const treasury = findTreasury(step.world);
        const coins = treasury && readTrait(treasury, TreasuryTrait)?.coins;
        if (!treasury || coins === undefined || coins < palmPrice)
            return { refusal: Refusal.NoResource };
        setTrait(step, treasury, TreasuryTrait, { coins: coins - palmPrice });
        if (player) {
            submitScore(step, leaderboards.decorationsPlaced, player, {
                delta: 1,
                id: createScoreId(step),
            });
            writeIslandLog(step, step.world, {
                player,
                action: IslandAction.Placed,
                thing: piece.name,
            });
        }
        return null;
    },
});
