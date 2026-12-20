import {
    type ArenaSurface,
    makeSurfaceHit,
    measureShell,
} from "../../arena/surface";

/** The ground ring's band, dark outline and offset beyond the ball, in metres. */
export const ringWidth = 0.29;
export const keylineWidth = 0.09;
export const ringOutside = 0.1;
export const ringReach = ringOutside + ringWidth / 2 + keylineWidth;
/** Pixels the ring's ellipse keeps across at the least, seen edge on. */
export const ringMinorPixels = 14;

const hit = makeSurfaceHit();

/** Height of the bank directly below the ball. At the centre height of
 * the bend, the distance beyond the flat floor is the horizontal leg
 * of a right triangle with the bend radius as hypotenuse. The shell
 * query also covers the rounded joins either side of a corner cut. */
export function measureRingRise(
    surface: ArenaSurface,
    { x, z }: { x: number; z: number },
) {
    const r = surface.radius;
    if (r === 0) return 0;
    const gap = measureShell(surface, { x, y: r, z }, hit).clearance;
    const run = Math.max(0, r - gap);
    return r - Math.sqrt(Math.max(0, r * r - run * run));
}
