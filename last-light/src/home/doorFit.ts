import {
    defineEvent,
    DownedTrait,
    emitEvent,
    findCharacter,
    measureLength,
    readPlayerId,
    Refusal,
    transact,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    BuildRefusal,
    findReplaceRefusal,
    PieceTrait,
    replacePiece,
    type BuildRefusalResult,
    type ReplacePieceResult,
} from "@spawnite/engine/building";
import { readHealInUse, usingLine } from "../deep/heals";
import { hammerReach, homePieces, readHomeRefusal } from "./kit";
import { cellMetres, readPieceCentre, type PlacedPiece } from "./layout";
import { takeCost } from "./materials";
import { HomeGoneTrait, HomeHeldTrait } from "./traits";
import { doorShare, HomePiece, readPieceFacing } from "./pieces";
import {
    DoorRefusalLine,
    doorFitsRefusal,
    TakeDownRefusalLine,
} from "./refusals";
import { judgeHomePiece, listHomePieces, readPlacedFromEntity } from "./rules";
import { findHomeEditRefusal, refundMaterialsToBagOrLoot } from "./takedown";

//  A door goes into a standing doorway, as Rust's does: the hammer swaps
//  the doorway for a door where it stands, for the door's share, and a
//  take-out swaps it back and gives the share back. A swap keeps the
//  doorway's face, its turn and the home's count. The building kit's own
//  swap, `replacePiece`, makes each in one step; the home's commands run
//  the player's checks first, so the fit pays the share alone and no
//  take-down's refund shows for a doorway that stays.

/** What the fit and the take-out are refused with: the building kit's
 *  reasons, and the reach, the bag and a knocked-out player's. */
export const doorRefusals = [
    BuildRefusal.Occupied,
    BuildRefusal.NotStored,
    BuildRefusal.Blocked,
    BuildRefusal.NotAllowed,
    BuildRefusal.OutOfBounds,
    BuildRefusal.PlayerFull,
    BuildRefusal.Invalid,
    Refusal.Downed,
    Refusal.OutOfRange,
    Refusal.NoResource,
] as const;

/** Metres over a doorway's foot the middle of its opening stands: half
 *  the leaf's 2.2 m. */
const openingMiddleMetres = 1.1;

/** A doorway's span: two cells, the width of every wall piece. */
const doorwaySpanMetres = 2 * cellMetres;

/** Metres off the aim's line a doorway's opening may stand and still be
 *  the one the aim means: a little over half its 1.2 m width, so an aim at
 *  a jamb or through the opening finds it. */
export const doorSnapMetres = 1;

/** The aim as a line: where it starts, its unit direction, and how far it
 *  reaches. */
export interface AimLine {
    from: { x: number; y: number; z: number };
    direction: { x: number; y: number; z: number };
    maxDistance: number;
}

/** The first of `points` along the aim `line`, ahead of its start and
 *  within its reach, that stands no further off it than `doorSnapMetres`,
 *  as a ray meets the first opening it passes through, or null. */
export function findNearestOnAim<
    Point extends { x: number; y: number; z: number },
>(line: AimLine, points: readonly Point[]): Point | null {
    const { from, direction } = line;
    let nearest: Point | null = null;
    let nearestAlong = line.maxDistance;
    for (const point of points) {
        const x = point.x - from.x;
        const y = point.y - from.y;
        const z = point.z - from.z;
        const along = x * direction.x + y * direction.y + z * direction.z;
        if (along < 0 || along > nearestAlong) continue;
        const off = measureLength(
            x - along * direction.x,
            y - along * direction.y,
            z - along * direction.z,
        );
        if (off <= doorSnapMetres) {
            nearest = point;
            nearestAlong = along;
        }
    }
    return nearest;
}

/** Metres past what the ray meets first that an opening may stand and
 *  still be aimed at, where what it meets is the opening's own frame: the
 *  frame's depth, which the ray meets on its near face, and less than a
 *  cell. */
const pastHitMetres = 1;

/** Metres past a floor or the ground the ray meets first that an opening
 *  may stand: half a wall's depth, so the floor at a doorway's foot still
 *  finds it. Anything else the ray meets first hides what stands past
 *  it. */
const besideHitMetres = 0.25;

/** Whether `entity` is a home's floor, at whose edge a doorway's foot
 *  stands: a roof, a deck too, hides what stands past it. */
function isFloorPiece(entity: Entity): boolean {
    return readPlacedFromEntity(entity)?.piece === HomePiece.Floor;
}

/** How far along the aim `line` `point` stands. */
function readAlong(
    { from, direction }: AimLine,
    point: { x: number; y: number; z: number },
) {
    return (
        (point.x - from.x) * direction.x +
        (point.y - from.y) * direction.y +
        (point.z - from.z) * direction.z
    );
}

/** The opening of `points` the aim `line` means, as `findNearestOnAim`
 *  picks it, short of what the ray met first, `hit` (null for nothing):
 *  a little past it where that is the opening's own frame (`isHit`), or a
 *  floor or the ground (`isGround`). Among those in the hammer's reach, or
 *  else among those out of it, so an aim at a far doorway reads as far.
 *  Null where it passes none. */
export function findAimedOpening<
    Point extends {
        x: number;
        y: number;
        z: number;
        isInReach: boolean;
        isHit: boolean;
    },
>(
    {
        line,
        hit,
    }: { line: AimLine; hit: { distance: number; isGround: boolean } | null },
    points: readonly Point[],
): Point | null {
    const past = hit?.isGround ? besideHitMetres : 0;
    const seen =
        hit === null
            ? points
            : points.filter(
                  (point) =>
                      readAlong(line, point) <=
                      hit.distance + (point.isHit ? pastHitMetres : past),
              );
    return (
        findNearestOnAim(
            line,
            seen.filter((point) => point.isInReach),
        ) ??
        findNearestOnAim(
            line,
            seen.filter((point) => !point.isInReach),
        )
    );
}

/** The doorway or door the aim `line` means, from what stands near `feet`
 *  on `world`, as `findAimedOpening` picks it: an aim through the opening
 *  finds it, as well as an aim at its frame, and what the ray's `hit`
 *  meets first hides what stands behind it. */
export function findAimedDoorway(
    world: World,
    {
        line,
        feet,
        hit,
    }: {
        line: AimLine;
        feet: { x: number; y: number; z: number };
        /** What the ray met first: how far, which entity, and whether it
         *  is the ground. */
        hit: { distance: number; entity: Entity; isTerrain: boolean } | null;
    },
): Entity | null {
    const openings: {
        x: number;
        y: number;
        z: number;
        isInReach: boolean;
        isHit: boolean;
        entity: Entity;
    }[] = [];
    //  The search reads a piece by its first corner, up to a doorway's
    //  span from its middle, which the reach is measured to.
    for (const { entity, placed } of listHomePieces(
        world,
        feet.x,
        feet.z,
        hammerReach + doorSnapMetres + doorwaySpanMetres,
    )) {
        if (
            placed.piece !== HomePiece.Doorway &&
            placed.piece !== HomePiece.Door
        )
            continue;
        //  A piece the night took stands nowhere a player sees.
        if (entity.has(HomeGoneTrait) || entity.has(HomeHeldTrait)) continue;
        const [x, y, z] = readPieceCentre(placed);
        const isInReach =
            measureLength(feet.x - x, feet.y - y, feet.z - z) <= hammerReach;
        openings.push({
            x,
            y: y + openingMiddleMetres,
            z,
            isInReach,
            isHit: hit?.entity === entity,
            entity,
        });
    }
    const met = hit && {
        distance: hit.distance,
        isGround: hit.isTerrain || isFloorPiece(hit.entity),
    };
    return findAimedOpening({ line, hit: met }, openings)?.entity ?? null;
}

/** Why `player`'s hands may not build, or null: a knocked-out character,
 *  or one using a heal, as the kit's access refuses both. */
function readHandsRefusal(
    world: World,
    player: PlayerEntity,
): BuildRefusalResult | null {
    const character = findCharacter(world, player);
    if (character?.has(DownedTrait)) return { refusal: Refusal.Downed };
    if (character && readHealInUse(character))
        return { refusal: BuildRefusal.NotAllowed, detail: usingLine };
    return null;
}

/** Whether `player`'s character stands within the hammer's reach of
 *  `placed`'s middle, as the kit measures a placement's. */
function isInHammerReach(
    world: World,
    player: PlayerEntity,
    placed: PlacedPiece,
): boolean {
    const from = findCharacter(world, player)?.get(TransformTrait)?.position;
    if (!from) return false;
    const [x, y, z] = readPieceCentre(placed);
    return measureLength(from.x - x, from.y - y, from.z - z) <= hammerReach;
}

/** Why `player` may not fit a door into `target` on `world`, or null where
 *  the player may: a standing doorway with no door, of a home of the
 *  player's group, outside its night, in reach, the group's lantern at the
 *  door's level, the bag holding the door's share, and the space clear, as
 *  the building kit judges a swap. Read on the player's page for the
 *  ghost and on the room before the fit. */
export function findDoorFitRefusal(
    world: World,
    player: PlayerEntity,
    target: Entity,
): BuildRefusalResult | null {
    const hands = readHandsRefusal(world, player);
    if (hands) return hands;
    const record = target.get(PieceTrait);
    const placed = readPlacedFromEntity(target);
    if (!record || !placed || record.isStored) return doorFitsRefusal;
    if (placed.piece === HomePiece.Door)
        return {
            refusal: BuildRefusal.Occupied,
            detail: DoorRefusalLine.HasDoor,
        };
    if (placed.piece !== HomePiece.Doorway) return doorFitsRefusal;
    const edit = findHomeEditRefusal(
        world,
        player,
        target,
        DoorRefusalLine.NotMember,
    );
    if (edit) return edit;
    if (!isInHammerReach(world, player, placed))
        return { refusal: Refusal.OutOfRange };
    const facing = readPieceFacing(record.variant);
    const judged = judgeHomePiece(world, {
        player,
        placed: { ...placed, piece: HomePiece.Door },
        facing,
        cost: doorShare,
    });
    if (judged) return readHomeRefusal(judged);
    return findReplaceRefusal(world, null, target, homePieces[HomePiece.Door], {
        variant: facing,
        placedBy: readPlayerId(player),
    });
}

/** Why `player` may not take the door `target` out of its doorway on
 *  `world`, or null where the player may: a standing door of a home of the
 *  player's group, outside its night, in reach, and its doorway's space
 *  clear. What stands on the door stays held, since its doorway stays. */
export function findDoorOutRefusal(
    world: World,
    player: PlayerEntity,
    target: Entity,
): BuildRefusalResult | null {
    const hands = readHandsRefusal(world, player);
    if (hands) return hands;
    const record = target.get(PieceTrait);
    const placed = readPlacedFromEntity(target);
    if (
        !record ||
        !placed ||
        record.isStored ||
        placed.piece !== HomePiece.Door
    )
        return {
            refusal: BuildRefusal.Invalid,
            detail: TakeDownRefusalLine.NotAPiece,
        };
    const edit = findHomeEditRefusal(
        world,
        player,
        target,
        TakeDownRefusalLine.NotMember,
    );
    if (edit) return edit;
    if (!isInHammerReach(world, player, placed))
        return { refusal: Refusal.OutOfRange };
    return findReplaceRefusal(
        world,
        null,
        target,
        homePieces[HomePiece.Doorway],
        { variant: readPieceFacing(record.variant) },
    );
}

/** A door a player fitted into its doorway, or took out of it, at its
 *  cell, for the hammer's sound on every page in reach: the swap is the
 *  building kit's system's, whose own events name no player. */
export const DoorSwappedEvent = defineEvent("homeDoorSwapped", {
    isFitted: false,
    x: 0,
    y: 0,
    z: 0,
    quarterTurns: 0,
});

/** Tells every page the door `swapped` stands in was fitted or taken out. */
function emitDoorSwapped(
    step: AuthoritativeStep,
    { swapped, isFitted }: { swapped: Entity; isFitted: boolean },
) {
    const record = swapped.get(PieceTrait);
    if (!record) return;
    emitEvent(
        step,
        DoorSwappedEvent,
        {
            isFitted,
            x: record.x,
            y: record.y,
            z: record.z,
            quarterTurns: record.quarterTurns,
        },
        { entity: swapped },
    );
}

/** Fits a door into the doorway `target` for `player` on the room: judged
 *  first, then the swap and the share's payment in one transaction. The
 *  door, or the refusal. */
export function fitDoor(
    step: AuthoritativeStep,
    player: PlayerEntity,
    target: Entity,
): ReplacePieceResult {
    const refused = findDoorFitRefusal(step.world, player, target);
    if (refused) return refused;
    const variant = readPieceFacing(target.get(PieceTrait)!.variant);
    const holder = findCharacter(step.world, player)!;
    const done = transact(step, () => {
        const swapped = replacePiece(step, target, homePieces[HomePiece.Door], {
            variant,
            placedBy: readPlayerId(player),
        });
        if (swapped.refusal !== undefined) return swapped;
        //  The judge read the share in the bag a moment ago.
        if (!takeCost(step, holder, doorShare))
            throw new Error(
                "home: the door's share left the bag between its judge and its fit.",
            );
        return swapped;
    });
    if (!done.isApplied) return { refusal: Refusal.NoResource };
    if (done.value.refusal === undefined)
        emitDoorSwapped(step, { swapped: done.value.entity, isFitted: true });
    return done.value;
}

/** Takes the door `target` out of its doorway for `player` on the room:
 *  judged first, then swapped for the doorway it stood in, and the door's
 *  share given back, to the bag or at the player's feet. The doorway, or
 *  the refusal. */
export function takeDoorOut(
    step: AuthoritativeStep,
    player: PlayerEntity,
    target: Entity,
): ReplacePieceResult {
    const refused = findDoorOutRefusal(step.world, player, target);
    if (refused) return refused;
    const record = target.get(PieceTrait)!;
    const at = target.get(TransformTrait)?.position;
    const where = at ? { x: at.x, y: at.y, z: at.z } : null;
    const swapped = replacePiece(step, target, homePieces[HomePiece.Doorway], {
        variant: readPieceFacing(record.variant),
    });
    if (swapped.refusal !== undefined) return swapped;
    refundMaterialsToBagOrLoot(step, {
        player,
        character: findCharacter(step.world, player) ?? null,
        cost: doorShare,
        fallbackPosition: where,
        at: where,
    });
    emitDoorSwapped(step, { swapped: swapped.entity, isFitted: false });
    return swapped;
}
