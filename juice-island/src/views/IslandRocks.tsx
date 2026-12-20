import {
    type HeightfieldSurface,
    useWorld,
    WaterContactFoam,
    type World,
} from "@spawnite/engine";
import {
    type IslandGround,
    readIslandGround,
    useIslandSurface,
} from "./islandGround";
import { isInZone, trailFootprint, waterfall } from "../land/layout";
import { readDressingRocks } from "./IslandDressing";
import { layFallBoulders } from "./IslandStructures";
import { layRockCluster } from "./rocks";
import {
    addPlacement,
    hashPoint,
    type Scatter,
    ScatterBatches,
} from "./scatter";

//  Every rock on the island in one instanced batch per model, so the
//  shore's, the hill's, the shoals' and the fall's rocks cost one draw
//  each model: the clusters the dressing lays on the shore, its ledges on
//  the hill, the fall's boulders, and a cluster on each shoal the map
//  raises out of the sea bed, which the sea's own shallows and foam ring. A shoal added or moved with the map editor brings its rock
//  with it. Worked out once, at the first draw: a room draws nothing and
//  lays none.

/** A shoal's top lies between these heights, under the sea at 0. */
const shoalTop = [-0.8, 0] as const;
/** Metres out from a shoal's top at which the bed must have fallen away,
 *  by at least `shoalDrop`, on `shoalSides` of eight sides: the island's
 *  shelf, which rises toward the land and falls toward the sea, is no
 *  shoal, and a shoal beside the shelf still is. */
const shoalReach = 4;
const shoalDrop = 0.8;
const shoalSides = 5;
/** The nearest two boulders stand, so one shoal's flat top holds one. */
const boulderSpacing = 5;

function layShoalRocks(ground: HeightfieldSurface, rocks: Scatter) {
    const { size } = ground;
    const heightAt = (x: number, z: number) => ground.readHeightAt({ x, z });
    const tops: [number, number][] = [];
    for (let x = -size / 2 + shoalReach; x < size / 2 - shoalReach; x++)
        for (let z = -size / 2 + shoalReach; z < size / 2 - shoalReach; z++) {
            const height = heightAt(x, z);
            if (height < shoalTop[0] || height > shoalTop[1]) continue;
            //  The mangrove trail's sandbar is no shoal.
            if (trailFootprint.some((zone) => isInZone(zone, x, z, 3)))
                continue;
            let sides = 0;
            for (let turn = 0; turn < 8; turn++) {
                const angle = (turn / 8) * Math.PI * 2;
                const around = heightAt(
                    x + Math.cos(angle) * shoalReach,
                    z + Math.sin(angle) * shoalReach,
                );
                if (around < height - shoalDrop) sides++;
            }
            if (
                sides >= shoalSides &&
                tops.every(
                    ([topX, topZ]) =>
                        Math.hypot(topX - x, topZ - z) >= boulderSpacing,
                )
            )
                tops.push([x, z]);
        }
    for (const [x, z] of tops)
        layRockCluster(rocks, {
            ground,
            x,
            z,
            //  Sunk a little into the shoal, so no gap shows at its foot.
            sink: 0.1,
            size: 4.5 + hashPoint(x, z, 3) * 2,
        });
}

function layIslandRocks(world: World, ground: IslandGround): Scatter {
    const rocks: Scatter = new Map();
    for (const [model, placements] of readDressingRocks(world))
        for (const placement of placements)
            addPlacement(rocks, model, placement);
    layShoalRocks(ground, rocks);
    //  The fall's boulders stand on the hill, which a smaller island's sea
    //  covers.
    const [fallX, fallZ] = waterfall.centre;
    if (ground.readHeightAt({ x: fallX, z: fallZ }) > 0)
        layFallBoulders(ground, rocks);
    return rocks;
}

const laid = new WeakMap<IslandGround, Scatter>();

/** The island's rocks. The sea rings each one that stands in it with foam;
 *  one on dry land crosses no water and takes none. */
export function IslandRocks() {
    const world = useWorld();
    //  Read so a new level's ground lays the rocks again.
    useIslandSurface();
    const ground = readIslandGround(world);
    let rocks = laid.get(ground);
    if (!rocks) {
        rocks = layIslandRocks(world, ground);
        laid.set(ground, rocks);
    }
    return (
        <WaterContactFoam>
            <ScatterBatches scatter={rocks} />
        </WaterContactFoam>
    );
}
