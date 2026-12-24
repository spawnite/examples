import { Color } from "three";
import {
    addBox,
    addLathe,
    addQuad,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";
import { readCrateSlot } from "./crate";

const oak = new Color("#632e19");
const cane = new Color("#ffbf52");
const honey = new Color("#df7b24");
const lagoon = new Color("#00b8ad");
const deep = new Color("#065361");
const gold = new Color("#ffda48");

// The outside pair of wells flares out in front of the hands. Both sizes
// keep the same grip and the first three goods stay put on an upgrade.
export function createMarketCrate(large: boolean) {
    const crate: Builder = { positions: [], colours: [] };
    const lip = large ? 0.56 : 0.24;
    const edge = [
        [lip - 0.11, -1.07],
        [-lip + 0.11, -1.07],
        [-lip, -0.96],
        [-lip, -0.8],
        [-0.36, -0.58],
        [-0.34, -0.44],
        [-0.26, -0.37],
        [0.26, -0.37],
        [0.34, -0.44],
        [0.36, -0.58],
        [lip, -0.8],
        [lip, -0.96],
    ];
    const shade = large ? deep : oak;
    const paint = large ? lagoon : honey;
    const edgeColour = large ? gold : cane;
    const layer = (size: number, y: number) =>
        edge.map(([x, z]): Point => [size * x, y, (z + 0.72) * size - 0.72]);
    let last = layer(0.84, 1.13);
    for (const [band, colour] of [
        [layer(0.93, 1.17), shade],
        [layer(0.97, 1.27), paint],
        [layer(1, 1.295), shade],
        [layer(1, 1.35), edgeColour],
        [layer(0.92, 1.36), edgeColour],
        [layer(0.9, 1.265), shade],
    ] as const) {
        for (let index = 0; index < edge.length; index++) {
            const next = (index + 1) % edge.length;
            addQuad(crate, {
                corners: [last[index], last[next], band[next], band[index]],
                colour,
            });
        }
        last = band;
    }
    for (let index = 0; index < edge.length; index++)
        addTriangle(crate, {
            corners: [
                [0, 1.265, -0.72],
                last[index],
                last[(index + 1) % edge.length],
            ],
            colour: paint,
        });
    for (let index = 0; index < (large ? 5 : 3); index++) {
        const [x, , z] = readCrateSlot(index);
        addLathe(crate, {
            at: [x, 1.265, z],
            segments: 8,
            outline: [
                [0.15, 0.002],
                [0.124, 0.022],
                [0, 0.024],
            ],
            colourAt: (height) => (height < 0.02 ? edgeColour : shade),
        });
    }
    for (const side of [-1, 1]) {
        addBox(crate, {
            foot: [0.324 * side, 1.26, -0.52],
            size: [0.068, 0.105, 0.19],
            turn: 0,
            colour: shade,
        });
    }
    return finishGeometry(crate);
}

// Bind only the straw brim's edge. The blue band and the crown of each
// purchased hat stay visible from the market camera.
export function createBrimTrim() {
    const trim: Builder = { positions: [], colours: [] };
    const thread = new Color("#ffffff");
    const hem = new Color("#713946");
    addLathe(trim, {
        at: [0, 0, -0.017],
        outline: [
            [0.358, 0.164],
            [0.394, 0.174],
            [0.394, 0.206],
            [0.267, 0.222],
        ],
        colourAt: (height) => (height < 0.19 ? hem : thread),
        segments: 16,
    });
    return finishGeometry(trim);
}

// The local ring needs a light edge on the path and a dark one on the beach.
// Draw all three bands together just above the flat market floor.
export function createMarketRing(colour: string) {
    const ring: Builder = { positions: [], colours: [] };
    for (const [inner, outer, tint] of [
        [0.46, 0.51, "#fffbea"],
        [0.51, 0.63, colour],
        [0.63, 0.69, "#103842"],
    ] as const) {
        const paint = new Color(tint);
        addLathe(ring, {
            outline: [
                [outer, 0.035],
                [inner, 0.035],
            ],
            segments: 40,
            at: [0, 0, 0],
            colourAt: () => paint,
        });
    }
    return finishGeometry(ring);
}
