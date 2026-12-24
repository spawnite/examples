import { Color, Float32BufferAttribute, RingGeometry } from "three";
import { cosine, sine } from "@spawnite/engine/core";
import { hashPoint } from "../../views/scatter";
import {
    addBox,
    addLathe,
    addQuad,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";
import {
    cutShape,
    iceOutline,
    popBands,
    popColours,
    type FlatPoint,
} from "../cues/pop";
import { addRim } from "../stand/carving";
import { freezerAxis } from "./anchors";
import { dialTilt } from "./workshopModels";

const shell = new Color("#c4f3ff");
const snow = new Color("#ffffff");
const ice = new Color("#74e4ff");
const cyan = new Color("#13bfe3");
const sea = new Color("#0a7fae");
const deep = new Color("#0b3f63");
const brass = new Color("#ffbd59");
const coral = new Color("#ff6a4d");
const cream = new Color("#fff5bf");

/** Every point below is measured from the freezer's place on the plateau. */
export const windowCentre: Point = [freezerAxis, 1.35, 0.42];
export const windowRadius = 0.6;
export const lidRest: Point = [freezerAxis, 1.44, -0.36];
export const flakeCentre: Point = [freezerAxis, 0.3, 1.9];

const bowlCentre: Point = [freezerAxis, 0.44, 1.42];
const bowlDepth = 0.7;
const trayCentre: Point = [freezerAxis, 1.14, -1.3];
const backCentre: Point = [freezerAxis, 1.02, -1.88];

/** The bowl is a turned shape pressed flatter from front to back. */
function addOval(
    builder: Builder,
    outline: [radius: number, height: number][],
    colourAt: (height: number) => Color,
) {
    const start = builder.positions.length;
    addLathe(builder, { at: bowlCentre, segments: 20, outline, colourAt });
    for (let index = start + 2; index < builder.positions.length; index += 3)
        builder.positions[index] =
            bowlCentre[2] +
            (builder.positions[index] - bowlCentre[2]) * bowlDepth;
}

function addBowl(body: Builder) {
    addOval(
        body,
        [
            [0.4, 0.02],
            [0.44, 0.12],
            [0.72, 0.36],
            [0.79, 0.38],
            [0.79, 0.49],
            [0.71, 0.5],
            [0.62, 0.4],
            [0.52, 0.32],
            [0, 0.32],
        ],
        (height) => {
            if (height < 0.36) return height > 0.3 ? deep : cyan;
            if (height < 0.42) return sea;
            return height > 0.49 ? snow : ice;
        },
    );
}

function addIcicle(body: Builder, [x, y, z]: Point, length: number) {
    addLathe(body, {
        at: [x, y, z],
        segments: 5,
        outline: [
            [0, -length],
            [0.026, -length * 0.55],
            [0.055, 0],
        ],
        colourAt: (height) => (height < -length * 0.5 ? snow : ice),
    });
}

function addSnowdrift(
    body: Builder,
    [x, y, z]: Point,
    [radius, height]: FlatPoint,
) {
    addLathe(body, {
        at: [x, y, z],
        segments: 7,
        outline: [
            [radius, 0],
            [radius * 0.82, height * 0.62],
            [radius * 0.36, height],
            [0, height],
        ],
        colourAt: (rise) => (rise < height * 0.4 ? shell : snow),
    });
}

function addWindow(body: Builder) {
    const face: Builder = { positions: [], colours: [] };
    addLathe(face, {
        at: [0, 0, 0],
        segments: 28,
        outline: [
            [0.52, -0.3],
            [0.68, -0.14],
            [0.7, -0.02],
            [0.66, 0.045],
            [windowRadius, 0.045],
            [0.58, 0.01],
            [0, 0.01],
        ],
        colourAt: (height) => {
            if (height > 0.02) return snow;
            if (height > 0) return deep;
            return height > -0.1 ? cyan : sea;
        },
    });
    const pane = finishGeometry(face)
        .rotateX(Math.PI / 2 + dialTilt)
        .translate(...windowCentre);
    body.positions.push(...pane.getAttribute("position").array);
    body.colours.push(...pane.getAttribute("color").array);
    pane.dispose();
}

function addChest(body: Builder) {
    addRim(body, {
        foot: [freezerAxis, 0.44, -0.2],
        size: [1.5, 0.92, 1.3],
        colour: ice,
        bevel: 0.14,
    });
    addRim(body, {
        foot: [freezerAxis, 0.98, -0.2],
        size: [1.54, 0.13, 1.34],
        colour: cyan,
        bevel: 0.03,
    });
    // The dark well shows while the lid is up.
    addLathe(body, {
        at: [lidRest[0], 1.3, lidRest[2]],
        segments: 20,
        outline: [
            [0.62, 0],
            [0.62, 0.09],
            [0.56, 0.13],
            [0.47, 0.13],
            [0.45, 0.03],
            [0, 0.03],
        ],
        colourAt: (height) =>
            height < 0.05 ? deep : height < 0.12 ? brass : cyan,
    });
}

const backOutline: readonly FlatPoint[] = [
    [-0.8, 0],
    [-0.8, 0.5],
    [-0.74, 0.63],
    [-0.6, 0.7],
    [0.6, 0.7],
    [0.74, 0.63],
    [0.8, 0.5],
    [0.8, 0],
];

/** A dark board sets the finished pops off from the grass behind them. */
function addBack(body: Builder) {
    const [x, y, z] = backCentre;
    const place =
        (scale: number, along: number) =>
        ([across, up]: FlatPoint): Point => [
            x + across * scale,
            y + up * scale,
            z + along,
        ];
    for (let index = 1; index < backOutline.length; index++) {
        const start = backOutline[index - 1];
        const end = backOutline[index];
        addQuad(body, {
            corners: [
                place(1, 0.06)(start),
                place(1, 0.06)(end),
                place(1, -0.1)(end),
                place(1, -0.1)(start),
            ],
            colour: snow,
        });
    }
    addFlat(body, backOutline, place(1, 0.06), cyan);
    addFlat(body, backOutline, place(0.9, 0.07), deep);
}

function addTray(body: Builder) {
    const [x, y, z] = trayCentre;
    addRim(body, {
        foot: [x, 0.44, z],
        size: [1.5, y - 0.44, 1.1],
        colour: ice,
        bevel: 0.06,
    });
    addRim(body, {
        foot: [x, y - 0.08, z],
        size: [1.66, 0.17, 1.22],
        colour: cyan,
        bevel: 0.05,
    });
    addBox(body, {
        foot: [x, y, z],
        size: [1.5, 0.11, 1.06],
        turn: 0,
        colour: shell,
    });
    for (let index = 0; index < 22; index++) {
        const around = (index / 22) * Math.PI * 2;
        const wide = Math.max(-1, Math.min(1, 1.3 * cosine(around)));
        const along = Math.max(-1, Math.min(1, 1.3 * sine(around)));
        const size = 0.11 + 0.06 * hashPoint(index, 3, 1);
        addSnowdrift(
            body,
            [x + wide * 0.72, y + 0.08, z + along * 0.5],
            [size, 0.07 + 0.06 * hashPoint(index, 5, 2)],
        );
    }
}

export function createFreezer() {
    const body: Builder = { positions: [], colours: [] };
    addRim(body, {
        foot: [freezerAxis, -0.28, 0],
        size: [1.46, 0.36, 3.6],
        colour: deep,
        bevel: 0.05,
    });
    addRim(body, {
        foot: [freezerAxis, 0.06, 0],
        size: [1.6, 0.44, 3.74],
        colour: cyan,
        bevel: 0.09,
    });
    addRim(body, {
        foot: [freezerAxis, 0.44, 0],
        size: [1.62, 0.08, 3.76],
        colour: brass,
        bevel: 0.03,
    });
    addRim(body, {
        foot: [freezerAxis, 0.48, 0],
        size: [1.5, 0.08, 3.62],
        colour: ice,
        bevel: 0.03,
    });
    addBowl(body);
    addChest(body);
    addWindow(body);
    addTray(body);
    addBack(body);
    for (const [across, length] of [
        [-0.7, 0.17],
        [-0.55, 0.25],
        [-0.4, 0.13],
        [0.38, 0.15],
        [0.52, 0.27],
        [0.68, 0.18],
    ])
        addIcicle(body, [freezerAxis + across, 0.46, 1.87], length);
    for (const [across, along, size] of [
        [-0.6, 0.28, 0.17],
        [0.6, 0.3, 0.15],
        [-0.62, -0.7, 0.14],
        [0.62, -0.66, 0.16],
    ])
        addSnowdrift(
            body,
            [freezerAxis + across, 1.33, along],
            [size, size * 0.7],
        );
    return finishGeometry(body);
}

export function createLid() {
    const lid: Builder = { positions: [], colours: [] };
    addLathe(lid, {
        at: [0, 0, 0],
        segments: 20,
        outline: [
            [0, 0.03],
            [0.44, 0],
            [0.57, 0.02],
            [0.59, 0.1],
            [0.54, 0.12],
            [0.47, 0.19],
            [0.42, 0.22],
            [0.4, 0.25],
            [0.24, 0.31],
            [0, 0.33],
        ],
        colourAt: (height) => {
            if (height < 0.02) return ice;
            if (height < 0.115) return snow;
            return height > 0.21 ? snow : cyan;
        },
    });
    addLathe(lid, {
        at: [0, 0.31, 0],
        segments: 10,
        outline: [
            [0.08, 0],
            [0.08, 0.04],
            [0.13, 0.07],
            [0.14, 0.12],
            [0.09, 0.17],
            [0, 0.18],
        ],
        colourAt: (height) => (height < 0.05 ? brass : coral),
    });
    return finishGeometry(lid);
}

/** The mould in the window: an empty pop, ready for its lime. */
export const moldScale = 1.62;

function toWindow([across, up]: FlatPoint, relief: number): Point {
    return [across * moldScale, up * moldScale, relief];
}

function addFlat(
    builder: Builder,
    shape: readonly FlatPoint[],
    place: (point: FlatPoint) => Point,
    colour: Color,
) {
    for (let index = 2; index < shape.length; index++)
        addTriangle(builder, {
            corners: [
                place(shape[0]),
                place(shape[index]),
                place(shape[index - 1]),
            ],
            colour,
        });
}

const stick: readonly FlatPoint[] = [
    [-0.036, -0.27],
    [-0.036, -0.13],
    [0.036, -0.13],
    [0.036, -0.27],
];

export function createMold() {
    const mold: Builder = { positions: [], colours: [] };
    addFlat(mold, stick, (point) => toWindow(point, 0.03), popColours.wood);
    const wide = iceOutline.map(([across, up]): FlatPoint => [
        across * 1.17,
        0.07 + (up - 0.07) * 1.12,
    ]);
    addFlat(mold, wide, (point) => toWindow(point, 0.035), snow);
    addFlat(mold, iceOutline, (point) => toWindow(point, 0.04), sea);
    // Two streaks across the glass, clear of the mould.
    for (const [low, high] of [
        [2.35, 2.75],
        [2.85, 3],
    ])
        addQuad(mold, {
            corners: [
                [0.45 * cosine(low), 0.45 * sine(low), 0.03],
                [0.38 * cosine(low), 0.38 * sine(low), 0.03],
                [0.38 * cosine(high), 0.38 * sine(high), 0.03],
                [0.45 * cosine(high), 0.45 * sine(high), 0.03],
            ],
            colour: ice,
        });
    return finishGeometry(mold);
}

const fillRows = 36;
const fillEnds: number[] = [0];

/** Rows of the frozen pop from the bottom up, so a draw range fills it. */
export function createPopFill() {
    const fill: Builder = { positions: [], colours: [] };
    const bottom = iceOutline[0][1];
    const top = Math.max(...iceOutline.map(([, up]) => up));
    for (let row = 0; row < fillRows; row++) {
        const low = bottom + ((top - bottom) * row) / fillRows;
        const high = bottom + ((top - bottom) * (row + 1)) / fillRows;
        for (const { colour, cuts } of popBands)
            addFlat(
                fill,
                cutShape(iceOutline, [
                    ...cuts,
                    { across: 0, up: 1, from: low },
                    { across: 0, up: -1, from: -high },
                ]),
                (point) => toWindow(point, 0.05),
                colour,
            );
        fillEnds[row + 1] = fill.positions.length / 3;
    }
    return finishGeometry(fill);
}

export function readFillCount(share: number) {
    return fillEnds[Math.round(share * fillRows)];
}

/** Six arms on a pale roundel, facing the camera from the foot. */
export function createFlake() {
    const flake: Builder = { positions: [], colours: [] };
    const arm = (angle: number, [across, along]: FlatPoint): Point => [
        along * cosine(angle) - across * sine(angle),
        along * sine(angle) + across * cosine(angle),
        0.02,
    ];
    const bar = (angle: number, corners: FlatPoint[]) =>
        addQuad(flake, {
            corners: [
                arm(angle, corners[0]),
                arm(angle, corners[1]),
                arm(angle, corners[2]),
                arm(angle, corners[3]),
            ],
            colour: snow,
        });
    for (let index = 0; index < 6; index++) {
        const angle = (index * Math.PI) / 3 + Math.PI / 6;
        bar(angle, [
            [-0.022, 0],
            [0.022, 0],
            [0.022, 0.2],
            [-0.022, 0.2],
        ]);
        for (const side of [-1, 1])
            bar(angle, [
                [0, 0.09],
                [0, 0.135],
                [side * 0.075, 0.2],
                [side * 0.075, 0.155],
            ]);
    }
    return finishGeometry(flake);
}

export function createFreezerLimeStamp() {
    const stamp: Builder = { positions: [], colours: [] };
    addOval(
        stamp,
        [
            [0.45, 0.325],
            [0.45, 0.345],
            [0, 0.345],
        ],
        () => cream,
    );
    const flesh = new Color("#76cb0d");
    const [x, y, z] = bowlCentre;
    const spot = (angle: number, radius: number): Point => [
        x + radius * cosine(angle),
        y + 0.357,
        z + radius * bowlDepth * sine(angle),
    ];
    for (let wedge = 0; wedge < 6; wedge++) {
        const turn = (Math.PI * wedge) / 3;
        addQuad(stamp, {
            corners: [
                spot(turn + 0.5, 0.05),
                spot(turn + 0.1, 0.37),
                spot(turn + 0.52, 0.38),
                spot(turn + 0.95, 0.37),
            ],
            colour: flesh,
        });
    }
    return finishGeometry(stamp);
}

/** A pale pop leans on the board to mark the empty tray. */
export function createPopStamp() {
    const stamp: Builder = { positions: [], colours: [] };
    const [x, y, z] = trayCentre;
    const lean =
        (scale: number, relief: number) =>
        ([across, up]: FlatPoint): Point => [
            x + across * scale,
            y + 0.44 + up * scale * cosine(dialTilt) - relief * sine(dialTilt),
            z - 0.12 + up * scale * sine(dialTilt) + relief * cosine(dialTilt),
        ];
    addFlat(stamp, stick, lean(1.36, 0), cream);
    addFlat(stamp, iceOutline, lean(1.36, 0.004), cream);
    addFlat(
        stamp,
        iceOutline.map(([across, up]): FlatPoint => [
            across * 0.76,
            0.07 + (up - 0.07) * 0.85,
        ]),
        lean(1.36, 0.012),
        sea,
    );
    return finishGeometry(stamp);
}

/** One lump of snow or ice for the bursts. */
export function createFrost() {
    const lump: Builder = { positions: [], colours: [] };
    addLathe(lump, {
        at: [0, 0, 0],
        segments: 6,
        outline: [
            [0, -1],
            [0.86, -0.45],
            [0.9, 0.35],
            [0, 1],
        ],
        colourAt: (height) => (height < -0.5 ? ice : snow),
    });
    return finishGeometry(lump);
}

/** Soft contact on the level ground under the whole machine. */
export function createFreezerShade() {
    const shade = new RingGeometry(0, 1, 20, 3)
        .rotateX(-Math.PI / 2)
        .scale(1.36, 1, 2.6)
        .translate(freezerAxis, 0.036, 0.12);
    const points = shade.getAttribute("position");
    const tint = [];
    for (let index = 0; index < points.count; index++) {
        const across = (points.getX(index) - freezerAxis) / 1.36;
        const along = (points.getZ(index) - 0.12) / 2.6;
        tint.push(1, 1, 1, Math.max(0, 1 - across * across - along * along));
    }
    return shade.setAttribute("color", new Float32BufferAttribute(tint, 4));
}
