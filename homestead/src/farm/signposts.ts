import {
    defineEvent,
    InteractChoiceTrait,
    measureLength,
    readPlayers,
    TeleportRefusal,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
    type Position,
    type World,
} from "@spawnite/engine/core";
import harbour from "../maps/harbour.json";
import homestead from "../maps/homestead.json";
import mine from "../maps/mine.json";
import village from "../maps/village.json";
import {
    findMapBefore,
    FarmMap,
    FarmMapTrait,
    isMapOpen,
    isSignpostMap,
    LeftMapTrait,
    SignpostTrait,
    requireRoad,
    signpostMaps,
    type RoadEnd,
    type SignpostMap,
} from "./maps";
import { leaveMap } from "./save";
import { TownDoorTrait } from "./townDoorTrait";

//  Stardew Valley's minecarts jump between a few fixed stops once
//  repaired, and Animal Crossing has no fast travel. A signpost here
//  stands at each outdoor map's first road and takes the player to any
//  outdoor map they have stood on, with no repair, cost or cooldown,
//  since the walk is what the player tires of.

/** A trip to the town the platform refused: whose, and why. */
export const TownTripRefusedEvent = defineEvent(
    "townTripRefused",
    () => ({
        by: null as Entity | null,
        reason: TeleportRefusal.Unavailable as TeleportRefusal,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** The ground every outdoor map's road and signpost stand on. */
const signpostGroundHeight = 1;

/** A map file's `road-sign`, the signpost a press takes the player from,
 *  drawn by the map file and pressed through the entity standing on it. */
interface RoadSignProp {
    position: number[];
}

const readSignPlace = ({
    position: [x = 0, z = 0],
}: RoadSignProp): Position => [x, signpostGroundHeight, z];

/** Where each map's signpost stands: its map file's road sign, beside
 *  the end of its first road, where a walk in arrives. */
export const signpostPlaces: Record<SignpostMap, Position> = {
    [FarmMap.Farm]: readSignPlace(homestead.props["road-sign"]),
    [FarmMap.Village]: readSignPlace(village.props["road-sign"]),
    [FarmMap.Harbour]: readSignPlace(harbour.props["road-sign"]),
    [FarmMap.Mine]: readSignPlace(mine.props["road-sign"]),
};

/** Metres within which a farmer's press reaches a signpost. */
export const signpostReach = 1.4;

/** Metres from its signpost a pick lands the farmer: inside the press's
 *  reach, so its prompt shows on arrival, and clear of the post. */
const landingDistance = 1.1;

/** Where the player arrives on `map` from a signpost: beside it, toward
 *  the end of the map's first road, the one back toward the farm or the
 *  farm's road to the village, and facing as a walk in by that road
 *  faces. */
export function readSignpostArrival(map: SignpostMap): RoadEnd {
    const { position, facing } = requireRoad(
        map,
        findMapBefore(map) ?? FarmMap.Village,
    ).end;
    const [signX, , signZ] = signpostPlaces[map];
    const towardX = position[0] - signX;
    const towardZ = position[2] - signZ;
    const scale = landingDistance / measureLength(towardX, towardZ);
    return {
        position: [
            signX + towardX * scale,
            position[1],
            signZ + towardZ * scale,
        ],
        facing,
    };
}

/** The maps `world`'s player has stood on that the signpost on `from`
 *  takes them to, in the route's order. The signpost's own map, never
 *  the one the player stands on, is left out, so a map left keeps its
 *  list, and its press, as they were. */
export function listSignpostMaps(world: World, from: FarmMap) {
    const visited = world.get(FarmMapTrait)?.visited ?? [];
    return signpostMaps.filter((map) => map !== from && visited.includes(map));
}

/** Why a signpost's travel is refused. */
export enum TravelRefusal {
    /** The player's character stands at no signpost. */
    NoSignpost = "no-signpost",
    /** The player has not stood on the map yet, or stands on it now. */
    NotListed = "not-listed",
    /** A load the player sent to town has no answer yet, and the farm
     *  stands still until it has. */
    Sending = "sending",
}

/** Whether `player`'s press stands at a signpost of the map the player
 *  stands on. A road or a pick that named the next map marked this map's
 *  signpost left with its other presses, so a second pick before the
 *  next scene mounts finds none. */
export function isAtSignpost(player: Entity) {
    const sign = player.get(InteractChoiceTrait)?.interactable;
    return !!sign?.has(SignpostTrait) && !sign.has(LeftMapTrait);
}

/** What `travelBySignpost` takes: the player, whose press stands at the
 *  signpost, and the map. */
export interface TravelOptions {
    player: Entity;
    to: FarmMap;
}

/** Takes the player from the signpost their character stands at to
 *  `to`'s signpost, as a road takes them: the map left kept and its
 *  presses taken out of play. A refusal where they stand at none, as
 *  on a map left, or `to` is not on its list. */
export function travelBySignpost(
    step: AuthoritativeStep,
    { player, to }: TravelOptions,
): TravelRefusal | null {
    if (!isAtSignpost(player)) return TravelRefusal.NoSignpost;
    if (player.has(TownDoorTrait)) return TravelRefusal.Sending;
    const here = step.world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    if (!isSignpostMap(to) || !listSignpostMaps(step.world, here).includes(to))
        return TravelRefusal.NotListed;
    const arrival = readSignpostArrival(to);
    return leaveMap(step, step.world, { to, arrival })
        ? null
        : TravelRefusal.NotListed;
}

/** Why the world map's boot refuses a trip. */
export enum MapTravelRefusal {
    /** No road to the map stands open yet. */
    Closed = "closed",
    /** The player has not stood on the map yet: the first walk there is
     *  theirs. */
    Unvisited = "unvisited",
    /** The player stands on the map now. */
    Here = "here",
    /** A trip the player took has yet to arrive. */
    Pending = "pending",
    /** A load the player sent to town has no answer yet, and the farm
     *  stands still until it has. */
    Sending = "sending",
}

/** Why the world map's boot would refuse to take `world`'s player to
 *  `to`, or null where it takes them: a map opened and stood on, away
 *  from it, with no trip pending. The one rule the boot and its command
 *  both read. */
export function readMapTravelRefusal(
    world: World,
    to: FarmMap,
): MapTravelRefusal | null {
    if (readPlayers(world).some((player) => player.has(TownDoorTrait)))
        return MapTravelRefusal.Sending;
    const at = world.get(FarmMapTrait);
    if (at?.requested != null) return MapTravelRefusal.Pending;
    if ((at?.map ?? FarmMap.Farm) === to) return MapTravelRefusal.Here;
    if (!isMapOpen(world, to)) return MapTravelRefusal.Closed;
    if (!isSignpostMap(to) || !at?.visited.includes(to))
        return MapTravelRefusal.Unvisited;
    return null;
}

/** Whether the world map's boot takes `world`'s player to `to`. */
export const canTravelTo = (world: World, to: FarmMap) =>
    readMapTravelRefusal(world, to) === null;

/** Takes the player to `to`'s signpost from wherever they stand, as a
 *  signpost does from beside it: the world map's boot. */
export function travelByMap(
    step: AuthoritativeStep,
    to: FarmMap,
): MapTravelRefusal | null {
    const refusal = readMapTravelRefusal(step.world, to);
    if (refusal || !isSignpostMap(to)) return refusal;
    return leaveMap(step, step.world, { to, arrival: readSignpostArrival(to) })
        ? null
        : MapTravelRefusal.Pending;
}
