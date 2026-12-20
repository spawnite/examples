import type { GroundPoint } from "../combat/swordplay";

//  Where the guide's dog waits while an enemy near the player is awake
//  or about to wake.
//  Companions in Zelda and Hades (from memory) keep out of the player's
//  line to a foe rather than stand in it, and the farm's enemies mark
//  their blow on the ground the player must read whole. So the dog waits
//  a few steps behind the player, on the far side from the nearest enemy
//  and out of every awake enemy's reach, and keeps that place until it
//  stands wrong by a clear margin, so it never jitters as the player
//  circles.

/** An awake enemy: where it stands and the metres its blow reaches. */
export interface FightEnemy extends GroundPoint {
    reach: number;
}

/** What the dog's place in a fight is found from. */
export interface FightPlaceOptions {
    player: GroundPoint;
    /** Every enemy awake near the player. */
    enemies: readonly FightEnemy[];
    /** Whether the dog can stand at a point, such as on the navmesh. */
    isFree: (point: GroundPoint) => boolean;
    /** Whether the dog can walk to a free point from the player's side,
     *  such as by a route no shut gate cuts. Asked last, of a point that
     *  passed every other check, as it costs the most. */
    isReachable: (point: GroundPoint) => boolean;
}

/** Metres behind the player it waits first, then further out where that
 *  stands in a reach; metres a new place stands clear past an enemy's
 *  reach and off the line from the player to it; and the looser metres a
 *  place it already holds may come to, and how far from the player it may
 *  be left. Where none is clear, the metres more room another place must
 *  give to be worth the move. */
export const fightPlaceTuning = {
    radii: [2.8, 4.3, 5.8],
    clearOfReach: 1.2,
    clearOfLine: 1.5,
    keptOfReach: 0.5,
    keptOfLine: 0.8,
    keptFromPlayer: 6.5,
    roomierBy: 0.5,
};

/** Radians off straight behind the player it tries, in order: behind
 *  first, then each side, the side nearer the dog first, round to the
 *  enemy's side, which another enemy behind the player can leave the only
 *  clear one. */
const turns = [0, 1, 2, 3, 4].map((step) => (step * Math.PI) / 4);

/** Where the dog makes for in a fight, and whether it stands clear there,
 *  or is only the free place with the most room, where none is clear. */
export interface FightPlaceResult {
    place: GroundPoint;
    isClear: boolean;
}

/** Whether `place` stands at least `ofReach` past every enemy's reach and
 *  `ofLine` off every line from the player to one. */
function isClear(
    { player, enemies }: FightPlaceOptions,
    place: GroundPoint,
    ofReach: number,
    ofLine: number,
) {
    return enemies.every(
        (enemy) =>
            measureOff(place, enemy) >= enemy.reach + ofReach &&
            measureToSegment(place, player, enemy) >= ofLine,
    );
}

/** Whether the dog may keep `place` in the fight: clear of every reach
 *  and line by the looser margin, and near enough the player. */
export const isFightPlaceKept = (
    options: FightPlaceOptions,
    place: GroundPoint,
) =>
    measureOff(place, options.player) <= fightPlaceTuning.keptFromPlayer &&
    isClear(
        options,
        place,
        fightPlaceTuning.keptOfReach,
        fightPlaceTuning.keptOfLine,
    );

/** Metres of room `place` keeps in the fight: the least, over every
 *  enemy, of how far it stands past the enemy's reach and off the line
 *  from the player to it. Below 0 inside a reach. */
const measureFightRoom = (
    { player, enemies }: FightPlaceOptions,
    place: GroundPoint,
) =>
    enemies.reduce(
        (least, enemy) =>
            Math.min(
                least,
                measureOff(place, enemy) - enemy.reach,
                measureToSegment(place, player, enemy),
            ),
        Infinity,
    );

/** The place the dog makes for in a fight, from where it stands at
 *  `held`: behind the player away from the nearest enemy, or the nearest
 *  clear side where that is taken. Where no place round the player is
 *  clear, the reachable free one with the most room; null where no ground
 *  round the player is free and reachable. A dog not yet placed, at no finite `held`, reads as
 *  standing at the player. */
export function findFightPlace(
    options: FightPlaceOptions,
    held: GroundPoint,
): FightPlaceResult | null {
    const { player, enemies, isFree, isReachable } = options;
    const from =
        Number.isFinite(held.x) && Number.isFinite(held.z) ? held : player;
    const nearest = enemies.reduce<FightEnemy | null>(
        (best, enemy) =>
            best && measureOff(best, player) <= measureOff(enemy, player)
                ? best
                : enemy,
        null,
    );
    if (!nearest) return null;
    const off = measureOff(player, nearest);
    //  Straight away from the enemy, or south where the player stands on
    //  its middle.
    const awayX = off > 0 ? (player.x - nearest.x) / off : 0;
    const awayZ = off > 0 ? (player.z - nearest.z) / off : 1;
    const readTurned = (turn: number, radius: number): GroundPoint => ({
        x:
            player.x +
            (awayX * Math.cos(turn) - awayZ * Math.sin(turn)) * radius,
        z:
            player.z +
            (awayX * Math.sin(turn) + awayZ * Math.cos(turn)) * radius,
    });
    let roomiest: GroundPoint | null = null;
    let room = -Infinity;
    for (const turn of turns) {
        const sides = turn === 0 || turn === Math.PI ? [turn] : [turn, -turn];
        const [first] = fightPlaceTuning.radii;
        sides.sort(
            (one, other) =>
                measureOff(readTurned(one, first), from) -
                measureOff(readTurned(other, first), from),
        );
        for (const side of sides)
            for (const radius of fightPlaceTuning.radii) {
                const place = readTurned(side, radius);
                if (!isFree(place)) continue;
                const isPlaceClear = isClear(
                    options,
                    place,
                    fightPlaceTuning.clearOfReach,
                    fightPlaceTuning.clearOfLine,
                );
                const placeRoom = measureFightRoom(options, place);
                if (!isPlaceClear && placeRoom <= room) continue;
                if (!isReachable(place)) continue;
                if (isPlaceClear) return { place, isClear: true };
                roomiest = place;
                room = placeRoom;
            }
    }
    return roomiest && { place: roomiest, isClear: false };
}

/** Metres over the ground between two points. */
const measureOff = (from: GroundPoint, to: GroundPoint) =>
    Math.hypot(to.x - from.x, to.z - from.z);

/** Metres from `point` to the nearest point of the segment from `from` to
 *  `to`. */
function measureToSegment(
    point: GroundPoint,
    from: GroundPoint,
    to: GroundPoint,
) {
    const alongX = to.x - from.x;
    const alongZ = to.z - from.z;
    const length = alongX * alongX + alongZ * alongZ;
    const share =
        length > 0
            ? Math.min(
                  Math.max(
                      ((point.x - from.x) * alongX +
                          (point.z - from.z) * alongZ) /
                          length,
                      0,
                  ),
                  1,
              )
            : 0;
    return Math.hypot(
        point.x - from.x - alongX * share,
        point.z - from.z - alongZ * share,
    );
}

/** The place the dog makes for, from what a search `found` and the place
 *  it `held`: one found clear, or one found with more room by a margin
 *  than a held place still near the player. A held place left past
 *  `keptFromPlayer` gives way to anything found, and to nothing where the
 *  search found none. */
export function pickFightPlace(
    options: FightPlaceOptions,
    found: FightPlaceResult | null,
    held: GroundPoint | null,
): GroundPoint | null {
    const isNear =
        !!held &&
        measureOff(held, options.player) <= fightPlaceTuning.keptFromPlayer;
    if (!found) return isNear ? held : null;
    if (found.isClear || !held || !isNear) return found.place;
    return measureFightRoom(options, found.place) >
        measureFightRoom(options, held) + fightPlaceTuning.roomierBy
        ? found.place
        : held;
}
