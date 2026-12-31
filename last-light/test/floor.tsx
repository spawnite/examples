import { Entity } from "@spawnite/engine";
import { box } from "@spawnite/engine/core";

/** A floor 600 m across with its top at 0, for a room's scene with no
 *  Landscape: a character with nothing under it falls. */
export const Floor = () => (
    <Entity
        position={[0, -0.5, 0]}
        collider={{ shape: box({ size: [600, 1, 600] }) }}
    />
);
