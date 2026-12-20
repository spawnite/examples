import {
    BufferGeometry,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    MeshStandardMaterial,
} from "three";
import { hashPoint } from "./scatter";

//  The island's woodwork built in code into one mesh of vertex colours:
//  faces, turned shapes, log posts, boxes and thatch, in the one material
//  the huts, the fences, the dock and the beach pavilion share.

export type Point = [x: number, y: number, z: number];

/** Triangles and their colours, gathered before they become a geometry. */
export interface Builder {
    positions: number[];
    colours: number[];
}

/** A face to add: its corners, wound as seen from outside, and its
 *  colour. */
export interface Face<Corners extends Point[]> {
    corners: Corners;
    colour: Color;
}

export function addTriangle(
    builder: Builder,
    { corners, colour }: Face<[Point, Point, Point]>,
) {
    for (const corner of corners) {
        builder.positions.push(...corner);
        builder.colours.push(colour.r, colour.g, colour.b);
    }
}

export function addQuad(
    builder: Builder,
    { corners: [a, b, c, d], colour }: Face<[Point, Point, Point, Point]>,
) {
    addTriangle(builder, { corners: [a, b, c], colour });
    addTriangle(builder, { corners: [a, c, d], colour });
}

export function finishGeometry({
    positions,
    colours,
}: Builder): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
    geometry.computeVertexNormals();
    return geometry;
}

/** A turned shape: an outline of radius and height turned about the
 *  vertical at `at`, each band coloured by its height. */
export interface LatheOptions {
    outline: [radius: number, height: number][];
    segments: number;
    at: Point;
    colourAt: (height: number) => Color;
}

export function addLathe(
    builder: Builder,
    { outline, segments, at, colourAt }: LatheOptions,
) {
    for (let band = 0; band + 1 < outline.length; band++) {
        const low = outline[band];
        const high = outline[band + 1];
        const colour = colourAt((low[1] + high[1]) / 2);
        for (let side = 0; side < segments; side++) {
            const from = (side / segments) * Math.PI * 2;
            const to = ((side + 1) / segments) * Math.PI * 2;
            const ring = (
                [radius, height]: [radius: number, height: number],
                angle: number,
            ) =>
                [
                    at[0] + Math.sin(angle) * radius,
                    at[1] + height,
                    at[2] + Math.cos(angle) * radius,
                ] satisfies Point;
            addQuad(builder, {
                corners: [
                    ring(low, from),
                    ring(low, to),
                    ring(high, to),
                    ring(high, from),
                ],
                colour,
            });
        }
    }
}

/** A log post: a seven-sided column from its foot up `height` metres. */
export interface PostOptions {
    foot: Point;
    height: number;
    radius: number;
}

export const woodColour = new Color("#7a4a26");

export function addPost(
    builder: Builder,
    { foot, height, radius }: PostOptions,
) {
    addLathe(builder, {
        outline: [
            [radius, -0.1],
            [radius, height],
            [0, height],
        ],
        segments: 7,
        at: foot,
        colourAt: () => woodColour,
    });
}

/** A box standing on its foot's middle, `size` across, up and along,
 *  turned about the vertical so its length runs `turn` from +z toward +x.
 *  Its sides are a shade darker than its top; it has no underside. */
export interface BoxOptions {
    foot: Point;
    size: [x: number, y: number, z: number];
    turn: number;
    colour: Color;
}

export function addBox(
    builder: Builder,
    { foot, size: [width, height, length], turn, colour }: BoxOptions,
) {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const corner = ([x, y, z]: Point): Point => {
        const across = (x - 0.5) * width;
        const along = (z - 0.5) * length;
        return [
            foot[0] + across * cos + along * sin,
            foot[1] + y * height,
            foot[2] - across * sin + along * cos,
        ];
    };
    const side = colour.clone().multiplyScalar(0.8);
    addQuad(builder, {
        corners: [
            corner([0, 1, 0]),
            corner([0, 1, 1]),
            corner([1, 1, 1]),
            corner([1, 1, 0]),
        ],
        colour,
    });
    addQuad(builder, {
        corners: [
            corner([0, 0, 0]),
            corner([0, 1, 0]),
            corner([1, 1, 0]),
            corner([1, 0, 0]),
        ],
        colour: side,
    });
    addQuad(builder, {
        corners: [
            corner([0, 0, 1]),
            corner([1, 0, 1]),
            corner([1, 1, 1]),
            corner([0, 1, 1]),
        ],
        colour: side,
    });
    addQuad(builder, {
        corners: [
            corner([0, 0, 0]),
            corner([0, 0, 1]),
            corner([0, 1, 1]),
            corner([0, 1, 0]),
        ],
        colour: side,
    });
    addQuad(builder, {
        corners: [
            corner([1, 0, 0]),
            corner([1, 1, 0]),
            corner([1, 1, 1]),
            corner([1, 0, 1]),
        ],
        colour: side,
    });
}

/** A ring of thatch: the outline it hangs from and the one it falls to,
 *  each a rectangle's half sizes along x and z and its height. */
export interface ThatchSkirt {
    top: [x: number, z: number, y: number];
    bottom: [x: number, z: number, y: number];
}

/** A straw bundle's width along a skirt's edge, and how far its tip hangs
 *  below it at most: broad bundles with pointed tips give the frame's calm
 *  slope and ragged hem, where narrow square ones read as planks. */
const bundleWidth = 0.32;
const fringeDrop = 0.16;
/** The thatch's thickness, which shows as a darker band under each
 *  skirt's edge. */
const thatchThickness = 0.2;
const edgeShade = 0.72;

/** The straw's shades: each bundle mixes between the frame's two soft
 *  golds, close enough that the roof reads as one calm colour. */
const strawLight = new Color("#ffd08a");
const strawDeep = new Color("#efb266");

/** A share of the way round a rectangle of half sizes `halfX`, `halfZ`. */
interface RectangleWalk {
    halfX: number;
    halfZ: number;
    share: number;
}

function walkRectangle({
    halfX: x,
    halfZ: z,
    share,
}: RectangleWalk): [number, number] {
    let along = (share - Math.floor(share)) * 4 * (x + z);
    const edges: [number, [number, number], [number, number]][] = [
        [2 * x, [-x, -z], [1, 0]],
        [2 * z, [x, -z], [0, 1]],
        [2 * x, [x, z], [-1, 0]],
        [2 * z, [-x, z], [0, -1]],
    ];
    for (const [length, [startX, startZ], [stepX, stepZ]] of edges) {
        if (along <= length)
            return [startX + stepX * along, startZ + stepZ * along];
        along -= length;
    }
    return [-x, -z];
}

/** A corner on a skirt's edge: the edge's half sizes and height, the share
 *  of the way round it, and how far the straw hangs below it there. */
interface ThatchCorner {
    edge: ThatchSkirt["top"];
    share: number;
    lower: number;
}

/** A thatched roof: its skirts over one another round `at`. */
export interface ThatchOptions {
    at: Point;
    skirts: readonly ThatchSkirt[];
}

export function addThatch(
    builder: Builder,
    { at: [x, y, z], skirts }: ThatchOptions,
) {
    skirts.forEach(({ top, bottom }, skirt) => {
        const corner = ({
            edge: [halfX, halfZ, height],
            share,
            lower,
        }: ThatchCorner): Point => {
            const [alongX, alongZ] = walkRectangle({ halfX, halfZ, share });
            return [x + alongX, y + height - lower, z + alongZ];
        };
        const bundles = Math.round((4 * (bottom[0] + bottom[1])) / bundleWidth);
        for (let bundle = 0; bundle < bundles; bundle++) {
            const tipDrop =
                fringeDrop *
                (0.35 + 0.65 * hashPoint(x, z + bundle, skirt + 3));
            //  Where along the bundle its tip falls, off its middle by up to
            //  a fifth either way, so the hem reads ragged, not sawn.
            const tipAt =
                bundle + 0.3 + 0.4 * hashPoint(x + bundle, z, skirt + 5);
            const shade = strawLight
                .clone()
                .lerp(strawDeep, hashPoint(x, z + bundle, skirt + 7));
            const from = bundle / bundles;
            const to = (bundle + 1) / bundles;
            const topA = corner({ edge: top, share: from, lower: 0 });
            const topB = corner({ edge: top, share: to, lower: 0 });
            const hem: [share: number, drop: number][] = [
                [from, 0],
                [tipAt / bundles, tipDrop],
                [to, 0],
            ];
            const [left, tip, right] = hem.map(([share, drop]) =>
                corner({ edge: bottom, share, lower: drop }),
            );
            addQuad(builder, {
                corners: [topA, left, right, topB],
                colour: shade,
            });
            addTriangle(builder, {
                corners: [left, tip, right],
                colour: shade,
            });
            const [leftUnder, tipUnder, rightUnder] = hem.map(([share, drop]) =>
                corner({
                    edge: bottom,
                    share,
                    lower: drop + thatchThickness,
                }),
            );
            const under = shade.clone().multiplyScalar(edgeShade);
            addQuad(builder, {
                corners: [left, leftUnder, tipUnder, tip],
                colour: under,
            });
            addQuad(builder, {
                corners: [tip, tipUnder, rightUnder, right],
                colour: under,
            });
        }
    });
}

export const ropeColour = new Color("#dcc28a");

export const woodworkMaterial = new MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
    side: DoubleSide,
});
