import { Color } from "three";
import { cosine, sine } from "@spawnite/engine/core";
import {
    addQuad,
    addTriangle,
    type Point,
    type Builder,
} from "../../views/woodwork";
import { popColours } from "../cues/pop";
import { MarketProduct } from "../market";

interface Slab {
    foot: Point;
    size: Point;
    colour: Color;
    bevel: number;
    // Snow turns blue in its own shade. Timber darkens.
    shade?: Color;
}

// Facet the exposed rim. The base meets solid wood beneath it.
export function addRim(
    builder: Builder,
    {
        foot: [x, y, z],
        size: [width, height, depth],
        colour,
        bevel,
        shade,
    }: Slab,
) {
    const ring = (rise: number, inset: number): Point[] => {
        const right = width / 2 - inset;
        const back = depth / 2 - inset;
        const corner = bevel * 1.5 - inset * 0.5;
        return [
            [-right + corner, back],
            [right - corner, back],
            [right, back - corner],
            [right, -back + corner],
            [right - corner, -back],
            [-right + corner, -back],
            [-right, -back + corner],
            [-right, back - corner],
        ].map(([across, along]) => [x + across, y + rise, z + along]);
    };
    const low = ring(0, 0);
    const lip = ring(height - bevel, 0);
    const top = ring(height, bevel);
    const side = shade ?? colour.clone().multiplyScalar(0.62);
    const light = colour.clone().multiplyScalar(1.18);
    for (let index = 0; index < 8; index++) {
        const next = (index + 1) % 8;
        addQuad(builder, {
            corners: [low[index], low[next], lip[next], lip[index]],
            colour: side,
        });
        addQuad(builder, {
            corners: [lip[index], lip[next], top[next], top[index]],
            colour: light,
        });
        addTriangle(builder, {
            corners: [[x, y + height, z], top[index], top[next]],
            colour,
        });
    }
}

const bark = new Color("#593125");
const cream = new Color("#fff4cc");
const gold = new Color("#ed9f36");
const leaf = new Color("#096035");
const lime = new Color("#a5d619");
const sea = new Color("#00626d");
const juice = new Color("#ff9c08");
const cap = new Color("#f5280f");

const zest = new Color("#ff7a05");
const rind = new Color("#f26504");
const sprout = new Color("#3fae3c");
const flesh = new Color("#ffa51f");
const peel = new Color("#ff8b0e");

/** A cut orange lying flat against the front of a stand. */
export function addSlice(builder: Builder, [x, y, z]: Point, radius: number) {
    const spots = (size: number, depth: number, count: number, turn = 0) =>
        Array.from({ length: count }, (_, index): Point => {
            const angle = ((index + turn) * Math.PI * 2) / count;
            return [
                x + cosine(angle) * size,
                y + sine(angle) * size,
                z + depth,
            ];
        });
    const disc = (points: Point[], colour: Color) => {
        for (let index = 2; index < points.length; index++)
            addTriangle(builder, {
                corners: [points[0], points[index - 1], points[index]],
                colour,
            });
    };
    disc(spots(radius, 0, 12), zest);
    disc(spots(radius * 0.84, 0.006, 12), cream);
    // Six wedges leave the pale pith showing between them.
    for (let wedge = 0; wedge < 6; wedge++) {
        const angle = ((wedge + 0.5) * Math.PI) / 3;
        const spot = (size: number, turn: number): Point => [
            x + cosine(angle + turn) * size * radius,
            y + sine(angle + turn) * size * radius,
            z + 0.012,
        ];
        disc(
            [spot(0.13, 0), spot(0.7, -0.4), spot(0.76, 0), spot(0.7, 0.4)],
            flesh,
        );
    }
}

export function addSign(builder: Builder, product: MarketProduct) {
    const x = product === MarketProduct.Lime ? -1.54 : 1.54;
    // Tilt the carved fruit towards the camera and keep the top clear of faces.
    const point = ([across, up, relief]: Point): Point => [
        x + across,
        1.19 + up * 0.8 + relief * 0.6,
        0.04 - up * 0.6 + relief * 0.8,
    ];
    const ring = (radius: number, depth: number) =>
        Array.from({ length: 12 }, (_, index) => {
            const angle = ((index + 0.5) * Math.PI) / 6;
            return point([cosine(angle) * radius, sine(angle) * radius, depth]);
        });
    const rings = [
        ring(0.51, -0.14),
        ring(0.51, 0),
        ring(0.46, 0.045),
        ring(0.395, 0.045),
    ];
    // The cold case trades the gold band for a blue one, seen from above.
    const bands =
        product === MarketProduct.Pop
            ? [bark, popColours.frost, sea]
            : product === MarketProduct.Orange
              ? [bark, zest, bark]
              : [bark, gold, bark];
    for (let index = 0; index < 12; index++) {
        const next = (index + 1) % 12;
        bands.forEach((colour, band) =>
            addQuad(builder, {
                corners: [
                    rings[band][index],
                    rings[band][next],
                    rings[band + 1][next],
                    rings[band + 1][index],
                ],
                colour,
            }),
        );
        addTriangle(builder, {
            corners: [point([0, 0, 0.045]), rings[3][index], rings[3][next]],
            colour: cream,
        });
    }
    let relief = 0.055;
    const paint = (colour: Color, shape: number[][]) => {
        const points = shape.map(([across, up]) => point([across, up, relief]));
        for (let index = 2; index < points.length; index++)
            addTriangle(builder, {
                corners: [points[0], points[index - 1], points[index]],
                colour,
            });
        relief += 0.009;
    };
    if (product === MarketProduct.Pop) {
        // Lean the pop like the picture shoppers ask for.
        const lean = ([across, up]: number[]) => [
            cosine(0.36) * across + sine(0.36) * up,
            cosine(0.36) * up - sine(0.36) * across,
        ];
        const shape = (colour: Color, points: number[][]) =>
            paint(colour, points.map(lean));
        shape(bark, [
            [-0.065, -0.34],
            [0.065, -0.34],
            [0.065, -0.1],
            [-0.065, -0.1],
        ]);
        shape(popColours.wood, [
            [-0.035, -0.31],
            [0.035, -0.31],
            [0.035, -0.1],
            [-0.035, -0.1],
        ]);
        const block = (inset: number) => [
            [-0.19 + inset, -0.13 + inset],
            [0.19 - inset, -0.13 + inset],
            [0.19 - inset, 0.19],
            [0.11 - inset * 0.4, 0.31 - inset],
            [-0.11 + inset * 0.4, 0.31 - inset],
            [-0.19 + inset, 0.19],
        ];
        shape(leaf, block(0));
        shape(popColours.lime, block(0.04));
        shape(popColours.cream, [
            [-0.15, -0.09],
            [0.15, -0.09],
            [0.15, 0.13],
            [-0.15, 0.03],
        ]);
        shape(popColours.frost, [
            [-0.15, -0.09],
            [0.15, -0.09],
            [0.15, 0.03],
            [-0.15, -0.05],
        ]);
    } else if (product === MarketProduct.Bottle) {
        paint(bark, [
            [-0.18, -0.28],
            [0.18, -0.28],
            [0.18, 0.06],
            [0.09, 0.18],
            [-0.09, 0.18],
            [-0.18, 0.06],
        ]);
        paint(juice, [
            [-0.13, -0.22],
            [0.13, -0.22],
            [0.13, 0.02],
            [-0.13, 0.02],
        ]);
        paint(cream, [
            [-0.08, -0.12],
            [-0.04, -0.12],
            [-0.04, 0],
            [-0.08, 0],
        ]);
        paint(bark, [
            [-0.17, 0.13],
            [0.17, 0.13],
            [0.17, 0.32],
            [-0.17, 0.32],
        ]);
        paint(cap, [
            [-0.13, 0.17],
            [0.13, 0.17],
            [0.13, 0.28],
            [-0.13, 0.28],
        ]);
    } else if (product === MarketProduct.Orange) {
        const round = (radius: number, across = 0, up = -0.05) =>
            Array.from({ length: 14 }, (_, index) => {
                const angle = (index * Math.PI) / 7;
                return [
                    across + cosine(angle) * radius,
                    up + sine(angle) * radius,
                ];
            });
        paint(bark, round(0.325));
        paint(rind, round(0.28));
        paint(peel, round(0.2, -0.045, -0.005));
        paint(cream, [
            [-0.17, -0.01],
            [-0.12, 0.09],
            [-0.03, 0.13],
            [-0.09, 0.03],
        ]);
        paint(leaf, [
            [-0.03, 0.2],
            [0.05, 0.33],
            [0.2, 0.34],
            [0.32, 0.25],
            [0.18, 0.17],
        ]);
        paint(sprout, [
            [0.03, 0.215],
            [0.08, 0.3],
            [0.19, 0.31],
            [0.26, 0.255],
        ]);
    } else {
        paint(leaf, [
            [0.01, 0.13],
            [0.08, 0.29],
            [0.26, 0.3],
            [0.19, 0.16],
        ]);
        const fruit = (radius: number) =>
            Array.from({ length: 10 }, (_, index) => {
                const angle = (index * Math.PI) / 5;
                return [
                    cosine(angle) * radius,
                    -0.065 +
                        sine(angle) * radius * 0.77 +
                        cosine(angle) * 0.065,
                ];
            });
        paint(leaf, fruit(0.315));
        paint(lime, fruit(0.26));
        paint(cream, [
            [-0.2, -0.08],
            [-0.1, 0.06],
            [0.02, 0.07],
            [-0.14, -0.08],
        ]);
    }
    return x;
}
