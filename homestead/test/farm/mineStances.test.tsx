import { Vector3 } from "three";
import { expect } from "vitest";
import {
    findNavMeshPoint,
    NavMeshReachability,
    readNavMeshReachability,
} from "@spawnite/engine";
import { defaultOrderReach } from "@spawnite/engine/orders";
import { mineInsideNodes } from "../../src/farm/mineInside";
import { MineRoom } from "../../src/farm/mineRooms";
import {
    mineInsideFloorHeight,
    mineInsidePlaces,
    readRoomPoint,
} from "../../src/maps/mineInsidePlaces";
import { it } from "./farmyard";
import { openWorkingMiner } from "./minerYard";

//  The layout check in test/maps/mineInsideLayout.test.ts walks the map's
//  cells; this one walks the navmesh the workings bake from their ground
//  and their fixtures' colliders, which a villager's walk follows. A
//  stance a seam's face, the winch's drum, a boulder or Isla's crate
//  crowds fails here though its cell is open floor. The drift's far shore and the gallery's
//  ledge are off the navmesh by design, and no villager works them.

it("stands a walker at each workings node's stance, on floor its landing's navmesh reaches", async ({
    scene,
}) => {
    const room = MineRoom.Workings;
    //  Isla hired, so her crate and her cart stand as a player meets them.
    const { farm } = await openWorkingMiner(scene);
    const [landingX, , landingZ] =
        mineInsidePlaces.rooms[room].landing.position;
    const from = new Vector3(landingX, mineInsideFloorHeight, landingZ);
    for (const { spot } of mineInsideNodes) {
        if (spot.room !== room) continue;
        const [x, y, z] = readRoomPoint(room, spot.stance, spot.height);
        //  The order measures a worker's reach from the stance, so floor
        //  within that reach stands a walker at the node. A geode on a free
        //  spot beside a stance, as a day may lay one, crowds it within it.
        const found = findNavMeshPoint(farm.world, new Vector3(x, y, z), {
            maxDistance: defaultOrderReach,
        });
        const floor = found.point;
        const isStood =
            floor !== undefined &&
            Math.hypot(floor.x - x, floor.z - z) <= defaultOrderReach;
        const reach =
            floor && readNavMeshReachability(farm.world, { from, to: floor });
        expect
            .soft(
                isStood && reach === NavMeshReachability.Reachable,
                `${spot.id}: ${floor ? `floor at ${floor.x.toFixed(2)}, ${floor.z.toFixed(2)}, ${reach}` : found.refusal}`,
            )
            .toBe(true);
    }
}, 180_000);
