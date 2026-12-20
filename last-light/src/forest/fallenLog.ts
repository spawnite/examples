import type { DetailLevel, ModelCollider } from "@spawnite/engine";

//  The fallen log's solid, an eight-sided prism along its file's x: a flat
//  crown at 0.37 m, 0.18 m across, so a keeper jumped onto it stands on it
//  rather than sliding onto the flank a round crown tips a round capsule
//  onto. Its upper sides stand at 59 degrees, steeper than the walk's 50,
//  and it is widest at the log's axis, 0.2056 m up. It stands at most
//  0.056 m outside the drawn bark, and the bark at most 0.058 m outside it.
//  A keeper stepping off a side still rests on the prism's edge while his
//  axis is within 0.21 m of it, 0.28 m times the sine of 50 degrees: any
//  convex edge holds a round capsule within the walk's climb.

/** The log's half length along its file's x, end to end. */
const halfLength = 1.375;
/** The cross-section's middle along the file's z. */
const middle = -0.007;
const widestHalfWidth = 0.19;
export const fallenLogModel = "assets/forest/log-fallen.glb";

/** The lighter mesh keeps the log's bow and both sawn ends past 25 m. */
export const fallenLogLevels: DetailLevel[] = [
    { model: "assets/forest/log-fallen-far.glb", distance: 25 },
];

/** The scale chosen by a log's placement hash. */
export const readLogScale = (pick: number) => 0.9 + 0.3 * ((pick * 5) % 1);

export interface PropSpot {
    x: number;
    z: number;
    /** Degrees, as the map writes a yaw. */
    yaw: number;
}

/** The solid spans both ways from the placement's center. */
export const readLogSpan = ({ x, z, yaw }: PropSpot, scale: number) => ({
    x,
    z,
    turn: (-yaw * Math.PI) / 180,
    from: -halfLength * scale,
    to: halfLength * scale,
    halfWidth: (widestHalfWidth + Math.abs(middle)) * scale,
});

/** The cross-section from the crown down: each height over the ground and
 *  the half width there, in metres at scale 1. */
const section: readonly (readonly [height: number, halfWidth: number])[] = [
    [0.37, 0.09],
    [0.2056, widestHalfWidth],
    [0.04, 0.12],
    [0, 0.04],
];

/** The fallen log's collider, a hull of the prism's corners in its file's
 *  space, which its registration gives every copy: the forest's and the
 *  map's. */
export const fallenLogCollider: ModelCollider = {
    shape: {
        type: "convex-hull",
        points: [-halfLength, halfLength].flatMap((x) =>
            section.flatMap(([y, halfWidth]) => [
                x,
                y,
                middle - halfWidth,
                x,
                y,
                middle + halfWidth,
            ]),
        ),
    },
};
