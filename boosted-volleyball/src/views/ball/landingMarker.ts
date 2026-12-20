import type { Entity, World } from "@spawnite/engine/core";
import type { Mesh } from "three";

// The optional landing guide can be metres ahead of the ball. Read its
// outer ring as drawn, without sampling the flight a second time.
const rings = new WeakMap<World, Map<Entity, Mesh>>();

export function trackLandingMarker({
    world,
    ball,
    ring,
}: {
    world: World;
    ball: Entity;
    ring: Mesh;
}) {
    let markers = rings.get(world);
    if (!markers) {
        markers = new Map();
        rings.set(world, markers);
    }
    markers.set(ball, ring);
    return () => {
        markers.delete(ball);
    };
}

export function readLandingMarker(world: World, ball: Entity) {
    return rings.get(world)?.get(ball);
}
