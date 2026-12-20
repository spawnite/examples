import {
    ControlledTrait,
    createQuery,
    defineTrait,
    findEntity,
    findWalletHolder,
    InteractedEvent,
    Not,
    readEvents,
    setTrait,
    TransformTrait,
    writeStateTags,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type Position,
    type World,
} from "@spawnite/engine/core";
import { addFarmCoins } from "./areaCoins";
import { countItem, removeItem } from "@spawnite/engine/inventory";
import {
    addItemBundle,
    FieldAct,
    GatherableDepletedEvent,
    GatherableKind,
    GatherableMachine,
    GatherableTrait,
    isSwinging,
    OreLook,
    playAct,
    WallFace,
    type GatherableReward,
    type GatherableRules,
    type RollGatherableRewardContext,
} from "../kits/diorama-village";
import { SwingAct } from "../kits/diorama-village/characters";
import {
    driftSpots,
    gallerySpots,
    geodeSpots,
    readRoomPoint,
    readWallPlace,
    roomGrids,
    SpotKind,
    workingsSpots,
    type MineSpot,
} from "../maps/mineInsidePlaces";
import {
    MineFindsTrait,
    readShelf,
    shelfRules,
    type MineGeode,
} from "./mineFinds";
import { playFieldAct, refusePress } from "./plot";
import { readPlaceKey } from "./villagePatches";
import { FarmCalendarTrait } from "./weather";
import { farmGatherables, type GatherableSpot } from "./gathering";
import { readSwingHits } from "./forged";
import { FarmItem, type FarmItemCount } from "./items";
import { readKeptMap } from "./keptLand";
import { FarmMap, FarmMapTrait, LeftMapTrait } from "./maps";
import { MineRoom } from "./mineRooms";

//  The mine inside's rules, the farm's and not the kit's, as the design
//  page sets them: the mouths' staged
//  payments, each room's nodes, its seals and caches, the drift's torches
//  and glowcaps, the gallery's vein, and each room's geode.
/** What stands on a spot of the inside: a seam of an ore, a stone
 *  boulder, an amethyst cluster, or the gallery's vein. */
export enum MineNode {
    CopperSeam = "copper-seam",
    CoalSeam = "coal-seam",
    IronSeam = "iron-seam",
    Boulder = "boulder",
    AmethystCluster = "amethyst-cluster",
    Vein = "vein",
}

/** Seconds a source the next dawn brings back waits otherwise: longer
 *  than any game stands closed, so only the dawn's rule regrows it. */
const untilDawnSeconds = 10 * 365 * 24 * 60 * 60;

//  The design's table of finds (call 10 a): a seam inside is 3 hits for
//  1 or 2, quicker than a mouth's 4 for 2 or 3, and copper is back in 2
//  minutes and coal in 3. A boulder swings by the farm's boulder rules,
//  3 hits for 2 or 3 stone, back in 2 minutes.
/** What a swing takes from each node, what its last gives, and its
 *  seconds back. */
export const mineNodeRules: Record<MineNode, GatherableRules> = {
    [MineNode.CopperSeam]: {
        hits: 3,
        gives: { item: FarmItem.CopperOre, min: 1, max: 2 },
        depletedSeconds: 60,
        regrowSeconds: 60,
    },
    [MineNode.CoalSeam]: {
        hits: 3,
        gives: { item: FarmItem.Coal, min: 1, max: 2 },
        depletedSeconds: 90,
        regrowSeconds: 90,
    },
    //  Iron, the drift's: 4 hits for 1 or 2, back in 5 minutes.
    [MineNode.IronSeam]: {
        hits: 4,
        gives: { item: FarmItem.IronOre, min: 1, max: 2 },
        depletedSeconds: 150,
        regrowSeconds: 150,
    },
    [MineNode.Boulder]: farmGatherables[GatherableKind.Boulder],
    //  A cluster, the gallery's: 3 hits for 1 amethyst, back in 15
    //  minutes.
    [MineNode.AmethystCluster]: {
        hits: 3,
        gives: { item: FarmItem.Amethyst, min: 1, max: 1 },
        depletedSeconds: 450,
        regrowSeconds: 450,
    },
    //  The vein: 6 hits, three swings of the forged pickaxe, for its load,
    //  which `rollMineReward` rolls; back at the next dawn, which
    //  `regrowVeinAtDawn` brings.
    [MineNode.Vein]: {
        hits: 6,
        rolled: true,
        depletedSeconds: untilDawnSeconds,
        regrowSeconds: 1,
    },
};

/** The ore each seam shows in its wall. */
const nodeOres: Partial<Record<MineNode, OreLook>> = {
    [MineNode.CopperSeam]: OreLook.Copper,
    [MineNode.CoalSeam]: OreLook.Coal,
    [MineNode.IronSeam]: OreLook.Iron,
};

/** The piece each node set into the wall that is no seam draws. */
const nodeFaces: Partial<Record<MineNode, WallFace>> = {
    [MineNode.AmethystCluster]: WallFace.AmethystCluster,
    [MineNode.Vein]: WallFace.OreVein,
};

/** One node on its spot. */
export interface MineNodeRow {
    spot: MineSpot;
    node: MineNode;
}

/** The workings' nodes (call 7): six copper seams, two coal seams and two
 *  stone boulders, on the spots the design's layout lays. */
export const workingsNodes: readonly MineNodeRow[] = [
    { spot: workingsSpots.northCoal, node: MineNode.CoalSeam },
    { spot: workingsSpots.northCopper, node: MineNode.CopperSeam },
    { spot: workingsSpots.winchCopper, node: MineNode.CopperSeam },
    { spot: workingsSpots.westCopper, node: MineNode.CopperSeam },
    { spot: workingsSpots.winchEastCopper, node: MineNode.CopperSeam },
    { spot: workingsSpots.westCoal, node: MineNode.CoalSeam },
    { spot: workingsSpots.northEastCopper, node: MineNode.CopperSeam },
    { spot: workingsSpots.southEastCopper, node: MineNode.CopperSeam },
    { spot: workingsSpots.eastBoulder, node: MineNode.Boulder },
    { spot: workingsSpots.southBoulder, node: MineNode.Boulder },
];

/** The drift's nodes (call 8): four iron seams and a coal seam. */
export const driftNodes: readonly MineNodeRow[] = [
    { spot: driftSpots.farWestIron, node: MineNode.IronSeam },
    { spot: driftSpots.farIron, node: MineNode.IronSeam },
    { spot: driftSpots.farEastIron, node: MineNode.IronSeam },
    { spot: driftSpots.doorIron, node: MineNode.IronSeam },
    { spot: driftSpots.westCoal, node: MineNode.CoalSeam },
];

/** The gallery's nodes (call 9): six amethyst clusters, the vein and a
 *  stone boulder. */
export const galleryNodes: readonly MineNodeRow[] = [
    { spot: gallerySpots.northWestCluster, node: MineNode.AmethystCluster },
    { spot: gallerySpots.northEastCluster, node: MineNode.AmethystCluster },
    { spot: gallerySpots.westLedgeCluster, node: MineNode.AmethystCluster },
    { spot: gallerySpots.eastLedgeCluster, node: MineNode.AmethystCluster },
    { spot: gallerySpots.westCluster, node: MineNode.AmethystCluster },
    { spot: gallerySpots.eastCluster, node: MineNode.AmethystCluster },
    { spot: gallerySpots.vein, node: MineNode.Vein },
    { spot: gallerySpots.boulder, node: MineNode.Boulder },
];

/** Every node the inside stands, room by room. */
export const mineInsideNodes: readonly MineNodeRow[] = [
    ...driftNodes,
    ...workingsNodes,
    ...galleryNodes,
];

/** `row` as its stand places it: a seam set into its wall, turned to
 *  face its stance, and a boulder on its floor cell, each kept by the
 *  save under its spot's id. */
function readNodeSpot(
    { spot, node }: MineNodeRow,
    index: number,
): GatherableSpot {
    const place = {
        kind: GatherableKind.Boulder,
        seed: 701 + index,
        id: spot.id,
        rules: mineNodeRules[node],
    } as const;
    const ore = nodeOres[node];
    const wallFace = nodeFaces[node];
    if (spot.kind === SpotKind.Wall && ore)
        return { ...place, ...readWallPlace(spot), ore };
    if (spot.kind === SpotKind.Wall && wallFace)
        return {
            ...place,
            ...readWallPlace(spot),
            wallFace,
            ...(node === MineNode.Vein && { promptItem: FarmItem.CopperOre }),
        };
    return {
        ...place,
        position: readRoomPoint(spot.room, spot.cell, spot.height),
    };
}

/** The inside's nodes as its stand places them. */
export const mineInsideStand: readonly GatherableSpot[] =
    mineInsideNodes.map(readNodeSpot);

/** Each node of the inside's spot id by the place its stand stands it
 *  at. */
const nodeSpots = new Map(
    mineInsideStand.flatMap(({ position: [x, , z], id }) =>
        id ? [[readPlaceKey(x, z), id] as const] : [],
    ),
);

/** Each geode spot's room and id by its place. */
const geodePlaces = new Map(
    Object.values(MineRoom).flatMap((room) =>
        geodeSpots[room].map((spot) => {
            const [x, , z] = readRoomPoint(room, spot.cell, spot.height);
            return [readPlaceKey(x, z), { room, spot: spot.id }] as const;
        }),
    ),
);

/** The key the save keeps `room`'s geode placed on `day` under: a new
 *  day's geode is a new source, so no swing taken at an old one reaches
 *  it. */
export const readGeodeKey = (room: MineRoom, day: number) =>
    `geode-${room}-${day}`;

/** Whether `id` is a geode's key, not a spot's. */
export const isGeodeKey = (id: string) => id.startsWith("geode-");

//  ponytail: a node is told by its place, as a mouth seam is, until the
//  kit's `Gatherable` takes a trait of the game's.
/** The spot id of the inside's node `gatherable` is, its geode's key for
 *  the geode standing on its room's spot today, or null for any other
 *  gatherable. */
export function findNodeSpot(world: World, gatherable: Entity) {
    if (world.get(FarmMapTrait)?.map !== FarmMap.MineInside) return null;
    const at = gatherable.get(TransformTrait)?.position;
    if (!at) return null;
    const key = readPlaceKey(at.x, at.z);
    const node = nodeSpots.get(key);
    if (node) return node;
    const place = geodePlaces.get(key);
    const geode = place && world.get(MineFindsTrait)?.geodes[place.room];
    return geode?.spot === place?.spot && geode && place
        ? readGeodeKey(place.room, geode.placedOnDay)
        : null;
}

/** Where a worker stands to swing at the inside's node `gatherable`: its
 *  spot's stance, or null for any other gatherable. */
export function findNodeStand(gatherable: Entity): Position | null {
    const at = gatherable.get(TransformTrait)?.position;
    const id = at && nodeSpots.get(readPlaceKey(at.x, at.z));
    const spot = id && mineInsideNodes.find((row) => row.spot.id === id)?.spot;
    return spot ? readRoomPoint(spot.room, spot.stance, spot.height) : null;
}

/** The room `node`'s spot id stands in, or null for none of the inside's
 *  nodes. */
export const findNodeRoom = (id: string) =>
    mineInsideNodes.find(({ spot }) => spot.id === id)?.spot.room ?? null;

/** The node standing on spot `id`, or null for none. */
export const findSpotNode = (id: string) =>
    mineInsideNodes.find(({ spot }) => spot.id === id)?.node ?? null;

/** Whether the node on spot `id` is a seam of ore, not a boulder. */
export const isSeamSpot = (id: string) =>
    mineInsideNodes.some(
        ({ spot, node }) => spot.id === id && nodeOres[node] !== undefined,
    );

//  Forager's cracked walls and Stardew Valley's treasure rooms hide a
//  reward behind something the player clears once: the workings' rubble,
//  which three swings clear, and the gallery's cracked wall, which four
//  do (call 9), each sealing a cache behind it.
/** What seals a cache until it is cleared: its swings, and its look. */
export enum MineSealLook {
    Rubble = "rubble",
    CrackedWall = "cracked-wall",
}

/** One seal's rules: its spot, its swings and its look. */
export interface MineSealRules {
    spot: MineSpot;
    hits: number;
    look: MineSealLook;
}

/** The inside's seals, by their spot's id. */
export const mineSeals: readonly MineSealRules[] = [
    { spot: workingsSpots.rubble, hits: 3, look: MineSealLook.Rubble },
    {
        spot: gallerySpots.crackedWall,
        hits: 4,
        look: MineSealLook.CrackedWall,
    },
];

/** The seal on spot `id`. */
const findSeal = (id: string) => mineSeals.find(({ spot }) => spot.id === id);

/** One cache's rules: its spot, the seal before it, or none, and what it
 *  pays once: coins and goods together. */
export interface MineCacheRules {
    spot: MineSpot;
    sealedBy: MineSpot | null;
    coins: number;
    items: readonly FarmItemCount[];
}

/** The inside's three caches, found once each (call 10 a): the
 *  workings' alcove's 200 coins behind its rubble, the drift's grotto's
 *  two rubies, and the gallery's niche's fossil and 150 coins behind its
 *  cracked wall. */
export const mineCaches: readonly MineCacheRules[] = [
    {
        spot: workingsSpots.cache,
        sealedBy: workingsSpots.rubble,
        coins: 200,
        items: [],
    },
    {
        spot: driftSpots.cache,
        sealedBy: null,
        coins: 0,
        items: [{ item: FarmItem.Ruby, count: 2 }],
    },
    {
        spot: gallerySpots.niche,
        sealedBy: gallerySpots.crackedWall,
        coins: 150,
        items: [{ item: FarmItem.Fossil, count: 1 }],
    },
];

/** The cache on spot `id`. */
const findCacheRules = (id: string) =>
    mineCaches.find(({ spot }) => spot.id === id);

/** The workings' rubble's swings, its spot, the cache's spot and what it
 *  pays, once. */
export const rubbleRules = {
    hits: 3,
    spot: workingsSpots.rubble,
    cacheSpot: workingsSpots.cache,
    cacheCoins: 200,
};

/** On a seal before a cache, rubble or a cracked wall: its spot, the hits
 *  it has taken and whether it stands cleared, which the save keeps. */
export const MineRubbleTrait = defineTrait("mineRubble", {
    spot: "",
    hits: 0,
    isCleared: false,
});

/** On a cache: its spot, whether it stands open and whether its reward
 *  is paid, each kept apart, as the design keeps them. */
export const MineCacheTrait = defineTrait("mineCache", {
    spot: "",
    isOpened: false,
    isClaimed: false,
});

const heaps = createQuery(MineRubbleTrait, Not(LeftMapTrait));

/** Whether the seal on spot `id` stands cleared, where its room
 *  stands. */
export const isRubbleCleared = (world: World, id: string) =>
    !!findEntity(world, heaps, (heap) => {
        const rubble = heap.get(MineRubbleTrait);
        return rubble?.spot === id && rubble.isCleared;
    });

/** Whether the cache on spot `id` can be reached: nothing seals it, or
 *  its seal stands cleared. */
export function isCacheReachable(world: World, id: string) {
    const sealedBy = findCacheRules(id)?.sealedBy;
    return !sealedBy || isRubbleCleared(world, sealedBy.id);
}

/** Swings at a seal at each press of a player not mid-swing: each swing
 *  lands the pickaxe's hits, a forged one's two, and the last clears it,
 *  once. */
export function takeRubblePresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const rubble = entity?.get(MineRubbleTrait);
        const presser = record.by;
        if (!entity || !rubble || rubble.isCleared || !presser) continue;
        if (!presser.has(ControlledTrait) || isSwinging(step.world, presser))
            continue;
        const needed = findSeal(rubble.spot)?.hits ?? rubbleRules.hits;
        playAct(step, presser, SwingAct.Mine);
        const hits =
            rubble.hits +
            readSwingHits({
                world: step.world,
                swinger: presser,
                kind: GatherableKind.Boulder,
            });
        setTrait(step, entity, MineRubbleTrait, {
            hits: Math.min(hits, needed),
            isCleared: hits >= needed,
        });
    }
}

/** Opens a cache at a player's press, once its seal is cleared, and pays
 *  its coins and goods together, once, where the bag takes the goods
 *  whole: a bag short of room opens the lid and leaves the reward to
 *  claim at a later press. */
export function takeCachePresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const cache = entity?.get(MineCacheTrait);
        const rules = cache && findCacheRules(cache.spot);
        const presser = record.by;
        if (!entity || !cache || !rules || cache.isClaimed || !presser)
            continue;
        //  A sealed cache stands behind its seal: a press reaches it
        //  through the rock from the lane until the seal clears.
        if (!presser.has(ControlledTrait)) continue;
        if (!isCacheReachable(step.world, cache.spot)) continue;
        if (!addItemBundle(step, presser, rules.items)) {
            refusePress(step, entity, presser, 0);
            if (!cache.isOpened)
                setTrait(step, entity, MineCacheTrait, { isOpened: true });
            continue;
        }
        if (rules.coins > 0)
            addFarmCoins(
                step,
                findWalletHolder(step.world, presser),
                rules.coins,
                FarmMap.MineInside,
            );
        setTrait(step, entity, MineCacheTrait, {
            isOpened: true,
            isClaimed: true,
        });
    }
}

//  Dinkum lights its deep mine with lamps the player places, and Core
//  Keeper's torches stay where they are set; the drift's four torches are
//  set in its rock unlit, and a press lights one for good (call 8).
/** The drift's torches. */
export const driftTorches: readonly MineSpot[] = [
    driftSpots.doorTorch,
    driftSpots.bridgeTorch,
    driftSpots.westTorch,
    driftSpots.farTorch,
];

/** On a torch set in the drift's rock: its spot. */
export const MineTorchTrait = defineTrait("mineTorch", { spot: "" });

/** On a point at an end of the drift's bridge, which the guide leads
 *  the player over the stream by: the near bank's end, or the far
 *  shore's. */
export const DriftBridgeEndTrait = defineTrait("driftBridgeEnd", {
    isFar: false,
});

/** Whether the torch on spot `id` stands lit. */
export const isTorchLit = (world: World, id: string) =>
    world.get(MineFindsTrait)?.litTorches.includes(id) ?? false;

/** Lights each pressed torch, for good. */
export function takeTorchPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const torch = entity?.get(MineTorchTrait);
        const finds = step.world.get(MineFindsTrait);
        if (!torch || !finds || !record.by?.has(ControlledTrait)) continue;
        if (finds.litTorches.includes(torch.spot)) continue;
        setTrait(step, step.world, MineFindsTrait, {
            litTorches: [...finds.litTorches, torch.spot],
        });
    }
}

//  Dinkum's and Core Keeper's mushrooms are picked by hand and come back;
//  the grotto's glowcaps come back at each dawn, however many pass (call
//  10 a), so a patch is read picked only on the farm day it was picked.
/** The drift's glowcap patches. */
export const driftGlowcaps: readonly MineSpot[] = [
    driftSpots.grottoNorthGlowcaps,
    driftSpots.grottoWestGlowcaps,
    driftSpots.grottoEastGlowcaps,
    driftSpots.grottoSouthWestGlowcaps,
    driftSpots.grottoSouthEastGlowcaps,
];

/** On a glowcap patch in the drift's grotto: its spot. */
export const MineGlowcapsTrait = defineTrait("mineGlowcaps", { spot: "" });

/** The farm's day on `world`. */
const readFarmDay = (world: World) => world.get(FarmCalendarTrait)?.day ?? 0;

/** Whether the glowcap patch on spot `id` stands picked today: it grows
 *  back at the next dawn. */
export const isGlowcapPicked = (world: World, id: string) =>
    world.get(MineFindsTrait)?.pickedGlowcaps[id] === readFarmDay(world);

/** What one patch gives when picked. */
const glowcapPick: readonly FarmItemCount[] = [
    { item: FarmItem.Glowcaps, count: 1 },
];

/** Picks each pressed glowcap patch into the presser's bag, one glowcap,
 *  where the bag has room for it. */
export function takeGlowcapPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const patch = entity?.get(MineGlowcapsTrait);
        const presser = record.by;
        const finds = step.world.get(MineFindsTrait);
        if (!entity || !patch || !presser || !finds) continue;
        if (!presser.has(ControlledTrait)) continue;
        if (isGlowcapPicked(step.world, patch.spot)) continue;
        if (!addItemBundle(step, presser, glowcapPick)) {
            refusePress(step, entity, presser, 0);
            continue;
        }
        if (!isSwinging(step.world, presser))
            playFieldAct(step, presser, entity, FieldAct.Stoop);
        setTrait(step, step.world, MineFindsTrait, {
            pickedGlowcaps: {
                ...finds.pickedGlowcaps,
                [patch.spot]: readFarmDay(step.world),
            },
        });
    }
}

/** The vein's load and its ruby's chance (call 10 a): 4 copper ore and
 *  2 amethyst, and a ruby one time in five. */
export const veinLoad = {
    copperOre: 4,
    amethyst: 2,
    rubyChance: 1 / 5,
};

//  Stardew Valley's geode is one of several minerals, the rarer the less
//  often; here each geode gives one find of four (call 10 a), their
//  chances summing to one.
/** What a geode gives, each with its chance. */
export const geodeFinds: readonly {
    reward: readonly FarmItemCount[];
    chance: number;
}[] = [
    { reward: [{ item: FarmItem.Amethyst, count: 1 }], chance: 1 / 2 },
    { reward: [{ item: FarmItem.CopperOre, count: 3 }], chance: 1 / 4 },
    { reward: [{ item: FarmItem.Fossil, count: 1 }], chance: 1 / 5 },
    { reward: [{ item: FarmItem.Ruby, count: 1 }], chance: 1 / 20 },
];

/** A geode's swings: two swings crack it, as the pickaxe lands one hit
 *  each before the forge. */
export const geodeRules: GatherableRules = {
    hits: 2,
    rolled: true,
    depletedSeconds: untilDawnSeconds,
    regrowSeconds: 1,
};

/** The reward the vein's or a geode's last swing gives, the inside's
 *  two rolled sources, drawn from the step's random stream: the game's
 *  `rollReward`, which the kit rolls once and keeps. */
export function rollMineReward({
    world,
    gatherable,
    random,
}: RollGatherableRewardContext): GatherableReward {
    if (findNodeSpot(world, gatherable) === gallerySpots.vein.id)
        return [
            { item: FarmItem.CopperOre, count: veinLoad.copperOre },
            { item: FarmItem.Amethyst, count: veinLoad.amethyst },
            ...(random() < veinLoad.rubyChance
                ? [{ item: FarmItem.Ruby, count: 1 }]
                : []),
        ];
    const draw = random();
    let reached = 0;
    for (const { reward, chance } of geodeFinds) {
        reached += chance;
        if (draw < reached) return reward;
    }
    return geodeFinds[0].reward;
}

/** The room of the inside whose grid holds `entity`'s place, or null
 *  where none does or the player stands on another map. */
export function findEntityRoom(world: World, entity: Entity) {
    const at = entity.get(TransformTrait)?.position;
    if (!at || world.get(FarmMapTrait)?.map !== FarmMap.MineInside) return null;
    for (const room of Object.values(MineRoom)) {
        const [west, , north] = readRoomPoint(room, [0, 0]);
        const { columns, rows } = roomGrids[room];
        if (
            at.x >= west - 0.5 &&
            at.x < west - 0.5 + columns &&
            at.z >= north - 0.5 &&
            at.z < north - 0.5 + rows
        )
            return room;
    }
    return null;
}

/** The gallery's vein where its room stands. */
const findVein = (world: World) =>
    findEntity(
        world,
        standingGatherables,
        (entity) => findNodeSpot(world, entity) === gallerySpots.vein.id,
    );

const standingGatherables = createQuery(GatherableTrait, Not(LeftMapTrait));

/** Whether the gallery's vein stands whole, a vein cut partway among
 *  them, while the inside's map stands. */
export const isVeinWhole = (world: World) =>
    findVein(world)?.has(GatherableMachine.is.whole) ?? false;

/** Leaves the gallery's vein spent as its last swing does: its swings and
 *  its rolled load cleared and the day noted for the dawn that regrows it.
 *  False where no whole vein stands. A playtest's set-up. */
export function spendVein(writer: Authority, world: World) {
    const vein = findVein(world);
    if (!vein || !GatherableMachine.send(writer, vein, "deplete")) return false;
    setTrait(writer, vein, GatherableTrait, { hits: 0, pendingReward: null });
    setTrait(writer, world, MineFindsTrait, {
        veinSpentOnDay: readFarmDay(world),
    });
    return true;
}

/** Notes the farm day the vein is cut out, and brings it back whole at
 *  the first dawn after, however many dawns pass: a load whose day is
 *  past its cut regrows it on its first step, and a reload on the same
 *  day leaves it spent. A vein cut partway keeps its swings. */
export function regrowVeinAtDawn(step: AuthoritativeStep) {
    const finds = step.world.get(MineFindsTrait);
    if (!finds) return;
    const today = readFarmDay(step.world);
    for (const { entity } of readEvents(step, GatherableDepletedEvent))
        if (entity && findNodeSpot(step.world, entity) === gallerySpots.vein.id)
            setTrait(step, step.world, MineFindsTrait, {
                veinSpentOnDay: today,
            });
    const spentOn = step.world.get(MineFindsTrait)?.veinSpentOnDay ?? null;
    if (spentOn === null || spentOn >= today) return;
    const vein = findVein(step.world);
    if (!vein || vein.has(GatherableMachine.is.whole)) return;
    setTrait(step, vein, GatherableTrait, {
        state: "whole",
        hits: 0,
        pendingReward: null,
        waitStartAtSeconds: null,
        waitHeldAtSeconds: null,
    });
    writeStateTags(vein, GatherableTrait);
    setTrait(step, step.world, MineFindsTrait, { veinSpentOnDay: null });
}

/** The farm's characters a player controls on the inside's map, each
 *  with the room and the cell of it it stands in. */
export function listStandingCells(world: World) {
    const cells: { room: MineRoom; column: number; row: number }[] = [];
    for (const entity of world.query(ControlledTrait, TransformTrait)) {
        if (!entity.get(ControlledTrait)?.controller) continue;
        const room = findEntityRoom(world, entity);
        const at = entity.get(TransformTrait)?.position;
        if (!room || !at) continue;
        const [west, , north] = readRoomPoint(room, [0, 0]);
        cells.push({
            room,
            column: Math.floor(at.x - west + 0.5),
            row: Math.floor(at.z - north + 0.5),
        });
    }
    return cells;
}

/** The geode spot `room` places its geode on for `day`: one of its spots
 *  by a hash of the day and the room, so every load picks the same, past
 *  `taken`, the spots a farmer stands on, or null where every spot is
 *  taken. */
export function pickGeodeSpot(
    room: MineRoom,
    day: number,
    taken: readonly string[] = [],
) {
    const spots = geodeSpots[room];
    const roomIndex = Object.values(MineRoom).indexOf(room);
    const start = Math.abs((day * 7919 + roomIndex * 104_729) % spots.length);
    for (let offset = 0; offset < spots.length; offset += 1) {
        const spot = spots[(start + offset) % spots.length];
        if (spot && !taken.includes(spot.id)) return spot;
    }
    return null;
}

/** Whether `room`'s geode placed on `geode.placedOnDay` stands cut
 *  partway: whole with a swing taken, or with a find rolled that the
 *  bag had no room for, where its room stands or as the land kept it. */
function isGeodeCutPartway(world: World, room: MineRoom, geode: MineGeode) {
    const key = readGeodeKey(room, geode.placedOnDay);
    const entity = findEntity(
        world,
        standingGatherables,
        (each) => findNodeSpot(world, each) === key,
    );
    const record = entity?.get(GatherableTrait);
    if (entity && record)
        return (
            entity.has(GatherableMachine.is.whole) &&
            (record.hits > 0 || record.pendingReward !== null)
        );
    //  Its room not standing, the land kept for it says.
    const kept = readKeptMap(world, FarmMap.MineInside)?.gatherables.find(
        ({ at }) => at === `node:${key}`,
    );
    return kept?.state === "whole" && (kept.hits > 0 || !!kept.pendingReward);
}

/** At each dawn, places each room's geode for the day: an untouched or
 *  a spent one moves to the day's spot, one cut partway stays with its
 *  swings until the dawn after it is spent, and missed dawns land as
 *  one. A geode never lands where a
 *  farmer stands: it takes another of its spots, or waits for the farmer
 *  to step off. A load makes no dawn, since the day is the save's. */
export function placeGeodesAtDawn(step: AuthoritativeStep) {
    const finds = step.world.get(MineFindsTrait);
    if (!finds) return;
    const today = readFarmDay(step.world);
    let geodes = finds.geodes;
    const standing = listStandingCells(step.world);
    for (const room of Object.values(MineRoom)) {
        const geode = geodes[room];
        if (geode && (geode.keptOnDay ?? geode.placedOnDay) >= today) continue;
        if (geode && isGeodeCutPartway(step.world, room, geode)) {
            geodes = { ...geodes, [room]: { ...geode, keptOnDay: today } };
            continue;
        }
        const taken = geodeSpots[room].flatMap((spot) =>
            standing.some(
                (cell) =>
                    cell.room === room &&
                    cell.column === spot.cell[0] &&
                    cell.row === spot.cell[1],
            )
                ? [spot.id]
                : [],
        );
        const spot = pickGeodeSpot(room, today, taken);
        if (!spot) continue;
        geodes = { ...geodes, [room]: { spot: spot.id, placedOnDay: today } };
    }
    if (geodes !== finds.geodes)
        setTrait(step, step.world, MineFindsTrait, { geodes });
}

//  Stardew Valley's museum, Coral Island's and Fields of Mistria's take
//  each find once, for a reward, and fill toward a goal; the miners' hut
//  keeps one shelf of six fossils (call 12).
/** On the fossil shelf at the miners' hut. */
export const MineShelfTrait = defineTrait("mineShelf", {});

/** Sets a fossil from the presser's bag on the shelf's next place at
 *  each press, paying its coins in the same step, so a save never holds
 *  one without the other; the sixth fills it, and the farmer cheers. */
export function takeShelfPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (!entity?.has(MineShelfTrait) || !presser) continue;
        if (!presser.has(ControlledTrait)) continue;
        const shelf = readShelf(step.world);
        if (shelf >= shelfRules.places) continue;
        if (countItem(presser, FarmItem.Fossil) < 1) {
            refusePress(step, entity, presser, 0);
            continue;
        }
        removeItem(step, presser, { item: FarmItem.Fossil, count: 1 });
        addFarmCoins(
            step,
            findWalletHolder(step.world, presser),
            shelfRules.coins,
            FarmMap.MineInside,
        );
        setTrait(step, step.world, MineFindsTrait, { shelf: shelf + 1 });
        if (!isSwinging(step.world, presser))
            playFieldAct(
                step,
                presser,
                entity,
                shelf + 1 === shelfRules.places
                    ? FieldAct.Cheer
                    : FieldAct.HandOver,
            );
    }
}
