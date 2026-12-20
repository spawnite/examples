import type { Vector3Like } from "three";
import { readCellMetres, readFootprint, type PlacedPiece } from "./layout";
import { HomePiece } from "./pieces";
import { readSupport, Support, type GroundProbe } from "./structure";

/** A spot on the ground plane, such as the lantern's. */
type GroundSpot = Readonly<Pick<Vector3Like, "x" | "z">>;

//  The order a sleeping home stands in, level by level from the lowest.
//  On each level its stations stand first: each floor that holds a
//  chest, kiln or crafting table, then what it holds. Then the other
//  floors, walls, roofs, fences and gates, and the other pieces inside,
//  each nearest the lantern first. So a home held at its first 40 keeps
//  its stock and tools. Most supports
//  stand at or below what they hold, so most pieces stand on their first
//  check. Stairs held only at their top, and a floor reaching out from a
//  neighbour on its own level, can sort before their support: the kit
//  judges each piece as it stands, and one nothing holds yet waits a
//  check. `orderWake` orders a fold by what holds what, so a fold takes
//  dependants before their supports.

/** Where a piece of `piece` comes among those that can stand at once. */
export function readWakeRank(piece: HomePiece): number {
    switch (piece) {
        case HomePiece.Floor:
            return 0;
        //  A home held at its first 40 keeps its stock and tools.
        case HomePiece.Chest:
        case HomePiece.Kiln:
        case HomePiece.LargeKiln:
        case HomePiece.CraftingTable:
            return 1;
        case HomePiece.Wall:
        case HomePiece.LowWall:
        case HomePiece.Doorway:
        case HomePiece.Window:
        case HomePiece.Door:
            return 2;
        case HomePiece.Roof:
        case HomePiece.GableRoof:
        case HomePiece.GableEnd:
            return 3;
        case HomePiece.Fence:
        case HomePiece.Gate:
            return 4;
        default:
            return 5;
    }
}

const stationPieces: ReadonlySet<HomePiece> = new Set([
    HomePiece.Chest,
    HomePiece.Kiln,
    HomePiece.LargeKiln,
    HomePiece.CraftingTable,
]);

/** Where a piece sorts: its level, then its tier, then its group's
 *  distance, the group, its place in the group, and its own distance. */
interface WakeKey {
    level: number;
    tier: number;
    anchor: number;
    group: number;
    place: number;
    distance: number;
}

/** The order a sleeping home stands in, by index, as the comment at the
 *  top of this file says. A piece with no placement, such as a stored
 *  one, comes last. */
export function rankWakeOrder(
    placed: readonly (PlacedPiece | null)[],
    from: GroundSpot,
): number[] {
    const keys: WakeKey[] = placed.map((at, index) => {
        const distance = at ? readDistanceSquared(at, from) : 0;
        const rank = at ? readWakeRank(at.piece) : Infinity;
        return {
            level: at ? at.cell[1] : Infinity,
            //  A floor that holds no station stands after the stations.
            tier: rank === 0 ? 1 : rank,
            anchor: distance,
            group: index,
            place: 0,
            distance,
        };
    });
    for (const [index, at] of placed.entries()) {
        if (!at || !stationPieces.has(at.piece)) continue;
        const key = keys[index];
        const cells = readFootprint(at).cells;
        //  The floors under it, the farthest of them its group's lead.
        let lead: number | null = null;
        for (const [other, floor] of placed.entries()) {
            if (floor?.piece !== HomePiece.Floor) continue;
            if (floor.cell[1] !== at.cell[1]) continue;
            if (!isOverlapping(readFootprint(floor).cells, cells)) continue;
            keys[other].tier = 0;
            if (lead === null || keys[other].distance > keys[lead].distance)
                lead = other;
        }
        key.tier = 0;
        key.place = 1;
        if (lead !== null) {
            key.anchor = keys[lead].distance;
            key.group = lead;
        }
    }
    return keys
        .map((key, index) => ({ key, index }))
        .sort(
            ({ key: a }, { key: b }) =>
                a.level - b.level ||
                a.tier - b.tier ||
                a.anchor - b.anchor ||
                a.group - b.group ||
                a.place - b.place ||
                a.distance - b.distance,
        )
        .map(({ index }) => index);
}

function isOverlapping(
    cells: readonly (readonly [number, number])[],
    others: readonly (readonly [number, number])[],
) {
    return cells.some(([x, z]) =>
        others.some(([otherX, otherZ]) => otherX === x && otherZ === z),
    );
}

/** Squared metres from `placed`'s cell to `from` on the ground plane. */
export function readDistanceSquared(
    placed: PlacedPiece,
    from: GroundSpot,
): number {
    const dx = readCellMetres(placed.cell[0]) - from.x;
    const dz = readCellMetres(placed.cell[2]) - from.z;
    return dx * dx + dz * dz;
}

/** The order `sleeping` stands in, by index, beside `standing`, which
 *  already stand, with the ground asked through `isGroundAt`: in rounds,
 *  each holding only what the rounds before it and the standing pieces
 *  hold up, and within a round by kind and then nearest `from`. `unheld`
 *  lists those nothing here holds up, such as a piece on one that waits
 *  for a body to move. */
export function orderWake(
    sleeping: readonly PlacedPiece[],
    standing: readonly PlacedPiece[],
    isGroundAt: GroundProbe,
    from: GroundSpot,
): { order: number[]; unheld: number[] } {
    const held: { placed: PlacedPiece; support: Support }[] = standing.map(
        (placed) => ({ placed, support: Support.Held }),
    );
    const waiting = new Set(sleeping.map((_, index) => index));
    const order: number[] = [];
    while (waiting.size > 0) {
        const round: { index: number; support: Support }[] = [];
        for (const index of waiting) {
            const support = readSupport(sleeping[index], held, isGroundAt);
            if (support !== Support.None) round.push({ index, support });
        }
        if (round.length === 0) break;
        round.sort(
            (a, b) =>
                readWakeRank(sleeping[a.index].piece) -
                    readWakeRank(sleeping[b.index].piece) ||
                readDistanceSquared(sleeping[a.index], from) -
                    readDistanceSquared(sleeping[b.index], from),
        );
        for (const { index, support } of round) {
            waiting.delete(index);
            order.push(index);
            held.push({ placed: sleeping[index], support });
        }
    }
    return { order, unheld: [...waiting] };
}
