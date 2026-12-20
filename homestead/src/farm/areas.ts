import type { Position } from "@spawnite/engine";
import {
    createQuery,
    DownedTrait,
    readEach,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    isEnemyFallen,
    isEnemyGroupCleared,
    markEnemyFallen,
    markEnemyGroupCleared,
} from "../combat/enemyGroups";
import { HayknotTrait, HayknotVariant } from "../combat/hayknots";

//  Monsters hold the farm, area by area, and its farming opens once every
//  area is cleared. Each area's group stands spread across it, so the
//  player meets one at a time. No fence shuts an area off: the player
//  clears them in any order, and the guide asks for them in this one.

/** The farm's areas its enemies hold, in the order the guide asks for
 *  them. Each value is its group's name, which the save keeps. */
export enum FarmArea {
    /** West of the plots, where the glade's road comes in: the arrival,
     *  Hazel's cottage and the loose rocks and stumps. */
    Lane = "lane",
    /** The farmhouse, the home plot and the meadow south of it. */
    Yard = "yard",
    /** The market stall, the board before it and the oaks' clearing north
     *  of it. */
    Stall = "stall",
    /** The south meadow and the lane to the mill, with the mill's site. */
    Meadow = "meadow",
}

/** The kinds of enemy that hold the farm: every hayknot but the glade's
 *  training dummy, each drawn by its row of `areaEnemyLooks` in the farm's
 *  scene. */
export type AreaEnemyKind = Exclude<HayknotVariant, HayknotVariant.Dummy>;

/** One of an area's enemies: its id in the group, its kind and where it
 *  stands. */
export interface AreaEnemy {
    id: string;
    kind: AreaEnemyKind;
    position: Position;
}

/** What holds one area: its enemies. */
export interface AreaHold {
    enemies: readonly AreaEnemy[];
    /** The id of the enemy the guide points at last, such as a boss. */
    last?: string;
}

/** What holds each of the farm's areas. */
export const farmAreas: Record<FarmArea, AreaHold> = {
    //  A snap pea north of the path, one in the meadow south of it, and
    //  one between them south of the lane's crates, each 2 m past its wake
    //  from the glade road's end, where the player arrives and comes back
    //  after a fall, so none strikes at a player who has just come.
    [FarmArea.Lane]: {
        enemies: [
            {
                id: "path",
                kind: HayknotVariant.SnapPea,
                position: [-13.5, 1, -8.5],
            },
            {
                id: "meadow",
                kind: HayknotVariant.SnapPea,
                position: [-16, 1, 7.5],
            },
            {
                id: "woods",
                kind: HayknotVariant.SnapPea,
                position: [-13.5, 1, 1],
            },
        ],
    },
    //  A scarecrow on the road before the farmhouse, and a purple snap pea
    //  in the grass south of the meadow patch.
    [FarmArea.Yard]: {
        enemies: [
            {
                id: "road",
                kind: HayknotVariant.Scarecrow,
                position: [-7.6, 1, -4.7],
            },
            {
                id: "meadow",
                kind: HayknotVariant.PurpleSnapPea,
                position: [-5.7, 1, 13],
            },
        ],
    },
    //  The long rail on the grass before the oaks, its sweep short of the
    //  glade road, and the purple pea before the
    //  nearest of the stall's pines, in plain view, where no pea of its
    //  reaches the counter or its keeper.
    [FarmArea.Stall]: {
        enemies: [
            {
                id: "oaks",
                kind: HayknotVariant.LongRail,
                position: [11.4, 1, -6.9],
            },
            {
                id: "pines",
                kind: HayknotVariant.PurpleSnapPea,
                position: [13.5, 1, 5.1],
            },
        ],
    },
    //  A snap pea in the grass beside the path, a scarecrow south of the
    //  mill's lane, and the boss between the lane and the stall, on the
    //  way to the mill.
    [FarmArea.Meadow]: {
        enemies: [
            {
                id: "path",
                kind: HayknotVariant.SnapPea,
                position: [3.9, 1, 10.4],
            },
            //  Clear of the shut village gate's collider.
            {
                id: "lane",
                kind: HayknotVariant.Scarecrow,
                position: [5.8, 1, 14.4],
            },
            {
                id: "mill",
                kind: HayknotVariant.ScarecrowBoss,
                position: [10.2, 1, 10.2],
            },
        ],
        last: "mill",
    },
};

const areas = Object.values(FarmArea);

/** Whether `area`'s group has been cleared. */
export const isAreaCleared = (world: World, area: FarmArea) =>
    isEnemyGroupCleared(world, area);

/** Whether every one of the farm's areas has been cleared, which opens
 *  its farming: the home plot and the stall. */
export const isFarmCleared = (world: World) =>
    areas.every((area) => isAreaCleared(world, area));

/** Whether `entity` is an enemy awake now: one still standing that has
 *  noticed the player, as the player's bar reads it. The training dummy
 *  never wakes. */
export function isEnemyAwake(entity: Entity | undefined) {
    const knot = entity?.get(HayknotTrait);
    return (
        !!knot &&
        knot.isNoticing &&
        knot.variant !== HayknotVariant.Dummy &&
        !entity?.has(DownedTrait)
    );
}

const hayknots = createQuery(HayknotTrait);

/** Whether any enemy on the map is awake now: what puts the player's bar
 *  up, and the farm's plates and the dog's bubble away. */
export function isAnyEnemyAwake(world: World) {
    let isAwake = false;
    readEach(world, hayknots, (_knot, enemy) => {
        isAwake ||= isEnemyAwake(enemy);
    });
    return isAwake;
}

/** Marks each of `area`'s enemies fallen and its group cleared, with no
 *  event: a farm that counts the area cleared without its fight. */
export function clearArea(writer: Authority, world: World, area: FarmArea) {
    for (const { id } of farmAreas[area].enemies)
        markEnemyFallen(writer, world, { group: area, id });
    markEnemyGroupCleared(writer, world, area);
}

//  A save keeps the roster of its day. One with an enemy more waits on an
//  enemy that no longer stands, so no fall would ever clear it. One
//  cleared with an enemy fewer would meet the new one standing in an area
//  already won.
/** Marks each area cleared once every enemy on its roster has fallen, and
 *  every enemy fallen once it is cleared, with no event. */
export function settleAreas(step: AuthoritativeStep) {
    const { world } = step;
    for (const area of areas) {
        const isRosterFallen = farmAreas[area].enemies.every(({ id }) =>
            isEnemyFallen(world, area, id),
        );
        if (isAreaCleared(world, area) !== isRosterFallen)
            clearArea(step, world, area);
    }
}
