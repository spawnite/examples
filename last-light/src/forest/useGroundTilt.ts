import { useMemo } from "react";
import { Quaternion, Vector3 } from "three";
import {
    findGroundHeight,
    useWorld,
    type GroundPosition,
} from "@spawnite/engine";

const up = new Vector3(0, 1, 0);

/** The turn that lays a thing at `at` along the slope under it, read from
 *  the ground's heights `reach` metres either side, so a prop dropped on a
 *  slope beds along it; none where no ground stands, as on a test's
 *  floor. */
export function useGroundTilt(at: GroundPosition, reach: number) {
    const world = useWorld();
    const { x, z } = at;
    return useMemo(() => {
        const height = (dx: number, dz: number) =>
            findGroundHeight(world, { x: x + dx, z: z + dz });
        const east = height(reach, 0);
        const west = height(-reach, 0);
        const north = height(0, reach);
        const south = height(0, -reach);
        const turn = new Quaternion();
        if (
            east === undefined ||
            west === undefined ||
            north === undefined ||
            south === undefined
        )
            return turn;
        const normal = new Vector3(
            west - east,
            reach * 2,
            south - north,
        ).normalize();
        return turn.setFromUnitVectors(up, normal);
    }, [world, x, z, reach]);
}
