import { forestEdgeCameraReach } from "../scenes/forestEdgeCamera";

/** What the walked lines are read from: the track's middle line in map
 *  points, whether a map point is dry ground, and the lit land's radius
 *  round the map's middle, inside which the shore is walked. */
export interface WalkedLinesOptions {
    track: readonly (readonly [number, number])[];
    isDry: (x: number, z: number) => boolean;
    litRadius: number;
}

/** Metres a shore bucket spans: a shore point within this of a map point
 *  lies in one of the nine buckets round it, so a distance under it is
 *  exact, past any crown's reach plus the camera's. */
const shoreBucket = 10;

/** Reads metres from a map point to the nearest line a player walks: the
 *  track's middle, its last leg run on over the bank to the water, where
 *  the walk to the shore goes, and the water's edge in the lit land, each
 *  metre cell of dry ground beside a wet one. A shore farther than
 *  `shoreBucket` metres may read farther still, past every clearance. */
export function createWalkedDistance({
    track,
    isDry,
    litRadius,
}: WalkedLinesOptions) {
    const [lastX, lastZ] = track[track.length - 1];
    const [legX, legZ] = track[track.length - 2];
    const leg = Math.hypot(lastX - legX, lastZ - legZ);
    const [stepX, stepZ] = [(lastX - legX) / leg, (lastZ - legZ) / leg];
    let bank = 0;
    while (isDry(lastX + stepX * bank, lastZ + stepZ * bank) && bank < 200)
        bank += 0.25;
    const lines: (readonly [number, number])[][] = [
        [...track],
        [
            [lastX, lastZ],
            [lastX + stepX * bank, lastZ + stepZ * bank],
        ],
    ];
    const segments = lines.flatMap((points) =>
        points.slice(1).map(([bx, bz], index) => {
            const [ax, az] = points[index];
            return { ax, az, dx: bx - ax, dz: bz - az };
        }),
    );
    const shore = new Map<number, [number, number][]>();
    const keyOf = (column: number, row: number) => column * 4096 + row;
    for (let x = -litRadius; x <= litRadius; x++)
        for (let z = -litRadius; z <= litRadius; z++) {
            if (Math.hypot(x, z) > litRadius || !isDry(x, z)) continue;
            if (
                isDry(x + 1, z) &&
                isDry(x - 1, z) &&
                isDry(x, z + 1) &&
                isDry(x, z - 1)
            )
                continue;
            const key = keyOf(
                Math.floor(x / shoreBucket),
                Math.floor(z / shoreBucket),
            );
            const bucket = shore.get(key);
            if (bucket) bucket.push([x, z]);
            else shore.set(key, [[x, z]]);
        }
    return (x: number, z: number) => {
        let nearest = Infinity;
        for (const { ax, az, dx, dz } of segments) {
            const lengthSquared = dx * dx + dz * dz;
            const along =
                lengthSquared === 0
                    ? 0
                    : Math.min(
                          Math.max(
                              ((x - ax) * dx + (z - az) * dz) / lengthSquared,
                              0,
                          ),
                          1,
                      );
            nearest = Math.min(
                nearest,
                Math.hypot(x - ax - along * dx, z - az - along * dz),
            );
        }
        const column = Math.floor(x / shoreBucket);
        const row = Math.floor(z / shoreBucket);
        for (let columnOffset = -1; columnOffset <= 1; columnOffset++)
            for (let rowOffset = -1; rowOffset <= 1; rowOffset++)
                for (const [shoreX, shoreZ] of shore.get(
                    keyOf(column + columnOffset, row + rowOffset),
                ) ?? [])
                    nearest = Math.min(
                        nearest,
                        Math.hypot(x - shoreX, z - shoreZ),
                    );
        return nearest;
    };
}

/** Whether a young pine or a sapling whose crown reaches `crownReach`
 *  metres from its axis, `distance` metres from the nearest walked line,
 *  keeps its crown past the camera's reach of it. Inside that reach it
 *  comes between the camera and the character as the view turns, and the
 *  art rule keeps a cover from fading to clear the view. */
export const isClearOfWalks = (distance: number, crownReach: number) =>
    distance - crownReach > forestEdgeCameraReach;
