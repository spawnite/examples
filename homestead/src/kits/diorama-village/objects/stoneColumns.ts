import type { PixelTexture } from "@spawnite/engine";
import type { BoxFace, MeshBuilder } from "../meshes";
import type { StoneColumn } from "./rock";

/** The depth a stone's columns reach under the ground, so none floats on a
 *  slope's rise. */
export const stoneFoot = -0.05;

/** The sides a column shows past its neighbour on each, by the face a
 *  box names them. */
const columnSides = [
    { face: "right", step: [1, 0] },
    { face: "left", step: [-1, 0] },
    { face: "front", step: [0, 1] },
    { face: "back", step: [0, -1] },
] as const satisfies readonly {
    face: BoxFace;
    step: readonly [number, number];
}[];
const everyFace: readonly BoxFace[] = [
    "front",
    "back",
    "left",
    "right",
    "top",
    "bottom",
];

/** What `addStoneColumns` draws: the columns and their side, the height
 *  they stand from, and what paints their tops and their sides. */
interface StoneColumnsOptions {
    grain: number;
    columns: readonly StoneColumn[];
    foot: number;
    readTopTexture: (column: StoneColumn) => PixelTexture;
    sideTexture: PixelTexture;
}

//  ponytail: a face a column side, unmerged, about 1,200 triangles for a
//  1.4 m rock; merging equal tops and runs of sides lifts it once a field
//  of rocks costs a frame.
/** A stone's columns into `builder`, each side only where it stands past
 *  its neighbour, so a stone with some of its columns left out shows the
 *  break's walls. Not in the kit's index: a game draws a whole stone
 *  with `addStone`. */
export function addStoneColumns(
    builder: MeshBuilder,
    { grain, columns, foot, readTopTexture, sideTexture }: StoneColumnsOptions,
) {
    const tops = new Map<string, number>();
    const keyOf = (x: number, z: number) =>
        `${Math.round(x / grain)} ${Math.round(z / grain)}`;
    for (const { x, z, top } of columns) tops.set(keyOf(x, z), top);
    for (const column of columns) {
        const { x, z, top } = column;
        builder.addBox(
            readTopTexture(column),
            [x, foot, z],
            [x + grain, top, z + grain],
            everyFace.filter((face) => face !== "top"),
        );
        for (const { face, step } of columnSides) {
            const beside =
                tops.get(keyOf(x + step[0] * grain, z + step[1] * grain)) ??
                foot;
            if (beside >= top) continue;
            builder.addBox(
                sideTexture,
                [x, beside, z],
                [x + grain, top, z + grain],
                everyFace.filter((each) => each !== face),
            );
        }
    }
}
