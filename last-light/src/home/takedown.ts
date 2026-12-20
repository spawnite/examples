import {
    defineEvent,
    emitEvent,
    findCharacter,
    findGroundHeight,
    readPlayerId,
    readUnixSeconds,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    BuildAction,
    BuildRefusal,
    demolishPiece,
    findRemoveRefusal,
    PieceTrait,
    type BuildRefusalReason,
    type BuildRefusalResult,
    type RemoveContext,
} from "@spawnite/engine/building";
import { addItem, findItem, StorageTrait } from "@spawnite/engine/inventory";
import { layChunks, type ChunkPlace } from "../gathering/chunks";
import { emitItemsTaken, TakeSource } from "../gathering/gather";
import { materialStack } from "../gathering/resources";
import { readChestStacks } from "./chest";
import { emptyKilnQueue, readKilnStacks } from "./kiln";
import { emptyTableOrders } from "./tableWork";
import {
    listCornerMetres,
    PieceKind,
    pieceShapes,
    type PlacedPiece,
} from "./layout";
import {
    findFacingRow,
    HomePiece,
    Material,
    readPieceFacing,
    type Cost,
} from "./pieces";
import {
    formatRefundLine,
    readHomeRefusalLine,
    TakeDownRefusalLine,
    TurnRefusalLine,
} from "./refusals";
import { isFootingTooDeep, isOnWalls, isTerrainHolding } from "./footing";
import {
    createGroundHoldProbe,
    createGroundProbe,
    GroundHold,
    isHeldByScenery,
    findHomeLantern,
    listHomePieces,
    readFloorGroundHeights,
    readPlacedFromEntity,
} from "./rules";
import { homeMetres, passSettle } from "./settle";
import {
    isTurnJudgedAsNew,
    listProbePoints,
    readSupport,
    readTurnedSupport,
    Support,
    type GroundProbe,
} from "./structure";
import { isFuelPausedByNight } from "../night/siege";
import {
    ChestTrait,
    HomeGoneTrait,
    HomeHeldTrait,
    HomeLoadedTrait,
    TableRecordTrait,
    TableWorkTrait,
    KilnRecordTrait,
    KilnTrait,
} from "./traits";

//  Home piece take-downs: full refund to bag with persisted, expiring overflow
//  chunks at the player's feet, support-graph veto, station contents refusal,
//  and the single night edit-lock seam.

/** Horizontal metres within which one home piece can directly support another
 *  (a 4 m block beside another 4 m block is at most 8 m corner to corner). */
const directSupportMetres = 10;

/** Emitted to a player when part of a take-down refund could not fit in
 *  their bag and dropped at their feet as loot chunks. */
export const RefundDroppedEvent = defineEvent("homeRefundDropped");

/** Who asks to take down which standing piece. */
export interface TakeDownRequest {
    player: PlayerEntity;
    entity: Entity;
}

/** What taking down an aimed piece returns to the player. */
export interface TakeDownAllowed {
    canTakeDown: true;
    /** Full cost returned to the bag (overflow drops at the player's feet). */
    refund: Cost;
    /** Short formatted refund for callers showing the refund on aim, such as
     *  `"+3 Wood"`. */
    refundLine: string;
    refusal?: never;
    detail?: never;
    heldCount?: never;
}

/** Why a player cannot take down an aimed piece. */
export interface TakeDownRefused {
    canTakeDown: false;
    refusal: BuildRefusalReason;
    /** One short line in words for the player. */
    detail: string;
    /** Number of other standing pieces that would lose support, when
     *  refused because the piece holds something up. */
    heldCount?: number;
    refund?: never;
    refundLine?: never;
}

/** Answer of `readTakeDown`: either what comes back, or why it cannot come
 *  down. */
export type TakeDownResult = TakeDownAllowed | TakeDownRefused;

/** What `findHomeTakeDownRefusal` returns when a take-down is refused. */
export interface HomeTakeDownRefusal extends BuildRefusalResult {
    /** Number of other standing pieces that would lose support. */
    heldCount?: number;
}

/** Options for `refundMaterialsToBagOrLoot`. */
export interface RefundMaterialsOptions {
    player: PlayerEntity;
    character: Entity | null;
    cost: Cost;
    fallbackPosition?: { x: number; y: number; z: number } | null;
    /** Where the piece stood: what reaches the bag rises from here as the
     *  bag's gain line. */
    at?: { x: number; y: number; z: number } | null;
}

/** Whether `lantern`'s home is locked against player building edits while its
 *  night runs, from the bell's admission to the night's settlement. */
export function isHomeEditLockedForNight(
    world: World,
    lantern: Entity,
): boolean {
    return isFuelPausedByNight(world, lantern);
}

/** Whether a chest, a kiln or a crafting table holds any item in storage,
 *  any queued burn or any order.
 *  Reads live authoritative traits first when present, and falls back to the
 *  replicated `HomeLoadedTrait` tag on pages viewing a closed station. */
export function hasStationContents(entity: Entity): boolean {
    const piece = entity.get(PieceTrait)?.piece;
    const isKiln =
        entity.has(KilnTrait) ||
        entity.has(KilnRecordTrait) ||
        piece === HomePiece.Kiln ||
        piece === HomePiece.LargeKiln;
    if (isKiln) {
        if ((entity.get(KilnTrait)?.queue.length ?? 0) > 0) return true;
        if ((entity.get(KilnRecordTrait)?.queue.length ?? 0) > 0) return true;
        if (entity.has(StorageTrait))
            return (
                entity
                    .get(StorageTrait)
                    ?.stacks.some((stack) => stack !== null) ?? false
            );
        if (entity.has(KilnRecordTrait))
            return readKilnStacks(entity).some((stack) => stack !== null);
        return entity.has(HomeLoadedTrait);
    }
    //  A table reads its record first, as a kiln does: one just restored
    //  or woken has its record and work before the room gives it storage.
    const work = entity.get(TableWorkTrait);
    if ((work?.orders.length ?? 0) > 0 || (work?.ready.length ?? 0) > 0)
        return true;
    const table = entity.get(TableRecordTrait);
    if (table && table.orders.length > 0) return true;
    if (table && !entity.has(StorageTrait))
        return table.stacks.some((stack) => stack !== null);
    if (entity.has(StorageTrait))
        return (
            entity.get(StorageTrait)?.stacks.some((stack) => stack !== null) ??
            false
        );
    if (entity.has(ChestTrait))
        return (
            readChestStacks(entity)?.some((stack) => stack !== null) ?? false
        );
    return entity.has(HomeLoadedTrait);
}

/** Whether `piece` can ever hold another piece up under `structure.ts`'s
 *  rules. A gable roof holds the gable roof beside it along its ridge. */
function canHoldAnyPiece(piece: HomePiece): boolean {
    const shape = pieceShapes[piece];
    if (shape.kind !== PieceKind.Deck && shape.kind !== PieceKind.Wall)
        return false;
    if (
        piece === HomePiece.GableEnd ||
        piece === HomePiece.Fence ||
        piece === HomePiece.Gate
    )
        return false;
    return true;
}

/** Whether `placed` can ever rest directly on the ground under `structure.ts`. */
function canRestOnGround(piece: HomePiece): boolean {
    return piece !== HomePiece.Roof && piece !== HomePiece.GableRoof;
}

const neverGround: GroundProbe = () => false;

/** Whether `other` can directly receive support from `supporter` (assuming
 *  `supporter` is `Support.Held`). */
function couldDirectlyDependOn(
    other: PlacedPiece,
    supporter: PlacedPiece,
): boolean {
    const supShape = pieceShapes[supporter.piece];
    const supLevel = supporter.cell[1];
    const otherLevel = other.cell[1];
    if (supShape.kind === PieceKind.Wall) {
        if (otherLevel !== supLevel + supShape.levels) return false;
    } else if (supShape.kind === PieceKind.Deck) {
        const isRampBelow =
            other.piece === HomePiece.Ramp &&
            otherLevel + pieceShapes[HomePiece.Ramp].levels === supLevel;
        if (otherLevel !== supLevel && !isRampBelow) return false;
    } else {
        return false;
    }
    const [ox, oz] = listCornerMetres(other)[0];
    const [sx, sz] = listCornerMetres(supporter)[0];
    if (
        Math.abs(ox - sx) > directSupportMetres ||
        Math.abs(oz - sz) > directSupportMetres
    )
        return false;
    return (
        readSupport(
            other,
            [{ placed: supporter, support: Support.Held }],
            neverGround,
        ) !== Support.None
    );
}

interface SupportNode {
    placed: PlacedPiece;
    cornerX: number;
    cornerZ: number;
}

interface EntryFingerprint {
    entity: Entity;
    piece: HomePiece;
    x: number;
    y: number;
    z: number;
    quarterTurns: number;
}

interface CachedSupportTopology {
    entries: readonly EntryFingerprint[];
    nodes: readonly SupportNode[];
    supporters: readonly (readonly number[])[];
    dependents: readonly (readonly number[])[];
}

/** Per-world cache of the derived piece topology (`supporters` and `dependents`
 *  adjacency lists) for the last queried home piece set. Holds pure piece
 *  geometry only and zero physics state: every call probes groundedness fresh
 *  and lazily against current physics colliders on both pages and the room. */
const supportTopologyCache = new WeakMap<World, CachedSupportTopology>();

/** Maximum local affected cone size solved locally before falling back to a
 *  full-neighbourhood solve. */
const maxLocalAffected = 48;

/** Spatial cell key for 2D bucketed neighbour lookup on one level or wall-top. */
function spatialBucketKey(level: number, cellX: number, cellZ: number): string {
    return `${level}:${cellX}:${cellZ}`;
}

/** Creates a fresh, per-call lazy ground probe over `nodes` that casts physics
 *  rays only for nodes actually visited and memoizes both per-node and
 *  per-coordinate hits within the single call. */
function createLazyGroundProbe(
    world: World,
    nodes: readonly SupportNode[],
    supporters: readonly (readonly number[])[],
): (index: number) => boolean {
    const rawProbe = createGroundHoldProbe(world);
    const probeCache = new Map<string, GroundHold>();
    const cachedProbe = (x: number, y: number, z: number) => {
        const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
        const hit = probeCache.get(key);
        if (hit !== undefined) return hit;
        const next = rawProbe(x, y, z);
        probeCache.set(key, next);
        return next;
    };
    const memo = new Int8Array(nodes.length).fill(-1);
    return (index: number) => {
        const seen = memo[index];
        if (seen !== -1) return seen === 1;
        const { placed } = nodes[index];
        //  A floor on walls skipped the footing rule when it was placed:
        //  where only the terrain holds it, on a footing past the deepest,
        //  the ground holds it not, so the walls stay until it comes down.
        //  A floor the ground alone holds keeps that hold, a saved one
        //  included, and so does one a rock of its own holds.
        const grounded =
            canRestOnGround(placed.piece) &&
            listProbePoints(placed).some(
                ([x, y, z]) => cachedProbe(x, y, z) !== GroundHold.None,
            ) &&
            !(
                placed.piece === HomePiece.Floor &&
                isOnWalls(
                    placed,
                    supporters[index].map((other) => nodes[other].placed),
                ) &&
                isTerrainHolding(placed, (x, z) =>
                    findGroundHeight(world, { x, z }),
                ) &&
                isFootingTooDeep(
                    placed,
                    readFloorGroundHeights(world, placed),
                ) &&
                !isHeldByScenery(world, placed, cachedProbe)
            );
        memo[index] = grounded ? 1 : 0;
        return grounded;
    };
}

/** Pre-collects exact direct `supporters` and reverse `dependents` lists for
 *  every node using 3D spatial buckets keyed by `(level, cellX, cellZ)` and
 *  `(wallTop, cellX, cellZ)`, checking only the 3x3 horizontal cells within
 *  `directSupportMetres`. */
function buildSupportGraph(nodes: readonly SupportNode[]): {
    supporters: number[][];
    dependents: number[][];
} {
    const byLevelCell = new Map<string, number[]>();
    const byWallTopCell = new Map<string, number[]>();
    for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index];
        const level = node.placed.cell[1];
        const cellX = Math.floor(node.cornerX / directSupportMetres);
        const cellZ = Math.floor(node.cornerZ / directSupportMetres);
        const levelKey = spatialBucketKey(level, cellX, cellZ);
        let levelBucket = byLevelCell.get(levelKey);
        if (!levelBucket) {
            levelBucket = [];
            byLevelCell.set(levelKey, levelBucket);
        }
        levelBucket.push(index);

        const shape = pieceShapes[node.placed.piece];
        if (shape.kind === PieceKind.Wall) {
            const topKey = spatialBucketKey(level + shape.levels, cellX, cellZ);
            let topBucket = byWallTopCell.get(topKey);
            if (!topBucket) {
                topBucket = [];
                byWallTopCell.set(topKey, topBucket);
            }
            topBucket.push(index);
        }
    }

    const supporters: number[][] = Array.from(
        { length: nodes.length },
        () => [],
    );
    const dependents: number[][] = Array.from(
        { length: nodes.length },
        () => [],
    );
    for (let index = 0; index < nodes.length; index++) {
        const row = nodes[index];
        const shape = pieceShapes[row.placed.piece];
        const level = row.placed.cell[1];
        const cellX = Math.floor(row.cornerX / directSupportMetres);
        const cellZ = Math.floor(row.cornerZ / directSupportMetres);
        const near = supporters[index];
        const addFrom = (map: Map<string, number[]>, targetLevel: number) => {
            for (let dx = -1; dx <= 1; dx++)
                for (let dz = -1; dz <= 1; dz++) {
                    const bucket = map.get(
                        spatialBucketKey(targetLevel, cellX + dx, cellZ + dz),
                    );
                    if (!bucket) continue;
                    for (const otherIndex of bucket) {
                        if (otherIndex === index) continue;
                        const other = nodes[otherIndex];
                        if (
                            Math.abs(other.cornerX - row.cornerX) <=
                                directSupportMetres &&
                            Math.abs(other.cornerZ - row.cornerZ) <=
                                directSupportMetres &&
                            couldDirectlyDependOn(row.placed, other.placed)
                        ) {
                            near.push(otherIndex);
                            dependents[otherIndex].push(index);
                        }
                    }
                }
        };
        if (shape.kind === PieceKind.Deck || shape.kind === PieceKind.Wall) {
            //  Add walls below first so depth-first support proofs walk
            //  straight down load-bearing columns to ground before scanning
            //  sideways decks.
            addFrom(byWallTopCell, level);
            addFrom(byLevelCell, level);
        } else if (row.placed.piece === HomePiece.Ramp) {
            addFrom(byLevelCell, level);
            addFrom(byLevelCell, level + shape.levels);
        } else {
            addFrom(byLevelCell, level);
        }
    }
    return { supporters, dependents };
}

/** Computes support levels for `nodes` using exact `supporters` and lazy
 *  groundedness probes, matching `readSupports` exactly. */
function solveSupportsFromGraph(
    nodes: readonly SupportNode[],
    isNodeGrounded: (index: number) => boolean,
    supporters: readonly (readonly number[])[],
    skipIndex = -1,
): Support[] {
    const supports: Support[] = new Array(nodes.length).fill(Support.None);
    let isChanged = true;
    while (isChanged) {
        isChanged = false;
        for (let index = 0; index < nodes.length; index++) {
            if (index === skipIndex) continue;
            if (supports[index] === Support.Held) continue;
            const row = nodes[index];
            const isGrounded = isNodeGrounded(index);
            if (isGrounded && canRestOnGround(row.placed.piece)) {
                const groundSupport = readSupport(row.placed, [], () => true);
                if (groundSupport > supports[index]) {
                    supports[index] = groundSupport;
                    isChanged = true;
                    if (supports[index] === Support.Held) continue;
                }
            }
            const nearby = supporters[index];
            const held: { placed: PlacedPiece; support: Support }[] = [];
            for (const otherIndex of nearby) {
                if (otherIndex === skipIndex) continue;
                const otherSupport = supports[otherIndex];
                if (otherSupport !== Support.None)
                    held.push({
                        placed: nodes[otherIndex].placed,
                        support: otherSupport,
                    });
            }
            if (held.length === 0) continue;
            const nextSupport = readSupport(row.placed, held, () => isGrounded);
            if (nextSupport > supports[index]) {
                supports[index] = nextSupport;
                isChanged = true;
            }
        }
    }
    return supports;
}

/** Proves whether `startIndex` achieves at least `need` (`Support.Held` when
 *  `needHeld` is true, else `Support.Reach`) in `G \ {targetIndex}` by
 *  depth-first search for a single support path to ground. Walls below come
 *  first in `supporters`, so proofs on tall multi-storey homes run in
 *  `O(height)` steps and share `memo` across the call. Sound by monotonicity
 *  of `readSupport`. */
function proveSupportWithoutTarget(
    nodes: readonly SupportNode[],
    supporters: readonly (readonly number[])[],
    isNodeGrounded: (index: number) => boolean,
    startIndex: number,
    needHeld: boolean,
    targetIndex: number,
    memo: Int8Array,
    visiting: Set<number>,
): { isSupported: boolean; hitCycle: boolean } {
    if (startIndex === targetIndex)
        return { isSupported: false, hitCycle: false };
    const key = startIndex * 2 + (needHeld ? 1 : 0);
    const cached = memo[key];
    if (cached !== -1) return { isSupported: cached === 1, hitCycle: false };
    if (visiting.has(key)) return { isSupported: false, hitCycle: true };

    const need = needHeld ? Support.Held : Support.Reach;
    const placed = nodes[startIndex].placed;
    if (
        isNodeGrounded(startIndex) &&
        readSupport(placed, [], () => true) >= need
    ) {
        memo[key] = 1;
        if (needHeld) memo[startIndex * 2] = 1;
        return { isSupported: true, hitCycle: false };
    }

    visiting.add(key);
    let sawCycle = false;
    for (const sup of supporters[startIndex]) {
        if (sup === targetIndex) continue;
        const supPlaced = nodes[sup].placed;
        const withReach = readSupport(
            placed,
            [{ placed: supPlaced, support: Support.Reach }],
            neverGround,
        );
        if (withReach >= need) {
            const sub = proveSupportWithoutTarget(
                nodes,
                supporters,
                isNodeGrounded,
                sup,
                false,
                targetIndex,
                memo,
                visiting,
            );
            if (sub.isSupported) {
                visiting.delete(key);
                memo[key] = 1;
                if (needHeld) memo[startIndex * 2] = 1;
                return { isSupported: true, hitCycle: false };
            }
            if (sub.hitCycle) sawCycle = true;
            continue;
        }
        const withHeld = readSupport(
            placed,
            [{ placed: supPlaced, support: Support.Held }],
            neverGround,
        );
        if (withHeld >= need) {
            const sub = proveSupportWithoutTarget(
                nodes,
                supporters,
                isNodeGrounded,
                sup,
                true,
                targetIndex,
                memo,
                visiting,
            );
            if (sub.isSupported) {
                visiting.delete(key);
                memo[key] = 1;
                if (needHeld) memo[startIndex * 2] = 1;
                return { isSupported: true, hitCycle: false };
            }
            if (sub.hitCycle) sawCycle = true;
        }
    }
    visiting.delete(key);
    if (!sawCycle) memo[key] = 0;
    return { isSupported: false, hitCycle: sawCycle };
}

/** Whether `startIndex` is proven `Support.Held` in `G \ {targetIndex}`. */
function proveHeldWithoutTarget(
    nodes: readonly SupportNode[],
    supporters: readonly (readonly number[])[],
    isNodeGrounded: (index: number) => boolean,
    startIndex: number,
    targetIndex: number,
    memo: Int8Array,
    visiting: Set<number>,
): boolean {
    return proveSupportWithoutTarget(
        nodes,
        supporters,
        isNodeGrounded,
        startIndex,
        true,
        targetIndex,
        memo,
        visiting,
    ).isSupported;
}

/** Solves support on a small local subset `subset` where every node in
 *  `heldBoundary` is proven `Support.Held`. */
function solveLocalSubset(
    nodes: readonly SupportNode[],
    supporters: readonly (readonly number[])[],
    isNodeGrounded: (index: number) => boolean,
    subset: readonly number[],
    heldBoundary: ReadonlySet<number>,
    skipIndex: number,
): Map<number, Support> {
    const localSupport = new Map<number, Support>();
    for (const id of subset) localSupport.set(id, Support.None);
    let isChanged = true;
    while (isChanged) {
        isChanged = false;
        for (const id of subset) {
            if (id === skipIndex) continue;
            const current = localSupport.get(id) ?? Support.None;
            if (current === Support.Held) continue;
            const row = nodes[id];
            const grounded = isNodeGrounded(id);
            const held: { placed: PlacedPiece; support: Support }[] = [];
            for (const sup of supporters[id]) {
                if (sup === skipIndex) continue;
                if (heldBoundary.has(sup)) {
                    held.push({
                        placed: nodes[sup].placed,
                        support: Support.Held,
                    });
                    continue;
                }
                const supVal = localSupport.get(sup);
                if (supVal !== undefined && supVal !== Support.None)
                    held.push({ placed: nodes[sup].placed, support: supVal });
            }
            const next = readSupport(row.placed, held, () => grounded);
            if (next > current) {
                localSupport.set(id, next);
                isChanged = true;
            }
        }
    }
    return localSupport;
}

/** Attempts to compute the exact held count locally by proving unaffected
 *  nodes `Support.Held` without `targetIndex` and solving only the bounded
 *  potentially affected cone. Returns null when the cone exceeds bounds or
 *  touches a non-`Held` boundary supporter so the caller falls back to the
 *  full-neighbourhood solve. */
function countHeldLocally(
    nodes: readonly SupportNode[],
    supporters: readonly (readonly number[])[],
    dependents: readonly (readonly number[])[],
    isNodeGrounded: (index: number) => boolean,
    targetIndex: number,
): number | null {
    const direct = dependents[targetIndex];
    if (direct.length === 0) return 0;

    const witnessMemo = new Int8Array(nodes.length * 2).fill(-1);
    const visiting = new Set<number>();
    const affected: number[] = [];
    const affectedSet = new Set<number>();
    for (const dep of direct) {
        if (
            !proveHeldWithoutTarget(
                nodes,
                supporters,
                isNodeGrounded,
                dep,
                targetIndex,
                witnessMemo,
                visiting,
            )
        ) {
            affectedSet.add(dep);
            affected.push(dep);
        }
    }
    if (affected.length === 0) return 0;

    for (let head = 0; head < affected.length; head++) {
        if (affected.length > maxLocalAffected) return null;
        const current = affected[head];
        for (const dep of dependents[current]) {
            if (dep === targetIndex || affectedSet.has(dep)) continue;
            if (
                proveHeldWithoutTarget(
                    nodes,
                    supporters,
                    isNodeGrounded,
                    dep,
                    targetIndex,
                    witnessMemo,
                    visiting,
                )
            )
                continue;
            affectedSet.add(dep);
            affected.push(dep);
            if (affected.length > maxLocalAffected) return null;
        }
    }

    //  Verify every boundary supporter outside `affected ∪ {targetIndex}` is
    //  proven `Support.Held` without `targetIndex`. If `targetIndex` is itself
    //  grounded its before-support is already `Support.Held`, so only
    //  `affected`'s boundary supporters need checking.
    const heldBoundary = new Set<number>();
    const needBoundaryFrom = isNodeGrounded(targetIndex)
        ? affected
        : [...affected, targetIndex];
    for (const id of needBoundaryFrom) {
        for (const sup of supporters[id]) {
            if (sup === targetIndex || affectedSet.has(sup)) continue;
            if (heldBoundary.has(sup)) continue;
            if (
                !proveHeldWithoutTarget(
                    nodes,
                    supporters,
                    isNodeGrounded,
                    sup,
                    targetIndex,
                    witnessMemo,
                    visiting,
                )
            )
                return null;
            heldBoundary.add(sup);
        }
    }

    const subset = [...affected, targetIndex];
    const beforeLocal = solveLocalSubset(
        nodes,
        supporters,
        isNodeGrounded,
        subset,
        heldBoundary,
        -1,
    );
    const afterLocal = solveLocalSubset(
        nodes,
        supporters,
        isNodeGrounded,
        subset,
        heldBoundary,
        targetIndex,
    );
    let lost = 0;
    for (const id of affected) {
        if (
            (afterLocal.get(id) ?? Support.None) === Support.None &&
            (beforeLocal.get(id) ?? Support.None) !== Support.None
        )
            lost++;
    }
    return lost;
}

/** Whether `cached` matches the exact piece set in `near`. */
function isSameTopology(
    cached: CachedSupportTopology,
    near: readonly { entity: Entity; placed: PlacedPiece }[],
): boolean {
    if (cached.entries.length !== near.length) return false;
    for (let index = 0; index < near.length; index++) {
        const prev = cached.entries[index];
        const next = near[index];
        if (
            prev.entity !== next.entity ||
            prev.piece !== next.placed.piece ||
            prev.x !== next.placed.cell[0] ||
            prev.y !== next.placed.cell[1] ||
            prev.z !== next.placed.cell[2] ||
            prev.quarterTurns !== next.placed.quarterTurns
        )
            return false;
    }
    return true;
}

/** Returns the cached spatial topology for `(world, near)`, building and
 *  caching its piece geometry and direct support graph when the piece set
 *  changes. */
function readSupportTopology(
    world: World,
    near: readonly { entity: Entity; placed: PlacedPiece }[],
): CachedSupportTopology {
    const cached = supportTopologyCache.get(world);
    if (cached && isSameTopology(cached, near)) return cached;

    const nodes: SupportNode[] = near.map(({ placed }) => {
        const [cornerX, cornerZ] = listCornerMetres(placed)[0];
        return { placed, cornerX, cornerZ };
    });
    const { supporters, dependents } = buildSupportGraph(nodes);
    const topology: CachedSupportTopology = {
        entries: near.map(({ entity, placed }) => ({
            entity,
            piece: placed.piece,
            x: placed.cell[0],
            y: placed.cell[1],
            z: placed.cell[2],
            quarterTurns: placed.quarterTurns,
        })),
        nodes,
        supporters,
        dependents,
    };
    // oxlint-disable-next-line replay/module-state -- pure derived geometry cache. Groundedness is probed fresh on every call so pages, the room and cold replays produce bit-for-bit identical answers.
    supportTopologyCache.set(world, topology);
    return topology;
}

/** Counts how many other currently supported standing pieces would lose
 *  support if `entity` (at `placed`) were removed. Returns 0 immediately for
 *  pieces that cannot hold anything or have no direct dependants. Reuses the
 *  cached piece-only support graph while probing groundedness fresh and lazily
 *  against current physics colliders on every call, solving locally where
 *  unaffected subtrees prove `Support.Held` and falling back to the full
 *  neighbourhood solve otherwise. */
export function countHeldByPiece(
    world: World,
    entity: Entity,
    placed: PlacedPiece,
): number {
    if (!canHoldAnyPiece(placed.piece)) return 0;
    const [cornerX, cornerZ] = listCornerMetres(placed)[0];
    const near = listHomePieces(world, cornerX, cornerZ, homeMetres);
    const targetIndex = near.findIndex((entry) => entry.entity === entity);
    if (targetIndex < 0 || near.length <= 1) return 0;

    const topology = readSupportTopology(world, near);
    if (topology.dependents[targetIndex].length === 0) return 0;

    const isNodeGrounded = createLazyGroundProbe(
        world,
        topology.nodes,
        topology.supporters,
    );
    const localLost = countHeldLocally(
        topology.nodes,
        topology.supporters,
        topology.dependents,
        isNodeGrounded,
        targetIndex,
    );
    if (localLost !== null) return localLost;

    const before = solveSupportsFromGraph(
        topology.nodes,
        isNodeGrounded,
        topology.supporters,
    );
    const after = solveSupportsFromGraph(
        topology.nodes,
        isNodeGrounded,
        topology.supporters,
        targetIndex,
    );
    let lost = 0;
    for (let index = 0; index < topology.nodes.length; index++) {
        if (index === targetIndex) continue;
        if (after[index] === Support.None && before[index] !== Support.None)
            lost++;
    }
    return lost;
}

/** What a turn of a standing piece does to the home's support. */
export enum TurnSupport {
    /** The turned piece is held, and so is all it held. */
    Held = "held",
    /** Nothing holds the turned piece up. */
    Unheld = "unheld",
    /** It drops a piece it held, such as a gable along its ridge. */
    DropsOthers = "drops-others",
}

/** What standing `entity` as `turned`, on the same cells, does to the
 *  home's support, read by the rules the standing pieces keep, as a
 *  take-down reads them: a saved chest on a single-slope roof stays held,
 *  though nothing new rests on one. Turned stairs' new ends are judged as
 *  new stairs' ends (`isTurnJudgedAsNew`). */
export function readTurnSupport(
    world: World,
    entity: Entity,
    turned: PlacedPiece,
): TurnSupport {
    const [cornerX, cornerZ] = listCornerMetres(turned)[0];
    const near = listHomePieces(world, cornerX, cornerZ, homeMetres);
    const targetIndex = near.findIndex((entry) => entry.entity === entity);
    if (targetIndex < 0) return TurnSupport.Unheld;
    const now = readSupportTopology(world, near);
    //  The turned set is built apart, so the cache keeps the standing one.
    const nodes: SupportNode[] = near.map(({ placed }, index) => {
        const piece = index === targetIndex ? turned : placed;
        const [x, z] = listCornerMetres(piece)[0];
        return { placed: piece, cornerX: x, cornerZ: z };
    });
    const graph = buildSupportGraph(nodes);
    const after = solveSupportsFromGraph(
        nodes,
        createLazyGroundProbe(world, nodes, graph.supporters),
        graph.supporters,
    );
    if (after[targetIndex] === Support.None) return TurnSupport.Unheld;
    if (isTurnJudgedAsNew(turned.piece)) {
        const held = graph.supporters[targetIndex]
            .filter((other) => after[other] !== Support.None)
            .map((other) => ({
                placed: nodes[other].placed,
                support: after[other],
            }));
        if (
            readTurnedSupport(turned, held, createGroundProbe(world)) ===
            Support.None
        )
            return TurnSupport.Unheld;
    }
    const before = solveSupportsFromGraph(
        now.nodes,
        createLazyGroundProbe(world, now.nodes, now.supporters),
        now.supporters,
    );
    for (let index = 0; index < nodes.length; index++)
        if (
            index !== targetIndex &&
            after[index] === Support.None &&
            before[index] !== Support.None
        )
            return TurnSupport.DropsOthers;
    return TurnSupport.Held;
}

/** Why `player` may not change `entity` on `world`, taking it down,
 *  turning it or fitting a door, or null where the player may: the
 *  player's character standing, a placed piece of a home of the player's
 *  group, no night under way there, and the piece not still returning.
 *  `notMember` is the line for a player outside the group. */
export function findHomeEditRefusal(
    world: World,
    player: PlayerEntity,
    entity: Entity,
    notMember: string,
): HomeTakeDownRefusal | null {
    const character = findCharacter(world, player);
    if (!character?.get(TransformTrait)?.position)
        return {
            refusal: BuildRefusal.NotAllowed,
            detail: TakeDownRefusalLine.NoCharacter,
        };
    const placed = readPlacedFromEntity(entity);
    if (!placed)
        return {
            refusal: BuildRefusal.Invalid,
            detail: TakeDownRefusalLine.NotAPiece,
        };
    const land = findHomeLantern(world, placed, readPlayerId(player));
    if (!land) return { refusal: BuildRefusal.NotAllowed, detail: notMember };
    if (isHomeEditLockedForNight(world, land.entity))
        return {
            refusal: BuildRefusal.NotAllowed,
            detail: TakeDownRefusalLine.DuringNight,
        };
    if (entity.has(HomeGoneTrait) || entity.has(HomeHeldTrait))
        return {
            refusal: BuildRefusal.NotAllowed,
            detail: TakeDownRefusalLine.Returning,
        };
    return null;
}

/** Why `player` may not turn `entity` where it stands, or null where the
 *  player may: the access a take-down asks, and none of its contents or
 *  support vetoes, which the turn's own judge reads. */
export function findHomeTurnRefusal(
    world: World,
    player: PlayerEntity,
    entity: Entity,
): HomeTakeDownRefusal | null {
    return findHomeEditRefusal(
        world,
        player,
        entity,
        TurnRefusalLine.NotMember,
    );
}

/** Home-level refusal for a player taking down `entity`: standing character,
 *  membership, night lock, returning sweep state, station contents and support
 *  veto. */
export function findHomeTakeDownRefusal(
    world: World,
    player: PlayerEntity,
    entity: Entity,
): HomeTakeDownRefusal | null {
    const edit = findHomeEditRefusal(
        world,
        player,
        entity,
        TakeDownRefusalLine.NotMember,
    );
    if (edit) return edit;
    const placed = readPlacedFromEntity(entity)!;
    if (hasStationContents(entity))
        return {
            refusal: BuildRefusal.Invalid,
            detail: TakeDownRefusalLine.NotEmpty,
        };
    const heldCount = countHeldByPiece(world, entity, placed);
    if (heldCount > 0)
        return {
            refusal: BuildRefusal.Invalid,
            detail: TakeDownRefusalLine.HoldsPieces,
            heldCount,
        };
    return null;
}

/** Judges whether `player` may take `entity` down on `world` and what
 *  taking it down returns. Delegates to `findRemoveRefusal` (`checkAccess`)
 *  so page callers and the room always run the same judge. */
export function readTakeDown(
    world: World,
    { player, entity }: TakeDownRequest,
): TakeDownResult {
    const refused = findRemoveRefusal(world, player, entity, false);
    if (refused) {
        const heldCount =
            "heldCount" in refused && typeof refused.heldCount === "number"
                ? refused.heldCount
                : undefined;
        return {
            canTakeDown: false,
            refusal: refused.refusal,
            detail: readHomeRefusalLine(refused),
            ...(heldCount !== undefined && { heldCount }),
        };
    }
    const record = entity.get(PieceTrait);
    const placed = readPlacedFromEntity(entity);
    const row =
        record && placed
            ? findFacingRow(placed.piece, readPieceFacing(record.variant))
            : null;
    const refund: Cost = row?.cost ?? {};
    return {
        canTakeDown: true,
        refund,
        refundLine: formatRefundLine(refund),
    };
}

/** Deterministic XZ offsets around the player's feet when multiple overflow
 *  stacks drop at once. */
const lootOffsets: readonly (readonly [number, number])[] = [
    [0.3, 0],
    [-0.3, 0],
    [0, 0.3],
    [0, -0.3],
    [0.22, 0.22],
    [-0.22, 0.22],
    [0.22, -0.22],
    [-0.22, -0.22],
];

/** Returns every material of `cost` to `character`'s bag, laying any overflow
 *  at the player's feet as persisted, expiring material chunks and emitting
 *  `RefundDroppedEvent` to `player` when anything dropped. Returns whether
 *  any overflow dropped. */
export function refundMaterialsToBagOrLoot(
    step: AuthoritativeStep,
    { player, character, cost, fallbackPosition, at }: RefundMaterialsOptions,
): boolean {
    const overflow: { item: string; count: number }[] = [];
    for (const material of Object.values(Material)) {
        const count = cost[material] ?? 0;
        if (count <= 0) continue;
        const added = character
            ? addItem(step, character, { item: material, count })
            : 0;
        if (character && added > 0 && at)
            emitItemsTaken(step, character, {
                item: material,
                count: added,
                by: character,
                source: TakeSource.Refund,
                at,
            });
        let rest = count - added;
        const maxStack = findItem(material)?.maxStack ?? materialStack;
        while (rest > 0) {
            const chunk = Math.min(rest, maxStack);
            overflow.push({ item: material, count: chunk });
            rest -= chunk;
        }
    }
    if (overflow.length === 0) return false;
    const origin =
        character?.get(TransformTrait)?.position ?? fallbackPosition ?? null;
    if (origin) {
        const places: ChunkPlace[] = overflow.map((stack, index) => {
            const [offsetX, offsetZ] =
                overflow.length > 1
                    ? lootOffsets[index % lootOffsets.length]
                    : [0, 0];
            return {
                item: stack.item,
                count: stack.count,
                x: origin.x + offsetX,
                y: origin.y,
                z: origin.z + offsetZ,
            };
        });
        layChunks(step, places);
    }
    emitEvent(step, RefundDroppedEvent, { entity: player, to: player });
    return true;
}

/** Handles `homeBuilding`'s `onPieceRemove`: system demolishes keep their
 *  own path and never refund to a bag, while a player's take-down returns
 *  the piece's full cost to their bag (with overflow laid as chunks). */
export function handleHomePieceRemove(
    context: RemoveContext,
): BuildRefusalResult | null {
    //  System paths (packHome, settleHomes, playtests) pass player === null:
    //  they keep their own refund or cascade path and never pay twice.
    if (!context.player) {
        const now = readUnixSeconds(context.step);
        if (context.entity.has(KilnTrait))
            emptyKilnQueue(context.step, context.entity, now);
        if (context.entity.has(TableRecordTrait))
            emptyTableOrders(context.step, context.entity, now);
        return null;
    }
    if (context.action !== BuildAction.Demolish) return null;
    const record = context.entity.get(PieceTrait);
    const placed = readPlacedFromEntity(context.entity);
    const row =
        record && placed
            ? findFacingRow(placed.piece, readPieceFacing(record.variant))
            : null;
    if (!row) return null;
    refundMaterialsToBagOrLoot(context.step, {
        player: context.player,
        character: findCharacter(context.step.world, context.player),
        cost: row.cost,
        fallbackPosition: context.entity.get(TransformTrait)?.position ?? null,
        at: context.entity.get(TransformTrait)?.position ?? null,
    });
    return null;
}

/** Why the building kit refused a removal. */
type PieceRefusal = NonNullable<ReturnType<typeof demolishPiece>["refusal"]>;

/** Takes `entity` down as a system, where the support veto a player's
 *  take-down passes finds it holds no other piece up, and so with no settle
 *  after it, as a player's take-down has none: what the bench's churn takes
 *  down by. Answers the kit's refusal, or the count of pieces it holds
 *  where the veto refuses it, and null once it is down. */
export function demolishVetted(
    step: AuthoritativeStep,
    entity: Entity,
): { refusal: PieceRefusal } | { heldCount: number } | null {
    const record = entity.get(PieceTrait);
    const placed = readPlacedFromEntity(entity);
    if (!record || !placed) return { refusal: BuildRefusal.Invalid };
    const heldCount = countHeldByPiece(step.world, entity, placed);
    if (heldCount > 0) return { heldCount };
    //  Read before the destroy ends the borrowed record.
    const { piece: name, x, y, z, quarterTurns } = record;
    const result = demolishPiece(step, entity);
    if (result.refusal !== undefined) return { refusal: result.refusal };
    passSettle(step.world, { name, x, y, z, quarterTurns });
    return null;
}
