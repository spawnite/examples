import {
    box,
    cylinder,
    Entity,
    GroundTrait,
    ModelView,
    useLandscapeEntity,
    useTrait,
    Views,
} from "@spawnite/engine";
import { isFeatureOpen, readIslandLevel } from "../juice/upgrades";
import { dockProps } from "../land/layout";
import { IslandFeature } from "../land/levels";
import { useJuicery } from "../views/ChainViews";
import { Rising, useRiseCause } from "../views/Rising";

//  The crates and the barrels at the dock, each drawn with a collider:
//  a character stops at them as at the fences, and the navmesh walls them
//  off, so a route goes round. The game lays them rather than the map,
//  since they stand from the level that opens the dock, and the map's
//  props stand at every level.

/** Each model's collider: its Kenney model's bounds. */
const shapes = {
    crate: { height: 0.77, shape: box({ size: [1.08, 0.77, 1.31] }) },
    "crate-bottles": {
        height: 1.06,
        shape: box({ size: [1.08, 1.06, 1.31] }),
    },
    barrel: { height: 1.23, shape: cylinder({ radius: 0.67, height: 1.23 }) },
} as const;

/** The props at the dock's foot, on its sand, with each one's collider:
 *  the adrift barrel, out on the water, stands in no walker's way. */
export function readDockFootProps() {
    return dockProps
        .filter(({ floatsAt }) => floatsAt === undefined)
        .map((prop) => ({ ...prop, ...shapes[prop.model] }));
}

/** Each stands on the ground under it, as the map stood its model, or
 *  floats at its height. */
export function DockProps() {
    const surface = useTrait(useLandscapeEntity(), GroundTrait)?.surface;
    const juicery = useJuicery();
    const isDockOpen = isFeatureOpen(juicery, IslandFeature.Dock);
    //  Read here, where it watches the dock while closed, since each prop
    //  mounts only once it opens.
    const cause = useRiseCause(
        juicery ? readIslandLevel(juicery) : undefined,
        isDockOpen,
    );
    if (!surface || !isDockOpen) return null;
    return dockProps.map(
        ({ model, position: [x, z], yawDegrees, floatsAt }) => {
            const y = floatsAt ?? surface.readHeightAt({ x, z });
            return (
                <Entity
                    //  Keyed by its height too, so a level's new ground stands a
                    //  new fixed body rather than moving this one.
                    key={`${x},${y},${z}`}
                    position={[x, y, z]}
                    rotation={[0, (yawDegrees * Math.PI) / 180, 0]}
                    collider={
                        floatsAt === undefined
                            ? {
                                  shape: shapes[model].shape,
                                  offset: [0, shapes[model].height / 2, 0],
                              }
                            : undefined
                    }
                >
                    {/*  Drawn in the dock's turn of a level's rise; the
                         collider stands with the level. */}
                    <Views>
                        <Rising cause={cause} foot={[0, 0, 0]} group="dock">
                            <ModelView name={model} />
                        </Rising>
                    </Views>
                </Entity>
            );
        },
    );
}
