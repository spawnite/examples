import type { HitZone } from "@spawnite/engine";
import { Line3, Vector3 } from "three";

//  The distance a zone test reads: from a posed vertex to the surface of
//  the nearest of a creature's zones, each a sphere or a capsule.

/** A zone as the tests read it: a sphere at `at`, or a capsule to `to`. */
type ZoneShape = Pick<HitZone, "at" | "to" | "radius">;

const line = new Line3();
const closest = new Vector3();

/** Metres from `point` to the surface of the nearest of `zones`, under 0
 *  inside one. */
export function measureToZones(point: Vector3, zones: readonly ZoneShape[]) {
    let nearest = Infinity;
    for (const zone of zones) {
        line.start.copy(zone.at);
        line.end.copy(zone.to ?? zone.at);
        line.closestPointToPoint(point, true, closest);
        nearest = Math.min(nearest, point.distanceTo(closest) - zone.radius);
    }
    return nearest;
}
