import { Line3, Vector3 } from "three";
import type { GroundPoint } from "../../src/combat/swordplay";

const line = new Line3();
const point = new Vector3();
const closest = new Vector3();

/** Metres over the ground from `place` to the nearest point of the segment
 *  from `from` to `to`, through three's own projection, so a test reads
 *  the clearance apart from the code it checks. */
export function measureToSegment(
    place: GroundPoint,
    from: GroundPoint,
    to: GroundPoint,
) {
    line.start.set(from.x, 0, from.z);
    line.end.set(to.x, 0, to.z);
    point.set(place.x, 0, place.z);
    //  Line3 divides by the segment's length: one of no length is its end.
    if (line.distanceSq() === 0) return point.distanceTo(line.start);
    return point.distanceTo(line.closestPointToPoint(point, true, closest));
}
