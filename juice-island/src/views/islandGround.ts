import {
    createGroundSurface,
    GroundTrait,
    type HeightfieldSurface,
    readMap,
    requireHeightfieldMap,
    requireHeightfieldSurface,
    useLandscapeEntity,
    useTrait,
    type World,
} from "@spawnite/engine";
import { createQuery, findEntity, readTrait } from "@spawnite/engine/core";

const groundQuery = createQuery(GroundTrait);

/** The island's ground, as the Landscape holds it. */
export type IslandGround = HeightfieldSurface;

/** The Landscape's own ground in `world`, once it stands. */
function readLandscapeGround(world: World): IslandGround | undefined {
    const landscape = findEntity(world, groundQuery);
    const surface = landscape && readTrait(landscape, GroundTrait)?.surface;
    //  ponytail: the trait hands its record deeply read-only, whose map's
    //  props no reader typed for `GroundSurface` takes, though it is the
    //  Landscape's own surface object, which nothing here writes. Drop
    //  the cast once the engine types a trait's surface as the surface.
    return (
        surface &&
        (requireHeightfieldSurface(surface) as unknown as IslandGround)
    );
}

let held: { map: ReturnType<typeof readMap>; ground: IslandGround } | undefined;

/** The island's ground: the Landscape's own in `world` where it stands,
 *  which the island's level reshapes, or else the map's whole island,
 *  made at its first read and again once the registered map is
 *  replaced. What the shore dresses follows the first. */
export function readIslandGround(world?: World): IslandGround {
    const live = world && readLandscapeGround(world);
    if (live) return live;
    const map = readMap("island");
    if (held?.map !== map)
        held = {
            map,
            ground: createGroundSurface(requireHeightfieldMap(map, "island")),
        };
    return held.ground;
}

/** Renders again once the island's level reshapes the Landscape's
 *  ground, so a view laid out from `readIslandGround` lays out again. */
export function useIslandSurface(): void {
    useTrait(useLandscapeEntity(), GroundTrait);
}
