import { Color } from "three";
import {
    addBox,
    addQuad,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";

export type FlatPoint = [across: number, up: number];

// Mostly ice blue, so a pop stands out among limes and lime juice.
export const popColours = {
    lime: new Color("#a4e61e"),
    glint: new Color("#e9fdff"),
    cream: new Color("#fffbe6"),
    frost: new Color("#19b9f0"),
    wood: new Color("#d98e46"),
};

/** The ice without its stick, clockwise from the bottom left. */
export const iceOutline: readonly FlatPoint[] = [
    [-0.127, -0.145],
    [-0.14, -0.125],
    [-0.14, 0.17],
    [-0.121, 0.231],
    [-0.069, 0.276],
    [0, 0.29],
    [0.069, 0.276],
    [0.121, 0.231],
    [0.14, 0.17],
    [0.14, -0.125],
    [0.127, -0.145],
];

/** Keeps the side of the line where across * x + up * y is at least from. */
export interface Cut {
    across: number;
    up: number;
    from: number;
}

function measureCut({ across, up, from }: Cut, [x, y]: FlatPoint) {
    return across * x + up * y - from;
}

export function cutShape(
    shape: readonly FlatPoint[],
    cuts: readonly Cut[],
): FlatPoint[] {
    let kept = [...shape];
    for (const cut of cuts) {
        const next: FlatPoint[] = [];
        for (let index = 0; index < kept.length; index++) {
            const start = kept[index];
            const end = kept[(index + 1) % kept.length];
            const before = measureCut(cut, start);
            const after = measureCut(cut, end);
            if (before >= 0) next.push(start);
            if (before * after >= 0) continue;
            const share = before / (before - after);
            next.push([
                start[0] + (end[0] - start[0]) * share,
                start[1] + (end[1] - start[1]) * share,
            ]);
        }
        kept = next;
    }
    return kept;
}

const above = (from: number): Cut => ({ across: 0, up: 1, from });
const below = (to: number): Cut => ({ across: 0, up: -1, from: -to });
/** The cream climbs to the right, so its lines lean on height less x. */
const slope = 0.75;
const overStripe = (from: number): Cut => ({ across: -slope, up: 1, from });
const underStripe = (to: number): Cut => ({ across: slope, up: -1, from: -to });

export interface PopBand {
    colour: Color;
    cuts: readonly Cut[];
}

export const popBands: readonly PopBand[] = [
    { colour: popColours.lime, cuts: [below(-0.062)] },
    { colour: popColours.frost, cuts: [above(-0.062), underStripe(0.015)] },
    {
        colour: popColours.cream,
        cuts: [above(-0.062), overStripe(0.015), underStripe(0.125)],
    },
    { colour: popColours.frost, cuts: [overStripe(0.125)] },
];

const faceDepth = 0.078;
const edgeDepth = 0.034;
const middle = 0.07;

function addBand(builder: Builder, { colour, cuts }: PopBand) {
    const shape = cutShape(iceOutline, cuts);
    const face = ([x, y]: FlatPoint, side: number): Point => [
        x * 0.8,
        middle + (y - middle) * 0.88,
        side * faceDepth,
    ];
    const edge = ([x, y]: FlatPoint, side: number): Point => [
        x,
        y,
        side * edgeDepth,
    ];
    const bevel = colour.clone().multiplyScalar(0.82);
    const rim = colour.clone().multiplyScalar(0.62);
    for (let index = 0; index < shape.length; index++) {
        const next = shape[(index + 1) % shape.length];
        const corner = shape[index];
        if (index > 1)
            for (const side of [-1, 1])
                addTriangle(builder, {
                    corners: [
                        face(shape[0], side),
                        face(shape[side < 0 ? index - 1 : index], side),
                        face(shape[side < 0 ? index : index - 1], side),
                    ],
                    colour,
                });
        // A cut between two bands lies inside the ice.
        if (
            cuts.some(
                (cut) =>
                    Math.abs(measureCut(cut, corner)) < 1e-6 &&
                    Math.abs(measureCut(cut, next)) < 1e-6,
            )
        )
            continue;
        const rings = [
            [face(corner, 1), face(next, 1)],
            [edge(corner, 1), edge(next, 1)],
            [edge(corner, -1), edge(next, -1)],
            [face(corner, -1), face(next, -1)],
        ];
        for (let ring = 0; ring < 3; ring++) {
            const [from, to] = rings[ring];
            const [behind, beyond] = rings[ring + 1];
            addQuad(builder, {
                corners: [from, to, beyond, behind],
                colour: ring === 1 ? rim : bevel,
            });
        }
    }
}

/** An ice pop centred like the other goods, with its stick pointing down. */
export function createPopGeometry() {
    const pop: Builder = { positions: [], colours: [] };
    addBox(pop, {
        foot: [0, -0.29, 0],
        size: [0.082, 0.16, 0.05],
        turn: 0,
        colour: popColours.wood,
    });
    for (const band of popBands) addBand(pop, band);
    // The wet shine survives at the size of a phone slot.
    for (const side of [-1, 1])
        addQuad(pop, {
            corners: [
                [-0.084 * side, 0.1, side * (faceDepth + 0.003)],
                [-0.052 * side, 0.13, side * (faceDepth + 0.003)],
                [-0.052 * side, 0.215, side * (faceDepth + 0.003)],
                [-0.084 * side, 0.185, side * (faceDepth + 0.003)],
            ],
            colour: popColours.glint,
        });
    return finishGeometry(pop);
}
