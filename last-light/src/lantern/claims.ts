import {
    castRay,
    createQuery,
    findCharacter,
    findEntity,
    GroundKind,
    GroundTrait,
    readField,
    measureLength,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    Refusal,
    TransformTrait,
    type Entity,
    type HeightfieldSurface,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { findPlayerGroup, GroupTrait } from "../group/group";
import {
    findGroupHome,
    isLanternUser,
    LanternTrait,
    readLanternLights,
    reservationRadius,
    type LanternLight,
} from "./lantern";
import {
    designValley,
    gameValley,
    isClearOfValleyBorder,
    borderStopInset,
    isOnValleyMap,
    type Valley,
} from "./valley";
import {
    lineRadius,
    pinePosition,
    readValleyRoadDistance,
    roadClearance,
    roadHalfWidth,
    topLightRadius,
} from "./land";
import { spawnRingRadius } from "./valley";
import { arenaPastRim, arenaRiseClear, wallMargin } from "../night/table";

import { readCombatMarkSeconds } from "../pvp/combatMark";
import { isActiveNow } from "../group/idle";
import { findPackedLantern } from "./packed";

export {
    lineRadius,
    pinePosition,
    readValleyRoadDistance,
    roadClearance,
    roadHalfWidth,
};

//  Where a lantern may stand, like Rust's building privilege: anywhere in
//  the valley's bowl inside the line and the map, off the plaza and the
//  roads, and outside every other lantern's land. `valley.ts` holds where
//  the Pine, the line and the roads lie. One function judges a planting, so
//  the ghost on the player's page and the room's answer never disagree.

/** Metres round the Pine's trunk that no land may reach: the plaza. */
export const plazaRadius = gameValley.plazaRadius;

/** Metres from the map's middle to each of its sides, which no land may
 *  reach past. */
export const mapHalfSize = gameValley.halfSize;

/** Metres from the Pine to the world's edge where the map is a circle,
 *  undefined where its square is the edge. */
export const mapRadius = gameValley.radius;

/** Whether `x`, `z` lies on the map, `margin` metres in from its edge. */
export const isOnMap = (x: number, z: number, margin = 0) =>
    isOnValleyMap(gameValley, x, z, margin);

/** Whether a player can go to `x`, `z`: inside a round map's stop, or on a
 *  square map. */
export const isInsideStop = (x: number, z: number) =>
    isOnMap(x, z, gameValley.radius === undefined ? 0 : borderStopInset);

/** Whether a body may stand or spawn at `x`, `z`, `margin` metres in from
 *  where it may: clear of a round map's border, or on a square one. */
export const isClearOfBorder = (x: number, z: number, margin = 0) =>
    isClearOfValleyBorder(gameValley, x, z, margin);

/** The four roads from the plaza to the line, by their bearing from the
 *  Pine, from +x toward +z. Straight: the design's roads bend with the
 *  ground. ponytail: a bearing per road; a list of points per road lifts
 *  it, with the fill check's roads beside it. */
export const roadBearings = gameValley.roadBearings;

/** Metres of woods kept between two groups' lands, so two lights that
 *  grow to the top never merge. Two lands of one group stand apart with
 *  no woods between them. */
export const strangerGap = 10;

/** Metres from a map's spawn that no lantern stands nearer: a crowd's
 *  ring, the widest light, a home night's arena past it and the clearance
 *  its hold keeps a stranger from the wall while it rises, so no home's
 *  land, light or fight reaches where players arrive, nor moves them. */
export const arrivalKeepOut =
    spawnRingRadius +
    topLightRadius +
    arenaPastRim +
    arenaRiseClear +
    wallMargin;

/** Metres from the player's character's feet the player plants at. */
export const plantReach = 10;

/** The steepest ground a lantern stands on, as the least upward share of
 *  the ground's normal: about 37 degrees of slope. */
export const flattestNormalY = 0.8;

/** The same steepest ground as its rise over its run, 0.75, which the
 *  map's surface reads. */
export const steepestRise =
    Math.sqrt(1 - flattestNormalY * flattestNormalY) / flattestNormalY;

/** Why a lantern may not stand where the player aims. */
export enum LanternRefusal {
    /** Its land would reach past the line into the Deep. */
    OutsideLine = "outside-line",
    /** Its land would reach past the map's edge. */
    MapEdge = "map-edge",
    /** Its land would reach into the plaza round the Pine. */
    InPlaza = "in-plaza",
    /** Its land would reach a road or the open ground beside it. */
    NearRoad = "near-road",
    /** It stands nearer the map's spawn than `arrivalKeepOut`. */
    NearArrival = "near-arrival",
    /** Its land would overlap another group's, or stand in its own
     *  group's light. */
    OthersLand = "others-land",
    /** The player's group keeps its home already: a group plants one
     *  lantern. */
    HomeExists = "home-exists",
    /** The group's leader is in the world and active, whose call planting
     *  the group's home is, as for its packed lantern (T-1). */
    LeaderHere = "leader-here",
    /** The player carries the combat mark: a marked player plants no
     *  lantern, so nobody makes a light round themselves. */
    Marked = "marked",
    /** No ground under the aim. */
    NoGround = "no-ground",
    /** The ground is too steep, or something stands there. */
    Steep = "steep",
    /** The ground lies under the water, as the lake's bed does. */
    InWater = "in-water",
}

/** Every reason a planting is refused: the game's and the engine's reach. */
export type PlantRefusal = LanternRefusal | typeof Refusal.OutOfRange;

/** The metres from a point to the nearest road's middle line. */
export function readRoadDistance(x: number, z: number): number {
    return readValleyRoadDistance(gameValley, x, z);
}

/** What of the map's ground the ground's rule reads under a lantern's
 *  post. */
export type PostGround = Pick<
    HeightfieldSurface,
    "readSlopeAt" | "isUnderWaterAt"
>;

/** The refusal the valley's own ground gives a lantern at `x`, `z`, its
 *  land the reservation's circle round it, or null where the ground is
 *  claimable. With `ground`, its post must stand dry and no steeper than a
 *  lantern stands. */
export function findGroundRefusal(
    x: number,
    z: number,
    ground?: PostGround,
    landRadius = reservationRadius,
): LanternRefusal | null {
    return findValleyGroundRefusal(gameValley, x, z, ground, landRadius);
}

/** The revision of what `findValleyGroundRefusal` answers, which a
 *  claimable mask is stamped with: raise it with each change to the rule's
 *  own steps, as its numbers are stamped apart. */
export const groundRuleRevision = 2;

/** `findGroundRefusal` on `valley`, for a land of `landRadius`: what the
 *  plant check and the fill's claimable mask both read, so the two never
 *  disagree. */
export function findValleyGroundRefusal(
    valley: Valley,
    x: number,
    z: number,
    ground?: PostGround,
    landRadius = reservationRadius,
): LanternRefusal | null {
    const fromPine = measureLength(x - valley.pine.x, z - valley.pine.z);
    if (fromPine + landRadius > designValley.lineRadius * valley.scale)
        return LanternRefusal.OutsideLine;
    if (Math.max(Math.abs(x), Math.abs(z)) + landRadius > valley.halfSize)
        return LanternRefusal.MapEdge;
    if (fromPine - landRadius < valley.plazaRadius)
        return LanternRefusal.InPlaza;
    if (
        readValleyRoadDistance(valley, x, z) - landRadius <
        roadHalfWidth + roadClearance
    )
        return LanternRefusal.NearRoad;
    if (measureLength(x - valley.spawn.x, z - valley.spawn.z) < arrivalKeepOut)
        return LanternRefusal.NearArrival;
    if (!ground) return null;
    if (ground.isUnderWaterAt({ x, z })) return LanternRefusal.InWater;
    if (ground.readSlopeAt({ x, z }) > steepestRise)
        return LanternRefusal.Steep;
    return null;
}

/** The nearest a new lantern may stand to `other`, for a player of id
 *  `playerId`: lands apart for the player's own group's, and a gap of
 *  woods past them for a stranger's. */
export function readSpacing(other: LanternLight, playerId: string): number {
    const record = other.entity.get(LanternTrait);
    const apart = reservationRadius + other.landRadius;
    return record && isLanternUser(record, playerId)
        ? apart
        : apart + strangerGap;
}

/** The nearest a stranger's lantern may stand to any other, as
 *  `readSpacing` answers a stranger: two lands, each held at
 *  `reservationRadius`, and the gap of woods. */
export const strangerSpacing = reservationRadius * 2 + strangerGap;

/** The lanterns whose land a lantern at `x`, `z` would take, for the
 *  player of id `playerId`: what the ghost draws red. */
export function listCrowdedLanterns(
    lights: readonly LanternLight[],
    playerId: string,
    x: number,
    z: number,
): LanternLight[] {
    return lights.filter(
        (light) =>
            measureLength(light.position.x - x, light.position.z - z) <
            readSpacing(light, playerId),
    );
}

/** What a planting asks for: who plants, and where on the ground. */
export interface PlantOptions {
    player: PlayerEntity;
    x: number;
    z: number;
    /** Who plants the group's home, null for any member: what a page reads
     *  from its view. The room reads it where left out. */
    homePlanter?: string | null;
    /** A group to judge as gone, its lanterns and its membership, so a
     *  reset that takes it can judge the home it plants after. */
    withoutGroup?: Entity;
    /** Where the planter's feet stand for the reach and the ground's
     *  search, where it judges a spot the character is not at yet. */
    feet?: { x: number; y: number; z: number };
}

/** A planting judged: the height the lantern would stand at, or why it
 *  may not. */
export type PlantResult =
    { refusal: null; y: number } | { refusal: PlantRefusal };

const grounds = createQuery(GroundTrait);

/** The heightfield the world's Landscape stands, or undefined with none,
 *  such as a test's bare world, or a block map. */
export function readPostGround(world: World): PostGround | undefined {
    const ground = findEntity(world, grounds);
    const surface = ground && readField(ground, GroundTrait, "surface");
    return surface?.kind === GroundKind.Heightfield ? surface : undefined;
}

const rayFrom = new Vector3();
const down = new Vector3(0, -1, 0);

/** Metres above and below the aimed point the ground is looked for. */
const groundSearch = 400;

/** Who plants `group`'s home on the room: for a packed lantern, its
 *  leader while in this world and active in the last 10 min, or null where
 *  any member in the world may, as when the leader is away or idle (T-1).
 *  A party that never planted holds no packed lantern, so its first member
 *  to plant makes its home: null. */
export function readHomePlanter(world: World, group: Entity): string | null {
    if (!findPackedLantern(world, group)) return null;
    const leader = group.get(GroupTrait)?.leader ?? "";
    const seated = readPlayers(world).find(
        (player) => readPlayerId(player) === leader,
    );
    return seated && isActiveNow(seated, readUnixSeconds(world))
        ? leader
        : null;
}

/** Why the player of `playerId` may not plant a home on `world`, or null
 *  where they may: a player in no group founds one by planting, and a
 *  group that keeps no home, such as one whose home packed, plants it by
 *  its leader when present, or by any member otherwise. `planter` is the
 *  page's read of who plants; the room reads it where left out. */
export function findHomeRefusal(
    world: World,
    playerId: string,
    planter?: string | null,
): LanternRefusal | null {
    const group = findPlayerGroup(world, playerId);
    return group && findGroupHomeRefusal(world, { group, playerId, planter });
}

/** What `findGroupHomeRefusal` takes: the player's group, already found,
 *  the player, and who plants, as `findHomeRefusal`'s `planter`. */
interface GroupHomeRefusalOptions {
    group: Entity;
    playerId: string;
    planter?: string | null;
}

/** `findHomeRefusal` for the player's `group`, already found. */
function findGroupHomeRefusal(
    world: World,
    { group, playerId, planter }: GroupHomeRefusalOptions,
): LanternRefusal | null {
    if (findGroupHome(world, group)) return LanternRefusal.HomeExists;
    const who = planter === undefined ? readHomePlanter(world, group) : planter;
    return who !== null && who !== playerId ? LanternRefusal.LeaderHere : null;
}

/** Judges a planting on `world`, the room's or the player's page's: the
 *  ground, the player's reach, the group's home and every other land. A
 *  player whose group keeps no home plants one, and a group that keeps its
 *  home plants none. The one answer both ends read. */
export function judgePlanting(
    world: World,
    { player, x, z, homePlanter, withoutGroup, feet: given }: PlantOptions,
): PlantResult {
    const playerId = readPlayerId(player);
    const found = findPlayerGroup(world, playerId);
    const group = found === withoutGroup ? null : found;
    const ground = findGroundRefusal(x, z, readPostGround(world));
    if (ground) return { refusal: ground };
    const character = findCharacter(world, player);
    const feet = given ?? character?.get(TransformTrait)?.position;
    if (!feet || measureLength(feet.x - x, feet.z - z) > plantReach)
        return { refusal: Refusal.OutOfRange };
    if (readCombatMarkSeconds(world, player) > 0)
        return { refusal: LanternRefusal.Marked };
    const refusal =
        group &&
        findGroupHomeRefusal(world, {
            group,
            playerId,
            planter: homePlanter,
        });
    if (refusal) return { refusal };
    const lights = readLanternLights(world).filter(
        (light) => !withoutGroup || light.group !== withoutGroup,
    );
    if (listCrowdedLanterns(lights, playerId, x, z).length > 0)
        return { refusal: LanternRefusal.OthersLand };
    rayFrom.set(x, feet.y + groundSearch / 2, z);
    const hit = castRay(world, {
        from: rayFrom,
        direction: down,
        maxDistance: groundSearch,
        ...(character && { ignore: [character] }),
    });
    if (!hit) return { refusal: LanternRefusal.NoGround };
    if (hit.normal.y < flattestNormalY)
        return { refusal: LanternRefusal.Steep };
    //  The ground found may lie far above or below the character, such as
    //  on a ledge: reach counts the height too.
    if (
        measureLength(feet.x - x, feet.y - hit.point.y, feet.z - z) > plantReach
    )
        return { refusal: Refusal.OutOfRange };
    return { refusal: null, y: hit.point.y };
}
