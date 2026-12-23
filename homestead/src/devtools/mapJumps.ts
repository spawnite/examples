import type { PlaytestAction } from "@spawnite/devtools";
import { requireActionAuthority } from "@spawnite/engine/devtools";
import {
    readAuthorityWorld,
    readLocalCharacter,
    setTrait,
    teleport,
    type Authority,
    type World,
} from "@spawnite/engine/core";
import type { Position } from "@spawnite/engine";
import {
    FarmMap,
    FarmMapTrait,
    findNextMap,
    isDoorBetween,
    isMapOpen,
    requireRoad,
} from "../farm/maps";
import {
    keepMineRoadMet,
    keepMouthOpen,
    leaveMap,
    type LeaveMapOptions,
} from "../farm/save";
import { MineDoor, MineRoom, roomDoors } from "../farm/mineRooms";
import { readRoomPoint, type RoomCell } from "../maps/mineInsidePlaces";

/** The map the player stands on, whose scene stands: throws while a
 *  jump's or a road's switch to the next map is under way, since that
 *  map's character and land have not mounted yet. */
export function requireSettledMap(world: World, name: string) {
    const at = world.get(FarmMapTrait);
    if (!at) throw new Error("The farm names no map.");
    if (at.requested !== null)
        throw new Error(
            `"${name}" waits for the ${at.requested} to show: run it again once it has.`,
        );
    return at;
}

/** `action`, refusing while the page switches maps: a step that reads or
 *  writes the map's entities would find the map left's, whose land the
 *  switch has already kept, or none of the next map's. */
export function refuseDuringMapSwitch(action: PlaytestAction): PlaytestAction {
    return {
        ...action,
        run: (context) => {
            const authority = requireActionAuthority(context);
            requireSettledMap(
                readAuthorityWorld(authority, action.name),
                action.name,
            );
            return action.run(context);
        },
    };
}

/** Opens every map on the roads to `map` from the map the player stands
 *  on and from the farm, as playing up to it opens them. */
function openMapsTo(authority: Authority, world: World, map: FarmMap) {
    const at = requireSettledMap(world, `To the ${map}`);
    const onTheWay = new Set(at.opened);
    for (const origin of [FarmMap.Farm, at.map])
        for (
            let next = findNextMap(origin, map);
            next !== undefined;
            next = findNextMap(next, map)
        )
            //  The farm stands open always.
            if (next !== FarmMap.Farm) onTheWay.add(next);
    setTrait(authority, world, FarmMapTrait, { opened: [...onTheWay] });
}

/** What `jumpToMap` takes: where `leaveMap` takes the player, and the
 *  step's name. */
interface JumpToMapOptions extends LeaveMapOptions {
    name: string;
}

/** Takes the player to the map `to` as a road does, the maps on the way
 *  opened and the map left kept. The mine opens by its own rule, so the
 *  harbour is kept with its road's three steps met, its craft street
 *  among them, which the walk back from the mine reaches the square
 *  through, and the road opens with its cheer as the player arrives. */
function jumpToMap(
    authority: Authority,
    world: World,
    { name, to, arrival, door: through = null }: JumpToMapOptions,
) {
    const isMineShut = to === FarmMap.Mine && !isMapOpen(world, to);
    openMapsTo(authority, world, isMineShut ? FarmMap.Harbour : to);
    //  The inside opens through the main mouth, paid open, and the
    //  character comes in at the workings' landing.
    const isInside = to === FarmMap.MineInside;
    if (isInside) keepMouthOpen(authority, world, through ?? MineDoor.Main);
    const door = through ?? readJumpDoor(world, to);
    if (!leaveMap(authority, world, { to, arrival, door }))
        throw new Error(`"${name}" found no land kept to leave.`);
    if (to === FarmMap.Mine || isInside) keepMineRoadMet(authority, world);
}

/** The door a jump to `to` arrives through, where its last hop is
 *  between the mine and its inside: the main one, the workings', the one
 *  door that opens yet. None for a road at a map's edge. */
function readJumpDoor(world: World, to: FarmMap) {
    const here = world.get(FarmMapTrait)?.map ?? FarmMap.Farm;
    const back = findNextMap(to, here) ?? here;
    return isDoorBetween(to, back) ? MineDoor.Main : null;
}

/** What `moveIntoRoom` takes: the step's name, the room, and the cell
 *  of its grid the character stands on. */
interface MoveIntoRoomOptions {
    name: string;
    room: MineRoom;
    cell: RoomCell;
}

/** Stands the local character at `cell` of `room` of the mine's inside,
 *  its mouth paid open: from another map through its own door. */
export function moveIntoRoom(
    authority: Authority,
    { name, room, cell }: MoveIntoRoomOptions,
) {
    const world = readAuthorityWorld(authority, name);
    const door = roomDoors[room];
    keepMouthOpen(authority, world, door);
    const [x, y, z] = readRoomPoint(room, cell);
    const position: Position = [x, y + 0.5, z];
    if (requireSettledMap(world, name).map === FarmMap.MineInside) {
        moveTo(authority, name, position, FarmMap.MineInside);
        return;
    }
    jumpToMap(authority, world, {
        name,
        to: FarmMap.MineInside,
        arrival: { position, facing: 0 },
        door,
    });
}

/** Stands the local character at `position` on `map`. From another map
 *  it takes the player there as a road does, the maps on the way opened
 *  and the map left kept, and the character arrives at `position` as the
 *  map's scene mounts. */
export function moveTo(
    authority: Authority,
    name: string,
    position: Position,
    map = FarmMap.Farm,
) {
    const world = readAuthorityWorld(authority, name);
    const here = requireSettledMap(world, name).map;
    if (here !== map) {
        const { facing } = requireRoad(
            map,
            findNextMap(map, here) ?? here,
            readJumpDoor(world, map),
        ).end;
        jumpToMap(authority, world, {
            name,
            to: map,
            arrival: { position, facing },
        });
        return;
    }
    const character = readLocalCharacter(world);
    if (!character) throw new Error("No character to move.");
    const [x, y, z] = position;
    teleport(authority, character, {
        position: { x, y, z },
        keepVelocity: false,
    });
}

/** The name of the step that takes the player to `map`. */
export function formatMapJumpName(map: FarmMap) {
    return map === FarmMap.MineInside ? "To the workings" : `To the ${map}`;
}

/** A step that takes the player to `map` from any map, at the end of the
 *  last road on the way, as Stardew Valley's warp totems do. */
export function createMapJumpAction(map: FarmMap): PlaytestAction {
    const name = formatMapJumpName(map);
    return {
        name,
        subgroup: "Go to",
        run: (context) => {
            const authority = requireActionAuthority(context);
            const world = readAuthorityWorld(authority, name);
            if (requireSettledMap(world, name).map === map)
                return `The character stands on the ${map} already.`;
            jumpToMap(authority, world, { name, to: map });
            return `The character travels to the ${map}.`;
        },
    };
}
