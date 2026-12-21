import { MathUtils } from "three";
import {
    canopy,
    readCrownCover,
    type CanopyCrown,
    type CanopyRead,
} from "./biome";

/** The canopy the crowns cast. Overlapping crowns add, clamped to 1, so
 *  two crowns' drip lines meeting shade their ground as one crown's heart
 *  does. */
export function createCanopy(crowns: CanopyCrown[], half: number): CanopyRead {
    const size = Math.ceil(2 * half);
    const cover = new Float32Array(size * size);
    for (const tree of crowns) {
        const { radius } = tree;
        const outer = radius * canopy.drip;
        const fromColumn = Math.max(0, Math.floor(tree.x + half - outer));
        const toColumn = Math.min(size - 1, Math.ceil(tree.x + half + outer));
        const fromRow = Math.max(0, Math.floor(tree.z + half - outer));
        const toRow = Math.min(size - 1, Math.ceil(tree.z + half + outer));
        for (let row = fromRow; row <= toRow; row++)
            for (let column = fromColumn; column <= toColumn; column++) {
                const value = readCrownCover(
                    tree,
                    column + 0.5 - half,
                    row + 0.5 - half,
                );
                const index = row * size + column;
                cover[index] = Math.min(cover[index] + value, 1);
            }
    }
    return (x, z) => {
        const column = Math.floor(x + half);
        const row = Math.floor(z + half);
        if (column < 0 || row < 0 || column >= size || row >= size) return 0;
        return cover[row * size + column];
    };
}

/** The light that reaches the floor, 0 under a closed crown to 1 in the
 *  open: the crown over a point, or the stand round it within `reach`
 *  metres, `shade` times its mean cover, whichever shades more. A gap of a
 *  crown or two between tall spruces stays in their shade most of the day;
 *  a gap some 20 m across takes the sun at its heart, a sun pool. */
export const floorLight = { reach: 8, shade: 2 };

/** The floor's light over the whole map on the canopy's 1 m grid, read
 *  by map point: 1 past the map's edge. */
export function createFloorLight(
    readCanopy: CanopyRead,
    half: number,
): CanopyRead {
    const size = Math.ceil(2 * half);
    const cover = new Float32Array(size * size);
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++)
            cover[row * size + column] = readCanopy(
                column + 0.5 - half,
                row + 0.5 - half,
            );
    //  The stand's mean cover within the reach, a box blurred along the
    //  rows and then the columns.
    const blurLine = (from: Float32Array, isRow: boolean) => {
        const to = new Float32Array(size * size);
        const reach = floorLight.reach;
        for (let line = 0; line < size; line++) {
            const at = (index: number) =>
                isRow ? line * size + index : index * size + line;
            let sum = 0;
            let count = 0;
            for (let index = 0; index <= reach && index < size; index++) {
                sum += from[at(index)];
                count++;
            }
            for (let index = 0; index < size; index++) {
                to[at(index)] = sum / count;
                const enter = index + reach + 1;
                const leave = index - reach;
                if (enter < size) {
                    sum += from[at(enter)];
                    count++;
                }
                if (leave >= 0) {
                    sum -= from[at(leave)];
                    count--;
                }
            }
        }
        return to;
    };
    const stand = blurLine(blurLine(cover, true), false);
    return (x, z) => {
        const column = Math.floor(x + half);
        const row = Math.floor(z + half);
        if (column < 0 || row < 0 || column >= size || row >= size) return 1;
        const at = row * size + column;
        return (
            1 -
            MathUtils.clamp(
                Math.max(cover[at], floorLight.shade * stand[at]),
                0,
                1,
            )
        );
    };
}
