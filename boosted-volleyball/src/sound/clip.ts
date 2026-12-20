//  The effects' last stage, after the compressor: a soft clip. The
//  compressor's 1 ms attack lets a sharp onset past full scale at the
//  busiest moments the voice limits allow. This leaves every sample under
//  the knee as it is and rounds the rest under the ceiling, whatever comes
//  in. A wave shaper reads its curve between the nearest two points, so with
//  no oversampling its output never passes the curve's highest point.
//  ponytail: the engine's mixer holds no sample peak under full scale, so
//  the game carries its own clip. A limiter on the mixer's master output
//  would replace it.

/** The level, as a share of full scale, under which nothing changes: 1.5 dB
 *  under full scale. */
export const clipKnee = 10 ** (-1.5 / 20);
/** The level the curve stays under: 0.3 dB under full scale. */
export const clipCeiling = 10 ** (-0.3 / 20);

/** A wave shaper's curve of `points`, from input -1 to 1: the input under
 *  the knee, and past it a rise that starts at the same slope and bends
 *  toward the ceiling. The shaper holds an input past 1 at the curve's end. */
export function createClipCurve(points: number) {
    const curve = new Float32Array(points);
    const room = clipCeiling - clipKnee;
    for (let index = 0; index < points; index += 1) {
        const x = (index / (points - 1)) * 2 - 1;
        const size = Math.abs(x);
        const y =
            size <= clipKnee
                ? size
                : clipKnee + room * Math.tanh((size - clipKnee) / room);
        curve[index] = Math.sign(x) * y;
    }
    return curve;
}
