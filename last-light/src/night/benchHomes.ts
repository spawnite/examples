import {
    createQuery,
    cosine,
    findEntity,
    findNavMeshPoint,
    findPath,
    measureLength,
    NavMeshPointRefusal,
    NavMeshTrait,
    WalkRefusal,
    readPlayerId,
    readPlayerName,
    readPlayers,
    readUnixSeconds,
    sine,
    teleport,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findPlayerGroup, GroupTrait, setGroupRecord } from "../group/group";
import { foundGroup } from "../group/membership";
import {
    LanternTrait,
    readLightRadius,
    readTankSeconds,
    topLightRadius,
    writeTankFuel,
    type LanternLevel,
} from "../lantern/lantern";
import { spawnLantern } from "../lantern/lanterns.plugin";
import {
    linkBuiltHome,
    readBuiltHome,
    readLinkedHome,
} from "../home/benchBuilt";
import { addMaterials } from "../gathering/materials";
import { grantSpark } from "../lantern/levels";
import { findSparkFor, readRiseSpark } from "../lantern/sparks";
import { composeNight } from "./table";
import { pine } from "./dark";
import { readGroundHeight } from "./ground";
import { firstDuskReach } from "./firstDusk";
import { findBotNumber } from "./hunter";
import type { LanternLight } from "./lanterns";
import { type BenchRoles, readHomeLeader } from "./benchRoles";
import { placeBenchHomes } from "./benchPlaces";

//  The place each home the bench planted took, by world, since the bell
//  may move a home onto joined floor afterwards. An entity is a number, so
//  the world is the weak key.
const benchHomes = new WeakMap<
    World,
    {
        homes: Map<Entity, [number, number]>;
        /** The places it found no floor a route joins to the Pine round,
         *  passed over for good. On a navmesh built round its invokers, a
         *  way round not built yet reads as no route, so a joined place may
         *  be passed over too: the bench then plants on the next place,
         *  never off joined floor. */
        unjoined: Set<[number, number]>;
        /** The players and the count it last fell short with, if it did. */
        stuck: { players: readonly Entity[]; count: number } | null;
    }
>();
//  Every bench home's place, read once: the map's constants set them.
let homePlaces: [number, number][] | undefined;

/** Plants a home for each of up to `count` players who hold none, each in
 *  a group of its own on the first of `placeBenchHomes`' places the bench
 *  has not taken, no other light of `lanterns` would touch at the top
 *  level, and with floor a route joins to the Pine round it, as the bell's
 *  `standOnJoinedFloor` looks: a home in the lake or on its island calls a
 *  siege no creature reaches, whose spawns search in vain. Beside the
 *  Pine, only a home's leader takes one, as `readHomeLeader` names it, and
 *  never a player no room bot plays.
 *  Answers whether it planted any. */
export function plantMissingHomes(
    step: AuthoritativeStep,
    {
        lanterns,
        count,
        roles,
        firstLevel,
    }: {
        lanterns: readonly LanternLight[];
        count: number;
        roles?: BenchRoles;
        /** The level the homes' first nights ring at, at the lowest. */
        firstLevel: LanternLevel;
    },
) {
    const world = step.world;
    let record = benchHomes.get(world);
    if (!record)
        benchHomes.set(
            world,
            (record = { homes: new Map(), unjoined: new Set(), stuck: null }),
        );
    //  Nothing new to plant for until the players or the count change: a
    //  shortfall shows on the timeline's `sieges` gauge, and the tick it
    //  times stays lean.
    const players = readPlayers(world);
    const { stuck } = record;
    if (
        stuck &&
        stuck.count === count &&
        stuck.players.length === players.length &&
        stuck.players.every((player, index) => player === players[index])
    )
        return false;
    const { homes, unjoined } = record;
    const others = lanterns.filter(({ entity }) => !homes.has(entity));
    const isFree = ([x, z]: [number, number]) =>
        [...homes.values()].every(
            ([placeX, placeZ]) => placeX !== x || placeZ !== z,
        ) &&
        others.every(
            (other) =>
                measureLength(other.x - x, other.z - z) > 2 * topLightRadius,
        );
    //  Every place inside the line, since a spread bot's home or a scene's
    //  fixture may take some.
    homePlaces ??= placeBenchHomes(Infinity);
    const places = homePlaces;
    const nowSeconds = readUnixSeconds(step);
    let planted = 0;
    for (const player of players) {
        if (planted === count) break;
        const id = readPlayerId(player);
        const number = findBotNumber(player);
        if (
            (roles &&
                (number === undefined ||
                    readHomeLeader(number, roles) !== number)) ||
            findPlayerGroup(world, id) ||
            lanterns.some((lantern) => lantern.planter === id)
        )
            continue;
        const place = places.find(
            (each) =>
                isFree(each) && isJoined(world, each, unjoined, firstLevel),
        );
        if (!place) break;
        const [x, z] = place;
        const lantern = spawnLantern(step, {
            group: foundGroup(
                step,
                { player: id, name: readPlayerName(player) },
                nowSeconds,
            ),
            planter: id,
            position: [x, readGroundHeight(world, x, z), z],
            nowSeconds,
        });
        homes.set(lantern, place);
        //  A built home on the place is this home's: its night sweeps it.
        linkBuiltHome(step, place, lantern);
        planted++;
    }
    record.stuck = planted < count ? { players: [...players], count } : null;
    return planted > 0;
}

/** Whether `place` holds floor a route joins to the Pine within the bell's
 *  reach, from which a night rung at `level` sweeps the whole built home on
 *  it, or its navmesh cannot tell yet, noting it in `unjoined` where it
 *  holds none. */
function isJoined(
    world: World,
    place: [number, number],
    unjoined: Set<[number, number]>,
    level: LanternLevel,
) {
    if (unjoined.has(place)) return false;
    const [x, z] = place;
    const home = readBuiltHome(world, place);
    const isOpen = (pointX: number, pointZ: number) =>
        isPostInSweep(home, pointX, pointZ, level);
    if (findJoinedPlace(world, x, z, isOpen) !== null) return true;
    unjoined.add(place);
    return false;
}

/** Gives `lantern`'s planter the materials of the rise from `level`, and
 *  its group a spark where the rise needs one it lacks, so the bell calls
 *  the rise and its siege stakes it: a bench bot plants with an empty bag
 *  and no spark. A fixture's, with no planter, rises free. */
export function giveRise(
    step: AuthoritativeStep,
    lantern: LanternLight,
    level: LanternLevel,
) {
    if (lantern.planter === "") return;
    const player = readPlayers(step.world).find(
        (each) => readPlayerId(each) === lantern.planter,
    );
    if (player) addMaterials(step, player, composeNight(level + 1, 1).riseCost);
    const group = lantern.entity.get(LanternTrait)?.group;
    const sparks = group?.get(GroupTrait)?.sparks ?? [];
    const spark = readRiseSpark(level + 1);
    if (group && spark !== null && findSparkFor(sparks, level + 1) === null)
        grantSpark(step, group, spark);
}

/** Stands `lantern`'s group at `level` and the lantern full, before its
 *  bell rings. */
export function standAtLevel(
    step: AuthoritativeStep,
    lantern: Entity,
    level: LanternLevel,
) {
    const group = lantern.get(LanternTrait)?.group;
    const record = group?.get(GroupTrait);
    if (!group || !record || record.level === level) return;
    setGroupRecord(step, group, { level });
    writeTankFuel(step, lantern, readTankSeconds(level), readUnixSeconds(step));
}

const navMeshes = createQuery(NavMeshTrait);
/** Metres round its grid point a bench lantern looks for floor a route
 *  joins to the Pine, ring by ring, and the points it reads on each. */
const placeReach = 24;
const placeRing = 4;
const placePoints = 8;
/** Metres from a point its floor may lie: the Pine's trunk and a
 *  lantern's post are cut out of the navmesh with a walker's radius. */
const trunkReach = 8;
const postReach = 3;

/** Moves `lantern` onto the nearest floor round its grid point that a
 *  route joins to the Pine, as a keeper plants one where they walked: a
 *  grid point inside a rock or on a shelf of its own would call a siege
 *  whose creatures have no way in. A point whose light would touch another
 *  of `lanterns`' is passed over, so the sieges stay apart, and so is one
 *  from which a night rung at `level` would not sweep the whole built home
 *  linked to it. Leaves it where none is found. Answers true where it
 *  stands on joined floor, null where no floor round it is joined, and
 *  false where the navmesh's tiles there are not built yet and it must ask
 *  again. */
export function standOnJoinedFloor(
    step: AuthoritativeStep,
    lantern: LanternLight,
    lanterns: readonly LanternLight[],
    level: LanternLevel,
): boolean | null {
    const home = readLinkedHome(step.world, lantern.entity);
    const place = findJoinedPlace(
        step.world,
        lantern.x,
        lantern.z,
        (x, z) =>
            isPostInSweep(home, x, z, level) &&
            lanterns.every(
                (other) =>
                    other === lantern ||
                    measureLength(other.x - x, other.z - z) >
                        other.radius + lantern.radius,
            ),
    );
    if (place === undefined) return false;
    if (place === null) return null;
    const [x, z] = place;
    if (x === lantern.x && z === lantern.z) return true;
    teleport(step, lantern.entity, {
        position: { x, y: readGroundHeight(step.world, x, z), z },
    });
    //  Where the later lanterns read it from.
    lantern.x = x;
    lantern.z = z;
    return true;
}

/** Whether a post at `x`, `z` whose night rings at `level` sweeps every
 *  piece of `home`, the built home on its place: the sweep reaches the
 *  light's radius and the dusk's reach past it. True where it has none. */
export function isPostInSweep(
    home: { place: readonly [number, number]; reach: number } | undefined,
    x: number,
    z: number,
    level: LanternLevel,
): boolean {
    if (!home) return true;
    const [placeX, placeZ] = home.place;
    return (
        measureLength(x - placeX, z - placeZ) + home.reach <
        readLightRadius(level) + firstDuskReach
    );
}

/** The lowest level a post's first night rings at: its listed night's
 *  rise where the bench lists them, else the bench's level, else its
 *  lantern's own. */
export function readFirstLevel(
    level: LanternLevel | undefined,
    nightLevels: readonly number[] | undefined,
    lanternLevel: LanternLevel,
): LanternLevel {
    if (nightLevels) return (Math.min(...nightLevels) - 1) as LanternLevel;
    return level ?? lanternLevel;
}

/** The nearest point round `x`, `z`, ring by ring out to `placeReach`, that
 *  `isOpen` takes and whose floor a route joins to the Pine. Null where
 *  none does, and undefined where the world has no navmesh or the Pine no
 *  floor, or a point's tiles are not built yet, so nothing can be told. */
function findJoinedPlace(
    world: World,
    x: number,
    z: number,
    isOpen: (x: number, z: number) => boolean,
): [number, number] | null | undefined {
    const handle = findEntity(world, navMeshes)?.get(NavMeshTrait)?.handle;
    const pineFloor = findNavMeshPoint(
        world,
        { x: pine.x, y: readGroundHeight(world, pine.x, pine.z), z: pine.z },
        { maxDistance: trunkReach },
    ).point;
    if (!handle || !pineFloor) return undefined;
    let isUnbuilt = false;
    for (let out = 0; out <= placeReach; out += placeRing)
        for (let point = 0; point < (out === 0 ? 1 : placePoints); point++) {
            const angle = (point * Math.PI * 2) / placePoints;
            const pointX = x + cosine(angle) * out;
            const pointZ = z + sine(angle) * out;
            if (!isOpen(pointX, pointZ)) continue;
            const { point: floor, refusal } = findNavMeshPoint(
                world,
                {
                    x: pointX,
                    y: readGroundHeight(world, pointX, pointZ),
                    z: pointZ,
                },
                { maxDistance: out === 0 ? postReach : 1 },
            );
            if (refusal === NavMeshPointRefusal.TilesNotBuilt) isUnbuilt = true;
            if (!floor) continue;
            const route = findPath(handle, { from: floor, to: pineFloor });
            if (route.refusal === WalkRefusal.TilesNotBuilt) isUnbuilt = true;
            if (route.refusal || route.partial) continue;
            return out === 0 ? [x, z] : [pointX, pointZ];
        }
    return isUnbuilt ? undefined : null;
}
