import {
    cameraPosition,
    cameraProjectionMatrix,
    dFdx,
    dFdy,
    mix,
    screenSize,
    smoothstep,
    dot,
    float,
    fwidth,
    length,
    max,
    min,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import type { Node } from "three/webgpu";
import {
    ringWidth,
    keylineWidth,
    ringOutside,
    ringMinorPixels,
} from "./ballRing";
import { ballAt, ballRadius, ringRise } from "../court/courtTuning";

/** The ring's footprint and line widths at a surface point. Use the same
 *  shape to paint the court and to fade effects in front of it. */
export function readBallRingShape(
    xz: Node<"vec2">,
    y: Node<"float"> = float(0),
) {
    const offset = xz.sub(vec2(ballAt.x, ballAt.z));
    //  The way from the eye to the ball along the floor, and the metres a
    //  pixel spans along it, where the floor is foreshortened most.
    const toBall = vec2(
        ballAt.x.sub(cameraPosition.x),
        ballAt.z.sub(cameraPosition.z),
    );
    //  Shorter than a unit within a metre of the eye straight above, so the
    //  stretch fades out there and the ring stays round.
    const ahead = toBall.div(max(length(toBall), 1));
    const depthPixel = fwidth(dot(xz, ahead));
    const ringRadius = ballRadius.add(ringOutside);
    // Blend the whole stroke at once as its centre climbs the bank.
    // Part of the same arc can still be on the flat sand.
    const bank = smoothstep(0, 0.16, ringRise);
    //  Seen nearly edge on from far away, the ring is stretched along the
    //  eye's way just enough that its ellipse stays some pixels tall and
    //  keeps its opening, rather than closing into a line.
    const stretch = mix(
        max(depthPixel.mul(ringMinorPixels).div(ringRadius.mul(2)), 1),
        float(1),
        bank,
    );
    //  Only the offset's part along the eye's way is compressed.
    const along = dot(offset, ahead);
    // Measure the chord from the point directly below the ball. The
    // vertical leg keeps the far arc round as the surface tilts up.
    const rise = y.sub(ringRise);
    const fromBall = dot(offset, offset)
        .add(rise.mul(rise))
        .sub(
            along
                .mul(along)
                .mul(float(1).sub(float(1).div(stretch.mul(stretch)))),
        )
        .max(0)
        .sqrt();
    //  Metres a pixel spans here, measured before the distance is folded.
    const pixel = fwidth(fromBall);
    //  At least 1.5 px either side, but never wider than a third of the
    //  ring's radius: seen nearly edge on, far away, it would otherwise
    //  smear into a bar many times the ball's width. Held narrower than it
    //  would draw, it is fainter by as much, down to half.
    // On the bank aim for the same screen width on the steep and
    // shallow parts of the arc. Use the radial gradient before folding
    // the distance, so diagonal strokes have the same weight.
    const radial = length(vec2(dFdx(fromBall), dFdy(fromBall)));
    const metres = ringWidth * 0.55;
    const distance = max(
        length(cameraPosition.sub(vec3(ballAt.x, ringRise, ballAt.z))),
        1,
    );
    const pixels = screenSize.y
        .mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y)
        .mul(metres / 4)
        .div(distance);
    const bankHalf = radial.mul(max(pixels, 1.5));
    const wanted = mix(
        max(float(ringWidth / 2), pixel.mul(1.5)),
        bankHalf,
        bank,
    );
    const half = min(wanted, ringRadius.mul(0.35));
    const feather = min(pixel.mul(0.75), ringRadius.mul(0.12));
    const keyline = half.add(
        min(
            mix(
                max(float(keylineWidth), pixel.mul(1.25)),
                max(bankHalf.mul((keylineWidth / ringWidth) * 2), radial),
                bank,
            ),
            ringRadius.mul(0.22),
        ),
    );
    return { fromBall, ringRadius, pixel, wanted, half, feather, keyline };
}
