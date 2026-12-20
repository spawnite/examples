import {
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    RedFormat,
    RepeatWrapping,
} from "three";
import { frontAxle } from "./wheelPath";

// The rally buggy's front tire repeats its map every 40 degrees.
// Each repeat has four staggered rows. The shoulders alternate long
// and short and the two narrower center strips interlock.
export const printLength = (2 * Math.PI * 0.1293) / 9;
export const printWidth = 0.096;
const size = 128;
let print: DataTexture | undefined;

function pressed(x: number, run: number) {
    const across = Math.abs(x);
    if (across > frontAxle.tire) return false;
    const center = across < 0.009;
    // The blocks flare out as they roll off the rounded shoulders.
    const shoulder = Math.max(0, across - 0.011) / 0.029;
    const phase =
        run +
        (x < 0 ? 0.5 : 0) +
        (center ? 0.48 : 0) +
        0.32 * shoulder * shoulder;
    const row = Math.floor(phase);
    const u = phase - row;
    if (u < 0.11 || u > 0.86) return false;
    if (center) {
        return across > 0.0013 && (across < 0.0068 || u < 0.33 || u > 0.63);
    }
    if (across < 0.011 || (across < 0.015 && u > 0.33 && u < 0.57))
        return false;
    if (across > 0.033 && row % 2 !== 0) return false;
    // Fine cuts across the shoulders let two ribbons of sand stand.
    return (
        !(u < 0.23 && across < 0.021) &&
        !(Math.abs(u - 0.69) < 0.039 && across > 0.017)
    );
}

/** Filter the footprint down with distance, including its crumbling
 * edges, so the thin ridges between tread blocks do not flicker. */
export function readTreadPrint() {
    if (print) return print;
    const data = new Uint8Array(size * size);
    for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
            const x = ((i + 0.5) / size - 0.5) * printWidth;
            const run = ((j + 0.5) * 4) / size;
            const dent = pressed(x, run);
            // Bake the exposed bevel along each cut into the same
            // channel as the floor. Its width survives mip filtering.
            const edge = pressed(x + 0.0024, run - 0.1);
            data[j * size + i] = dent ? (edge ? 33 : 12) : edge ? 255 : 151;
        }
    }
    print = new DataTexture(data, size, size, RedFormat);
    print.wrapT = RepeatWrapping;
    print.generateMipmaps = true;
    print.minFilter = LinearMipmapLinearFilter;
    print.magFilter = LinearFilter;
    print.anisotropy = 8;
    print.needsUpdate = true;
    return print;
}
