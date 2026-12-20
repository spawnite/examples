import { useMemo } from "react";
import {
    Entity,
    findGroundHeight,
    readUnixSeconds,
    Relevance,
    useWorld,
    useWorldRead,
    type Position,
} from "@spawnite/engine";
import {
    FixtureLevelTrait,
    LanternTrait,
    readTankSeconds,
    type LanternLevel,
} from "../lantern/lantern";
import { lanternPrefab } from "../lantern/lanterns.plugin";

/** A lantern a scene places, lit with a full tank, its group at `level`,
 *  standing on the ground under `position`'s x and z where a Landscape
 *  holds it, as a planted one stands: a fixture for the night's tests, its playtest scene
 *  and its bench, where nobody plants one. A player plants a real one with
 *  the lantern's own tool. A scene entity, so a world that keeps its
 *  lanterns brings this one back in its place rather than beside a new
 *  one. */
export function FixtureLantern({
    position,
    level = 1,
}: {
    position: Position;
    level?: LanternLevel;
}) {
    const world = useWorld();
    const [x, y, z] = position;
    const foot = useWorldRead((read) => findGroundHeight(read, { x, z })) ?? y;
    //  Read as it mounts: a field the prop changes after spawn is set
    //  again.
    const emptyAtSeconds = useMemo(
        () => readUnixSeconds(world) + readTankSeconds(level),
        [world, level],
    );
    return (
        <Entity
            key="lantern"
            prefab={lanternPrefab}
            position={[x, foot, z]}
            relevance={Relevance.Always}
            traits={[
                LanternTrait({ emptyAtSeconds, planter: "", group: null }),
                FixtureLevelTrait({ level }),
            ]}
        />
    );
}
