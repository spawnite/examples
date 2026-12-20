import { box, Entity, RigidBodyType } from "@spawnite/engine";
import { readIslandGround } from "../views/islandGround";
import { useJuicery } from "../views/ChainViews";
import { isFeatureOpen } from "../juice/upgrades";
import { IslandFeature } from "../land/levels";
import { characters } from "@spawnite/engine/characters";
import { listBoardwalkLegs } from "../trail/boardwalk";
import { boardwalkHalfWidth, sandbar, type Spot } from "../land/layout";

//  The floors under the mangrove trail's boardwalk, which the island draws
//  with no collider, and the walls under its rails and round the
//  sandbar's seaward side, so a character walks the trail and never
//  steps off it into the sea. A sloped end is floored as short level
//  steps, each a few centimetres over the last, which a character climbs
//  as it climbs a slope.

/** A slab's depth under the deck it floors, and a step's length at most
 *  along a sloped stretch. */
const floorDepth = 0.3;
const stepLength = 0.6;
/** The walls' height over the deck, past a jump. */
const wallHeight = 1.4;
const wallsCollide = [characters.collisionLayers.players];

interface Slab {
    centre: Spot;
    size: [x: number, y: number, z: number];
    turn: number;
}

/** The floors and the rails' walls of the stretch from `from` to `to`. */
function listStretchSlabs(
    from: Spot,
    to: Spot,
): { floors: Slab[]; walls: Slab[] } {
    const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const turn = Math.atan2(to[0] - from[0], to[2] - from[2]);
    const steps = from[1] === to[1] ? 1 : Math.ceil(length / stepLength);
    const floors: Slab[] = [];
    for (let step = 0; step < steps; step++) {
        const share = (step + 0.5) / steps;
        floors.push({
            centre: [
                from[0] + (to[0] - from[0]) * share,
                from[1] + (to[1] - from[1]) * share - floorDepth / 2,
                from[2] + (to[2] - from[2]) * share,
            ],
            //  A little longer than its share, so no seam opens between
            //  two steps or at a corner.
            size: [boardwalkHalfWidth * 2, floorDepth, length / steps + 0.3],
            turn,
        });
    }
    const top = Math.max(from[1], to[1]);
    const walls = [-1, 1].map((side): Slab => ({
        centre: [
            (from[0] + to[0]) / 2 + Math.cos(turn) * side * boardwalkHalfWidth,
            top + wallHeight / 2 - 0.2,
            (from[2] + to[2]) / 2 - Math.sin(turn) * side * boardwalkHalfWidth,
        ],
        size: [0.15, wallHeight, length],
        turn,
    }));
    return { floors, walls };
}

/** The walls round the sandbar's west half, away from the boardwalk's
 *  ends on its east side: the arcs of a ring round it. */
function listSandbarWalls(): Slab[] {
    const [x, z] = sandbar.centre;
    const radii = [sandbar.size[0] / 2 + 0.5, sandbar.size[1] / 2 + 0.5];
    const arcs = 10;
    const walls: Slab[] = [];
    for (let arc = 0; arc < arcs; arc++) {
        const from = Math.PI * (0.55 + arc / arcs);
        const to = Math.PI * (0.55 + (arc + 1) / arcs);
        const fromX = x + Math.cos(from) * radii[0];
        const fromZ = z + Math.sin(from) * radii[1];
        const toX = x + Math.cos(to) * radii[0];
        const toZ = z + Math.sin(to) * radii[1];
        walls.push({
            centre: [(fromX + toX) / 2, wallHeight / 2, (fromZ + toZ) / 2],
            size: [
                0.15,
                wallHeight + 0.6,
                Math.hypot(toX - fromX, toZ - fromZ),
            ],
            turn: Math.atan2(toX - fromX, toZ - fromZ),
        });
    }
    return walls;
}

let slabs: { floors: Slab[]; walls: Slab[] } | undefined;

function readSlabs() {
    if (slabs) return slabs;
    const ground = readIslandGround();
    const legs = listBoardwalkLegs((x, z) => ground.readHeightAt({ x, z }));
    const floors: Slab[] = [];
    const walls: Slab[] = listSandbarWalls();
    for (const leg of legs)
        for (let point = 0; point + 1 < leg.length; point++) {
            const stretch = listStretchSlabs(leg[point], leg[point + 1]);
            floors.push(...stretch.floors);
            walls.push(...stretch.walls);
        }
    slabs = { floors, walls };
    return slabs;
}

export function TrailFloors() {
    //  The boardwalk stands from the level that opens the trail, so a
    //  smaller island's sea holds no floor a route could take.
    if (!isFeatureOpen(useJuicery(), IslandFeature.Island)) return null;
    return <Slabs />;
}

function Slabs() {
    const { floors, walls } = readSlabs();
    return (
        <>
            {floors.map(({ centre, size, turn }, index) => (
                <Entity
                    key={`floor-${index}`}
                    position={centre}
                    rotation={[0, turn, 0]}
                    collider={{ shape: box({ size }) }}
                />
            ))}
            {walls.map(({ centre, size, turn }, index) => (
                <Entity
                    key={`wall-${index}`}
                    position={centre}
                    rotation={[0, turn, 0]}
                    body={{
                        bodyType: RigidBodyType.Fixed,
                        collisionMask: wallsCollide,
                    }}
                    collider={{ shape: box({ size }) }}
                />
            ))}
        </>
    );
}
