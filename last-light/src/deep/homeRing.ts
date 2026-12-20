import {
    CharacterTrait,
    cosine,
    createQuery,
    DownedTrait,
    findCharacterPlayer,
    hashNumbers,
    isCharacterClearAt,
    measureLength,
    readEach,
    readRespawnCount,
    readRespawnPoint,
    readTickIndex,
    readWorldTick,
    sine,
    TransformTrait,
    type Entity,
    type PlayerEntity,
    type RespawnPoint,
    type World,
} from "@spawnite/engine/core";
import type { Vector3Like } from "three";
import { readLanternLights } from "../lantern/lantern";
import { readNightClock } from "../night/clock";
import {
    readDayRadius,
    readSettledLightDistance,
    type LightField,
} from "../night/dark";
import { readFirstDusks } from "../night/firstDusk";
import { isUnderWaterAt, readGroundHeight } from "../night/ground";
import { isPineRunning } from "../pine/event";
import { isInPineDark } from "../pine/rules";
import { isPastHomeLine } from "../pvp/zone";

//  Where a respawn stands a player at home: on a strip just past the edge
//  of the home's light by day, where no piece may stand, so no wall of the
//  group's boxes them in, and just inside the edge where the dark lies
//  past it, at night or round a home bell's night. A handful of spots
//  round the edge, one picked at random among the clear ones so two
//  members do not stack, facing the lantern. With every one blocked, a
//  clear spot beside the Pine, as for a home that burns no light.

/** Metres past and inside the light's edge the two strips of spots stand. */
export const homeEdgeOffsetMetres = 1.5;

/** Spots on each strip, spread evenly round the edge. */
const edgeSpotCount = 12;

/** A spot a home respawn may stand a player on. */
export interface HomeEdgeSpot {
    x: number;
    z: number;
    /** The yaw that faces the lantern from the spot. */
    facing: number;
    /** Whether it stands inside the light's edge. */
    isInside: boolean;
}

/** The home whose edge a respawn stands a player at: its post and its
 *  light's radius. */
export interface HomeEdge {
    position: Pick<Vector3Like, "x" | "z">;
    radius: number;
}

/** A home respawn's question: the home whose edge it stands the player
 *  at, the Pine's stand for a blocked edge, and who stands. */
export interface HomeStandRequest {
    world: World;
    home: HomeEdge;
    pine: Vector3Like;
    player: PlayerEntity | null;
    character: Entity | null;
}

/** A home respawn's question and the seed that picks among clear spots. */
export interface HomeStandPick extends HomeStandRequest {
    seed: number;
}

/** The spots round `home`'s light: the strip past its edge, then the
 *  strip inside it, each from an angle `seed` picks. */
export function listHomeEdgeSpots(
    { position: post, radius }: HomeEdge,
    seed: number,
): HomeEdgeSpot[] {
    const baseAngle = hashNumbers(seed, 0) * Math.PI * 2;
    const spots: HomeEdgeSpot[] = [];
    for (const isInside of [false, true]) {
        const away = radius + (isInside ? -1 : 1) * homeEdgeOffsetMetres;
        for (let index = 0; index < edgeSpotCount; index++) {
            const theta =
                baseAngle +
                ((index + (isInside ? 0.5 : 0)) / edgeSpotCount) * Math.PI * 2;
            //  Forward at yaw 0 is (0, 0, -1), so yaw pi/2 - theta faces
            //  along (-cos(theta), 0, -sin(theta)), back toward the post.
            spots.push({
                x: post.x + cosine(theta) * away,
                z: post.z + sine(theta) * away,
                facing: Math.PI / 2 - theta,
                isInside,
            });
        }
    }
    return spots;
}

/** What `pickHomeEdgeSpot` picks among. */
export interface HomeEdgePick<Spot extends Pick<HomeEdgeSpot, "isInside">> {
    spots: readonly Spot[];
    isClear: (spot: Spot) => boolean;
    seed: number;
}

/** The spot a respawn takes among `spots`: one of the clear ones past the
 *  edge, picked by `seed`, else one of the clear ones inside it, else
 *  null where `isClear` passes none. */
export function pickHomeEdgeSpot<Spot extends Pick<HomeEdgeSpot, "isInside">>({
    spots,
    isClear,
    seed,
}: HomeEdgePick<Spot>): Spot | null {
    for (const isInside of [false, true]) {
        const clear = spots.filter(
            (spot) => spot.isInside === isInside && isClear(spot),
        );
        if (clear.length > 0)
            return clear[Math.floor(hashNumbers(seed, 1) * clear.length)];
    }
    return null;
}

/** Metres of clearance kept from other characters (standing or downed) and
 *  other downed players' reserved home-ring spots, so simultaneous respawns
 *  spread out. */
export const characterClearanceMetres = 1;

/** Steps between searches of the edge again, while a fallback stands. */
const blockedFallbackRecheckSteps = 60;
const allCharacters = createQuery(CharacterTrait, TransformTrait);
const downedCharacters = createQuery(CharacterTrait, DownedTrait);

//  Scratch vector written in place during candidate collider tests.
const candidatePosition = { x: 0, y: 0, z: 0 };

/** Whether another character (standing or downed, matching `spawnPlace.ts`) or
 *  another downed player's reserved respawn point sits within
 *  `characterClearanceMetres` of `(x, z)`. */
function isCrowdedByCharacter(
    world: World,
    x: number,
    z: number,
    selfPlayer: PlayerEntity | null,
    selfCharacter: Entity | null,
): boolean {
    let crowded = false;
    readEach(world, allCharacters, ([, { position }], entity) => {
        if (crowded || entity === selfCharacter) return;
        if (
            measureLength(position.x - x, position.z - z) <
            characterClearanceMetres
        )
            crowded = true;
    });
    if (crowded) return true;
    readEach(world, downedCharacters, (_, otherCharacter) => {
        if (crowded || otherCharacter === selfCharacter) return;
        const otherPlayer = findCharacterPlayer(world, otherCharacter);
        if (!otherPlayer || otherPlayer === selfPlayer) return;
        const reserved = readRespawnPoint(otherPlayer);
        if (!reserved) return;
        if (
            measureLength(reserved.position.x - x, reserved.position.z - z) <
            characterClearanceMetres
        )
            crowded = true;
    });
    return crowded;
}

/** Ground height at `(x, z)` when dry and clear of colliders for `character`,
 *  or `NaN` when blocked. */
function readClearGroundY(
    world: World,
    x: number,
    z: number,
    character: Entity | null,
): number {
    if (isUnderWaterAt(world, x, z)) return Number.NaN;
    const groundY = readGroundHeight(world, x, z);
    if (!character) return groundY;
    candidatePosition.x = x;
    candidatePosition.y = groundY;
    candidatePosition.z = z;
    return isCharacterClearAt(world, character, candidatePosition)
        ? groundY
        : Number.NaN;
}

//  The settled light of each world, read once a step: every downed
//  player's kept spot is checked against it each step.
const settledFields = new WeakMap<World, { tick: number; field: LightField }>();

/** The light no player carries in `world` now: the day, each lit
 *  lantern's, and each home bell's column of dark, which a bell starts at
 *  any hour. Null for a world with no clock, which reads as day. */
function readSettledField(world: World): LightField | null {
    const clock = readNightClock(world);
    if (!clock) return null;
    const tick = readTickIndex(readWorldTick(world));
    const kept = settledFields.get(world);
    if (kept?.tick === tick) return kept.field;
    const field: LightField = {
        lights: readLanternLights(world)
            .filter((light) => light.isLit)
            .map(({ position, radius }) => ({
                x: position.x,
                z: position.z,
                radius,
            })),
        lamps: [],
        darks: readFirstDusks(world),
        dayRadius: readDayRadius(clock),
    };
    settledFields.set(world, { tick, field });
    return field;
}

/** Whether a light no player carries lights `x`, `z` of `world` now. */
function isLitAt(world: World, x: number, z: number): boolean {
    const field = readSettledField(world);
    return !field || readSettledLightDistance(field, x, z) >= 0;
}

/** The ground's height at `spot` where a respawn may stand `character`
 *  there: lit, inside the valley's line and outside the Pine's running
 *  fight, dry, clear of colliders and of other characters. `NaN` where it
 *  may not. */
function readStandY(
    {
        world,
        player,
        character,
    }: Pick<HomeStandRequest, "world" | "player" | "character">,
    { x, z }: Pick<HomeEdgeSpot, "x" | "z">,
): number {
    if (isPastHomeLine({ x, z }) || !isLitAt(world, x, z)) return Number.NaN;
    if (isInPineDark(x, z) && isPineRunning(world)) return Number.NaN;
    const groundY = readClearGroundY(world, x, z, character);
    if (Number.isNaN(groundY)) return groundY;
    return isCrowdedByCharacter(world, x, z, player, character)
        ? Number.NaN
        : groundY;
}

/** Where a home respawn stood the player, from the best to the last. */
export enum HomeStandKind {
    /** A spot on a strip at the edge of the home's light. */
    Edge = "edge",
    /** Beside the Pine, every spot at the home's edge blocked. */
    Pine = "pine",
}

/** The rings round the Pine's stand a blocked home's respawn tries, and
 *  how far from the stand its spots reach. */
const pineFallbackRadii = [1.5, 3, 5, 7] as const;
const pineFallbackAngles = 16;
export const pineFallbackReach = 7.05;

/** What a respawn point already set stands as for `home` and `pine`, the
 *  Pine's stand: a spot on a strip at the home's edge, one of the Pine's
 *  spots for a blocked home, or null, one this home's search did not
 *  pick, such as a former home's. */
export function readKeptSpot(
    { home, pine }: Pick<HomeStandRequest, "home" | "pine">,
    spot: Pick<HomeEdgeSpot, "x" | "z">,
): HomeStandKind | null {
    const away = measureLength(
        spot.x - home.position.x,
        spot.z - home.position.z,
    );
    if (Math.abs(away - home.radius) <= homeEdgeOffsetMetres + 0.05)
        return HomeStandKind.Edge;
    if (measureLength(spot.x - pine.x, spot.z - pine.z) <= pineFallbackReach)
        return HomeStandKind.Pine;
    return null;
}

/** Whether `spot`, a respawn already pointed, may still stand the player.
 *  A spot on a strip at `home`'s edge is kept while it stays lit, inside
 *  the line and clear. One beside `pine`, the Pine's stand, is kept while
 *  it stays clear, and given up every `blockedFallbackRecheckSteps` so the
 *  edge is searched again. Any other is given up at once. */
export function isHomeRespawnPointKept(
    request: HomeStandRequest,
    spot: Pick<HomeEdgeSpot, "x" | "z">,
): boolean {
    const { world, player, character } = request;
    switch (readKeptSpot(request, spot)) {
        case HomeStandKind.Edge:
            return !Number.isNaN(readStandY(request, spot));
        case HomeStandKind.Pine:
            return (
                readTickIndex(readWorldTick(world)) %
                    blockedFallbackRecheckSteps !==
                    0 &&
                !Number.isNaN(
                    readClearGroundY(world, spot.x, spot.z, character),
                ) &&
                !isCrowdedByCharacter(world, spot.x, spot.z, player, character)
            );
        default:
            return false;
    }
}

/** Deterministic 32-bit integer seed for a home respawn's spot, varying
 *  across ticks, lives and players. */
export function readHomeRingSeed(
    world: World,
    player: Entity,
    character: Entity | null,
): number {
    return (
        (Math.imul(readTickIndex(readWorldTick(world)) + 1, 0x9e3779b1) ^
            Math.imul(
                character ? readRespawnCount(character) + 1 : 1,
                0x85ebca6b,
            ) ^
            Math.imul(player.id() + 1, 0xc2b2ae35)) >>>
        0
    );
}

/** A clear spot at or round `pine`, the Pine's stand: the stand itself
 *  where clear, else the first clear one on rings round it, else the
 *  first clear one some character crowds, else the stand. */
function pickClearPineSpot({
    world,
    pine,
    player,
    character,
    seed,
}: HomeStandPick): RespawnPoint {
    const candidates: { x: number; z: number }[] = [{ x: pine.x, z: pine.z }];
    const baseAngle = hashNumbers(seed, 99) * Math.PI * 2;
    for (const radius of pineFallbackRadii)
        for (let attempt = 0; attempt < pineFallbackAngles; attempt++) {
            const theta =
                baseAngle + (attempt / pineFallbackAngles) * Math.PI * 2;
            candidates.push({
                x: pine.x + cosine(theta) * radius,
                z: pine.z + sine(theta) * radius,
            });
        }
    let crowded: RespawnPoint | null = null;
    for (const { x, z } of candidates) {
        const y = readClearGroundY(world, x, z, character);
        if (Number.isNaN(y)) continue;
        const point: RespawnPoint = { position: { x, y, z } };
        if (!isCrowdedByCharacter(world, x, z, player, character)) return point;
        crowded ??= point;
    }
    //  ponytail: with every spot within 7 m of the Pine's stand blocked,
    //  the stand itself. No land is claimed on the plaza, so only the
    //  map's own solids stand there; a checked backup site would lift it.
    return crowded ?? { position: { x: pine.x, y: pine.y, z: pine.z } };
}

/** Where a home respawn stands the player, and which search found it. */
export interface HomeStand {
    point: RespawnPoint;
    kind: HomeStandKind;
}

/** Where a home respawn stands `player`, and which search found it: a
 *  clear spot at `home`'s edge picked by `seed`, facing the lantern, else
 *  a clear one beside `pine`, the Pine's stand. */
export function resolveHomeStand(pick: HomeStandPick): HomeStand {
    const { home, seed } = pick;
    const heights = new Map<HomeEdgeSpot, number>();
    const isClear = (spot: HomeEdgeSpot) => {
        const y = readStandY(pick, spot);
        heights.set(spot, y);
        return !Number.isNaN(y);
    };
    const toPoint = (spot: HomeEdgeSpot): RespawnPoint => ({
        position: { x: spot.x, y: heights.get(spot) ?? 0, z: spot.z },
        facing: spot.facing,
    });
    const edge = pickHomeEdgeSpot({
        spots: listHomeEdgeSpots(home, seed),
        isClear,
        seed,
    });
    if (edge) return { point: toPoint(edge), kind: HomeStandKind.Edge };
    return { point: pickClearPineSpot(pick), kind: HomeStandKind.Pine };
}

/** Where a home respawn stands `player`, for the free respawn and a
 *  knockout alike: `resolveHomeStand`'s spot. */
export function resolveHomeStandDestination(pick: HomeStandPick): RespawnPoint {
    return resolveHomeStand(pick).point;
}
