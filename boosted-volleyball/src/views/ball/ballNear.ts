import { MathUtils, type Vector4 } from "three";

//  How the ball draws near the eye: it fades out as the eye comes within
//  reach of its surface, its dark outline keeps a few pixels' width, and
//  far off a pale rim inside the outline holds it against a busy backdrop.

/** The ball shows whole from this many of its radii off its centre. At 2
 *  it spans the frame's height at the default lens, so one that comes over
 *  the car at the camera is mostly gone by then. */
const shownRadii = 3;
/** It is hidden within this share of the distance it shows whole from. */
const hiddenShare = 0.72;
/** And always within this many metres of its surface. */
const hiddenMargin = 0.2;
/** The least the fade runs over past that, metres: short enough for the
 *  default ball on the roof at the camera's nearest setting. */
const leastFade = 0.15;
/** The outline's width: at least `outlineLeastPixels` at 1080p, at most
 *  `outlineMostPixels`, and `outlineShare` of the radius between. */
export const outlineLeastPixels = 2;
export const outlineMostPixels = 3;
const outlineShare = 0.05;
/** The screen height the outline's pixels are counted at. */
export const outlineScreenHeight = 1080;
/** One of those pixels in the clip space's height, which spans 2. */
export const outlinePixelSpan = 2 / outlineScreenHeight;

/** Metres from the eye a pale rim starts to grow inside the outline, and
 *  where it is whole: the far half of the court, where the ball is a few
 *  dozen pixels across against lit windows and the blue board. */
export const rimShownFrom = 18;
export const rimWholeFrom = 40;

/** How much of its pale rim the ball shows, 0 to 1, with the eye
 *  `distance` metres from its centre: none near, so the near ball keeps
 *  its panels, and all of it far off. */
export function readBallRimShare(distance: number): number {
    return MathUtils.smoothstep(distance, rimShownFrom, rimWholeFrom);
}

/** How much of the ball shows, 0 to 1, with the eye `distance` metres from
 *  its centre: none inside its surface, so the eye never looks at its
 *  inside, and all of it three radii out. A camera that stands `boom`
 *  metres behind the car, nearer than that, shows it whole from there, so
 *  a ball on the car's roof never fades. */
export function readBallShown(
    distance: number,
    radius: number,
    boom = Infinity,
): number {
    const inside = radius + hiddenMargin;
    const whole = Math.max(
        Math.min(shownRadii * radius, boom),
        inside + leastFade,
    );
    return MathUtils.smoothstep(
        distance,
        Math.max(inside, hiddenShare * whole),
        whole,
    );
}

export interface OutlineLens {
    /** From the eye to the ball's centre, metres. */
    distance: number;
    /** The ball's radius, metres. */
    radius: number;
    /** The projection's vertical scale, the matrix's second diagonal
     *  entry: 1 over the tangent of half the field of view, or 2 over an
     *  orthographic view's height. */
    projectionScale: number;
    /** True for an orthographic camera, which draws every distance alike. */
    isOrthographic?: boolean;
}

/** The outline's width in pixels of a 1080p screen: `outlineShare` of the
 *  ball's radius as it shows at its centre, held between
 *  `outlineLeastPixels` and `outlineMostPixels`. The near edge stays
 *  thin until the distant ball's pale rim starts to show. */
export function readOutlinePixels({
    distance,
    radius,
    projectionScale,
    isOrthographic = false,
}: OutlineLens): number {
    const span = 2 / (projectionScale * outlineScreenHeight);
    const pixelMetres = isOrthographic ? span : span * distance;
    return MathUtils.clamp(
        (outlineShare * radius) / pixelMetres,
        outlineLeastPixels,
        MathUtils.lerp(
            outlineLeastPixels,
            outlineMostPixels,
            readBallRimShare(distance),
        ),
    );
}

/** Pushes a point of the outline's hull `pixels` across the screen,
 *  square to the ball's rim and away from the ball, in place. In clip
 *  space, `clip` is the point, `outward` its outward direction from the
 *  ball's centre and `along` that direction crossed with the eye's ray to
 *  the point, the rim's own direction there. Both directions are taken
 *  with a w of 0 in view space and then projected, which can give them a
 *  w of their own. `aspect` is the screen's width over its height. The outline's
 *  shader in `BallModel.tsx` does the same sums for each vertex. */
export function pushOutlinePoint(
    clip: Vector4,
    outward: Vector4,
    along: Vector4,
    { aspect, pixels }: { aspect: number; pixels: number },
): Vector4 {
    //  How a direction moves the point's screen place: the change in
    //  clip.xy / clip.w, times clip.w squared, with x in y's units.
    const onScreen = (direction: Vector4) => ({
        x: (direction.x * clip.w - clip.x * direction.w) * aspect,
        y: direction.y * clip.w - clip.y * direction.w,
    });
    const out = onScreen(outward);
    const rim = onScreen(along);
    //  Square to the rim, turned to face away from the ball; where the
    //  point faces the eye the rim has no direction, so straight out.
    let x = -rim.y;
    let y = rim.x;
    if (x * out.x + y * out.y < 0) {
        x = -x;
        y = -y;
    }
    const outLength = Math.sqrt(out.x * out.x + out.y * out.y);
    let length = Math.sqrt(x * x + y * y);
    if (length <= outLength * 1e-6) {
        x = out.x;
        y = out.y;
        length = outLength;
    }
    length = Math.max(length, 1e-12);
    const reach = pixels * outlinePixelSpan * clip.w;
    clip.x += ((x / length) * reach) / aspect;
    clip.y += (y / length) * reach;
    return clip;
}
