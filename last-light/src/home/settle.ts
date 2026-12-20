import {
    addTrait,
    measureLength,
    readEvents,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    demolishPiece,
    listPiecesNear,
    PiecePlacedEvent,
    PieceRemovedEvent,
    PieceTrait,
} from "@spawnite/engine/building";
import { listCornerMetres, readPlacedRecord, type PlacedPiece } from "./layout";
import { LanternPieceTrait } from "../lantern/save";
import { isHomePiece } from "./pieces";
import {
    createGroundProbe,
    findHomeLantern,
    type HomePieceEntry,
} from "./rules";
import { readSupports, Support, type GroundProbe } from "./structure";

//  What a home does on the room after the building kit answered: a new
//  piece links to its lantern, and whatever stood only on a removed piece
//  falls after it, as a Rust base's upper floor drops with the wall under
//  it.

/** Links each home piece placed this step to the lantern whose land it
 *  stands on. */
export function linkPlacedPieces(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, PiecePlacedEvent)) {
        const piece = record.piece;
        const trait = piece?.get(PieceTrait);
        if (!piece || !trait || !isHomePiece(trait.piece)) continue;
        linkPieceLantern(step, piece);
    }
}

/** Links `piece`, placed, to the lantern whose land it stands on, as the
 *  lantern's save keeps it, where nothing linked it yet. */
export function linkPieceLantern(step: AuthoritativeStep, piece: Entity) {
    const trait = piece.get(PieceTrait);
    if (!trait || piece.has(LanternPieceTrait)) return;
    const placed = readPlacedRecord(trait);
    const lantern =
        placed && findPieceLantern(step.world, placed, trait.placedBy);
    if (lantern) addTrait(step, piece, LanternPieceTrait, { lantern });
}

/** The lantern whose land `placed`, built by `placedBy`, stands on, or
 *  null. */
export function findPieceLantern(
    world: World,
    placed: PlacedPiece,
    placedBy: string,
): Entity | null {
    const land = findHomeLantern(
        world,
        placed,
        placedBy === "" ? undefined : placedBy,
    );
    return land?.entity ?? null;
}

//  Each world's removals that passed a player's support veto though no
//  player made them, as the bench's churn takes a piece down, counted by
//  `readRemovedKey`: the settle passes over each as over a player's, one
//  event for each count, so two such removals at one place pass both.
const vetted = new WeakMap<World, Map<string, number>>();

/** A removed piece's name and place, as its removal event names it. */
const readRemovedKey = (record: {
    name: string;
    x: number;
    y: number;
    z: number;
    quarterTurns: number;
}) =>
    `${record.name}@${record.x},${record.y},${record.z}/${record.quarterTurns}`;

/** Marks the removal of a piece of `record`'s name and place, this step,
 *  for the settle to pass over: one that passed a player's support veto. */
export function passSettle(
    world: World,
    record: Parameters<typeof readRemovedKey>[0],
) {
    let passed = vetted.get(world);
    if (!passed) vetted.set(world, (passed = new Map()));
    const key = readRemovedKey(record);
    passed.set(key, (passed.get(key) ?? 0) + 1);
}

/** Whether `passed` holds a removal of `record`'s name and place, taking
 *  one count of it. */
function takePassed(
    passed: Map<string, number> | undefined,
    record: Parameters<typeof readRemovedKey>[0],
) {
    const key = readRemovedKey(record);
    const count = passed?.get(key) ?? 0;
    if (count === 0) return false;
    if (count === 1) passed?.delete(key);
    else passed?.set(key, count - 1);
    return true;
}

/** Metres round a piece whose neighbours are judged together: a whole home,
 *  since a lantern's land is 40 m across, so what holds a piece up is always
 *  among them. */
export const homeMetres = 45;

/** The places in metres where a piece went this step, whose neighbours
 *  may now stand on nothing. */
const fallen: [number, number][] = [];

/** Takes down each home piece left standing on nothing round any piece
 *  that went by a room path this step, again until none is left. Player
 *  take-downs already pass the support veto before removal, so they never
 *  cascade. */
export function settleHomes(step: AuthoritativeStep) {
    const world = step.world;
    fallen.length = 0;
    const passed = vetted.get(world);
    for (const { record } of readEvents(step, PieceRemovedEvent)) {
        if (record.player !== null || takePassed(passed, record)) continue;
        const placed = readPlacedRecord({ ...record, piece: record.name });
        if (placed) fallen.push(listCornerMetres(placed)[0]);
    }
    if (fallen.length === 0) return;
    const isGroundAt = createGroundProbe(world);
    //  Each point asked once a settle: the probe meets no piece, and no
    //  other solid moves between its rounds.
    const isGroundAtOnce: GroundProbe = (x, y, z) => {
        const key = `${x},${y},${z}`;
        let isGround = grounds.get(key);
        if (isGround === undefined)
            grounds.set(key, (isGround = isGroundAt(x, y, z)));
        return isGround;
    };
    //  Each round takes down what stands on nothing, until a round takes
    //  none: a fallen wall's roof, then what stood on the roof.
    try {
        for (let round = 0; round < 64 && fallen.length > 0; round++) {
            const near = listNearFallen(world, fallen);
            fallen.length = 0;
            const supports = readSupports(
                near.map(({ placed }) => placed),
                isGroundAtOnce,
            );
            near.forEach(({ entity, placed }, index) => {
                if (supports[index] !== Support.None || !entity.isAlive())
                    return;
                if (!("refusal" in demolishPiece(step, entity)))
                    fallen.push(listCornerMetres(placed)[0]);
            });
        }
    } finally {
        read.clear();
        grounds.clear();
        candidates.length = 0;
        kept.length = 0;
    }
}

/** The ground probe's answers this settle, by point. */
const grounds = new Map<string, boolean>();

/** Each piece a settle met: its placed record and first corner in metres,
 *  or null where it is stored or no home piece. A piece's record holds
 *  through a settle, so each is read once however many rounds meet it. */
const read = new Map<
    Entity,
    { placed: PlacedPiece; x: number; z: number } | null
>();
const candidates: Entity[] = [];
//  The pieces `listNearFallen` keeps, each with the first fall it stands
//  near, written in place.
const kept: { entity: Entity; placed: PlacedPiece; first: number }[] = [];

/** The fall points of a settle round in `homeMetres` squares of the
 *  ground plan, by `readSquareKey`, each square's in their order. */
const squares = new Map<string, number[]>();
const readSquareKey = (x: number, z: number) =>
    `${Math.floor(x / homeMetres)},${Math.floor(z / homeMetres)}`;

/** Each home piece a settle met: its placed record and first corner in
 *  metres, or null where it is stored or no home piece. */
function readMetPiece(entity: Entity) {
    let piece = read.get(entity);
    if (piece === undefined) {
        const record = entity.get(PieceTrait);
        const placed = record && !record.isStored && readPlacedRecord(record);
        const corner = placed && listCornerMetres(placed)[0];
        piece =
            placed && corner ? { placed, x: corner[0], z: corner[1] } : null;
        read.set(entity, piece);
    }
    return piece;
}

/** The home pieces within `homeMetres` of any of `points`, as a list of
 *  `listHomePieces`' answers for each point in turn would hold them with
 *  none twice: by the first point each stands near, then by entity id, the
 *  order `listPiecesNear` answers in. One query for each `homeMetres`
 *  square the points fall in, so a pack's 150 removals ask for their
 *  neighbours a few times, not 150, and a piece is measured only against
 *  the points of the squares round it. */
function listNearFallen(
    world: World,
    points: readonly (readonly [number, number])[],
): HomePieceEntry[] {
    squares.clear();
    points.forEach(([x, z], index) => {
        const key = readSquareKey(x, z);
        const square = squares.get(key);
        if (square) square.push(index);
        else squares.set(key, [index]);
    });
    kept.length = 0;
    const seen = new Set<Entity>();
    for (const square of squares.values()) {
        let lowX = Infinity;
        let lowZ = Infinity;
        let highX = -Infinity;
        let highZ = -Infinity;
        for (const index of square) {
            const [x, z] = points[index];
            lowX = Math.min(lowX, x);
            lowZ = Math.min(lowZ, z);
            highX = Math.max(highX, x);
            highZ = Math.max(highZ, z);
        }
        const middleX = (lowX + highX) / 2;
        const middleZ = (lowZ + highZ) / 2;
        //  Every piece within `homeMetres` of one of the square's points
        //  stands within this of their middle.
        const found = listPiecesNear(world, {
            x: middleX,
            z: middleZ,
            radius:
                homeMetres + measureLength(highX - middleX, highZ - middleZ),
            out: candidates,
        });
        for (const entity of found) {
            if (seen.has(entity)) continue;
            seen.add(entity);
            const piece = readMetPiece(entity);
            if (!piece) continue;
            const first = findFirstNear(points, piece.x, piece.z);
            if (first >= 0) kept.push({ entity, placed: piece.placed, first });
        }
        candidates.length = 0;
    }
    kept.sort((a, b) => a.first - b.first || a.entity.id() - b.entity.id());
    const near = kept.map(({ entity, placed }) => ({ entity, placed }));
    kept.length = 0;
    squares.clear();
    return near;
}

/** The first of `points` within `homeMetres` of `x`, `z`, or -1: a point
 *  that near lies in the square of `x`, `z` or one beside it. */
function findFirstNear(
    points: readonly (readonly [number, number])[],
    x: number,
    z: number,
): number {
    let first = -1;
    const squareX = Math.floor(x / homeMetres);
    const squareZ = Math.floor(z / homeMetres);
    for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
            for (const index of squares.get(
                `${squareX + dx},${squareZ + dz}`,
            ) ?? []) {
                if (first >= 0 && index >= first) break;
                const [pointX, pointZ] = points[index];
                if (measureLength(pointX - x, pointZ - z) <= homeMetres)
                    first = index;
            }
    return first;
}
