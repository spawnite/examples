// @vitest-environment node
import { expect, it, onTestFinished } from "vitest";
import {
    createGameWorld,
    requireAuthority,
    setTrait,
} from "@spawnite/engine/core";
import { game } from "../../src/game";
import {
    FarmMap,
    FarmMapTrait,
    findNextMap,
    readArrival,
    requireRoad,
    requireRoomDoor,
    requireRoomWayOut,
    roads,
} from "../../src/farm/maps";
import { MineDoor, MineRoom, roomDoors } from "../../src/farm/mineRooms";
import { mineMouths } from "../../src/maps/minePlaces";
import { mineInsidePlaces } from "../../src/maps/mineInsidePlaces";

//  The mine's three mouths, each its own road to its own room: the
//  routing by room and door, which the west and the ledge's rooms take
//  up in play in their own issues.

const flatDistance = (
    [ax, , az]: readonly number[],
    [bx, , bz]: readonly number[],
) => Math.hypot(ax - bx, az - bz);

/** A road's reach round its threshold, as `Road.tsx` sets it, and the
 *  farmer's girth, which the trigger counts from the body's edge. */
const roadRadius = 1.2;
const farmerRadius = 0.3;

it.each(Object.values(MineRoom))(
    "leads into the %s through its own door, to the landing at the foot of its tunnel",
    (room) => {
        const into = requireRoomDoor(room);
        expect(into).toMatchObject({
            from: FarmMap.Mine,
            to: FarmMap.MineInside,
            door: roomDoors[room],
            position: mineMouths[roomDoors[room]].threshold,
        });
        const back = requireRoad(
            FarmMap.MineInside,
            FarmMap.Mine,
            roomDoors[room],
        );
        expect(back.end).toEqual(mineInsidePlaces.rooms[room].landing);
        expect(back.end.facing).toBe(0);
    },
);

it.each(Object.values(MineRoom))(
    "leads out of the %s through its own mouth, the character coming out before it facing south",
    (room) => {
        const out = requireRoomWayOut(room);
        expect(out).toMatchObject({
            from: FarmMap.MineInside,
            to: FarmMap.Mine,
            door: roomDoors[room],
            position: mineInsidePlaces.rooms[room].door,
            isWayBack: true,
        });
        const outside = requireRoad(
            FarmMap.Mine,
            FarmMap.MineInside,
            roomDoors[room],
        ).end;
        expect(outside).toEqual(mineMouths[roomDoors[room]].end);
        expect(outside.facing).toBeCloseTo(Math.PI);
    },
);

it("gives each room its own door, west to east", () => {
    expect(roomDoors).toEqual({
        [MineRoom.Drift]: MineDoor.West,
        [MineRoom.Workings]: MineDoor.Main,
        [MineRoom.Gallery]: MineDoor.Ledge,
    });
});

it("stands every arrival at a door off its threshold, so the walk back waits for a step off and on", () => {
    for (const road of roads.filter(({ door }) => door !== null)) {
        const other = requireRoad(road.to, road.from, road.door);
        expect(
            flatDistance(other.end.position, other.position),
        ).toBeGreaterThan(roadRadius + farmerRadius + 0.2);
    }
});

it("asks for the door between the mine and its inside, and keeps the edge roads one a pair", () => {
    expect(() => requireRoad(FarmMap.Mine, FarmMap.MineInside)).toThrow(
        /name the door/,
    );
    expect(requireRoad(FarmMap.Mine, FarmMap.Harbour).door).toBeNull();
    expect(findNextMap(FarmMap.Harbour, FarmMap.MineInside)).toBe(FarmMap.Mine);
    expect(findNextMap(FarmMap.MineInside, FarmMap.Harbour)).toBe(FarmMap.Mine);
});

it.each(Object.values(MineDoor))(
    "arrives through the %s door the crossing names, in and out",
    (door) => {
        const world = createGameWorld(game, { alone: true });
        onTestFinished(() => world.destroy());
        const writer = requireAuthority(world);
        setTrait(writer, world, FarmMapTrait, {
            map: FarmMap.MineInside,
            from: FarmMap.Mine,
            door,
        });
        expect(readArrival(world, FarmMap.MineInside)).toEqual(
            requireRoad(FarmMap.MineInside, FarmMap.Mine, door).end,
        );
        setTrait(writer, world, FarmMapTrait, {
            map: FarmMap.Mine,
            from: FarmMap.MineInside,
            door,
        });
        expect(readArrival(world, FarmMap.Mine)).toEqual(
            requireRoad(FarmMap.Mine, FarmMap.MineInside, door).end,
        );
        //  A road at the map's edge names no door, whatever the last one.
        setTrait(writer, world, FarmMapTrait, {
            map: FarmMap.Mine,
            from: FarmMap.Harbour,
            door,
        });
        expect(readArrival(world, FarmMap.Mine)).toEqual(
            requireRoad(FarmMap.Mine, FarmMap.Harbour).end,
        );
    },
);
