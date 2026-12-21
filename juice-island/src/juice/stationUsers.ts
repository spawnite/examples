import {
    ConnectionState,
    ConnectionTrait,
    defineTrait,
    findOverlappingTargets,
    findController,
    findCharacterPlayer,
    readEach,
    readField,
    readTrait,
    readUnixSeconds,
    NpcTrait,
    TargetKind,
    defineTargetRule,
    type TargetFilter,
    trait,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { countCargo, readCargo } from "@spawnite/engine/carrying";
import { characters } from "@spawnite/engine/characters";
import type { Vector3Like } from "three";
import {
    HelperJob,
    HelperTraining,
    HelperTrait,
    pickerPlots,
    HeldToolTrait,
    IslandTool,
    IslandWorkerTrait,
    OrderKind,
    OrderStage,
} from "../workers/helpers";
import { OrderTrait, type OrderRecord } from "@spawnite/engine/orders";
import {
    handleSpot,
    plateau,
    sockets,
    spoutSpot,
    type Spot,
} from "../land/layout";
import {
    IslandCrateTrait,
    PressTrait,
    EastHopperTrait,
    SpoutTrait,
    HandleTrait,
    CounterTrait,
    playerQuery,
    findPressPart,
    findSocket,
    readHelpers,
    isTreasuryOpenTo,
} from "./stations";
import { handleReach } from "./recipes";
import { countPlain } from "./harvest";
import { pickerSockets, readFruitKind, isPressRunning } from "./hoppers";

/** Metres along x where picker `index` picks next, on its plot's path
 *  beside the ripest tree, the one holding the most fruit, or at the
 *  path's middle while none is ripe. */
export function findPickX(world: World, index: number) {
    let x = pickerPlots[index].centre[0];
    let most = 0;
    const now = readUnixSeconds(world);
    for (const socket of pickerSockets[index] ?? []) {
        const tree = findSocket(world, socket);
        const count = tree ? countPlain(tree, now) : 0;
        if (count <= most) continue;
        most = count;
        x = sockets[socket].spot[0];
    }
    return x;
}

/** Whether more waits for the helper on `entity` where it loads: a ripe
 *  tree of a picker's plot, or a bottle in a bottler's spout or on its
 *  way there. A helper with goods carries them off once nothing does. */
export function hasMoreToLoad(world: World, entity: Entity) {
    const helper = readTrait(entity, HelperTrait);
    if (!helper) return false;
    if (helper.job === HelperJob.Picker) {
        const plot = pickerSockets[helper.index] ?? [];
        const now = readUnixSeconds(world);
        return plot.some((socket) => {
            const tree = findSocket(world, socket);
            return !!tree && countPlain(tree, now) > 0;
        });
    }
    if (helper.job !== HelperJob.Bottler) return false;
    const press = helper.index;
    const spout = findPressPart(world, { part: "spout", press });
    if (spout && countCargo(spout) > 0) return true;
    return isPressRunning(world, press);
}

/** Whether `at` stands within `reach` of `spot` on the ground. */
function isWithin(at: Vector3Like, [x, , z]: Spot, reach: number) {
    return Math.hypot(at.x - x, at.z - z) <= reach;
}

/** Metres from where a bottler or a picker waits that it counts as
 *  waiting there, as the route stands it. */
const waitReach = 1.5;

/** Whether the hire on `entity` stands at its work with nothing to do,
 *  which a mark over the hire's head shows. A presser waits at its
 *  handle while its press stands still, its hoppers empty or
 *  its spout full, a bottler waits at its spout with an empty crate and
 *  no bottle in it or on its way, or a picker waits in its plot with
 *  an empty basket while only gold, the crew's to pick, hangs there. */
export function isHelperIdle(world: World, entity: Entity) {
    const helper = readTrait(entity, HelperTrait);
    const at = readField(entity, TransformTrait, "position");
    if (!helper || !at) return false;
    if (helper.job === HelperJob.Picker) {
        const [x, z] = pickerPlots[helper.index].centre;
        return (
            //  With only gold left, a picker's aim is its plot's middle.
            isWithin(at, [x, plateau, z], waitReach) &&
            countCargo(entity) === 0 &&
            !hasMoreToLoad(world, entity) &&
            (pickerSockets[helper.index] ?? []).some((socket) => {
                const tree = findSocket(world, socket);
                return !!tree && countCargo(tree) > 0;
            })
        );
    }
    if (helper.job === HelperJob.Presser)
        return (
            isWithin(at, handleSpot(helper.index), handleReach) &&
            !isPressRunning(world, helper.index)
        );
    return (
        helper.job === HelperJob.Bottler &&
        isWithin(at, spoutSpot(helper.index), waitReach) &&
        countCargo(entity) === 0 &&
        !hasMoreToLoad(world, entity)
    );
}

/** Whether press `press` is prepped: its handle's holder carries the prep
 *  knife, or it has its hired presser, trained in batch prep, wherever the
 *  presser stands, while a player is on. One prep a press, whichever. */
export function isPressPrepped(
    world: World,
    press: number,
    holder: Entity | null | undefined,
) {
    if (
        holder &&
        readField(holder, HeldToolTrait, "tool") === IslandTool.PrepKnife
    )
        return true;
    const helpers = readHelpers(world);
    return (
        !!helpers &&
        helpers.presserTraining === HelperTraining.BatchPrep &&
        press < helpers.pressers &&
        isIslandPeopled(world)
    );
}

/** The characters a station meets that a player may take goods with. */
const playerTargets: TargetFilter = [TargetKind.ControlledCharacters];

/** Private island visitors can walk past a station without using it
 *  or making a hired worker yield. */
export function isVisitingCharacter(world: World, body: Entity) {
    const player = findCharacterPlayer(world, body);
    return player !== null && !isTreasuryOpenTo(world, player);
}

/** Whether a connected player's character reaches `station` by its body,
 *  as the station meets it, which a hire then leaves to the player. */
function isPlayerAt(world: World, station: Entity, reach: number) {
    for (const body of findOverlappingTargets(world, station, {
        radius: reach,
        targets: playerTargets,
    })) {
        const player = findController(world, body);
        if (player && isConnected(player) && !isVisitingCharacter(world, body))
            return true;
    }
    return false;
}

/** Metres from a press's hoppers or spout crate a body walks in. */
export const pressReach = 1;

/** Whether a player is on the island, connected: the hired islanders work
 *  only then, so an empty island earns nothing while nobody is on. */
export function isIslandPeopled(world: World) {
    let isPeopled = false;
    readEach(world, playerQuery, (_traits, player) => {
        isPeopled ||= isConnected(player);
    });
    return isPeopled;
}

/** The players on the island, connected. */
export function countIslanders(world: World) {
    let count = 0;
    readEach(world, playerQuery, (_traits, player) => {
        if (isConnected(player)) count++;
    });
    return count;
}

/** Whether a hire of `job` works `station`: a picker walks fruit into the
 *  hoppers, a bottler takes the spout's bottles to the counter, and a
 *  presser holds the handle. */
function isStationOf(job: HelperJob, station: Entity) {
    if (job === HelperJob.Picker)
        return station.has(PressTrait) || station.has(EastHopperTrait);
    if (job === HelperJob.Bottler)
        return station.has(SpoutTrait) || station.has(CounterTrait);
    return station.has(HandleTrait);
}

/** Whether a worker's order takes it through `station` now: the handle of
 *  the press it holds, the spout or the island crate it fetches from, the
 *  station its order named, and, with goods in hand, a hopper or the
 *  fruit stand for fruit and the counter for bottles. A delivery fetches
 *  from the spout its stage names. A Load's boat admits it by a rule of
 *  its own. */
function isOrderStation(order: OrderRecord, station: Entity) {
    const { kind, stage } = order;
    if (kind === OrderKind.Hold) return station === order.station;
    //  A Deposit drops its fruit only where its tap sent it: the fruit
    //  stand, or the two hoppers of its press.
    if (kind === OrderKind.Deposit) {
        const press = order.station
            ? readField(order.station, PressTrait, "press")
            : undefined;
        return (
            station === order.station ||
            (press !== undefined &&
                readField(station, EastHopperTrait, "press") === press)
        );
    }
    if (stage === OrderStage.Fetch) {
        if (kind === OrderKind.Crate) return station.has(IslandCrateTrait);
        return isDelivery(kind)
            ? station === order.stageStation
            : station === order.station;
    }
    if (stage === OrderStage.Sell) return station.has(CounterTrait);
    if (kind === OrderKind.Load || kind === OrderKind.Deliver) return false;
    return (
        station.has(PressTrait) ||
        station.has(EastHopperTrait) ||
        station.has(CounterTrait) ||
        station.has(FruitStandTrait)
    );
}

/** Whether an order of `kind` walks a spout's bottles to a station. */
function isDelivery(kind: string) {
    return (
        kind === OrderKind.Load ||
        kind === OrderKind.Deliver ||
        kind === OrderKind.Serve
    );
}

/** Who walks goods through a station: a player's character, or a hired
 *  islander at a station of the hire's job while a player is on the
 *  island; no other NPC. A bottler leaves a spout to a player standing
 *  at it, who came for its bottles. */
const stationUser = defineTargetRule(
    "stationUser",
    (world, station, candidate) => {
        const order = readTrait(candidate, OrderTrait);
        if (candidate.has(IslandWorkerTrait))
            return (
                !!order &&
                isOrderStation(order, station) &&
                isIslandPeopled(world)
            );
        const job = readField(candidate, HelperTrait, "job");
        //  The player's own islander on an order uses only the stations
        //  the order takes it through, so a load walked past the counter
        //  stays a load.
        //  Walked into a spout, it takes bottles only with no fruit
        //  aboard, so a basket raised for fruit never carries more.
        //  ponytail: the island crate still hands bottles to a basket
        //  holding fruit, up to 18, where the crate holds both; a transfer
        //  check on the player's islander would close it once the crate
        //  order can leave with only what it took.
        if (job === undefined) {
            if (isVisitingCharacter(world, candidate)) return false;
            return order
                ? isOrderStation(order, station)
                : !candidate.has(NpcTrait) &&
                      !(
                          station.has(SpoutTrait) &&
                          readCargo(candidate).some(({ cargo }) =>
                              readFruitKind(cargo),
                          )
                      );
        }
        if (
            job === HelperJob.Bottler &&
            station.has(SpoutTrait) &&
            isPlayerAt(world, station, pressReach)
        )
            return false;
        return isStationOf(job, station) && isIslandPeopled(world);
    },
);

/** The `targets` of every station a hired islander uses. */
export const workerTargets: TargetFilter = [
    TargetKind.ControlledCharacters,
    characters.collisionLayers.npcs,
    stationUser,
];

/** Whether the player's character may hold a handle: the
 *  player is connected. */
export function isConnected(player: Entity) {
    const connection = readTrait(player, ConnectionTrait);
    return !connection || connection.state === ConnectionState.Connected;
}

/** Seconds a press's held handle has run ahead of its stamp, kept by the
 *  room alone and folded into the stamp as a bottle pours, so the saved
 *  stamp moves once a bottle rather than every tick of a hold. */
export const HeldTrait = trait({ seconds: 0 });

/** The fruit stand, which buys a level 1 island's raw fruit. */
export const FruitStandTrait = defineTrait("islandFruitStand", {});
