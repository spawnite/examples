import { sine, cosine } from "@spawnite/engine/core";
import { Color } from "three";
import {
    addBox,
    addLathe,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";

interface Bough {
    root: Point;
    tip: Point;
    radius: number;
}

export function addBough(builder: Builder, { root, tip, radius }: Bough) {
    const from = builder.positions.length;
    const height = tip[1] - root[1];
    const bark = new Color("#a55726");
    addLathe(builder, {
        at: root,
        segments: 8,
        outline: [
            [1.4 * radius, 0],
            [radius, 0.25 * height],
            [0.68 * radius, height],
        ],
        colourAt: () => bark,
    });
    for (let index = from; index < builder.positions.length; index += 3) {
        const share = (builder.positions[index + 1] - root[1]) / height;
        builder.positions[index] += share * (tip[0] - root[0]);
        builder.positions[index + 2] += share * (tip[2] - root[2]);
    }
}

interface LeafFan {
    centre: Point;
    size: number;
    turn: number;
    shade: Color;
    sun: Color;
}

function addFan(
    builder: Builder,
    { centre: [x, y, z], size, turn, shade, sun }: LeafFan,
) {
    addLathe(builder, {
        at: [x, y, z],
        segments: 9,
        outline: [
            [0, -0.46 * size],
            [size * 0.8, -0.31 * size],
            [0.92 * size, 0.05 * size],
            [0.59 * size, 0.44 * size],
            [0, 0.52 * size],
        ],
        colourAt: (height) => shade.clone().lerp(sun, 0.45 + height / size),
    });
    for (let leaf = 0; leaf < 9; leaf++) {
        const angle = turn + (leaf * 2 * Math.PI) / 9;
        const reach = leaf % 2 ? 1.07 : 1.2;
        const point = (along: number, across: number, up: number): Point => [
            x + size * (along * cosine(angle) - across * sine(angle)),
            y + size * up,
            z + size * (along * sine(angle) + across * cosine(angle)),
        ];
        const middle = point(0.66, 0, 0.61);
        const edge = [
            point(0.06, 0, 0.45),
            point(0.62, 0.39, 0.34),
            point(0.93, 0.26, 0.18),
            point(reach, 0, -0.045),
            point(0.93, -0.26, 0.15),
            point(0.62, -0.39, 0.34),
        ];
        edge.forEach((corner, index) =>
            addTriangle(builder, {
                corners: [middle, corner, edge[(index + 1) % edge.length]],
                colour: shade
                    .clone()
                    .lerp(sun, (index < 3 ? 0.88 : 0.4) - (leaf % 3) * 0.12),
            }),
        );
    }
}

interface Crown {
    fork: Point;
    /** Where the boughs off the fork end. */
    boughs: readonly Point[];
    fans: readonly (readonly [centre: Point, size: number])[];
    /** The first fans hang low, in the shade of the rest. */
    low: number;
    /** The shade and the sun of the low fans, then of the high ones. */
    greens: readonly (readonly [shade: string, sun: string])[];
}

// Each fork leans down the beach, away from the islander's hat.
/** A broad, even dome. */
const broadCrown: Crown = {
    fork: [-0.14, 1.06, 0.94],
    boughs: [
        [-0.76, 1.58, 1.48],
        [0.76, 1.58, 1.48],
        [0, 2, 1.32],
    ],
    fans: [
        [[-0.82, 1.72, 1.39], 0.71],
        [[0.78, 1.76, 1.41], 0.71],
        [[0, 1.65, 1.63], 0.71],
        [[-0.5, 2.17, 1.45], 0.71],
        [[0.54, 2.03, 1.41], 0.71],
        [[0.08, 2.26, 1.65], 0.54],
    ],
    low: 3,
    greens: [
        ["#093336", "#0d763e"],
        ["#136433", "#49a62f"],
    ],
};

/** A tall crown to one side, over a low bough that reaches out the other. */
const leaningCrown: Crown = {
    fork: [0.22, 1.12, 0.92],
    boughs: [
        [-0.86, 1.36, 1.5],
        [0.5, 1.72, 1.44],
        [0.26, 2.3, 1.3],
    ],
    fans: [
        [[-0.98, 1.5, 1.6], 0.6],
        [[0.72, 1.6, 1.5], 0.68],
        [[-0.14, 1.72, 1.5], 0.74],
        [[0.62, 2.16, 1.42], 0.74],
        [[-0.3, 2.3, 1.44], 0.62],
        [[0.26, 2.52, 1.56], 0.56],
    ],
    low: 2,
    greens: [
        ["#0a3d33", "#1f7f38"],
        ["#23702f", "#6cb62f"],
    ],
};

export function createTree(second: boolean) {
    const builder: Builder = { positions: [], colours: [] };
    const soil = new Color("#633222");
    const hoop = new Color("#0d6961");
    const shadow = new Color("#493923");
    addLathe(builder, {
        at: [0, 0, 0.77],
        segments: 14,
        outline: [
            [0.82, -0.36],
            [0.82, 0.085],
            [0.855, 0.085],
            [0.855, 0.154],
            [0.71, 0.154],
            [0.71, 0.23],
            [0, 0.23],
        ],
        colourAt: (height) =>
            height < 0.08 ? shadow : height < 0.16 ? hoop : soil,
    });
    for (let index = 0; index < 14; index++) {
        const angle = (index * Math.PI) / 7;
        addBox(builder, {
            foot: [sine(angle) * 0.74, -0.34, 0.77 + cosine(angle) * 0.74],
            size: [0.31, 0.62 + (index % 3) * 0.016, 0.17],
            turn: angle,
            colour: new Color(index % 2 ? "#bf6428" : "#ed9b42"),
        });
    }
    const { fork, boughs, fans, low, greens } = second
        ? leaningCrown
        : broadCrown;
    addBough(builder, { root: [0, 0, 0.86], tip: fork, radius: 0.26 });
    for (const tip of boughs)
        addBough(builder, { root: fork, tip, radius: 0.13 });
    fans.forEach(([centre, size], index) => {
        const [shade, sun] = greens[index < low ? 0 : 1];
        addFan(builder, {
            centre,
            size,
            turn: index * 0.49 + (second ? 0.8 : 0),
            shade: new Color(shade),
            sun: new Color(sun),
        });
    });
    return finishGeometry(builder);
}
