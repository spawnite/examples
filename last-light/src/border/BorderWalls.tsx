import { useMemo } from "react";
import {
    box,
    Entity,
    GroundTrait,
    useQueryFirst,
    useTrait,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { gameValley } from "../lantern/valley";
import { listBorderWalls } from "./border";
import { border } from "./border.plugin";

//  The players' layer alone, so the creatures walk through the ring and
//  the navmesh's bake leaves it out. The play camera's mask leaves the
//  walls' own layer out. A shot and a sight line stop at a wall, as at
//  the engine's edge walls, where nothing a player aims at stands.
const borderMask = [characters.collisionLayers.players];

/** The ring of walls no one sees round the valley's stop, which holds a
 *  player's character inside it; none on a square map. */
export function BorderWalls() {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const walls = useMemo(
        () =>
            surface
                ? listBorderWalls(gameValley, (x, z) =>
                      surface.readHeightAt({ x, z }),
                  )
                : [],
        [surface],
    );
    return (
        <>
            {walls.map((wall) => (
                <Entity
                    key={wall.position.join(",")}
                    position={wall.position}
                    rotation={wall.rotation}
                    collider={{
                        shape: box({ size: wall.size }),
                        collisionLayer: border.collisionLayers.walls,
                        collisionMask: borderMask,
                    }}
                    view={false}
                />
            ))}
        </>
    );
}
