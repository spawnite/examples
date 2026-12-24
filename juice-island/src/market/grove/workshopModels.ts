import {
    Color,
    TorusGeometry,
    TubeGeometry,
    CatmullRomCurve3,
    Vector3,
    RingGeometry,
    Float32BufferAttribute,
    type BufferGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { GroundSurface } from "@spawnite/engine";
import { cosine, sine } from "@spawnite/engine/core";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MarketSite, isBuilt, type Market } from "../market";
import { marketSpots, type MarketSpot } from "../layout";
import { trees } from "../goods";
import { treeBase, compostAnchor } from "./anchors";
import { findTrayMiddle } from "./trayModel";
import {
    addBox,
    addQuad,
    addLathe,
    addThatch,
    addTriangle,
    finishGeometry,
    type Builder,
    type Point,
} from "../../views/woodwork";

const copper = new Color("#df763f");
const brass = new Color("#ffbd59");
const enamel = new Color("#069b99");
const shade = new Color("#104553");
const timber = new Color("#a8582c");
const honey = new Color("#f3aa4d");
const cream = new Color("#fff5bf");

export type ShadedMarket = Pick<
    Market,
    "built" | "extraBuilt" | "orangeTrees" | "compost"
>;

export function createGroveShade(
    ground: Pick<GroundSurface, "readHeightAt">,
    market: ShadedMarket,
): BufferGeometry | null {
    const patches: RingGeometry[] = [];
    const addContact = (
        [x, z]: MarketSpot,
        [width, depth]: [number, number],
    ) => {
        const patch = new RingGeometry(0, 1, 16, 3).rotateX(-Math.PI / 2);
        const points = patch.getAttribute("position");
        const tint = [];
        for (let index = 0; index < points.count; index++) {
            const across = points.getX(index);
            const along = points.getZ(index);
            const sample = { x: x + across * width, z: z + along * depth };
            points.setXYZ(
                index,
                sample.x,
                ground.readHeightAt(sample) + 0.036,
                sample.z,
            );
            tint.push(
                1,
                1,
                1,
                Math.max(0, 1 - across * across - along * along),
            );
        }
        patch.setAttribute("color", new Float32BufferAttribute(tint, 4));
        patches.push(patch);
    };
    for (const { site } of trees) {
        if (!isBuilt(market, site)) continue;
        const [x, , z] = treeBase(site);
        addContact([x - 0.12, z + 0.7], [1.65, 1.24]);
        if (!isBuilt(market, MarketSite.Picker)) continue;
        addContact(findTrayMiddle(site), [0.86, 0.8]);
    }
    if (isBuilt(market, MarketSite.Press)) {
        const { pressBody, basket } = marketSpots;
        addContact([pressBody[0], pressBody[1] + 0.25], [2.99, 1.4]);
        addContact([basket[0], basket[1] + 3.5], [2.06, 1.51]);
    }
    if (market.compost)
        addContact([compostAnchor[0], compostAnchor[2]], [0.67, 0.75]);
    return patches.length ? mergeGeometries(patches) : null;
}

function addPart(builder: Builder, part: BufferGeometry, colour: Color) {
    const vertices = part.getAttribute("position");
    const index = part.index;
    for (let corner = 0; corner < (index?.count ?? vertices.count); corner++) {
        const vertex = index ? index.getX(corner) : corner;
        builder.positions.push(
            vertices.getX(vertex),
            vertices.getY(vertex),
            vertices.getZ(vertex),
        );
        builder.colours.push(colour.r, colour.g, colour.b);
    }
    part.dispose();
}

interface Block {
    centre: Point;
    size: Point;
    colour: Color;
    bevel?: number;
}

function block(
    builder: Builder,
    { centre, size, colour, bevel = 0.06 }: Block,
) {
    addPart(
        builder,
        new RoundedBoxGeometry(...size, 1, bevel).translate(...centre),
        colour,
    );
}

export const dialTilt = (-40 * Math.PI) / 180;
export const dialCentre: Point = [0, 1.34, 0.95];

const funnel: Point = [-1.44, 0, 0.18];

function addHopper(body: Builder) {
    addLathe(body, {
        at: funnel,
        segments: 20,
        outline: [
            [0.31, 0.36],
            [0.35, 0.52],
            [0.7, 0.84],
            [0.76, 0.85],
            [0.76, 0.97],
            [0.67, 0.97],
            [0.62, 0.91],
            [0.51, 0.81],
            [0, 0.81],
        ],
        colourAt: (height) => {
            if (height < 0.8) return enamel;
            if (height < 0.82) return shade;
            return height > 0.92 ? brass : copper;
        },
    });
}

export function createLimeStamp() {
    const body: Builder = { positions: [], colours: [] };
    addLathe(body, {
        at: funnel,
        segments: 16,
        outline: [
            [0.424, 0.815],
            [0.424, 0.84],
            [0.34, 0.84],
            [0, 0.84],
        ],
        colourAt: () => cream,
    });
    const flesh = new Color("#76cb0d");
    const slice = (angle: number): Point => [
        funnel[0] + 0.342 * cosine(angle),
        0.851,
        funnel[2] + 0.342 * sine(angle),
    ];
    for (let wedge = 0; wedge < 6; wedge++) {
        const turn = (Math.PI * wedge) / 3;
        addQuad(body, {
            corners: [
                [funnel[0], 0.851, funnel[2]],
                slice(turn + 0.1),
                slice(turn + 0.52),
                slice(turn + 0.95),
            ],
            colour: flesh,
        });
    }
    addQuad(body, {
        corners: [
            [-1.31, 0.87, -0.12],
            [-1.21, 0.9, -0.3],
            [-0.97, 0.93, -0.34],
            [-1.08, 0.92, -0.13],
        ],
        colour: new Color("#65cd38"),
    });
    return finishGeometry(body);
}

export function createBottleStamp() {
    const body: Builder = { positions: [], colours: [] };
    addBox(body, {
        foot: [1.44, 0.51, 0.27],
        size: [0.59, 0.034, 0.82],
        turn: 0,
        colour: cream,
    });
    addQuad(body, {
        corners: [
            [1.145, 0.544, -0.14],
            [1.735, 0.544, -0.14],
            [1.575, 0.544, -0.28],
            [1.305, 0.544, -0.28],
        ],
        colour: cream,
    });
    addBox(body, {
        foot: [1.44, 0.51, -0.31],
        size: [0.27, 0.03, 0.12],
        turn: 0,
        colour: cream,
    });
    addBox(body, {
        foot: [1.44, 0.55, 0.27],
        size: [0.4, 0.032, 0.6],
        turn: 0,
        colour: shade,
    });
    addBox(body, {
        foot: [1.44, 0.55, -0.39],
        size: [0.4, 0.04, 0.17],
        turn: 0,
        colour: new Color("#42fbe2"),
    });
    return finishGeometry(body);
}

function addOutlet(body: Builder) {
    addBox(body, {
        foot: [1.44, 0.39, 0.14],
        size: [1.49, 0.11, 1.39],
        turn: 0,
        colour: shade,
    });
    for (const x of [0.73, 2.15]) {
        addBox(body, {
            foot: [x, 0.47, 0.14],
            size: [0.085, 0.17, 1.37],
            turn: 0,
            colour: copper,
        });
        addBox(body, {
            foot: [x, 0.62, 0.14],
            size: [0.1, 0.05, 1.39],
            turn: 0,
            colour: brass,
        });
    }
    for (const x of [0.95, 1.93])
        for (const z of [-0.3, 0.01, 0.32, 0.63])
            addBox(body, {
                foot: [x, 0.5, z],
                size: [0.2, 0.025, 0.09],
                turn: 0,
                colour: enamel,
            });

    const neck = new CatmullRomCurve3([
        new Vector3(0.08, 1.38, -0.04),
        new Vector3(0.08, 1.76, -0.04),
        new Vector3(0.64, 1.99, 0.12),
        new Vector3(1.04, 1.84, 0.32),
        new Vector3(1.06, 1.61, 0.34),
    ]);
    addPart(body, new TubeGeometry(neck, 14, 0.113, 8, false), copper);
    addLathe(body, {
        at: [1.06, 1.48, 0.34],
        segments: 12,
        outline: [
            [0, 0],
            [0.165, 0],
            [0.165, 0.13],
            [0.114, 0.17],
        ],
        colourAt: (height) => (height ? brass : shade),
    });
}

function addGauge(body: Builder) {
    const face: Builder = { positions: [], colours: [] };
    addLathe(face, {
        at: [0, 0, 0],
        segments: 24,
        outline: [
            [0.59, -0.27],
            [0.734, -0.12],
            [0.734, 0],
            [0.66, 0.033],
            [0, 0.033],
        ],
        colourAt: (height) =>
            height >= 0.03 ? shade : height > 0 ? brass : copper,
    });
    addBox(face, {
        foot: [0, 0.034, 0.09],
        size: [0.59, 0.028, 0.69],
        turn: 0,
        colour: cream,
    });
    addQuad(face, {
        corners: [
            [-0.295, 0.062, -0.255],
            [0.295, 0.062, -0.255],
            [0.125, 0.062, -0.36],
            [-0.125, 0.062, -0.36],
        ],
        colour: cream,
    });
    addBox(face, {
        foot: [0, 0.034, -0.32],
        size: [0.25, 0.028, 0.22],
        turn: 0,
        colour: cream,
    });
    addBox(face, {
        foot: [0, 0.065, 0.09],
        size: [0.49, 0.022, 0.58],
        turn: 0,
        colour: new Color("#318298"),
    });
    const gauge = finishGeometry(face)
        .rotateX(Math.PI / 2 + dialTilt)
        .translate(...dialCentre);
    body.positions.push(...gauge.getAttribute("position").array);
    body.colours.push(...gauge.getAttribute("color").array);
    gauge.dispose();
}

export function createPress() {
    const body: Builder = { positions: [], colours: [] };
    block(body, {
        centre: [0, -0.08, 0.23],
        size: [4.38, 0.41, 1.52],
        colour: new Color("#453224"),
        bevel: 0.15,
    });
    block(body, {
        centre: [0, 0.2, 0.13],
        size: [4.43, 0.34, 1.45],
        colour: brass,
        bevel: 0.11,
    });
    block(body, {
        centre: [0, 0.375, 0.13],
        size: [4.4, 0.1, 1.45],
        colour: enamel,
    });
    block(body, {
        centre: [0, 0.97, 0.02],
        size: [1.29, 1.26, 1.1],
        colour: enamel,
        bevel: 0.21,
    });
    block(body, {
        centre: [0, 1.55, 0.02],
        size: [1.22, 0.14, 1],
        colour: copper,
    });
    block(body, {
        centre: [0, 1.64, 0.02],
        size: [1.09, 0.1, 0.87],
        colour: enamel,
    });
    for (const side of [-1, 1]) {
        for (const vent of [0, 1, 2])
            addBox(body, {
                foot: [side * (0.94 + vent * 0.19), 0.16, 0.86],
                size: [0.09, 0.13, 0.025],
                turn: 0,
                colour: shade,
            });
    }
    addHopper(body);
    addOutlet(body);
    addGauge(body);
    return finishGeometry(body);
}

export function createHut() {
    const hut: Builder = { positions: [], colours: [] };
    addBox(hut, {
        foot: [0, -0.11, 0],
        size: [2.66, 0.22, 1.86],
        turn: 0,
        colour: timber,
    });
    for (let plank = -3; plank <= 3; plank++) {
        addBox(hut, {
            foot: [plank * 0.38, 0.11, 0],
            size: [0.36, 0.08, 1.86],
            turn: 0,
            colour: plank % 2 ? timber : copper,
        });
    }
    for (const side of [-1, 1]) {
        for (const depth of [-0.48, 0.48])
            addBox(hut, {
                foot: [side * 1.08, -0.94, depth],
                size: [0.23, 0.85, 0.23],
                turn: 0,
                colour: new Color("#71372a"),
            });
        addBox(hut, {
            foot: [side * 1.08, 0.16, 0.13],
            size: [0.22, 1.19, 0.22],
            turn: 0,
            colour: timber,
        });
        addBox(hut, {
            foot: [side * 1.08, 0.49, 0.13],
            size: [0.24, 0.13, 0.24],
            turn: 0,
            colour: enamel,
        });
    }
    addBox(hut, {
        foot: [0, 0.17, 0.05],
        size: [2.08, 1.19, 0.16],
        turn: 0,
        colour: shade,
    });
    const roof = hut.colours.length;
    addThatch(hut, {
        at: [0, 0, 0],
        skirts: [
            { top: [0.83, 0.03, 1.78], bottom: [1.18, 0.34, 1.48] },
            { top: [1.13, 0.27, 1.53], bottom: [1.5, 0.54, 1.38] },
        ],
    });
    for (let index = roof; index < hut.colours.length; index += 3) {
        const edge = Math.abs(hut.positions[index]) / 1.5;
        hut.positions[index + 1] += 0.25 * edge ** 4;
        const accent = Math.abs(hut.positions[index + 2]) > 0.4;
        hut.colours[index] *= accent ? 1 : 0.75;
        hut.colours[index + 1] *= accent ? 0.66 : 0.24;
        hut.colours[index + 2] *= 0.14;
    }
    block(hut, {
        centre: [0, 1.82, 0],
        size: [1.96, 0.14, 0.19],
        colour: enamel,
    });
    // A broad woven basket hangs under the eaves.
    addPart(
        hut,
        new TorusGeometry(0.51, 0.075, 5, 12, Math.PI).translate(0, 0.7, 0.65),
        cream,
    );
    addLathe(hut, {
        at: [0, 0.21, 0.63],
        segments: 12,
        outline: [
            [0.43, 0],
            [0.47, 0.13],
            [0.52, 0.16],
            [0.52, 0.26],
            [0.53, 0.37],
            [0.57, 0.4],
            [0.57, 0.51],
            [0.46, 0.51],
            [0.44, 0.1],
            [0, 0.1],
        ],
        colourAt: (height) =>
            height < 0.16
                ? timber
                : height < 0.25
                  ? enamel
                  : height < 0.3
                    ? timber
                    : height < 0.39
                      ? honey
                      : brass,
    });
    return finishGeometry(hut);
}

export function createCompost() {
    const bin: Builder = { positions: [], colours: [] };
    const leaf = new Color("#5a9932");
    addLathe(bin, {
        at: [0, 0, 0],
        segments: 12,
        outline: [
            [0.4, -0.05],
            [0.44, 0.1],
            [0.45, 0.2],
            [0.49, 0.74],
            [0.55, 0.78],
            [0.55, 0.91],
            [0.43, 0.91],
            [0.4, 0.61],
            [0, 0.61],
        ],
        colourAt: (height) =>
            height < 0.2 || height > 0.8 ? leaf : height < 0.6 ? timber : shade,
    });
    for (const side of [-1, 1]) {
        addTriangle(bin, {
            corners: [
                [0, 0.95, 0.49],
                [side * 0.23, 0.96, 0.47],
                [side * 0.3, 1.14, 0.35],
            ],
            colour: new Color("#b2dc44"),
        });
    }
    return finishGeometry(bin);
}
