import type { Vector3 } from "three";
import {
    addTrait,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    DiedEvent,
    ControlledTrait,
    DownedTrait,
    findCharacterPlayer,
    readRespawnPoint,
    setRespawnPoint,
    HealthTrait,
    measureLength,
    Phase,
    readEach,
    readEvents,
    removeTrait,
    setTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type RespawnPoint,
    type World,
} from "@spawnite/engine/core";
import { EnemyTrait } from "../combat/enemyGroups";
import { HayknotTrait, hayknotVariants } from "../combat/hayknots";
import { runAlone } from "./alone";
import { FarmArea, isAreaCleared, settleAreas } from "./areas";
import { farmhouseDoorPosition } from "../maps/farmPlaces";
import { FarmMap, FarmMapTrait, requireRoad } from "./maps";
import { farmhouseDoorStand } from "./sleep";

//  Hollow Knight and Hades (from memory) stand a room's monsters back at
//  full health when the player falls, and keep what was already cleared.
//  The farm does the same: the engine brings the character back at its
//  spawn with full health and its bag whole, and every enemy still
//  standing heals, while a fallen one stays down in its group's save.

const standingEnemies = createQuery(EnemyTrait, HealthTrait);

/** Heals every enemy still standing to full as a player's character
 *  falls. */
function healOnPlayerFall(step: AuthoritativeStep) {
    for (const died of readEvents(step, DiedEvent)) {
        if (!died.entity || !findCharacterPlayer(step.world, died.entity))
            continue;
        readEach(step.world, standingEnemies, ([, health], enemy) => {
            if (enemy.has(DownedTrait) || health.current === health.maximum)
                return;
            setTrait(step, enemy, HealthTrait, { current: health.maximum });
        });
    }
}

//  Hollow Knight's benches and Dark Souls' bonfires (from memory) bring a
//  player back at a fixed place near the fight. The farm's start stands
//  in sight of the yard's snap pea, so while the lane or the yard, the
//  first two areas the guide asks for, is held the player comes back at
//  the glade road's arrival, in the lane, whether they came by the road or
//  a load put them there. The meadow's enemies stand in sight of that
//  start too, so while only the stall or the meadow is held the player
//  comes back at the farmhouse's door, over 15 m from any of them.
const laneRespawnEnd = requireRoad(FarmMap.Farm, FarmMap.Glade).end;
const laneRespawn = {
    //  The road's own height is the ground's, where the point's feet go.
    position: {
        x: laneRespawnEnd.position[0],
        y: requireRoad(FarmMap.Farm, FarmMap.Glade).position[1],
        z: laneRespawnEnd.position[2],
    },
    facing: laneRespawnEnd.facing,
};

const [doorX, , doorZ] = farmhouseDoorStand;
const doorRespawn = {
    position: { x: doorX, y: farmhouseDoorPosition[1], z: doorZ },
    //  South, out of the door.
    facing: Math.PI,
};

/** Where each area's fight brings a fallen player back. */
const areaRespawns: Record<FarmArea, RespawnPoint> = {
    [FarmArea.Lane]: laneRespawn,
    [FarmArea.Yard]: laneRespawn,
    [FarmArea.Stall]: doorRespawn,
    [FarmArea.Meadow]: doorRespawn,
};

const players = createQuery(ControlledTrait);

const areas = Object.values(FarmArea);

/** The first of the farm's areas its enemies still hold, in the guide's
 *  order, or none. */
const findHeldArea = (world: World) =>
    areas.find((area) => !isAreaCleared(world, area));

/** Keeps each player's respawn point where the area held now brings them
 *  back, and clears it once every area is cleared or the player is on
 *  another map, so the scene's own spawn holds again. */
function keepAreaRespawn(step: AuthoritativeStep) {
    const { world } = step;
    const at = world.get(FarmMapTrait);
    //  A new farm names the glade before its scene mounts, and the glade's
    //  spawn stands the farmer on any point the player holds then.
    const held =
        at?.map === FarmMap.Farm &&
        (at.requested ?? FarmMap.Farm) === FarmMap.Farm
            ? findHeldArea(world)
            : undefined;
    const wanted = held ? areaRespawns[held] : null;
    readEach(world, players, (_, character) => {
        const player = findCharacterPlayer(world, character);
        if (!player) return;
        const point = readRespawnPoint(player);
        if (
            point?.position.x !== wanted?.position.x ||
            point?.position.z !== wanted?.position.z
        )
            setRespawnPoint(step, player, wanted);
    });
}

/** On a player's character for the step it appears on, by a road, a
 *  load or a new map, until the next step reads where it stands. */
const ArrivingTrait = defineTrait("arriving", {});

/** Metres past an enemy's wake, the farther of its notice and its blow,
 *  that a player who appears on the farm stands clear of it. */
export const wakeMargin = 2;

const arrivals = createQuery(TransformTrait, ArrivingTrait);

const standingHayknots = createQuery(EnemyTrait, HayknotTrait, TransformTrait);

/** Whether `at` stands inside the wake of an enemy still standing, by
 *  `wakeMargin`. */
function isInEnemyWake(world: World, at: Pick<Vector3, "x" | "z">) {
    let isInWake = false;
    readEach(world, standingHayknots, ([, hayknot, transform], enemy) => {
        if (isInWake || enemy.has(DownedTrait)) return;
        const { noticeReach, reach } = hayknotVariants[hayknot.variant];
        const wake = Math.max(noticeReach, reach) + wakeMargin;
        const { x, z } = transform.position;
        isInWake = measureLength(x - at.x, z - at.z) < wake;
    });
    return isInWake;
}

//  ponytail: the engine stands a loaded character where its save last
//  stood it, with no say for the game, so the farm moves it a step later.
//  A characters() option that judges a restored place and stands the
//  character at its respawn point, as the engine's team rule does, would
//  take this out.
/** Stands each character that has just appeared on the farm inside a
 *  standing enemy's wake, as a load beside one does, where the area held
 *  brings a fallen player back. A player who walks into a wake stays. */
function standArrivalsClear(step: AuthoritativeStep) {
    const { world } = step;
    const held =
        world.get(FarmMapTrait)?.map === FarmMap.Farm
            ? findHeldArea(world)
            : undefined;
    readEach(world, arrivals, ([transform], character) => {
        const isInWake = !!held && isInEnemyWake(world, transform.position);
        removeTrait(step, character, ArrivingTrait);
        if (!held || !isInWake) return;
        teleport(step, character, {
            position: areaRespawns[held].position,
            keepVelocity: false,
        });
    });
}

/** The farm's fights: each area and its roster clear together, the
 *  enemies still standing heal as the player's character falls, and the
 *  player comes back clear of the enemies that hold the farm. */
export const fights = definePlugin(() => ({
    name: "fights",
    onCharacterSpawn: ({ writer, character, player }) => {
        if (player) addTrait(writer, character, ArrivingTrait, {});
    },
    systems: [
        defineSystem({
            name: "settleAreas",
            phase: Phase.Rules,
            description:
                "Clears an area once every enemy on its roster has fallen, and fells the roster of one already cleared, as a save from another roster loads.",
            run: runAlone(settleAreas),
        }),
        defineSystem({
            name: "healOnPlayerFall",
            phase: Phase.Rules,
            description:
                "Heals every enemy still standing to full as a player's character falls.",
            run: runAlone(healOnPlayerFall),
        }),
        defineSystem({
            name: "keepAreaRespawn",
            phase: Phase.Rules,
            description:
                "Brings the player back in the lane until it and the yard are cleared, at the farmhouse's door until the stall and the meadow are, and at the farm's own start after.",
            run: runAlone(keepAreaRespawn),
        }),
        defineSystem({
            name: "standArrivalsClear",
            phase: Phase.Rules,
            description:
                "Stands a player's character that has just appeared on the farm inside a standing enemy's wake, as a load beside one does, where the area held brings a fallen player back.",
            run: runAlone(standArrivalsClear),
        }),
    ],
}));
