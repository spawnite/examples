import { MathUtils } from "three";

//  How a car's turn is drawn between ticks. The engine eases the body's
//  place and rotation between the last two ticks at the frame's share of a
//  tick, its corrections included, so the car is drawn at that rotation as
//  it stands, and turns on every frame a screen draws, at 120 Hz over a
//  60 Hz tick too. The front wheels' steer is eased here the same way.

/** How fast the front wheels' drawn steer closes on the tick's, a share of
 *  the gap a second: 90% in about 38 ms, a little over two ticks at 60. */
const steerRate = 60;

/** The front wheels' steer to draw this frame, radians, eased from the last
 *  frame's `drawn` toward the tick's `steer` over `frameSeconds`, so a turn
 *  of the wheel moves on every frame rather than at each tick. */
export function easeDrawnSteer(
    drawn: number,
    steer: number,
    frameSeconds: number,
) {
    if (drawn === steer) return steer;
    return MathUtils.damp(drawn, steer, steerRate, frameSeconds);
}
