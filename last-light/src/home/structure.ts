import {
    blockCells,
    PieceKind,
    pieceShapes,
    readCellMetres,
    readFootprint,
    readLevelMetres,
    readPlacedSpan,
    readRise,
    type HomeFootprint,
    type PlacedPiece,
    type WallSpan,
} from "./layout";
import { HomePiece } from "./pieces";

//  What holds a home up, as Rust's and Valheim's building do it with
//  fewer rules: a wall stands on a floor, on the ground or on a wall below
//  that is no fence, gate or gable end; a floor or a roof rests on the
//  ground, on a storey-tall wall's top along one of its edges or its
//  middle, or reaches one block out from a floor that does; a gable roof
//  also rests on a low wall's top, since it carries no floor; stairs stand
//  on the ground or a floor under their low end, or reach a floor at their
//  top; a torch, a chest or a kiln stands on a floor or the ground.
//  Nothing new rests on a roof, while what stands on a single-slope roof
//  already stays held. Pure reads over the pieces' records, with the
//  ground asked through `isGroundAt`, so the hammer's ghost and the room
//  judge alike.

/** Whether the ground, or anything fixed that is no piece, lies at a
 *  point in metres: within a little under it, or above it where a floor
 *  sinks into a slope. */
export type GroundProbe = (x: number, y: number, z: number) => boolean;

/** How a piece is held up. */
export enum Support {
    /** Nothing holds it. */
    None = 0,
    /** A deck one block out from a held deck: it holds what stands on it,
     *  but no further deck reaches out from it. */
    Reach = 1,
    /** The ground, a wall or a floor holds it. */
    Held = 2,
}

/** Metres under a piece the ground may lie and still hold it. */
export const groundReachMetres = 0.6;

/** Metres over a piece's foot its ground probe starts, so a floor sunk
 *  into a slope still meets the ground over it: ground higher than that
 *  the probe never meets. */
export const groundProbeAboveMetres = 1.5;

/** Metres a probe point stands in from a footprint's edge. */
const probeInset = 0.3;

/** The points under `placed` the ground is looked for at, in metres. */
export function listProbePoints(
    placed: PlacedPiece,
): [number, number, number][] {
    const shape = pieceShapes[placed.piece];
    const y = readLevelMetres(placed.cell[1]);
    if (shape.kind === PieceKind.Wall) {
        const span = readPlacedSpan(placed);
        const line = readCellMetres(span.line);
        const from = readCellMetres(span.from) + probeInset;
        const to = readCellMetres(span.to) - probeInset;
        return [from, (from + to) / 2, to].map((along) =>
            span.isAlongX ? [along, y, line] : [line, y, along],
        );
    }
    const { cells } = readFootprint(placed);
    const lowX = readCellMetres(Math.min(...cells.map(([x]) => x)));
    const lowZ = readCellMetres(Math.min(...cells.map(([, z]) => z)));
    const highX = readCellMetres(Math.max(...cells.map(([x]) => x)) + 1);
    const highZ = readCellMetres(Math.max(...cells.map(([, z]) => z)) + 1);
    const middle: [number, number, number] = [
        (lowX + highX) / 2,
        y,
        (lowZ + highZ) / 2,
    ];
    if (placed.piece === HomePiece.Ramp) {
        //  Stairs meet the ground at their low end: the middle of each of
        //  its cells.
        const [riseX, riseZ] = readRise(placed.quarterTurns);
        return cells
            .filter(
                ([x, z]) =>
                    !hasCell(
                        { cells, level: 0, levels: 0 },
                        x - riseX,
                        z - riseZ,
                    ),
            )
            .map(([x, z]) => [
                readCellMetres(x) + readCellMetres(1) / 2,
                y,
                readCellMetres(z) + readCellMetres(1) / 2,
            ]);
    }
    if (shape.kind !== PieceKind.Deck) return [middle];
    return [
        middle,
        [lowX + probeInset, y, lowZ + probeInset],
        [highX - probeInset, y, lowZ + probeInset],
        [lowX + probeInset, y, highZ - probeInset],
        [highX - probeInset, y, highZ - probeInset],
    ];
}

/** Whether the ground holds `placed`. */
function isOnGround(placed: PlacedPiece, isGroundAt: GroundProbe) {
    return listProbePoints(placed).some(([x, y, z]) => isGroundAt(x, y, z));
}

function hasCell(footprint: HomeFootprint, x: number, z: number) {
    return footprint.cells.some(([cellX, cellZ]) => cellX === x && cellZ === z);
}

/** Whether `deck` covers a cell beside `span`'s line, along its span. */
function isDeckUnderWall(deck: HomeFootprint, span: WallSpan) {
    for (let along = span.from; along < span.to; along++)
        for (const side of [span.line - 1, span.line])
            if (
                span.isAlongX
                    ? hasCell(deck, along, side)
                    : hasCell(deck, side, along)
            )
                return true;
    return false;
}

/** Whether a wall's `span` meets `deck`'s edge or its middle line. */
function isWallUnderDeck(span: WallSpan, deck: HomeFootprint) {
    const xs = deck.cells.map(([x]) => x);
    const zs = deck.cells.map(([, z]) => z);
    const [lowX, highX] = [Math.min(...xs), Math.max(...xs) + 1];
    const [lowZ, highZ] = [Math.min(...zs), Math.max(...zs) + 1];
    const [lineLow, lineHigh, alongLow, alongHigh] = span.isAlongX
        ? [lowZ, highZ, lowX, highX]
        : [lowX, highX, lowZ, highZ];
    return (
        span.line >= lineLow &&
        span.line <= lineHigh &&
        span.from < alongHigh &&
        span.to > alongLow
    );
}

/** Whether `placed` is a deck to stand or build on: a gable roof's plane
 *  runs under its slopes, so nothing stands on it, and only the next gable
 *  roof along its ridge reaches from it (`isGableAlongRidge`); a
 *  single-slope roof holds what already stands on it but nothing new,
 *  where `isNew`. */
function isStandingDeck(placed: PlacedPiece, isNew = false) {
    return (
        pieceShapes[placed.piece].kind === PieceKind.Deck &&
        placed.piece !== HomePiece.GableRoof &&
        !(isNew && placed.piece === HomePiece.Roof)
    );
}

/** Whether `deck` covers every one of `cells`. */
function coversAll(
    deck: HomeFootprint,
    cells: readonly (readonly [number, number])[],
) {
    return cells.every(([x, z]) => hasCell(deck, x, z));
}

/** Whether two decks at one level share an edge: one block apart. */
function isBeside(first: HomeFootprint, second: HomeFootprint) {
    const lowOf = (deck: HomeFootprint) => [
        Math.min(...deck.cells.map(([x]) => x)),
        Math.min(...deck.cells.map(([, z]) => z)),
    ];
    const [firstX, firstZ] = lowOf(first);
    const [secondX, secondZ] = lowOf(second);
    const dx = Math.abs(firstX - secondX);
    const dz = Math.abs(firstZ - secondZ);
    return (dx === blockCells && dz === 0) || (dx === 0 && dz === blockCells);
}

/** Whether `placed` is a gable roof beside `gable` at its level, the next
 *  block along a ridge they share: a ridge runs along x at an even turn
 *  and along z at an odd one, so a row of gable roofs is one roof. */
function isGableAlongRidge(placed: PlacedPiece, gable: PlacedPiece) {
    if (
        placed.piece !== HomePiece.GableRoof ||
        placed.cell[1] !== gable.cell[1] ||
        placed.quarterTurns % 2 !== gable.quarterTurns % 2
    )
        return false;
    const lowOf = (one: PlacedPiece) => {
        const { cells } = readFootprint(one);
        return [
            Math.min(...cells.map(([x]) => x)),
            Math.min(...cells.map(([, z]) => z)),
        ];
    };
    const [placedX, placedZ] = lowOf(placed);
    const [gableX, gableZ] = lowOf(gable);
    const [along, across] =
        gable.quarterTurns % 2 === 0
            ? [placedX - gableX, placedZ - gableZ]
            : [placedZ - gableZ, placedX - gableX];
    return Math.abs(along) === blockCells && across === 0;
}

/** Whether `piece` holds no wall on its top: a gable end's top is its
 *  peak, and a fence's or a gate's is a rail that holds up nothing. */
function isNonSupportingWall(piece: HomePiece) {
    return (
        piece === HomePiece.GableEnd ||
        piece === HomePiece.Fence ||
        piece === HomePiece.Gate
    );
}

/** How `candidate` is held by `others`, each with how it is held, and the
 *  ground. `isNew` judges a piece about to be placed, which no
 *  single-slope roof holds; a piece that stands already keeps a
 *  single-slope roof's hold. */
export function readSupport(
    candidate: PlacedPiece,
    others: readonly { placed: PlacedPiece; support: Support }[],
    isGroundAt: GroundProbe,
    { isNew = false }: { isNew?: boolean } = {},
): Support {
    const isDeckOf = (placed: PlacedPiece) => isStandingDeck(placed, isNew);
    const shape = pieceShapes[candidate.piece];
    const level = candidate.cell[1];
    if (shape.kind === PieceKind.Deck) {
        const deck = readFootprint(candidate);
        //  A roof needs walls: the ground never holds one.
        const isRoof =
            candidate.piece === HomePiece.Roof ||
            candidate.piece === HomePiece.GableRoof;
        if (!isRoof && isOnGround(candidate, isGroundAt)) return Support.Held;
        for (const { placed, support } of others) {
            if (support === Support.None) continue;
            const below = pieceShapes[placed.piece];
            if (
                below.kind === PieceKind.Wall &&
                (below.isLoadBearing ||
                    (candidate.piece === HomePiece.GableRoof &&
                        placed.piece === HomePiece.LowWall)) &&
                placed.cell[1] + below.levels === level &&
                isWallUnderDeck(readPlacedSpan(placed), deck)
            )
                return Support.Held;
        }
        for (const { placed, support } of others)
            if (
                support === Support.Held &&
                isDeckOf(placed) &&
                placed.cell[1] === level &&
                isBeside(readFootprint(placed), deck)
            )
                return Support.Reach;
        if (candidate.piece === HomePiece.GableRoof)
            for (const { placed, support } of others)
                if (
                    support === Support.Held &&
                    isGableAlongRidge(placed, candidate)
                )
                    return Support.Reach;
        return Support.None;
    }
    if (shape.kind === PieceKind.Wall) {
        const span = readPlacedSpan(candidate);
        if (isOnGround(candidate, isGroundAt)) return Support.Held;
        for (const { placed, support } of others) {
            if (support === Support.None) continue;
            const other = pieceShapes[placed.piece];
            if (
                isDeckOf(placed) &&
                placed.cell[1] === level &&
                isDeckUnderWall(readFootprint(placed), span)
            )
                return Support.Held;
            if (
                other.kind !== PieceKind.Wall ||
                isNonSupportingWall(placed.piece)
            )
                continue;
            const below = readPlacedSpan(placed);
            if (
                below.isAlongX === span.isAlongX &&
                below.line === span.line &&
                below.level + below.levels === level &&
                below.from < span.to &&
                below.to > span.from
            )
                return Support.Held;
        }
        return Support.None;
    }
    const footprint = readFootprint(candidate);
    //  New stairs: the ground or a deck under every cell of their low end,
    //  or a deck at their top over every cell past their high end. A deck
    //  or ground that meets only part of an end holds nothing. Stairs that
    //  stand already keep the hold they were placed on: any ground under
    //  their low end, or a deck at their top over any cell past it.
    if (candidate.piece === HomePiece.Ramp) {
        const [riseX, riseZ] = readRise(candidate.quarterTurns);
        const beyond = footprint.cells
            .map(([x, z]) => [x + riseX, z + riseZ] as const)
            .filter(([x, z]) => !hasCell(footprint, x, z));
        const lowEnd = footprint.cells.filter(
            ([x, z]) => !hasCell(footprint, x - riseX, z - riseZ),
        );
        const isGrounded = isNew
            ? listProbePoints(candidate).every(([x, y, z]) =>
                  isGroundAt(x, y, z),
              )
            : isOnGround(candidate, isGroundAt);
        if (isGrounded) return Support.Held;
        for (const { placed, support } of others) {
            if (support === Support.None || !isDeckOf(placed)) continue;
            const deck = readFootprint(placed);
            const isTop = placed.cell[1] === level + footprint.levels;
            if (
                (placed.cell[1] === level && coversAll(deck, lowEnd)) ||
                (isTop && coversAll(deck, beyond)) ||
                (!isNew &&
                    isTop &&
                    beyond.some(([x, z]) => hasCell(deck, x, z)))
            )
                return Support.Held;
        }
        return Support.None;
    }
    if (isOnGround(candidate, isGroundAt)) return Support.Held;
    for (const { placed, support } of others)
        if (
            support !== Support.None &&
            isDeckOf(placed) &&
            placed.cell[1] === level &&
            footprint.cells.some(([x, z]) =>
                hasCell(readFootprint(placed), x, z),
            )
        )
            return Support.Held;
    return Support.None;
}

/** Whether a turn of `piece` where it stands is judged as a new one's
 *  placement. Stairs meet the ground and decks at new ends when turned, so
 *  their ends are judged as new stairs' ends. Any other piece keeps its
 *  contacts, and the rules it stands by. */
export function isTurnJudgedAsNew(piece: HomePiece) {
    return piece === HomePiece.Ramp;
}

/** How `turned`, a standing piece turned where it stands, is held by
 *  `held` and the ground, by the rules `isTurnJudgedAsNew` picks. */
export function readTurnedSupport(
    turned: PlacedPiece,
    held: readonly { placed: PlacedPiece; support: Support }[],
    isGroundAt: GroundProbe,
): Support {
    return readSupport(turned, held, isGroundAt, {
        isNew: isTurnJudgedAsNew(turned.piece),
    });
}

/** A piece's box on the ground plan in cells: low x, low z, high x and
 *  high z. A wall's box is its span along its line. */
function readPlanBox(placed: PlacedPiece): [number, number, number, number] {
    if (pieceShapes[placed.piece].kind === PieceKind.Wall) {
        const { isAlongX, line, from, to } = readPlacedSpan(placed);
        return isAlongX ? [from, line, to, line] : [line, from, line, to];
    }
    const { cells } = readFootprint(placed);
    const xs = cells.map(([x]) => x);
    const zs = cells.map(([, z]) => z);
    return [
        Math.min(...xs),
        Math.min(...zs),
        Math.max(...xs) + 1,
        Math.max(...zs) + 1,
    ];
}

/** Cells a bucket of `listHolders` spans along each axis. */
const bucketCells = 2 * blockCells;

/** The buckets `[lowX, lowZ, highX, highZ]` reaches at `level`, by key. */
function listBucketKeys(
    [lowX, lowZ, highX, highZ]: readonly number[],
    level: number,
) {
    const keys: string[] = [];
    for (
        let x = Math.floor(lowX / bucketCells);
        x <= Math.floor(highX / bucketCells);
        x++
    )
        for (
            let z = Math.floor(lowZ / bucketCells);
            z <= Math.floor(highZ / bucketCells);
            z++
        )
            keys.push(`${x},${z},${level}`);
    return keys;
}

/** For each of `rows`, the rows that could hold it, in their order. Each
 *  rule of `readSupport` holds on one matching other, which meets or
 *  overlaps the row's box or reaches a block from it, and stands at the
 *  row's level, tops out at it, or, for stairs, stands at their top. Only
 *  rows bucketed there are listed, so a row judged against its list reads
 *  as against every row. */
function listHolders<Row extends { placed: PlacedPiece }>(
    rows: readonly Row[],
): Row[][] {
    const boxes = rows.map((row) => readPlanBox(row.placed));
    const buckets = new Map<string, number[]>();
    boxes.forEach(([lowX, lowZ, highX, highZ], index) => {
        const reach = [
            lowX - blockCells,
            lowZ - blockCells,
            highX + blockCells,
            highZ + blockCells,
        ];
        const { cell, piece } = rows[index].placed;
        const top = cell[1] + pieceShapes[piece].levels;
        for (const level of [cell[1], top])
            for (const key of listBucketKeys(reach, level)) {
                const bucket = buckets.get(key);
                if (bucket) bucket.push(index);
                else buckets.set(key, [index]);
            }
    });
    return rows.map((row, index) => {
        const { cell, piece } = row.placed;
        const levels = [cell[1]];
        if (piece === HomePiece.Ramp)
            levels.push(cell[1] + pieceShapes[piece].levels);
        const near = new Set<number>();
        for (const level of levels)
            for (const key of listBucketKeys(boxes[index], level))
                for (const other of buckets.get(key) ?? []) near.add(other);
        return [...near]
            .sort((first, second) => first - second)
            .map((other) => rows[other]);
    });
}

/** How each of `pieces` is held, in their order: from the ground up,
 *  until nothing changes. What a removal reads to find what falls. */
export function readSupports(
    pieces: readonly PlacedPiece[],
    isGroundAt: GroundProbe,
): Support[] {
    //  The ground asked once a piece, before the rounds.
    const rows = pieces.map((placed) => {
        const isGrounded = isOnGround(placed, isGroundAt);
        return {
            placed,
            support: Support.None,
            isGroundAt: () => isGrounded,
        };
    });
    //  A row's list holds the row itself, which no rule matches to its
    //  own place.
    const holders = listHolders(rows);
    let isChanged = true;
    while (isChanged) {
        isChanged = false;
        rows.forEach((row, index) => {
            if (row.support === Support.Held) return;
            const support = readSupport(
                row.placed,
                holders[index],
                row.isGroundAt,
            );
            if (support > row.support) {
                row.support = support;
                isChanged = true;
            }
        });
    }
    return rows.map(({ support }) => support);
}

/** How each of `near` holds, for judging `candidate` against pieces that
 *  already stand: each stands, so it is held, but a deck beside a deck
 *  candidate is held only where the ground or a wall holds it, and else
 *  only reaches, so no floor reaches out from a floor that reaches. Asks
 *  the ground of those few decks alone, so a ghost judges it each frame. */
export function readStandingSupports(
    candidate: PlacedPiece,
    near: readonly PlacedPiece[],
    isGroundAt: GroundProbe,
): { placed: PlacedPiece; support: Support }[] {
    const isDeck = pieceShapes[candidate.piece].kind === PieceKind.Deck;
    const deck = isDeck ? readFootprint(candidate) : null;
    const walls = near
        .filter((placed) => pieceShapes[placed.piece].kind === PieceKind.Wall)
        .map((placed) => ({ placed, support: Support.Held }));
    return near.map((placed) => {
        if (
            !deck ||
            pieceShapes[placed.piece].kind !== PieceKind.Deck ||
            placed.cell[1] !== candidate.cell[1] ||
            !isBeside(readFootprint(placed), deck)
        )
            return { placed, support: Support.Held };
        const direct = readSupport(placed, walls, isGroundAt);
        return {
            placed,
            support: direct === Support.Held ? Support.Held : Support.Reach,
        };
    });
}
