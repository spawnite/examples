import type { Ray } from "three";

//  Where the crosshair's ray meets what a swing aims at: a node's upright
//  cylinder, or the top of a short one under a downward look.

/** Metres along the crosshair's ray within which a click swings at a
 *  node: the camera's 5 m back, the woodsman's reach and some slack. An
 *  estimate; the room still judges the reach from the body. */
export const aimReach = 9;
/** Metres up from a node's foot the aim meets it within. */
export const aimHeight = 3;

/** A foot on the ground, the point an aim's cylinder stands on. */
export interface AimFoot {
    x: number;
    y: number;
    z: number;
}

/** Metres along `ray` to where it first meets the upright cylinder of
 *  `radius` round `foot`, from its foot to `height` over it; Infinity
 *  where it misses. */
export function measureAim(
    ray: Ray,
    foot: AimFoot,
    radius: number,
    height = aimHeight,
) {
    const ox = ray.origin.x - foot.x;
    const oz = ray.origin.z - foot.z;
    const dx = ray.direction.x;
    const dz = ray.direction.z;
    const a = dx * dx + dz * dz;
    if (a < 1e-9) return Infinity;
    const b = 2 * (ox * dx + oz * dz);
    const c = ox * ox + oz * oz - radius * radius;
    const discriminant = b * b - 4 * a * c;
    if (discriminant < 0) return Infinity;
    const along = (-b - Math.sqrt(discriminant)) / (2 * a);
    if (along < 0) return Infinity;
    const y = ray.origin.y + ray.direction.y * along - foot.y;
    return y >= -0.5 && y <= height ? along : Infinity;
}

/** `measureAim` of a short cylinder, whose top a downward ray can meet
 *  before its side. */
export function measureShortAim(
    ray: Ray,
    foot: AimFoot,
    radius: number,
    height: number,
) {
    const side = measureAim(ray, foot, radius, height);
    if (ray.direction.y >= 0) return side;
    const top = (foot.y + height - ray.origin.y) / ray.direction.y;
    if (top < 0 || top >= side) return side;
    const dx = ray.origin.x + ray.direction.x * top - foot.x;
    const dz = ray.origin.z + ray.direction.z * top - foot.z;
    return dx * dx + dz * dz <= radius * radius ? top : side;
}
