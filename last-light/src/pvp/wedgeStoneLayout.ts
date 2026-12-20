import {
    cosine,
    hashNumbers,
    measureLength,
    sine,
} from "@spawnite/engine/core";
import { listWedgeEdges } from "../gathering/bands";
import type { Valley } from "../lantern/valley";

//  The wedge's line of stones: a boundary stone with a seam of red resin
//  every few metres along each edge of the wedge that runs through the
//  dark, from its setback past the line to the map's side, as the design
//  page's "The dark and the modes" marks the wedge in the world.

/** Metres between two stones of the line. An estimate the play check
 *  tunes; the design gives none. */
export const wedgeStoneSpacing = 5;

/** Metres a stone strays from its even place, along the edge and across. */
const stray = { along: 0.8, across: 0.35 };

/** One stone of the line, before the ground gives its height. */
export interface WedgeStone {
    x: number;
    z: number;
    /** Its turn about up: the file's +x along the edge, so its two faces,
     *  each with its seam, look across the edge to either side. */
    yawRadians: number;
    /** Its size, a multiple of the model's 0.95 m height: 1.1 to 1.4, so
     *  the line stands to a character's waist or chest and no two stones
     *  read as one copy. An estimate the play check tunes. */
    scale: number;
}

/** Every stone of `valley`'s wedge line, the same on every load; `keep`
 *  drops a place the ground refuses, such as water. */
export function listWedgeStones(
    valley: Valley,
    keep: (x: number, z: number) => boolean = () => true,
): WedgeStone[] {
    const stones: WedgeStone[] = [];
    listWedgeEdges(valley).forEach((edge, edgeIndex) => {
        const length = measureLength(
            edge.to.x - edge.from.x,
            edge.to.z - edge.from.z,
        );
        const along = { x: cosine(edge.bearing), z: sine(edge.bearing) };
        const side = { x: -along.z, z: along.x };
        for (
            let index = 0, metres = wedgeStoneSpacing / 2;
            metres < length - 1;
            index++, metres += wedgeStoneSpacing
        ) {
            const draw = (salt: number) =>
                hashNumbers(edgeIndex, index, salt) * 2 - 1;
            const at = metres + draw(1) * stray.along;
            const off = draw(2) * stray.across;
            const x = edge.from.x + along.x * at + side.x * off;
            const z = edge.from.z + along.z * at + side.z * off;
            if (!keep(x, z)) continue;
            stones.push({
                x,
                z,
                yawRadians: -edge.bearing + draw(3) * 0.2,
                scale: 1.25 + draw(4) * 0.15,
            });
        }
    });
    return stones;
}
