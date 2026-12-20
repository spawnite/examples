import { useEntityRef } from "@spawnite/engine";
import type { Entity } from "@spawnite/engine/core";

/** A plain group the engine places as `entity`'s body, so a test's draw
 *  finds a view to draw. */
export function StandIn({ entity }: { entity: Entity }) {
    return <group ref={useEntityRef(entity)} />;
}
