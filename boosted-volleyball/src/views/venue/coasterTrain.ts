import coasterTrack from "./coasterTrack.json";

//  Where the coaster's train runs, from the file its script writes: the rails
//  at even steps along them, and how far round the first car has come at a
//  moment. A train's cars keep their distance on the rails whatever its
//  speed, so each stands a fixed way behind the first.

/** Even steps along the track, and as many of time round it. */
export const trainSteps = coasterTrack.leads.length;
/** Seconds a round of the track takes. */
export const roundSeconds = coasterTrack.seconds;
/** Metres along the rails from a car's middle to the next one's: what keeps
 *  two cars clear of each other in the tightest bend. */
export const carSpacing = 4;
/** The same as a share of the round. */
export const carShare = carSpacing / coasterTrack.metres;

/** The track as a texture's texels: a column an even step along the rails,
 *  the rails' middle in the first row and their up in the second. The first
 *  row's alpha is, a column an even step of time, how much farther round than
 *  the time's share the first car is. */
export function packTrain() {
    const texels = new Float32Array(trainSteps * 2 * 4);
    const { steps, leads } = coasterTrack;
    for (let i = 0; i < trainSteps; i++) {
        for (let k = 0; k < 3; k++) {
            texels[i * 4 + k] = (steps[i * 6 + k] ?? 0) / 100;
            texels[(trainSteps + i) * 4 + k] =
                (steps[i * 6 + 3 + k] ?? 0) / 100;
        }
        texels[i * 4 + 3] = (leads[i] ?? 0) / 1e5;
    }
    return texels;
}
