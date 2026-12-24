import { sine, cosine } from "@spawnite/engine/core";
import { Color } from "three";
import { plateau } from "../../land/layout";
import {
    addBox,
    addLathe,
    addQuad,
    addTriangle,
    finishGeometry,
    type BoxOptions,
    type Builder,
    type Point,
} from "../../views/woodwork";
import { counterSize, marketSpots, type MarketSpot } from "../layout";
import { MarketProduct } from "../market";
import { addRim, addSign, addSlice } from "./carving";
import { displayPlaces } from "./display";

const cedar = new Color("#673126");
const honey = new Color("#b56a42");
const plank = new Color("#94502d");
const trim = new Color("#e1984d");
const shadow = new Color("#3f231d");
const coral = new Color("#ec2d29");
const cream = new Color("#fff4cd");
const teal = new Color("#006c77");
const turquoise = new Color("#009888");
// Sun-bleached boards. Close tones keep the pier quieter than the goods.
const decks = ["#d08c50", "#c98147", "#d7985c", "#c58550"].map(
    (tone) => new Color(tone),
);
const seam = new Color("#7a4426");
const readDeck = (index: number) => decks[(index * 5 + (index >> 1)) % 4];

function boards(builder: Builder) {
    return (foot: Point, size: Point, colour: Color) =>
        addBox(builder, { foot, size, turn: 0, colour });
}

const [jettyX, jettyZ] = marketSpots.jetty;
const [tillX, tillZ] = marketSpots.till;
const middle = tillX + 1.83;
// Keep the checkout side open where the two decks meet.
const outerPosts = [jettyZ - 4.3, jettyZ - 7.25];
const moorings = [
    { side: -1, depths: [jettyZ - 2.25, ...outerPosts] },
    { side: 1, depths: outerPosts },
];
export const postRadius = 0.16;
export const pierPosts: MarketSpot[] = [];
for (const { side, depths } of moorings) {
    for (const depth of [...depths, marketSpots.ferry[1] - 0.44])
        pierPosts.push([jettyX + side * 1.25, depth]);
    for (const depth of [tillZ - 1.28, tillZ - 4.2])
        if (side > 0 || depth < tillZ - 3)
            pierPosts.push([middle + side * 2.86, depth]);
}

export function createPier() {
    const builder: Builder = { positions: [], colours: [] };
    const board = boards(builder);
    const [x, z] = marketSpots.jetty;
    const [, tip] = marketSpots.ferry;
    const length = z - tip + 0.65;
    const rows = 21;
    const step = length / rows;
    board([x, plateau - 0.27, z - length / 2], [2.54, 0.276, length], seam);
    const decking = ({ foot, size, colour }: Omit<BoxOptions, "turn">) => {
        board(foot, size, colour);
        const [across, , depth] = foot;
        const edge = depth + size[2] / 2;
        const left = across - size[0] / 2;
        const right = across + size[0] / 2;
        addQuad(builder, {
            corners: [
                [left, plateau + 0.021, edge],
                [right, plateau + 0.021, edge],
                [right - 0.04, plateau + 0.024, edge - 0.042],
                [left + 0.04, plateau + 0.024, edge - 0.042],
            ],
            colour: colour.clone().multiplyScalar(1.17),
        });
    };
    for (let index = 0; index < rows; index++)
        decking({
            foot: [x, plateau - 0.05, z - (index + 0.5) * step],
            size: [2.57, 0.07, step - 0.045],
            colour: readDeck(index),
        });
    // Carry both the return lane and the approach to the rack.
    const across = middle - 2.92 - (x + 1.3);
    const centre = x + 1.3 + across / 2;
    board([centre, plateau - 0.26, tillZ - 2.44], [across, 0.266, 3.12], seam);
    for (let index = 0; index < 8; index++) {
        const depth = tillZ - 1.07 - index * 0.39;
        decking({
            foot: [centre, plateau - 0.05, depth],
            size: [across - 0.02, 0.07, 0.35],
            colour: readDeck(index + 1),
        });
    }
    for (const side of [-1, 1]) {
        board(
            [x + side * 1.24, plateau + 0.02, z - length / 2],
            [0.12, 0.02, length],
            cedar,
        );
    }
    board([middle, plateau - 0.38, tillZ - 2.7], [5.8, 0.386, 3.3], seam);
    for (let index = 0; index < 8; index++) {
        const depth = tillZ - 1.255 - index * 0.4125;
        decking({
            foot: [middle, plateau - 0.05, depth],
            size: [5.84, 0.07, 0.37],
            colour: readDeck(index + 3),
        });
    }
    const pile = (at: Point) =>
        addLathe(builder, {
            at,
            segments: 9,
            outline: [
                [0.14, -1.55],
                [0.14, 0.15],
                [postRadius, 0.15],
                [postRadius, 0.26],
                [0.14, 0.26],
                [0.14, 0.42],
                [0, 0.42],
            ],
            colourAt: (height) =>
                height > 0.4
                    ? honey
                    : height > 0.15 && height < 0.26
                      ? cream
                      : cedar,
        });
    for (const [postX, postZ] of pierPosts) pile([postX, plateau, postZ]);
    for (const { side, depths } of moorings) {
        for (let index = 1; index < depths.length; index++) {
            const start = depths[index - 1];
            const span = start - depths[index];
            const rope = (part: number, drop: number): Point => [
                x + side * (1.21 + drop),
                plateau + 0.23 - 0.125 * sine((Math.PI * part) / 8) - drop,
                start - (part * span) / 8,
            ];
            for (let part = 0; part < 8; part++) {
                addQuad(builder, {
                    corners: [
                        rope(part, 0),
                        rope(part, 0.077),
                        rope(part + 1, 0.077),
                        rope(part + 1, 0),
                    ],
                    colour: new Color("#ecc079"),
                });
            }
        }
    }
    for (const depth of [tillZ - 4.29, tillZ - 1.1])
        board([middle, plateau + 0.019, depth], [5.8, 0.027, 0.12], cedar);
    return finishGeometry(builder);
}

// The bow narrows toward open water. Leave the port side open to the pier.
export function createFerry() {
    const builder: Builder = { positions: [], colours: [] };
    const board = boards(builder);
    const hull = [
        [-0.77, 1.95],
        [0.77, 1.95],
        [1, 1.56],
        [1, -1.12],
        [0.67, -1.84],
        [0, -2.36],
        [-0.67, -1.84],
        [-1, -1.12],
        [-1, 1.56],
    ];
    const layers = [
        [-0.4, 0.69],
        [0.2, 0.95],
        [0.34, 1],
        [0.76, 1.04],
        [0.86, 1.04],
        [0.86, 0.94],
        [0.58, 0.9],
    ];
    const paints = [teal, coral, cream, honey, trim, cedar];
    const point = (index: number, level: number): Point => {
        const [x, z] = hull[index % hull.length];
        const [height, scale] = layers[level];
        return [x * scale, height, z * scale];
    };
    for (let index = 0; index < hull.length; index++) {
        paints.forEach((colour, level) =>
            addQuad(builder, {
                corners: [
                    point(index, level),
                    point(index + 1, level),
                    point(index + 1, level + 1),
                    point(index, level + 1),
                ],
                colour,
            }),
        );
        addTriangle(builder, {
            corners: [[0, 0.58, 0], point(index, 6), point(index + 1, 6)],
            colour: plank,
        });
    }
    for (const z of [-1, 1]) {
        board([0, 0.58, z], [1.74, 0.21, 0.42], trim);
        for (const side of [-1, 1])
            board([side * 0.8, 0.75, z], [0.09, 1.55, 0.09], cedar);
    }
    addRim(builder, {
        foot: [0, 2.12, 0],
        size: [2.31, 0.2, 3.07],
        colour: cream,
        bevel: 0.08,
    });
    for (const side of [-1, 1]) {
        addLathe(builder, {
            at: [side * 0.57, 0.88, 1.52],
            segments: 12,
            outline: [
                [0.12, 0],
                [0.16, 0.08],
                [0.27, 0.08],
                [0.31, 0],
                [0.27, -0.07],
                [0.12, -0.07],
                [0.12, 0],
            ],
            colourAt: (h) => (h > 0.06 ? coral : cream),
        });
        for (const end of [-1, 1])
            board(
                [side * 0.57, 0.95, 1.52 + end * 0.21],
                [0.12, 0.03, 0.16],
                cream,
            );
    }
    for (const side of [-1, 1]) {
        for (let index = 0; index < 4; index++) {
            const z = index * 0.74 - 1.48;
            addQuad(builder, {
                corners: [
                    [0, 2.67, z],
                    [side * 1.12, 2.32, z],
                    [side * 1.12, 2.32, z + 0.74],
                    [0, 2.67, z + 0.74],
                ],
                colour: (index % 2 ? turquoise : teal)
                    .clone()
                    .multiplyScalar(side < 0 ? 1 : 0.71),
            });
        }
    }
    for (const z of [-1.48, 1.48])
        addTriangle(builder, {
            corners: [
                [-1.12, 2.32, z],
                [1.12, 2.32, z],
                [0, 2.67, z],
            ],
            colour: turquoise,
        });
    board([0, 0.35, 2.08], [0.47, 0.61, 0.32], shadow);
    board([0, 0.88, 2.08], [0.56, 0.17, 0.38], teal);
    board([0, 2.64, 0], [0.09, 0.06, 3.02], cream);
    board([0, 2.66, -1.26], [0.072, 0.97, 0.072], cedar);
    addQuad(builder, {
        corners: [
            [0, 3.59, -1.26],
            [0, 3.04, -1.26],
            [0.19, 3.08, -1.22],
            [0.19, 3.57, -1.22],
        ],
        colour: cream,
    });
    addTriangle(builder, {
        corners: [
            [0.19, 3.57, -1.22],
            [0.19, 3.08, -1.22],
            [1.03, 3.35, -1.34],
        ],
        colour: coral,
    });
    for (const side of [-1, 1])
        board([side * 1.1, 2.115, 0], [0.065, 0.21, 3], teal);
    for (const side of [-1, 1]) {
        board([side * 0.78, 0.91, 1.04], [0.15, 0.38, 0.15], cream);
        board([side * 0.78, 1.29, 1.04], [0.15, 0.09, 0.15], coral);
    }
    return finishGeometry(builder);
}

interface MatOptions {
    width: number;
    front: number;
    back: number;
    colour: Color;
}

/** A woven mat ties a station to the ground and marks where to stand. */
function addMat(builder: Builder, { width, front, back, colour }: MatOptions) {
    const sheet = (inset: number, height: number, paint: Color) => {
        const right = width / 2 - inset;
        const near = front - inset;
        const far = -back + inset;
        const corner = 0.3 - inset * 0.6;
        const edge: Point[] = [];
        for (const [x, z, turn] of [
            [right - corner, near - corner, 0],
            [-right + corner, near - corner, 1],
            [-right + corner, far + corner, 2],
            [right - corner, far + corner, 3],
        ])
            for (let step = 0; step <= 4; step++) {
                const angle = ((turn + step / 4) * Math.PI) / 2;
                edge.push([
                    x + cosine(angle) * corner,
                    height,
                    z + sine(angle) * corner,
                ]);
            }
        const middle: Point = [0, height, (near + far) / 2];
        edge.forEach((point, index) =>
            addTriangle(builder, {
                corners: [middle, edge[(index + 1) % edge.length], point],
                colour: paint,
            }),
        );
    };
    sheet(0, 0.004, colour.clone().multiplyScalar(0.55));
    sheet(0.05, 0.012, cream);
    sheet(0.14, 0.02, colour);
}

/** Lifts the awning clear of the tallest buyer from the camera's pitch. */
const lift = 0.62;

export function createCounter() {
    const builder: Builder = { positions: [], colours: [] };
    const board = boards(builder);
    board([0, 0, 0], [3.69, 0.91, 0.83], shadow);
    for (let index = 0; index < 4; index++)
        board(
            [0, index * 0.22 + 0.03, 0],
            [3.71, 0.202, 0.89],
            index % 2 ? honey : plank,
        );
    addRim(builder, {
        foot: [0, 0.82, 0],
        size: [3.92, 0.16, 0.98],
        colour: cedar,
        bevel: 0.055,
    });
    addRim(builder, {
        foot: [0, 0.94, 0],
        size: [counterSize.width, 0.105, counterSize.depth],
        colour: honey,
        bevel: 0.055,
    });
    board([0, 0.94, 0.495], [3.84, 0.055, 0.034], trim);
    board([0, 0.13, 0.45], [3.54, 0.59, 0.04], teal);
    for (const side of [-1, 1]) {
        board([side * 1.87, 0.08, 0.36], [0.22, 0.17, 0.2], trim);
        board([side * 1.87, 2.72 + lift, -0.3], [0.19, 0.22, 0.19], trim);
        board([side * 1.87, 2.94 + lift, -0.3], [0.23, 0.24, 0.23], cedar);
        for (const end of [-1, 1])
            board(
                [side * 1.36 + end * 0.13, 0.38, 0.48],
                [0.125, 0.13, 0.035],
                trim,
            );
    }
    // A dark cash tray and a pale packing board separate the two handoffs.
    board([-1.15, 1.045, 0], [1.43, 0.035, 0.94], shadow);
    for (const side of [-1, 1]) {
        board([-1.15, 1.045, 0.48 * side], [1.5, 0.072, 0.043], trim);
        board([-1.15 + 0.724 * side, 1.045, 0], [0.044, 0.073, 0.94], trim);
    }
    addRim(builder, {
        foot: [0.18, 1.045, 0],
        size: [1.06, 0.035, 0.9],
        colour: new Color("#ffdd95"),
        bevel: 0.016,
    });
    for (const side of [-1, 1]) {
        board([side * 1.87, 0, 0.36], [0.16, 0.9, 0.14], cedar);
        board([side * 1.87, 1.04, -0.3], [0.115, 2.31 + lift, 0.115], plank);
        board([side * 1.87, 1.05, -0.3], [0.16, 0.23, 0.16], cedar);
        addTriangle(builder, {
            corners: [
                [side * 1.87, 2.59 + lift, -0.27],
                [side * 1.87, 3.17 + lift, -0.27],
                [side * 1.52, 3.17 + lift, -0.27],
            ],
            colour: trim,
        });
    }
    board([0, 3.18 + lift, -0.3], [3.93, 0.12, 0.13], cedar);
    // A high, narrow scalloped awning leaves the buyer's face visible.
    for (let index = 0; index < 9; index++) {
        const x = (index - 4) * 0.46;
        const colour = index % 2 ? cream : coral;
        const ribs = [
            [3.74 + lift, -0.8],
            [3.69 + lift, -0.44],
            [3.52 + lift, -0.09],
            [3.22 + lift, 0.17],
        ];
        for (let part = 1; part < ribs.length; part++) {
            const [y, z] = ribs[part - 1];
            const [nextY, nextZ] = ribs[part];
            addQuad(builder, {
                corners: [
                    [x - 0.23, y, z],
                    [x - 0.23, nextY, nextZ],
                    [x + 0.23, nextY, nextZ],
                    [x + 0.23, y, z],
                ],
                colour: colour.clone().multiplyScalar(1.16 - part * 0.17),
            });
        }
        const hem = (part: number): Point => [
            x - cosine((part * Math.PI) / 6) * 0.23,
            3.22 + lift - sine((part * Math.PI) / 6) * 0.25,
            0.17,
        ];
        for (let part = 0; part < 6; part++)
            addTriangle(builder, {
                corners: [[x, 3.22 + lift, 0.17], hem(part), hem(part + 1)],
                colour: colour.clone().multiplyScalar(0.46),
            });
    }
    // Match the cash register on a full order.
    addRim(builder, {
        foot: [1.25, 1.045, 0.07],
        size: [0.77, 0.2, 0.62],
        colour: coral,
        bevel: 0.055,
    });
    board([1.25, 1.24, 0.07], [0.65, 0.13, 0.5], cream);
    board([1.25, 1.365, -0.08], [0.63, 0.32, 0.16], teal);
    board([1.25, 1.45, 0], [0.42, 0.145, 0.04], cream);
    for (const x of [1.11, 1.25, 1.39])
        board([x, 1.365, 0.18], [0.09, 0.05, 0.09], shadow);
    return finishGeometry(builder);
}

interface DisplayOptions {
    product: MarketProduct;
    capacity: number;
}

const paints: Record<MarketProduct, Color> = {
    [MarketProduct.Orange]: new Color("#f0650a"),
    [MarketProduct.Lime]: new Color("#4a9216"),
    [MarketProduct.Bottle]: teal,
    [MarketProduct.Pop]: new Color("#0a8fd6"),
};
const ice = new Color("#5fe0f8");
const snow = new Color("#f4feff");
const chill = new Color("#9fe6f8");
const deep = new Color("#075b9c");

export function createDisplay({ product, capacity }: DisplayOptions) {
    const builder: Builder = { positions: [], colours: [] };
    const board = boards(builder);
    const accent = paints[product];
    addMat(builder, {
        width: 3,
        front: 1.88,
        back: 0.7,
        colour: accent.clone().lerp(cream, 0.07),
    });
    const signX = addSign(builder, product);
    board([signX, 0.1, 0], [0.16, 1.08, 0.16], cedar);
    board([signX * 0.84, 0.32, 0], [0.54, 0.16, 0.17], cedar);
    board([signX, 0.64, 0], [0.21, 0.17, 0.19], accent);
    addRim(builder, {
        foot: [signX, 0, 0],
        size: [0.39, 0.18, 0.45],
        colour: accent,
        bevel: 0.055,
    });
    if (product === MarketProduct.Pop) addColdCase(builder, capacity);
    else addShelving(builder, { product, capacity });
    return finishGeometry(builder);
}
function addShelving(builder: Builder, { product, capacity }: DisplayOptions) {
    const board = boards(builder);
    const accent = paints[product];
    board([0, 0.06, 0], [2.29, 0.51, 0.8], shadow);
    for (let index = 0; index < 3; index++)
        board(
            [0, 0.08 + index * 0.17, 0],
            [2.3, 0.155, 0.86],
            index === 1 ? honey : plank,
        );
    for (const side of [-1, 1]) {
        board([1.12 * side, 0, 0], [0.15, 0.74, 0.94], cedar);
        board([1.12 * side, 0.74, 0], [0.16, 0.045, 0.94], trim);
    }
    addRim(builder, {
        foot: [0, 0.53, 0],
        size: [2.23, 0.1, 0.87],
        colour: trim,
        bevel: 0.045,
    });
    board([0, 0.16, 0.44], [2.17, 0.29, 0.07], accent);
    for (const side of [-1, 1]) {
        addRim(builder, {
            foot: [side * 1.12, 0.7, 0],
            size: [0.21, 0.13, 0.95],
            colour: accent,
            bevel: 0.04,
        });
        board([side * 1.12, 0.12, 0.47], [0.14, 0.52, 0.065], trim);
    }
    if (product === MarketProduct.Bottle)
        for (const side of [-1, 1])
            board([side * 0.99, 0.18, 0.475], [0.14, 0.37, 0.06], turquoise);
    else if (product === MarketProduct.Orange)
        for (let index = -2; index <= 2; index++)
            addSlice(builder, [index * 0.42, 0.3, 0.48], 0.17);
    else
        for (let index = -3; index <= 3; index++)
            addLathe(builder, {
                at: [index * 0.305, 0.2, 0.41],
                segments: 8,
                outline: [
                    [0, -0.08],
                    [0.145, 0.01],
                    [0.145, 0.09],
                ],
                colourAt: () => accent,
            });
    board([0, 0.48, 0.43], [2.16, 0.17, 0.07], accent);
    board([0, 0.6, -0.43], [2.16, capacity > 4 ? 0.45 : 0.14, 0.07], accent);
    if (capacity > 10) {
        board([0, 0.63, -0.15], [2.16, 0.3, 0.65], honey);
        board([0, 0.93, -0.33], [2.16, 0.3, 0.35], plank);
    } else if (capacity > 4) board([0, 0.63, -0.22], [2.16, 0.3, 0.43], honey);
    for (const [x, y, z] of displayPlaces(capacity)) {
        const radius = product === MarketProduct.Bottle ? 0.16 : 0.2;
        addLathe(builder, {
            at: [x, y - 0.207, z],
            outline: [
                [0, 0],
                [radius * 0.86, 0],
                [radius, 0.034],
                [radius + 0.025, 0.034],
            ],
            segments: 10,
            colourAt: (height) =>
                height === 0 ? shadow : height < 0.03 ? cedar : trim,
        });
    }
}

interface Drift {
    // The bank's near edge, its height and how far each drip hangs.
    front: number;
    height: number;
    drips: readonly number[];
}

// Snow spills over a lip in uneven rounded tongues. The camera sees the
// pale top and the tongues against the blue panel beneath them.
function addDrift(builder: Builder, { front, height, drips }: Drift) {
    const width = 2.06 / drips.length;
    drips.forEach((drop, index) => {
        const left = -1.03 + index * width;
        const hem = Array.from({ length: 7 }, (_, step): Point => {
            const angle = (step * Math.PI) / 6;
            return [
                left + width * (0.5 - 0.5 * cosine(angle)),
                height - 0.045 - drop * sine(angle) ** 0.7,
                front + 0.055,
            ];
        });
        for (let step = 1; step < hem.length; step++) {
            const start = hem[step - 1];
            const end = hem[step];
            addQuad(builder, {
                corners: [
                    [start[0], height, front],
                    start,
                    end,
                    [end[0], height, front],
                ],
                colour: snow,
            });
        }
    });
}

// An open ice chest. A blue cabinet frames the snow, so the pops stand out
// from it and the case stands out from the sand.
function addColdCase(builder: Builder, capacity: number) {
    const board = boards(builder);
    const accent = paints[MarketProduct.Pop];
    const bank = (foot: Point, size: Point) =>
        addRim(builder, {
            foot,
            size,
            colour: snow,
            shade: chill,
            bevel: 0.05,
        });
    for (const side of [-1, 1])
        for (const end of [-1, 1])
            board([side * 1.02, 0, end * 0.31], [0.2, 0.12, 0.2], cedar);
    board([0, 0.05, 0], [2.18, 0.16, 0.78], shadow);
    addRim(builder, {
        foot: [0, 0.1, 0],
        size: [2.3, 0.5, 0.93],
        colour: accent,
        bevel: 0.05,
    });
    // Three bright panes glow through the front like blocks of ice.
    board([0, 0.14, 0.455], [2.12, 0.34, 0.04], deep);
    for (const pane of [-1, 0, 1]) {
        const x = pane * 0.67;
        board([x, 0.18, 0.468], [0.59, 0.235, 0.035], ice);
        for (const [glint, width] of [
            [-0.16, 0.09],
            [-0.02, 0.04],
        ])
            addQuad(builder, {
                corners: [
                    [x + glint, 0.195, 0.489],
                    [x + glint + width, 0.195, 0.489],
                    [x + glint + width + 0.1, 0.4, 0.489],
                    [x + glint + 0.1, 0.4, 0.489],
                ],
                colour: snow,
            });
    }
    const terrace = capacity > 4 ? 0.3 : 0;
    const back = capacity > 10 ? 2 * terrace : terrace;
    addRim(builder, {
        foot: [0, 0.5, -0.43],
        size: [2.14, 0.25 + back, 0.1],
        colour: accent,
        bevel: 0.035,
    });
    for (const side of [-1, 1]) {
        addRim(builder, {
            foot: [side * 1.115, 0.08, 0],
            size: [0.19, 0.68, 0.98],
            colour: accent,
            bevel: 0.045,
        });
        // Fresh snow settles along both walls. A timber post at each front
        // corner ties the case to the other two stands.
        bank([side * 1.115, 0.75, -0.02], [0.23, 0.09, 0.86]);
        board([side * 1.115, 0.06, 0.47], [0.13, 0.56, 0.065], trim);
    }
    bank([0, 0.54, 0.02], [2.05, 0.115, 0.85]);
    addDrift(builder, {
        front: 0.445,
        height: 0.645,
        drips: [0.13, 0.05, 0.17, 0.08, 0.04, 0.14, 0.06, 0.16, 0.07],
    });
    if (capacity > 10) {
        bank([0, 0.6, -0.15], [2.05, 0.355, 0.62]);
        bank([0, 0.93, -0.33], [2.05, 0.325, 0.3]);
    } else if (capacity > 4) bank([0, 0.6, -0.19], [2.05, 0.355, 0.42]);
    for (const [x, y, z] of displayPlaces(capacity))
        addLathe(builder, {
            at: [x, y - 0.187, z],
            segments: 10,
            outline: [
                [0, 0.004],
                [0.115, 0.004],
                [0.14, 0.026],
                [0.185, 0.012],
                [0.2, -0.01],
            ],
            // A deep blue well keeps an empty place easy to count.
            colourAt: (height) => (height < 0.005 && height > 0 ? deep : ice),
        });
}
