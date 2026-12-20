import {
    castRayAll,
    CharacterControllerTrait,
    cosine,
    createQuery,
    defaultCharacterController,
    findCharacter,
    measureLength,
    readEach,
    readPlayerId,
    Refusal,
    RigidBodyType,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    findRemoveRefusal,
    PieceTrait,
    placePiece,
} from "@spawnite/engine/building";
import { findPlayerGroup, GroupTrait } from "../group/group";
import { hammerReach, homePieces } from "../home/kit";
import {
    blockCells,
    readBlockStart,
    readCellAt,
    readCellMetres,
    readNearestLevel,
    readWallAnchor,
    storeyLevels,
    type PlacedPiece,
} from "../home/layout";
import {
    Facing,
    findFacingRow,
    HomePiece,
    isHomePiece,
    Material,
    readPieceFacing,
} from "../home/pieces";
import { linkPieceLantern } from "../home/settle";
import { findHomeTakeDownRefusal } from "../home/takedown";
import { HomeGoneTrait, HomeHeldTrait } from "../home/traits";
import { LadderStep, requireOpenLevel } from "../lantern/ladder";
import { hasGroupLargeKiln } from "../home/rules";
import { LanternPieceTrait, listLanternPieces } from "../lantern/save";
import { readGroundHeight } from "../night/ground";
import { findSenderHome, raiseHome } from "./home";
import { PlaytestRefusal } from "./playtest";

//  A furnished home for a play check of what a night does to one: a
//  cabin of two blocks east of the sender's lantern, with its floors,
//  walls, a door, a window, a roof deck, a ramp up to it, a chest and a
//  crafting table inside and the kiln outside, placed through the building rule as a system
//  places pieces.

/** The level the cabin's door and window need. */
const furnishLevel = Math.max(
    requireOpenLevel(LadderStep.Doors),
    requireOpenLevel(LadderStep.Windows),
);

/** The cabin's pieces, its low corner at cell `x`, `z`, its floor at
 *  `level`. */
export function listCabin(x: number, z: number, level: number): PlacedPiece[] {
    const block = blockCells;
    const top = level + storeyLevels;
    const wall = (
        piece: HomePiece,
        isAlongX: boolean,
        line: number,
        from: number,
        isFlipped = false,
    ): PlacedPiece => ({
        piece,
        ...readWallAnchor(block, isAlongX, line, from, level, isFlipped),
    });
    return [
        { piece: HomePiece.Floor, cell: [x, level, z], quarterTurns: 0 },
        {
            piece: HomePiece.Floor,
            cell: [x + block, level, z],
            quarterTurns: 0,
        },
        //  The west and east ends, the north side, and the south side with
        //  its door and its window.
        wall(HomePiece.Wall, false, x, z),
        wall(HomePiece.Wall, false, x + block * 2, z),
        wall(HomePiece.Wall, true, z + block, x),
        wall(HomePiece.Wall, true, z + block, x + block),
        wall(HomePiece.Door, true, z, x),
        wall(HomePiece.Window, true, z, x + block),
        //  The roof deck over both blocks.
        { piece: HomePiece.Floor, cell: [x, top, z], quarterTurns: 0 },
        { piece: HomePiece.Floor, cell: [x + block, top, z], quarterTurns: 0 },
        //  Inside: the chest; outside, against the window: the kiln, close
        //  enough to stand in the lantern's light wherever the lantern stands
        //  in its block.
        {
            piece: HomePiece.Chest,
            cell: [x + block + 1, level, z],
            quarterTurns: 0,
        },
        {
            piece: HomePiece.Kiln,
            cell: [x + block, level, z - 1],
            quarterTurns: 0,
        },
        //  The crafting table in the west block's north corner, under the
        //  roof deck, its front toward the door.
        {
            piece: HomePiece.CraftingTable,
            cell: [x, level, z + 1],
            quarterTurns: 2,
        },
        //  The ramp up the north side to the deck, rising south, a block in
        //  from the west end, so it stands clear of the lantern's post west
        //  of the cabin, the chest clear of it in the east half.
        {
            piece: HomePiece.Ramp,
            cell: [x + block, level, z + block],
            quarterTurns: 2,
        },
    ];
}

/** Metres the cabin's west edge stands at least east of its lantern's
 *  foot: the post's half and a wall's, with a margin. */
const postClearance = 0.4;

/** Raises the sender's home to the cabin's level where it stands lower,
 *  and places the cabin east of its lantern. Answers how many of its
 *  pieces stand, or why none could. */
export function furnishHome(step: AuthoritativeStep, player: PlayerEntity) {
    const home = findSenderHome(step.world, player);
    if (typeof home === "string") return home;
    const group = findPlayerGroup(step.world, readPlayerId(player));
    const homeLevel = group?.get(GroupTrait)?.level ?? 0;
    if (homeLevel < furnishLevel) {
        const raised = raiseHome(step, player, furnishLevel);
        if (typeof raised === "string") return raised;
    }
    const foot = home.get(TransformTrait)?.position;
    if (!foot) return PlaytestRefusal.NoHome;
    let x = readBlockStart(readCellAt(foot.x + 4));
    //  The lantern's post stands 0.2 m about its foot: a west wall closer
    //  than that and its own half would meet it, so the cabin starts a
    //  block on, its far corner still in the light.
    if (readCellMetres(x) - foot.x < postClearance) x += blockCells;
    const z = readBlockStart(readCellAt(foot.z - 2));
    //  The floor at the lowest level the ground holds it at, from the
    //  ground's lowest point under the cabin up.
    let low = Infinity;
    for (const [dx, dz] of [
        [0, 0],
        [8, 0],
        [0, 4],
        [8, 4],
        [4, 2],
    ])
        low = Math.min(
            low,
            readGroundHeight(
                step.world,
                readCellMetres(x) + dx,
                readCellMetres(z) + dz,
            ),
        );
    const from = readNearestLevel(low);
    let level = from;
    for (; level <= from + 6; level++) {
        const first = placePiece(step, homePieces[HomePiece.Floor], {
            cell: [x, level, z],
            variant: Facing.Wood,
            placedBy: readPlayerId(player),
        });
        if (first.entity) break;
    }
    const cabin = listCabin(x, z, level).slice(1);
    let placed = level <= from + 6 ? 1 : 0;
    for (const piece of cabin) {
        //  A group keeps one large kiln, which a system's placement skips
        //  the rule for: one standing already leaves the cabin's out.
        if (
            piece.piece === HomePiece.LargeKiln &&
            group &&
            hasGroupLargeKiln(step.world, group)
        )
            continue;
        const result = placePiece(step, homePieces[piece.piece], {
            cell: piece.cell,
            quarterTurns: piece.quarterTurns,
            variant: Facing.Wood,
            placedBy: readPlayerId(player),
        });
        if (result.entity) placed++;
    }
    return { placed, asked: cabin.length + 1 };
}

//  A big home for a play check, and a bench, of what a night's sweep does
//  to a large base: blocks of a floor and walls round the sender's
//  lantern, nearest first, storey on storey under a deck to stand on,
//  with a chest and a kiln on the ground floor, placed through the
//  building rule as the cabin is, in the same order every time.

/** The piece counts the play tools stand a big home at. */
export const bigHomeCounts = [100, 300, 1000] as const;

/** The level a big home raises its lantern to: its light's widest. */
const bigHomeLevel = 8;
/** Metres from its lantern's foot a big home's farthest corner stands:
 *  inside the widest light, 20 m, with a margin. */
const bigHomeReach = 18;
/** Metres round its lantern's foot no block covers, so the post and a
 *  player beside it stand clear. */
const bigHomeClear = 3;
/** The fewest storeys a big home stands under its deck, and the most. */
const bigHomeFewest = 2;
const bigHomeMost = 12;

/** Every building piece, a home's among them. */
const piecesQuery = createQuery(PieceTrait);

/** One block of a big home, its low corner at cell `x`, `z`. */
interface BigBlock {
    x: number;
    z: number;
}

/** The side of its block a big home's wall stands on. */
enum BigSide {
    West = "west",
    South = "south",
    East = "east",
    North = "north",
}

/** One placement of a big home's list, in which of its blocks and on
 *  which storey: a floor, the chest or the kiln, or a wall or a doorway
 *  on one side. */
type BigStep = { block: number; storey: number } & (
    | { piece: HomePiece.Floor | HomePiece.Chest | HomePiece.Kiln }
    | { piece: HomePiece.Wall | HomePiece.Doorway; side: BigSide }
);

/** Where a big home's piece stands, and its turn. */
type BigAnchor = ReturnType<typeof readWallAnchor>;

/** The blocks inside `bigHomeReach` of `x`, `z` and clear of the foot by
 *  `bigHomeClear`, nearest first, then west to east and south to north. */
function listBigBlocks(x: number, z: number): BigBlock[] {
    const blocks: (BigBlock & { distance: number })[] = [];
    const size = readCellMetres(blockCells);
    const first = (metres: number) =>
        readBlockStart(readCellAt(metres - bigHomeReach));
    for (
        let bx = first(x);
        readCellMetres(bx) < x + bigHomeReach;
        bx += blockCells
    )
        for (
            let bz = first(z);
            readCellMetres(bz) < z + bigHomeReach;
            bz += blockCells
        ) {
            const west = readCellMetres(bx);
            const south = readCellMetres(bz);
            const farX = Math.max(
                Math.abs(west - x),
                Math.abs(west + size - x),
            );
            const farZ = Math.max(
                Math.abs(south - z),
                Math.abs(south + size - z),
            );
            if (measureLength(farX, farZ) > bigHomeReach) continue;
            const nearX = Math.max(west - x, 0, x - west - size);
            const nearZ = Math.max(south - z, 0, z - south - size);
            if (measureLength(nearX, nearZ) < bigHomeClear) continue;
            const distance = measureLength(
                west + size / 2 - x,
                south + size / 2 - z,
            );
            blocks.push({ x: bx, z: bz, distance });
        }
    blocks.sort((a, b) => a.distance - b.distance || a.x - b.x || a.z - b.z);
    return blocks.map(({ x: bx, z: bz }) => ({ x: bx, z: bz }));
}

/** The placements of the first `used` of `blocks` on `storeys` storeys:
 *  each storey's floor and walls in every block, with a doorway on each
 *  ground floor's south side and the chest and the kiln in the nearest
 *  two blocks. On the top storey each block's deck follows its west and
 *  south walls, which hold it up, and the east and north walls come last
 *  of all, so a count cut short drops outer walls, never a deck. */
function listBigSteps(
    blocks: readonly BigBlock[],
    { used, storeys }: { used: number; storeys: number },
) {
    const taken = new Set(blocks.slice(0, used).map(({ x, z }) => `${x} ${z}`));
    const isTaken = (x: number, z: number) => taken.has(`${x} ${z}`);
    const steps: BigStep[] = [];
    const outer: BigStep[] = [];
    for (let storey = 0; storey < storeys; storey++) {
        const isTop = storey === storeys - 1;
        for (let block = 0; block < used; block++) {
            const { x, z } = blocks[block];
            steps.push(
                { block, storey, piece: HomePiece.Floor },
                { block, storey, piece: HomePiece.Wall, side: BigSide.West },
                {
                    block,
                    storey,
                    //  A way into each ground floor room, as a home has.
                    piece: storey === 0 ? HomePiece.Doorway : HomePiece.Wall,
                    side: BigSide.South,
                },
            );
            if (isTop)
                steps.push({
                    block,
                    storey: storeys,
                    piece: HomePiece.Floor,
                });
            const walls = isTop ? outer : steps;
            if (!isTaken(x + blockCells, z))
                walls.push({
                    block,
                    storey,
                    piece: HomePiece.Wall,
                    side: BigSide.East,
                });
            if (!isTaken(x, z + blockCells))
                walls.push({
                    block,
                    storey,
                    piece: HomePiece.Wall,
                    side: BigSide.North,
                });
            if (storey === 0 && block < 2)
                steps.push({
                    block,
                    storey,
                    piece: block === 0 ? HomePiece.Chest : HomePiece.Kiln,
                });
        }
    }
    return [...steps, ...outer];
}

/** The fewest blocks, on the fewest storeys from `bigHomeFewest`, whose
 *  list holds `count` placements. */
function planBigHome(blocks: readonly BigBlock[], count: number) {
    for (let storeys = bigHomeFewest; storeys <= bigHomeMost; storeys++)
        for (let used = 2; used <= blocks.length; used++) {
            const steps = listBigSteps(blocks, { used, storeys });
            if (steps.length >= count) return steps;
        }
    return listBigSteps(blocks, {
        used: blocks.length,
        storeys: bigHomeMost,
    });
}

/** The ground floor's level for `block`: the lowest the ground under it
 *  holds a floor at, as the cabin's. */
function readBlockFrom(step: AuthoritativeStep, block: BigBlock) {
    const size = readCellMetres(blockCells);
    let low = Infinity;
    for (const [dx, dz] of [
        [0, 0],
        [size, 0],
        [0, size],
        [size, size],
        [size / 2, size / 2],
    ])
        low = Math.min(
            low,
            readGroundHeight(
                step.world,
                readCellMetres(block.x) + dx,
                readCellMetres(block.z) + dz,
            ),
        );
    return readNearestLevel(low);
}

/** Where `planned` stands in its block, whose ground floor is at
 *  `ground`. */
function readBigAnchor(
    planned: BigStep,
    { block: { x, z }, ground }: { block: BigBlock; ground: number },
): BigAnchor {
    const level = ground + planned.storey * storeyLevels;
    if (!("side" in planned))
        return {
            //  The chest and the kiln stand in the block's second cell.
            cell: [planned.piece === HomePiece.Floor ? x : x + 1, level, z],
            quarterTurns: 0,
        };
    switch (planned.side) {
        case BigSide.West:
            return readWallAnchor(blockCells, false, x, z, level);
        case BigSide.East:
            return readWallAnchor(blockCells, false, x + blockCells, z, level);
        case BigSide.South:
            return readWallAnchor(blockCells, true, z, x, level);
        case BigSide.North:
            return readWallAnchor(blockCells, true, z + blockCells, x, level);
    }
}

/** Places `piece` at `at` as `playerId`'s. A tool's placement is no
 *  player's own, so the home's cap lets it stand past the cap, as the
 *  stress homes need. */
function placeBigPiece(
    step: AuthoritativeStep,
    piece: HomePiece,
    { at, playerId }: { at: BigAnchor; playerId: string },
) {
    const result = placePiece(step, homePieces[piece], {
        ...at,
        variant: Facing.Wood,
        placedBy: playerId,
    });
    //  Linked now rather than by the home's link later in the step, so a
    //  second request in the same step counts it.
    if (result.entity) linkPieceLantern(step, result.entity);
    return result;
}

/** Raises the sender's home to its light's widest where it stands lower,
 *  and stands pieces round its lantern until its home holds `count`, the
 *  pieces it held already counted. Answers how many it holds, which may
 *  be more than `count`, or why it could not stand them. */
export function standBigHome(
    step: AuthoritativeStep,
    player: PlayerEntity,
    count: number,
) {
    const home = findSenderHome(step.world, player);
    if (typeof home === "string") return home;
    const group = findPlayerGroup(step.world, readPlayerId(player));
    if ((group?.get(GroupTrait)?.level ?? 0) < bigHomeLevel) {
        const raised = raiseHome(step, player, bigHomeLevel);
        if (typeof raised === "string") return raised;
    }
    const foot = home.get(TransformTrait)?.position;
    if (!foot) return PlaytestRefusal.NoHome;
    const playerId = readPlayerId(player);
    const isHomes = (piece: Entity | undefined) =>
        piece?.get(LanternPieceTrait)?.lantern === home;
    //  A home piece placed earlier in this step, such as a planted
    //  chest, links before the count.
    const unlinked: Entity[] = [];
    readEach(step.world, piecesQuery, ([{ piece }], entity) => {
        if (isHomePiece(piece) && !entity.has(LanternPieceTrait))
            unlinked.push(entity);
    });
    for (const piece of unlinked) linkPieceLantern(step, piece);
    let holds = listLanternPieces(step.world, home).length;
    const blocks = listBigBlocks(foot.x, foot.z);
    //  The lowest floor the home holds at each block's corner cell, so a
    //  block whose ground floor stands already builds on it.
    const standing = new Map<string, number>();
    for (const piece of listLanternPieces(step.world, home)) {
        const trait = piece.get(PieceTrait);
        if (trait?.piece !== HomePiece.Floor) continue;
        const key = `${trait.x} ${trait.z}`;
        standing.set(key, Math.min(standing.get(key) ?? Infinity, trait.y));
    }
    //  Each block's ground floor level, found as its first floor stands.
    const levels = new Map<number, number>();
    for (const planned of planBigHome(blocks, count)) {
        if (holds >= count) break;
        const block = blocks[planned.block];
        const stood = standing.get(`${block.x} ${block.z}`);
        if (stood !== undefined && !levels.has(planned.block))
            levels.set(planned.block, stood);
        const ground = levels.get(planned.block);
        if (ground === undefined) {
            if (planned.piece !== HomePiece.Floor || planned.storey !== 0)
                continue;
            const from = readBlockFrom(step, block);
            for (let level = from; level <= from + 6; level++) {
                const first = placeBigPiece(step, HomePiece.Floor, {
                    at: { cell: [block.x, level, block.z], quarterTurns: 0 },
                    playerId,
                });
                if (!first.entity) continue;
                levels.set(planned.block, level);
                if (isHomes(first.entity)) holds++;
                break;
            }
            continue;
        }
        const at = readBigAnchor(planned, { block, ground });
        if (
            isHomes(placeBigPiece(step, planned.piece, { at, playerId }).entity)
        )
            holds++;
    }
    return { holds, asked: count };
}

/** Horizontal offsets tried on terrain when stepping the player within reach of
 *  a removable piece. */
const takeDownStandOffsets: readonly (readonly [number, number])[] = [
    [0, -2.5],
    [0, 2.5],
    [2.5, 0],
    [-2.5, 0],
    [2, 2],
    [-2, 2],
    [2, -2],
    [-2, -2],
];

/** Horizontal offsets tried on a standing 4 m floor deck near an elevated
 *  removable piece, tried centre first. A fixture at the centre fails
 *  `isClear` and falls through to the surrounding offsets. */
const takeDownDeckOffsets: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

const standBodyTypes = [RigidBodyType.Fixed];
const standDown = { x: 0, y: -1, z: 0 } as const;

/** Whether a walkable, solid fixed surface that `character` can collide with
 *  (other than `character`, the candidate piece about to be removed, or a
 *  gone/held piece) lies directly beneath `character`'s final feet position
 *  after teleporting. */
function hasSolidUnderFeet(
    step: AuthoritativeStep,
    character: Entity,
    candidate: Entity,
): boolean {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) return false;
    const maxSlope =
        character.get(CharacterControllerTrait)?.maxSlopeRadians ??
        defaultCharacterController.maxSlopeRadians;
    const minFloorNormalY = cosine(maxSlope);
    const hits = castRayAll(step.world, {
        from: { x: feet.x, y: feet.y + 0.15, z: feet.z },
        direction: standDown,
        maxDistance: 0.45,
        bodyTypes: standBodyTypes,
        asEntity: character,
        ignore: [character, candidate],
    });
    let nearest: (typeof hits)[number] | undefined;
    for (const hit of hits) {
        if (hit.entity.has(HomeGoneTrait) || hit.entity.has(HomeHeldTrait))
            continue;
        if (!nearest || hit.distance < nearest.distance) nearest = hit;
    }
    return nearest !== undefined && nearest.normal.y >= minFloorNormalY;
}

/** Formats the accepted payload of `pickTakeDownPiece`. */
function readPickedPieceAnswer(entity: Entity, kind: HomePiece) {
    const record = entity.get(PieceTrait);
    const row = record
        ? findFacingRow(kind, readPieceFacing(record.variant))
        : null;
    const cost = row?.cost ?? {};
    return {
        piece: entity,
        kind,
        wood: cost[Material.Wood] ?? 0,
        iron: cost[Material.Iron] ?? 0,
        blackwood: cost[Material.Blackwood] ?? 0,
    };
}

/** Picks one removable standing piece of the sender's home for the Play tools
 *  take-down action, preferring pieces already in reach and otherwise stepping
 *  the sender to a clear, supported, reachable spot on terrain or an adjacent
 *  floor deck near the nearest removable piece. */
export function pickTakeDownPiece(
    step: AuthoritativeStep,
    player: PlayerEntity,
) {
    const home = findSenderHome(step.world, player);
    if (typeof home === "string") return home;
    const character = findCharacter(step.world, player);
    const origin = character?.get(TransformTrait)?.position;
    if (!character || !origin) return PlaytestRefusal.NoCharacter;
    const savedPosition = { x: origin.x, y: origin.y, z: origin.z };

    //  Order candidates nearest-first so big homes stop on the first removable
    //  piece instead of running the support judge on every piece.
    const candidates: { entity: Entity; kind: HomePiece; distance: number }[] =
        [];
    const floorDecks: {
        entity: Entity;
        x: number;
        y: number;
        z: number;
    }[] = [];
    for (const entity of listLanternPieces(step.world, home)) {
        const record = entity.get(PieceTrait);
        if (!record || record.isStored || !isHomePiece(record.piece)) continue;
        const at = entity.get(TransformTrait)?.position;
        //  A door comes out through the home's take-out, never this
        //  take-down, so it is no candidate.
        if (record.piece === HomePiece.Door) continue;
        const distance = at
            ? measureLength(at.x - origin.x, at.y - origin.y, at.z - origin.z)
            : 0;
        candidates.push({ entity, kind: record.piece, distance });
        if (
            record.piece === HomePiece.Floor &&
            at &&
            !entity.has(HomeGoneTrait) &&
            !entity.has(HomeHeldTrait)
        )
            floorDecks.push({ entity, x: at.x, y: at.y, z: at.z });
    }
    candidates.sort((first, second) => first.distance - second.distance);

    //  First pass: take the nearest piece already within hammer reach. Record
    //  any in-reach piece refused for a non-range reason (such as holding up
    //  other pieces or holding contents) so the second pass does not re-judge
    //  it.
    const refusedInFirstPass = new Set<Entity>();
    for (const candidate of candidates) {
        if (candidate.distance > hammerReach) break;
        const refused = findRemoveRefusal(
            step.world,
            player,
            candidate.entity,
            false,
        );
        if (refused === null)
            return readPickedPieceAnswer(candidate.entity, candidate.kind);
        if (refused.refusal !== Refusal.OutOfRange)
            refusedInFirstPass.add(candidate.entity);
    }

    //  Second pass: step the sender to a clear, supported spot (terrain or a
    //  standing floor deck other than the candidate itself) within reach of
    //  the nearest removable piece. Never place the character in midair or
    //  inside a blocked collider.
    for (const candidate of candidates) {
        if (refusedInFirstPass.has(candidate.entity)) continue;
        if (
            findHomeTakeDownRefusal(step.world, player, candidate.entity) !==
            null
        )
            continue;
        const at = candidate.entity.get(TransformTrait)?.position;
        if (!at) continue;
        const standSpots: { x: number; y: number; z: number }[] = [];
        for (const [dx, dz] of takeDownStandOffsets) {
            const sx = at.x + dx;
            const sz = at.z + dz;
            const groundY = readGroundHeight(step.world, sx, sz);
            if (measureLength(dx, groundY - at.y, dz) <= hammerReach - 0.5)
                standSpots.push({ x: sx, y: groundY, z: sz });
        }
        //  For elevated pieces (or when terrain offsets are blocked), try
        //  standing on nearby flat floor decks of the same home.
        for (const deck of floorDecks) {
            if (deck.entity === candidate.entity) continue;
            if (
                measureLength(deck.x - at.x, deck.y - at.y, deck.z - at.z) >
                hammerReach + 2
            )
                continue;
            for (const [dx, dz] of takeDownDeckOffsets) {
                const sx = deck.x + dx;
                const sz = deck.z + dz;
                const sy = deck.y + 0.02;
                if (
                    measureLength(sx - at.x, sy - at.y, sz - at.z) <=
                    hammerReach - 0.5
                )
                    standSpots.push({ x: sx, y: sy, z: sz });
            }
        }

        for (const spot of standSpots) {
            const placed = teleport(step, character, {
                position: spot,
                keepVelocity: false,
            });
            if (
                placed.isClear &&
                hasSolidUnderFeet(step, character, candidate.entity) &&
                findRemoveRefusal(
                    step.world,
                    player,
                    candidate.entity,
                    false,
                ) === null
            )
                return readPickedPieceAnswer(candidate.entity, candidate.kind);
        }
        teleport(step, character, {
            position: savedPosition,
            keepVelocity: false,
        });
    }
    return PlaytestRefusal.NoRemovablePiece;
}
