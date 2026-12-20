import {
    createQuery,
    readEach,
    readLocalPlayer,
    readPlayerId,
    readPlayers,
    type World,
} from "@spawnite/engine/core";
import { readPlayerName } from "@spawnite/engine/core";
import { findPlayerGroup, GroupTrait } from "../group/group";
import {
    findGroupPositions,
    GroupPositionsTrait,
    standingUntil,
} from "../group/positions";
import { bandStarts, Band } from "../gathering/bands";
import { lineRadius, pinePosition, plazaRadius } from "../lantern/claims";
import { readPineNotice, type PineNotice } from "../pine/notice";
import {
    findGroupHome,
    readLanternLight,
    readLanternLights,
    type LanternLevel,
    type LanternLight,
} from "../lantern/lantern";
import {
    readMapLands,
    readMapPvpZone,
    type MapLand,
    type MapPvpZone,
} from "../lantern/mapLands";
import { SiegeStage, SiegeTrait } from "../night/siege";
import { isPineSiege } from "../pine/eventTrait";
import { readMemberLook, type MemberLook } from "./mapMarks";

//  What Last Light's map shows at a world state, apart from how it draws:
//  the Pine and its plaza, the line and the Deep's bands, every lantern's
//  land and light, the dark player damage is on, each siege's glow and
//  lanes, and the reader's group's members. The design page's claim map
//  and the siege's glow set what it holds; a view draws it, a test reads
//  it.

/** One lantern on the map: its land as the reader reads it, and its own. */
export interface MapLantern extends MapLand {
    level: LanternLevel;
    /** Whether it burns below a quarter of its tank, dimmed. */
    isLow: boolean;
    /** Whether it is the reader's group's. */
    isReaders: boolean;
    /** Its group's leader's name, where the leader is in the room. */
    ownerName: string | null;
}

/** A siege on the map: the glow of one being fought, neighbors' to walk
 *  to, and its lanes, the bearings its waves come down. */
export interface MapSiege {
    x: number;
    z: number;
    /** The light's radius the glow and the lanes stand round. */
    lightRadius: number;
    stage: SiegeStage;
    /** Each lane's bearing from the lantern, in radians from +x toward
     *  +z, as the night marks them from the bell. */
    laneBearings: number[];
    /** Whether the reader's group called it. */
    isReaders: boolean;
}

/** A member of the reader's group, where their character stands and the
 *  way it faces, from the group's positions the room sends its members. */
export interface MapMember {
    id: string;
    x: number;
    z: number;
    yawRadians: number;
    name: string;
    look: MemberLook;
    /** Whether they lie knocked out, waiting on a revive. */
    isKnockedOut: boolean;
}

/** Everything the map shows for one reader. */
export interface MapPicture {
    pine: { x: number; z: number };
    plazaRadius: number;
    /** The Pine's event's notice from its ring to its end, or null. */
    pineNotice: PineNotice | null;
    /** The line's radius from the Pine, and where each of the Deep's
     *  bands 2 to 4 starts, from the Pine. */
    lineRadius: number;
    bandRadii: [second: number, third: number, fourth: number];
    lanterns: MapLantern[];
    pvpZone: MapPvpZone;
    sieges: MapSiege[];
    members: MapMember[];
    /** The reader's own look in their group, null in none. */
    readerLook: MemberLook | null;
}

/** The stages of a siege being fought, whose glow the map shows. */
const foughtStages: ReadonlySet<SiegeStage> = new Set([
    SiegeStage.Ready,
    SiegeStage.Wave,
    SiegeStage.Gap,
]);

const sieges = createQuery(SiegeTrait);

/** Metres from a night's lantern within which its fight is the reader's
 *  to see: past a home's light and the room's interest radius round the
 *  reader, 60 m, from which the page holds its creatures. */
export const nightReach = 150;

/** Whether a night is fought that the reader of id `readerId`, standing at
 *  `at`, plays or watches: their group's own wherever they stand, or
 *  another within `nightReach` of them, the Pine's event at the Pine. */
export function isNightNear(
    world: World,
    readerId: string,
    at: { x: number; z: number } | null,
): boolean {
    const readerGroup = findPlayerGroup(world, readerId);
    let isNear = false;
    readEach(world, sieges, ([{ stage, lantern }], siege) => {
        if (isNear || !foughtStages.has(stage)) return;
        const light = lantern && readLanternLight(world, lantern);
        const place = light
            ? light.position
            : isPineSiege(siege)
              ? pinePosition
              : null;
        if (!place) return;
        isNear =
            (!!light && !!readerGroup && light.group === readerGroup) ||
            (!!at && Math.hypot(place.x - at.x, place.z - at.z) <= nightReach);
    });
    return isNear;
}

/** The sieges being fought on `world`, each at its lantern. */
function readMapSieges(
    world: World,
    lights: readonly LanternLight[],
    readerGroup: ReturnType<typeof findPlayerGroup>,
): MapSiege[] {
    const found: MapSiege[] = [];
    readEach(world, sieges, ([record]) => {
        if (!foughtStages.has(record.stage) || !record.lantern) return;
        const light = lights.find((each) => each.entity === record.lantern);
        if (!light) return;
        //  The night marks the lanes from the bell; one where a record
        //  holds none, as the rim draws it.
        const lanes = Math.max(record.lanes, 1);
        const step = (Math.PI * 2) / lanes;
        found.push({
            x: light.position.x,
            z: light.position.z,
            lightRadius: light.radius,
            stage: record.stage,
            laneBearings: Array.from(
                { length: lanes },
                (_, lane) => record.laneAngle + lane * step,
            ),
            isReaders: light.group === readerGroup,
        });
    });
    return found;
}

/** Says that the positions of the group whose id is `groupId` do not
 *  hold a number in each slot, and shows no member from them. */
function refuseMembers(groupId: string): MapMember[] {
    console.error(
        `groupPositions of group ${groupId} does not hold a player, x, z and yaw number in each slot: only showGroupPositions writes it, one slot a member.`,
    );
    return [];
}

/** The members of the reader's group but the reader, each where the
 *  group's positions place them: a member far past the page's interest
 *  shows, since the record reaches the group's pages at any distance. */
function readMapMembers(
    world: World,
    readerId: string,
    readerGroup: ReturnType<typeof findPlayerGroup>,
    names: ReadonlyMap<string, string>,
): MapMember[] {
    const group = readerGroup?.get(GroupTrait);
    if (!group) return [];
    const positions = findGroupPositions(world, group.id)?.get(
        GroupPositionsTrait,
    );
    if (!positions) return [];
    //  The record keeps parallel lists so a write resends only the numbers.
    //  One that does not hold a number in each slot is refused whole, and
    //  said, never guessed.
    const count = positions.players.length;
    if (
        positions.x.length !== count ||
        positions.z.length !== count ||
        positions.yawRadians.length !== count
    )
        return refuseMembers(group.id);
    const members: MapMember[] = [];
    for (let at = 0; at < count; at++) {
        const id = positions.players[at];
        const x = positions.x[at];
        const z = positions.z[at];
        const yawRadians = positions.yawRadians[at];
        if (![x, z, yawRadians].every(Number.isFinite))
            return refuseMembers(group.id);
        const look = readMemberLook(group.members, id);
        if (id === readerId || !look) continue;
        const until = positions.knockedOutUntilSeconds[at];
        members.push({
            id,
            x,
            z,
            yawRadians,
            name: names.get(id) ?? "",
            look,
            isKnockedOut: Number.isFinite(until) && until !== standingUntil,
        });
    }
    return members;
}

/** The members of the reader's group who lie knocked out, each where the
 *  group's record places them, for the world's marks over them at any
 *  distance. */
export function readKnockedOutMembers(
    world: World,
    readerId: string,
): MapMember[] {
    return readMapMembers(
        world,
        readerId,
        findPlayerGroup(world, readerId),
        noNames,
    ).filter((member) => member.isKnockedOut);
}

/** The reader's player id, or an empty one before the page joins. */
export function readReaderId(world: World) {
    const player = readLocalPlayer(world);
    return player ? readPlayerId(player) : "";
}

/** The name of each player in the room, by id. */
function readNames(world: World) {
    const names = new Map<string, string>();
    for (const player of readPlayers(world))
        names.set(readPlayerId(player), readPlayerName(player));
    return names;
}

/** What the map shows on `world` to the player of id `readerId`. */
export function readMapPicture(world: World, readerId: string): MapPicture {
    const lights = readLanternLights(world);
    const readerGroup = findPlayerGroup(world, readerId);
    const names = readNames(world);
    const lands = readMapLands(lights, readerId);
    return {
        pine: { x: pinePosition.x, z: pinePosition.z },
        plazaRadius,
        pineNotice: readPineNotice(world),
        lineRadius,
        bandRadii: [
            lineRadius + bandStarts[Band.Second],
            lineRadius + bandStarts[Band.Third],
            lineRadius + bandStarts[Band.Fourth],
        ],
        lanterns: lands.map((land, index) => ({
            ...land,
            //  Lit while fuelled: a lost night dims it and puts nothing
            //  out.
            isLit: lights[index].isLit,
            level: lights[index].level,
            isLow: lights[index].isLow,
            isReaders: lights[index].group === readerGroup,
            ownerName:
                names.get(lights[index].group.get(GroupTrait)?.leader ?? "") ??
                null,
        })),
        pvpZone: readMapPvpZone(),
        sieges: readMapSieges(world, lights, readerGroup),
        members: readMapMembers(world, readerId, readerGroup, names),
        readerLook: readerGroup
            ? readMemberLook(
                  readerGroup.get(GroupTrait)?.members ?? [],
                  readerId,
              )
            : null,
    };
}

/** The reader's home on the compass: where it stands, and whether it
 *  burns and burns low, as the map draws it. */
export interface CompassHome {
    x: number;
    z: number;
    isLit: boolean;
    isLow: boolean;
}

/** What the compass marks of the world for one reader: their group's
 *  home and the group's members, and nothing of anyone else's. */
export interface CompassPicture {
    home: CompassHome | null;
    members: MapMember[];
}

const noNames: ReadonlyMap<string, string> = new Map();

/** The compass's marks of `world` for the player of id `readerId`: a
 *  read light enough for every step, since the compass stands all play. */
export function readCompassPicture(
    world: World,
    readerId: string,
): CompassPicture {
    const readerGroup = findPlayerGroup(world, readerId);
    const homeEntity = readerGroup && findGroupHome(world, readerGroup);
    const light = homeEntity && readLanternLight(world, homeEntity);
    return {
        home: light
            ? {
                  x: Math.round(light.position.x),
                  z: Math.round(light.position.z),
                  isLit: light.isLit,
                  isLow: light.isLow,
              }
            : null,
        members: readMapMembers(world, readerId, readerGroup, noNames),
    };
}
