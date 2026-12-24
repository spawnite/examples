import { cosine, measureLength, sine } from "@spawnite/engine/core";
import type { GroundSurface } from "@spawnite/engine";
import { Color, Matrix4, type BufferGeometry } from "three";
import {
    addBox,
    addLathe,
    addQuad,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";
import { hashPoint } from "../../views/scatter";
import { marketSpots } from "../layout";

const cream = new Color("#fff4d8");
const coral = new Color("#f4513f");
const teal = new Color("#0b8f93");
const sun = new Color("#ffc53a");
const timber = new Color("#a96a3b");
const dark = new Color("#5b3624");

/** Something left on the beach: its place, its turn and the shade it casts. */
interface BeachProp {
    x: number;
    z: number;
    yawRadians: number;
    radius: number;
    build: (builder: Builder) => void;
}

function parasol(stripe: Color) {
    return (builder: Builder) => {
        addLathe(builder, {
            at: [0, 0, 0],
            segments: 6,
            outline: [
                [0.05, -0.1],
                [0.05, 2.1],
            ],
            colourAt: () => cream,
        });
        const panels = 10;
        const rings = [
            [0, 2.36],
            [0.62, 2.2],
            [1.18, 1.92],
            [1.42, 1.68],
        ] as const;
        const at = (ring: number, turn: number): Point => {
            const [radius, height] = rings[ring];
            const angle = (turn / panels) * Math.PI * 2;
            return [sine(angle) * radius, height, cosine(angle) * radius];
        };
        for (let panel = 0; panel < panels; panel++) {
            const colour = panel % 2 ? cream : stripe;
            for (let ring = 1; ring < rings.length; ring++)
                addQuad(builder, {
                    corners: [
                        at(ring - 1, panel),
                        at(ring, panel),
                        at(ring, panel + 1),
                        at(ring - 1, panel + 1),
                    ],
                    colour,
                });
            const [outer, low] = rings[rings.length - 1];
            const middle = ((panel + 0.5) / panels) * Math.PI * 2;
            addTriangle(builder, {
                corners: [
                    at(3, panel),
                    [sine(middle) * outer, low - 0.2, cosine(middle) * outer],
                    at(3, panel + 1),
                ],
                colour: colour.clone().multiplyScalar(0.86),
            });
        }
        addLathe(builder, {
            at: [0, 2.34, 0],
            segments: 6,
            outline: [
                [0.09, 0],
                [0.09, 0.1],
                [0, 0.17],
            ],
            colourAt: () => sun,
        });
    };
}

function towel(stripe: Color) {
    return (builder: Builder) => {
        const bands = 7;
        for (let band = 0; band < bands; band++)
            addBox(builder, {
                foot: [0, 0.015, (band - (bands - 1) / 2) * 0.28],
                size: [1.05, 0.03, 0.28],
                turn: 0,
                colour: band % 2 ? cream : stripe,
            });
        addBox(builder, {
            foot: [0, 0.03, -0.74],
            size: [0.66, 0.15, 0.32],
            turn: 0,
            colour: sun,
        });
    };
}

/** A rowing boat drawn up on the sand. */
function rowboat(builder: Builder) {
    const outline = [
        [0, 1.75],
        [0.5, 1.2],
        [0.72, 0.35],
        [0.7, -0.6],
        [0.52, -1.45],
        [-0.52, -1.45],
        [-0.7, -0.6],
        [-0.72, 0.35],
        [-0.5, 1.2],
    ];
    const levels = [
        [0, 0.55, teal],
        [0.3, 0.88, teal],
        [0.42, 0.97, cream],
        [0.62, 1.02, coral],
        [0.66, 1.05, coral],
        [0.66, 0.9, cream],
        [0.24, 0.72, timber],
    ] as const;
    const at = (corner: number, level: number): Point => {
        const [x, z] = outline[corner % outline.length];
        const [height, scale] = levels[level];
        return [x * scale, height, z * scale];
    };
    outline.forEach((_, corner) => {
        for (let level = 1; level < levels.length; level++)
            addQuad(builder, {
                corners: [
                    at(corner, level - 1),
                    at(corner + 1, level - 1),
                    at(corner + 1, level),
                    at(corner, level),
                ],
                colour: levels[level][2],
            });
        addTriangle(builder, {
            corners: [
                [0, 0.24, 0],
                at(corner, levels.length - 1),
                at(corner + 1, levels.length - 1),
            ],
            colour: timber,
        });
    });
    for (const z of [-0.75, 0.25])
        addBox(builder, {
            foot: [0, 0.42, z],
            size: [1.2, 0.08, 0.3],
            turn: 0,
            colour: cream,
        });
}

/** Two boards stood on end, ready for the next set. */
function surfboards(builder: Builder) {
    for (const [x, lean, colour] of [
        [-0.34, -0.1, coral],
        [0.34, 0.1, teal],
    ] as const) {
        const rows = [
            [-0.1, 0.16],
            [0.5, 0.27],
            [1.3, 0.28],
            [1.8, 0.19],
            [2.12, 0],
        ];
        const face = (row: number, side: number, depth: number): Point => [
            x + rows[row][0] * lean + side * rows[row][1],
            rows[row][0],
            depth - rows[row][0] * 0.16,
        ];
        for (let row = 1; row < rows.length; row++)
            for (const [left, right, depth, tint] of [
                [-1, 1, 0, colour],
                [-0.3, 0.3, 0.02, cream],
            ] as const)
                addQuad(builder, {
                    corners: [
                        face(row - 1, left, depth),
                        face(row - 1, right, depth),
                        face(row, right, depth),
                        face(row, left, depth),
                    ],
                    colour: tint,
                });
    }
}

function ball(builder: Builder) {
    const panels = 6;
    const bands = 5;
    const at = (band: number, turn: number): Point => {
        const down = (band / bands) * Math.PI;
        const angle = (turn / panels) * Math.PI * 2;
        return [
            0.36 * sine(down) * sine(angle),
            0.34 + 0.36 * cosine(down),
            0.36 * sine(down) * cosine(angle),
        ];
    };
    for (let panel = 0; panel < panels; panel++)
        for (let band = 0; band < bands; band++)
            addQuad(builder, {
                corners: [
                    at(band, panel),
                    at(band + 1, panel),
                    at(band + 1, panel + 1),
                    at(band, panel + 1),
                ],
                colour: panel % 2 ? cream : [coral, teal, sun][panel / 2],
            });
}

/** A stack of empty fruit crates by the grass. */
function crates(builder: Builder) {
    for (const [x, y, z, turn] of [
        [-0.46, 0, 0, 0.12],
        [0.5, 0, 0.1, -0.16],
        [-0.02, 0.52, 0, 0.3],
    ]) {
        addBox(builder, {
            foot: [x, y, z],
            size: [0.84, 0.5, 0.66],
            turn,
            colour: dark,
        });
        for (const height of [0.03, 0.2, 0.37])
            addBox(builder, {
                foot: [x, y + height, z],
                size: [0.9, 0.12, 0.72],
                turn,
                colour: timber,
            });
        addBox(builder, {
            foot: [x, y + 0.5, z],
            size: [0.7, 0.02, 0.52],
            turn,
            colour: dark,
        });
    }
}

const fence = { west: -22.6, east: -6.2, z: 7.75 };

/** A low rail along the south of the market, past the trees and the press.
 * The ground a player walks on ends just before it. */
function rail(builder: Builder) {
    const length = fence.east - fence.west;
    const bays = 9;
    const wood = new Color("#dc9d5f");
    // Set by hand, and never nearer the market than the straight line.
    const stand = (post: number) =>
        [
            (post / bays - 0.5) * length + 0.3 * (hashPoint(post, 2, 5) - 0.5),
            0.42 * hashPoint(post, 3, 5),
        ] as const;
    for (let post = 0; post <= bays; post++) {
        const [x, z] = stand(post);
        addLathe(builder, {
            at: [x, 0, z],
            segments: 7,
            outline: [
                [0.11, -0.1],
                [0.1, 0.78],
                [0.07, 0.86],
                [0, 0.88],
            ],
            colourAt: (height) => (height > 0.8 ? cream : timber),
        });
        if (post === bays) continue;
        const [nextX, nextZ] = stand(post + 1);
        const across = nextX - x;
        const along = nextZ - z;
        for (const height of [0.26, 0.56])
            addBox(builder, {
                foot: [x + across / 2, height, z + along / 2],
                size: [0.07, 0.13, measureLength(across, along)],
                turn: Math.atan2(across, along),
                colour: wood,
            });
    }
}

const stones = ["#d9c1a0", "#efdcc0", "#c9ab88"].map((hex) => new Color(hex));
const leaf = new Color("#63b531");
const sprout = new Color("#93d143");

/** A pair of leaves on a stalk. */
function addSprout(builder: Builder, [x, y, z]: Point, height: number) {
    addLathe(builder, {
        at: [x, y, z],
        segments: 4,
        outline: [
            [0.035, 0],
            [0.02, height],
        ],
        colourAt: () => timber,
    });
    for (let pair = 0; pair < 5; pair++) {
        const angle = pair * 2.4 + x * 3;
        const reach = 0.2 + 0.32 * height;
        const [ex, ez] = [sine(angle) * reach, cosine(angle) * reach];
        const top = y + height * (0.6 + 0.12 * pair);
        const tip: Point = [x + ex, top + 0.05, z + ez];
        const near: Point = [
            x + ex / 2 + ez * 0.34,
            top + 0.1,
            z + ez / 2 - ex * 0.34,
        ];
        const far: Point = [
            x + ex / 2 - ez * 0.34,
            top + 0.1,
            z + ez / 2 + ex * 0.34,
        ];
        addTriangle(builder, {
            corners: [[x, top, z], near, far],
            colour: pair % 2 ? leaf : sprout,
        });
        addTriangle(builder, {
            corners: [near, tip, far],
            colour: pair % 2 ? leaf : sprout,
        });
    }
}

interface BedOptions {
    seed: number;
    /** Where young plants stand on the mound, and how tall. */
    plants: readonly (readonly [x: number, z: number, height: number])[];
}

/** A mound of dug soil in a ring of beach stones, waiting for its tree. */
function bed({ seed, plants }: BedOptions) {
    return (builder: Builder) => {
        const soil = new Color("#7a4527");
        const crumb = new Color("#955a33");
        const sides = 14;
        const rings = [
            [1, 0],
            [0.8, 0.14],
            [0.42, 0.22],
            [0, 0.24],
        ] as const;
        const at = (ring: number, side: number): Point => {
            const angle = ((side % sides) / sides) * Math.PI * 2;
            const wide =
                rings[ring][0] * (1 + 0.16 * hashPoint(side % sides, seed, 2));
            return [
                sine(angle) * wide * 1.22,
                rings[ring][1],
                cosine(angle) * wide * 0.76,
            ];
        };
        for (let side = 0; side < sides; side++) {
            for (let ring = 1; ring < rings.length; ring++)
                addQuad(builder, {
                    corners: [
                        at(ring - 1, side),
                        at(ring - 1, side + 1),
                        at(ring, side + 1),
                        at(ring, side),
                    ],
                    colour: hashPoint(side, ring, seed) < 0.4 ? crumb : soil,
                });
            const [x, , z] = at(0, side);
            const size = 0.17 + 0.13 * hashPoint(side, seed, 4);
            addLathe(builder, {
                at: [x * 1.04, -0.05, z * 1.04],
                segments: 6,
                outline: [
                    [size, 0],
                    [size * 0.92, size * 0.8],
                    [size * 0.5, size * 1.15],
                    [0, size * 1.2],
                ],
                colourAt: (height) =>
                    stones[(side + (height > size * 0.8 ? 1 : 0)) % 3],
            });
        }
        for (const [x, z, height] of plants)
            addSprout(builder, [x, 0.18, z], height);
    };
}

const slabs = ["#e6c492", "#f0d6a6"].map((hex) => new Color(hex));
const kerb = new Color("#bd8d58");

/** Flat stones across the sand, from the court toward the first tree. They
 * stop short of its mat, whose marks lie lower than they do. */
function steps(builder: Builder) {
    for (const [index, [x, z, wide]] of [
        [0.36, -1.3, 0.38],
        [-0.16, -0.72, 0.4],
        [0.3, -0.16, 0.34],
    ].entries()) {
        const turn = hashPoint(index, 9, 2) * 0.8;
        const ring = (scale: number, height: number) =>
            Array.from({ length: 9 }, (_, side): Point => {
                const angle = turn + (side / 9) * Math.PI * 2;
                const reach =
                    wide * scale * (0.9 + 0.22 * hashPoint(side, index, 8));
                return [
                    x + sine(angle) * reach * 1.2,
                    height,
                    z + cosine(angle) * reach * 0.86,
                ];
            });
        const foot = ring(1.16, -0.02);
        const lip = ring(1, 0.045);
        const top = slabs[index % 2];
        lip.forEach((corner, side) => {
            const next = (side + 1) % 9;
            addQuad(builder, {
                corners: [foot[side], foot[next], lip[next], corner],
                colour: kerb,
            });
            addTriangle(builder, {
                corners: [[x, 0.05, z], corner, lip[next]],
                colour: top,
            });
        });
    }
}

/** Low boards where the press will stand. */
function pallet(builder: Builder) {
    const colours = ["#d99a5b", "#c98747", "#e2a869"];
    for (let board = 0; board < 9; board++)
        addBox(builder, {
            foot: [(board - 4) * 0.42, -0.06, 0],
            size: [0.38, 0.16, 1.45 + 0.5 * hashPoint(board, 6, 1)],
            turn: 0.09 * (hashPoint(board, 7, 1) - 0.5),
            colour: new Color(colours[board % 3]),
        });
}

const blade = new Color("#6fbf2f");
const pink = new Color("#ff9d94");

/** A tuft with a few flowers, low enough to walk through. */
function flowers(petals: Color, seed: number) {
    return (builder: Builder) => {
        for (let leaf = 0; leaf < 7; leaf++) {
            const angle = leaf * 2.4 + seed;
            const reach = 0.1 + 0.035 * leaf;
            addLathe(builder, {
                at: [sine(angle) * reach * 1.4, 0, cosine(angle) * reach],
                segments: 3,
                outline: [
                    [0.075, -0.04],
                    [0, 0.42 - 0.03 * leaf],
                ],
                colourAt: () => blade,
            });
        }
        const blooms = 2 + Math.floor(3 * hashPoint(seed, 1, 6));
        for (let bloom = 0; bloom < blooms; bloom++) {
            const angle = (bloom * 2 * Math.PI) / blooms + seed * 1.7;
            const reach = 0.24 + 0.18 * hashPoint(seed, bloom, 7);
            const x = sine(angle) * reach;
            const z = cosine(angle) * 0.72 * reach;
            const y = 0.14 + 0.2 * hashPoint(seed, bloom, 8);
            const size = 0.8 + 0.4 * hashPoint(seed, bloom, 9);
            addLathe(builder, {
                at: [x, y, z],
                segments: 6,
                outline: [
                    [0, 0],
                    [0.16 * size, 0.05],
                    [0.07 * size, 0.1],
                ],
                colourAt: () => petals,
            });
            addLathe(builder, {
                at: [x, y + 0.1, z],
                segments: 5,
                outline: [
                    [0.07 * size, 0],
                    [0, 0.05],
                ],
                colourAt: () => (petals === sun ? timber : sun),
            });
        }
    };
}

/** Long grass that bends away from its middle. */
function longGrass(size: number, seed: number) {
    const root = new Color("#4c9f2f");
    const tips = ["#7cc838", "#bbe862"].map((hex) => new Color(hex));
    return (builder: Builder) => {
        for (let index = 0; index < 13; index++) {
            const angle = index * 2.4 + seed;
            const from = size * 0.045 * Math.sqrt(index);
            const height = size * (0.72 - 0.034 * index);
            const [across, along] = [sine(angle), cosine(angle)];
            const at = (out: number, up: number, side: number): Point => [
                across * (from + out) + along * side,
                up,
                along * (from + out) - across * side,
            ];
            const wide = 0.055 * size;
            const bend = 0.11 * size;
            const reach = size * (0.2 + 0.02 * index);
            addQuad(builder, {
                corners: [
                    at(0, -0.04, -wide),
                    at(0, -0.04, wide),
                    at(bend, height * 0.62, wide),
                    at(bend, height * 0.62, -wide),
                ],
                colour: root,
            });
            addTriangle(builder, {
                corners: [
                    at(bend, height * 0.62, -wide),
                    at(bend, height * 0.62, wide),
                    at(reach, height, 0),
                ],
                colour: tips[index % 2],
            });
        }
    };
}

/** A low mat of clover with a few round blooms. */
function clover(size: number, seed: number) {
    const greens = ["#3f9836", "#57ad35"].map((hex) => new Color(hex));
    return (builder: Builder) => {
        for (let index = 0; index < 15; index++) {
            const angle = index * 2.4 + seed;
            const reach = size * 0.17 * Math.sqrt(index);
            const x = sine(angle) * reach * 1.35;
            const z = cosine(angle) * reach;
            const width = 0.15 + 0.07 * hashPoint(index, seed, 3);
            addLathe(builder, {
                at: [x, 0, z],
                segments: 6,
                outline: [
                    [width, 0.02],
                    [width * 0.8, 0.09],
                    [0, 0.12],
                ],
                colourAt: () => greens[index % 2],
            });
            if (index % 4 !== 1) continue;
            addLathe(builder, {
                at: [x, 0.12, z],
                segments: 6,
                outline: [
                    [0.04, 0],
                    [0.085, 0.07],
                    [0, 0.14],
                ],
                colourAt: () => pink,
            });
        }
    };
}

/** What grows in the gaps between the trees, the press and every price. */
const meadow = [
    [-19.1, 6.7, flowers(cream, 0)],
    [-18.6, 3.7, flowers(coral, 1)],
    [-15.1, 6.9, flowers(sun, 2)],
    [-15.2, 3.7, longGrass(1.25, 3)],
    [-14.85, 4.15, longGrass(0.7, 2)],
    [-14.4, 2.75, flowers(cream, 3)],
    [-15.3, 5.95, clover(0.8, 4)],
    [-14.4, 6.1, flowers(coral, 4)],
    [-11.75, 2.7, clover(0.9, 7)],
    [-11.8, 5.7, longGrass(1.05, 5)],
    [-11.7, 6.7, flowers(sun, 5)],
    [-6.7, 6.8, flowers(coral, 7)],
    [-12.6, 9.3, flowers(sun, 8)],
    [-19.6, 9.4, flowers(cream, 9)],
    [-16.4, 9.6, flowers(coral, 10)],
    [-9.4, 9.2, flowers(sun, 11)],
] as const;

/** They stay on the south beach, west of the ground the shore purchase
 * raises, so one mesh serves both stages of the island. */
export const beachProps: readonly BeachProp[] = [
    { x: -23.4, z: 12.7, yawRadians: 0.2, radius: 1.5, build: parasol(coral) },
    { x: -22.1, z: 13.5, yawRadians: 0.32, radius: 0.7, build: towel(teal) },
    { x: -17.6, z: 12.9, yawRadians: -0.62, radius: 1.3, build: rowboat },
    { x: -14.2, z: 12.1, yawRadians: 0.1, radius: 0.6, build: surfboards },
    { x: -11.6, z: 12.7, yawRadians: 0.5, radius: 1.5, build: parasol(teal) },
    { x: -10.2, z: 13.5, yawRadians: -0.24, radius: 0.7, build: towel(coral) },
    { x: -8.3, z: 12.8, yawRadians: 0.6, radius: 0.4, build: ball },
    {
        x: (fence.west + fence.east) / 2,
        z: fence.z,
        yawRadians: 0,
        radius: 0,
        build: rail,
    },
    { x: -26.8, z: 10.4, yawRadians: 0.3, radius: 0.9, build: crates },
];

// Every plot shows as a place in the garden before it is bought, and
// stays under what grows or stands there afterwards.
const plots = [
    {
        spot: marketSpots.tree,
        build: bed({
            seed: 3,
            plants: [
                [-0.45, 0.08, 0.26],
                [0.4, -0.1, 0.32],
            ],
        }),
    },
    {
        spot: marketSpots.secondTree,
        build: bed({
            seed: 8,
            plants: [
                [-0.62, 0.1, 0.24],
                [0, -0.2, 0.3],
                [0.6, 0.12, 0.2],
            ],
        }),
    },
    { spot: marketSpots.press, build: pallet },
].map(({ spot: [x, z], build }) => ({
    x,
    z: z + 2.1,
    yawRadians: 0,
    radius: 0,
    build,
}));

const standing: readonly BeachProp[] = [
    ...beachProps,
    ...plots,
    { x: -20.6, z: 3, yawRadians: 0, radius: 0, build: steps },
    ...meadow.map(([x, z, build], index) => ({
        x,
        z,
        yawRadians: index,
        radius: 0,
        build,
    })),
];

export function createBeachProps(
    ground: Pick<GroundSurface, "readHeightAt">,
): BufferGeometry {
    const all: Builder = { positions: [], colours: [] };
    const place = new Matrix4();
    for (const { x, z, yawRadians, build } of standing) {
        const one: Builder = { positions: [], colours: [] };
        build(one);
        place
            .makeRotationY(yawRadians)
            .setPosition(x, ground.readHeightAt({ x, z }), z);
        const { elements: m } = place;
        for (let index = 0; index < one.positions.length; index += 3) {
            const [px, py, pz] = one.positions.slice(index, index + 3);
            all.positions.push(
                m[0] * px + m[4] * py + m[8] * pz + m[12],
                m[1] * px + m[5] * py + m[9] * pz + m[13],
                m[2] * px + m[6] * py + m[10] * pz + m[14],
            );
        }
        for (const colour of one.colours) all.colours.push(colour);
    }
    return finishGeometry(all);
}
