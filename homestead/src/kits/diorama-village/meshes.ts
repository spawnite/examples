import {
    cosine,
    measureLength,
    sine,
    type PixelTexture,
} from "@spawnite/engine";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** A point in an object's own metres. */
export type Point = readonly [number, number, number];

/** One face's four corners, counter-clockwise seen from its front, and
 *  the metres along it of its first corner and its far corner, so a
 *  texture lies on the face's own metres and courses line up from face to
 *  face. */
interface Quad {
    corners: readonly [Point, Point, Point, Point];
    /** u and v in metres at corners 0 and 2; corners 1 and 3 take one of
     *  each. */
    from: readonly [number, number];
    to: readonly [number, number];
    /** Multiplied into the height shade, such as an underside's 0.6.
     *  @defaultValue `1` */
    shade?: number;
}

/** Floats that grow by doubling, so a face lands in a typed array and a
 *  build copies the filled part: converting number arrays into typed ones
 *  cost a forest's 300,000 vertices 220 ms. */
class Floats {
    values = new Float32Array(256);
    length = 0;

    push(a: number, b: number, c?: number) {
        if (this.length + 3 > this.values.length) {
            const grown = new Float32Array(this.values.length * 2);
            grown.set(this.values);
            this.values = grown;
        }
        this.values[this.length++] = a;
        this.values[this.length++] = b;
        if (c !== undefined) this.values[this.length++] = c;
    }

    toAttribute(itemSize: number) {
        return new Float32BufferAttribute(
            this.values.subarray(0, this.length),
            itemSize,
        );
    }
}

interface Part {
    positions: Floats;
    normals: Floats;
    uvs: Floats;
    colors: Floats;
}

//  Luminati's house shades its walls by height, 0.62 at the foot to 1 a
//  metre up, in place of occlusion: a cheap contact shadow every builder
//  takes.
/** The baked shade at `height` metres above the object's ground. */
export const shadeByHeight = (height: number) => {
    const t = Math.min(Math.max((height + 0.05) / 1.15, 0), 1);
    return 0.62 + 0.38 * t * t * (3 - 2 * t);
};

const add = (a: Point, b: Point): Point => [
    a[0] + b[0],
    a[1] + b[1],
    a[2] + b[2],
];
const scale = (a: Point, by: number): Point => [
    a[0] * by,
    a[1] * by,
    a[2] * by,
];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Point): Point => scale(a, 1 / (measureLength(...a) || 1));

/** Two directions square to `axis` and to each other, so a ring turns
 *  about it. */
function measureRingBasis(axis: Point): [Point, Point] {
    const up: Point =
        Math.abs(normalize(axis)[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const first = normalize(cross(up, axis));
    return [first, normalize(cross(axis, first))];
}

const subtract = (a: Point, b: Point): Point => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
];
const normalOf = (a: Point, b: Point, c: Point): Point => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    const length = measureLength(x, y, z) || 1;
    return [x / length, y / length, z / length];
};

/** Gathers a builder's faces by the texture each wears, then merges each
 *  texture's faces into one geometry: one draw per texture per object.
 *  UVs are in the texture's repeats, from metres at its texels per
 *  metre; vertex colours carry the height shade above `ground`. */
export function createMeshBuilder({
    ground: startGround = 0,
}: { ground?: number } = {}) {
    let ground = startGround;
    const parts = new Map<PixelTexture, Part>();
    const partOf = (texture: PixelTexture) => {
        let part = parts.get(texture);
        if (!part) {
            part = {
                positions: new Floats(),
                normals: new Floats(),
                uvs: new Floats(),
                colors: new Floats(),
            };
            parts.set(texture, part);
        }
        return part;
    };
    /** The metres one repeat of `texture` covers, across and up. */
    const repeatOf = (texture: PixelTexture): readonly [number, number] => {
        const { source, pixelsPerMetre } = texture;
        //  An image texture's size is its file's, unknown until it loads:
        //  the kit paints every texture it lays.
        if (!("paint" in source))
            throw new Error(
                `The kit lays painted textures only: ${texture.name} is drawn from files.`,
            );
        return [source.width / pixelsPerMetre, source.height / pixelsPerMetre];
    };

    const addQuad = (
        texture: PixelTexture,
        { corners, from, to, shade = 1 }: Quad,
    ) => {
        const part = partOf(texture);
        const [across, up] = repeatOf(texture);
        const normal = normalOf(corners[0], corners[1], corners[2]);
        const uv = [
            [from[0], from[1]],
            [to[0], from[1]],
            [to[0], to[1]],
            [from[0], to[1]],
        ];
        for (const index of [0, 1, 2, 0, 2, 3]) {
            const corner = corners[index];
            part.positions.push(corner[0], corner[1], corner[2]);
            part.normals.push(normal[0], normal[1], normal[2]);
            part.uvs.push(uv[index][0] / across, uv[index][1] / up);
            const light = shade * shadeByHeight(corner[1] - ground);
            part.colors.push(light, light, light);
        }
    };

    const addTriangle = (
        texture: PixelTexture,
        corners: readonly [Point, Point, Point],
        uvs: readonly [
            readonly [number, number],
            readonly [number, number],
            readonly [number, number],
        ],
        shades: readonly [number, number, number] = [1, 1, 1],
    ) => {
        const part = partOf(texture);
        const repeat = repeatOf(texture);
        const normal = normalOf(...corners);
        for (let index = 0; index < 3; index += 1)
            pushCorner(
                part,
                repeat,
                corners[index],
                uvs[index][0],
                uvs[index][1],
                shades[index],
                normal,
            );
    };

    /** One corner of a face into `part`, its u and v in metres: a ring's
     *  faces push theirs with no corner, UV or shade arrays, a forest's by the
     *  hundred thousand. */
    const pushCorner = (
        part: Part,
        [across, up]: readonly [number, number],
        corner: Point,
        u: number,
        v: number,
        shade: number,
        normal: Point,
    ) => {
        part.positions.push(corner[0], corner[1], corner[2]);
        part.normals.push(normal[0], normal[1], normal[2]);
        part.uvs.push(u / across, v / up);
        const light = shade * shadeByHeight(corner[1] - ground);
        part.colors.push(light, light, light);
    };

    /** A tube through `rings`, each a centre and a radius, `sides` faces
     *  around: a barrel's body, a trunk, a log or a pine's tier. The texture
     *  wraps a whole number of its repeats around the widest ring and runs
     *  in metres along the axis; a ring's `shade` multiplies its corners. */
    const addRings = (
        texture: PixelTexture,
        { rings, sides }: RingsOptions,
    ) => {
        const part = partOf(texture);
        const repeat = repeatOf(texture);
        const [across] = repeat;
        const first = rings[0];
        const last = rings[rings.length - 1];
        //  One frame for the whole run, so a bent trunk does not twist.
        const [right, forward] = measureRingBasis(
            subtract(last.center, first.center),
        );
        const widest = Math.max(...rings.map(({ radius }) => radius));
        const around =
            Math.max(1, Math.round((2 * Math.PI * widest) / across)) * across;
        //  Each ring's corners once, and each side's turn once for every
        //  ring: a forest's trees take them by the thousand.
        const turns = Array.from({ length: sides + 1 }, (_, side) => {
            const angle = (side / sides) * Math.PI * 2;
            return [cosine(angle), sine(angle)] as const;
        });
        const cornersOf = rings.map((ring) =>
            turns.map(([cos, sin]) =>
                add(
                    ring.center,
                    add(
                        scale(right, cos * ring.radius),
                        scale(forward, sin * ring.radius),
                    ),
                ),
            ),
        );
        let along = 0;
        for (let index = 0; index + 1 < rings.length; index += 1) {
            const below = rings[index];
            const above = rings[index + 1];
            const length = measureLength(
                ...subtract(above.center, below.center),
            );
            for (let side = 0; side < sides; side += 1) {
                const u0 = (side / sides) * around;
                const u1 = ((side + 1) / sides) * around;
                const v0 = along;
                const v1 = along + length;
                const shade0 = below.shade ?? 1;
                const shade1 = above.shade ?? 1;
                const lowerFirst = cornersOf[index][side];
                const upperFirst = cornersOf[index + 1][side];
                const upperSecond = cornersOf[index + 1][side + 1];
                const lowerSecond = cornersOf[index][side + 1];
                //  Wound so each face looks out from the axis.
                const flipped = normalOf(lowerFirst, upperSecond, upperFirst);
                const outward =
                    dot(flipped, subtract(lowerFirst, below.center)) > 0;
                const pushRingCorner = (
                    at: Point,
                    u: number,
                    v: number,
                    shade: number,
                    normal: Point,
                ) => pushCorner(part, repeat, at, u, v, shade, normal);
                if (outward) {
                    pushRingCorner(lowerFirst, u0, v0, shade0, flipped);
                    pushRingCorner(upperSecond, u1, v1, shade1, flipped);
                    pushRingCorner(upperFirst, u0, v1, shade1, flipped);
                    const second = normalOf(
                        lowerFirst,
                        lowerSecond,
                        upperSecond,
                    );
                    pushRingCorner(lowerFirst, u0, v0, shade0, second);
                    pushRingCorner(lowerSecond, u1, v0, shade0, second);
                    pushRingCorner(upperSecond, u1, v1, shade1, second);
                } else {
                    const first = normalOf(lowerFirst, upperFirst, upperSecond);
                    pushRingCorner(lowerFirst, u0, v0, shade0, first);
                    pushRingCorner(upperFirst, u0, v1, shade1, first);
                    pushRingCorner(upperSecond, u1, v1, shade1, first);
                    const second = normalOf(
                        lowerFirst,
                        upperSecond,
                        lowerSecond,
                    );
                    pushRingCorner(lowerFirst, u0, v0, shade0, second);
                    pushRingCorner(upperSecond, u1, v1, shade1, second);
                    pushRingCorner(lowerSecond, u1, v0, shade0, second);
                }
            }
            along += length;
        }
    };

    /** A flat disc facing along `normal`, `sides` triangles about its
     *  centre, laid on its own plane's metres: a barrel's lid or a log's
     *  cut end. */
    const addDisc = (
        texture: PixelTexture,
        { center, normal, radius, sides, shade = 1 }: DiscOptions,
    ) => {
        const [right, forward] = measureRingBasis(normal);
        const at = (side: number): Point => {
            const angle = (side / sides) * Math.PI * 2;
            return add(
                center,
                add(
                    scale(right, cosine(angle) * radius),
                    scale(forward, sine(angle) * radius),
                ),
            );
        };
        const planar = (point: Point) =>
            [
                dot(subtract(point, center), right),
                dot(subtract(point, center), forward),
            ] as const;
        for (let side = 0; side < sides; side += 1) {
            const corners = [center, at(side), at(side + 1)] as const;
            const wound =
                dot(normalOf(...corners), normal) > 0
                    ? corners
                    : ([corners[0], corners[2], corners[1]] as const);
            addTriangle(
                texture,
                wound,
                [planar(wound[0]), planar(wound[1]), planar(wound[2])],
                [shade, shade, shade],
            );
        }
    };

    /** A box from `min` to `max`, each face laid on its own
     *  metres measured from the object's origin, so two boxes side by side
     *  continue one course. `skip` leaves faces out, such as a wall's top
     *  under its roof; `transform` moves each corner, such as a crate's turn
     *  or a backrest's lean, and the faces keep their own metres. */
    const addBox = (
        texture: PixelTexture,
        min: Point,
        max: Point,
        skip: readonly BoxFace[] = [],
        transform?: (corner: Point) => Point,
    ) => {
        const [x0, y0, z0] = min;
        const [x1, y1, z1] = max;
        const faces: Record<BoxFace, Quad> = {
            front: {
                corners: [
                    [x0, y0, z1],
                    [x1, y0, z1],
                    [x1, y1, z1],
                    [x0, y1, z1],
                ],
                from: [x0, y0],
                to: [x1, y1],
            },
            back: {
                corners: [
                    [x1, y0, z0],
                    [x0, y0, z0],
                    [x0, y1, z0],
                    [x1, y1, z0],
                ],
                from: [-x1, y0],
                to: [-x0, y1],
            },
            right: {
                corners: [
                    [x1, y0, z1],
                    [x1, y0, z0],
                    [x1, y1, z0],
                    [x1, y1, z1],
                ],
                from: [-z1, y0],
                to: [-z0, y1],
            },
            left: {
                corners: [
                    [x0, y0, z0],
                    [x0, y0, z1],
                    [x0, y1, z1],
                    [x0, y1, z0],
                ],
                from: [z0, y0],
                to: [z1, y1],
            },
            top: {
                corners: [
                    [x0, y1, z1],
                    [x1, y1, z1],
                    [x1, y1, z0],
                    [x0, y1, z0],
                ],
                from: [x0, -z1],
                to: [x1, -z0],
            },
            bottom: {
                corners: [
                    [x0, y0, z0],
                    [x1, y0, z0],
                    [x1, y0, z1],
                    [x0, y0, z1],
                ],
                from: [x0, z0],
                to: [x1, z1],
            },
        };
        const move = transform ?? ((corner: Point) => corner);
        for (const [face, quad] of Object.entries(faces) as [BoxFace, Quad][]) {
            if (skip.includes(face)) continue;
            const [a, b, c, d] = quad.corners;
            addQuad(texture, {
                ...quad,
                corners: [move(a), move(b), move(c), move(d)],
            });
        }
    };

    /** One slope of a roof or an awning, `span` along the
     *  object's x, from its ridge line down to its eave line, both at
     *  their z: `top` on its upper face, its rows' lips toward the eave,
     *  and `under` on its underside, its eave's edge and its two ends. */
    const addSlope = ({
        top,
        under,
        span,
        eave,
        ridge,
        thickness,
    }: SlopeOptions) => {
        const run = Math.abs(eave.z - ridge.z);
        const slope = measureLength(run, ridge.y - eave.y);
        //  Thick across the slope, so it stands taller than it is thick.
        const lift = (thickness * slope) / run;
        const side = Math.sign(eave.z - ridge.z);
        const at = (x: number, line: SlopeLine, up = 0): Point => [
            x,
            line.y + up,
            line.z,
        ];
        type Corners = [Point, Point, Point, Point];
        //  Seen from the eave's side, -x is left; from the other, flipped.
        const order = ([first, second, third, fourth]: Corners): Corners =>
            side > 0
                ? [first, second, third, fourth]
                : [second, first, fourth, third];
        const [left, right] = span;
        addQuad(top, {
            corners: order([
                at(left, eave, lift),
                at(right, eave, lift),
                at(right, ridge, lift),
                at(left, ridge, lift),
            ]),
            from: [left, 0],
            to: [right, slope],
        });
        addQuad(under, {
            corners: order([
                at(left, ridge),
                at(right, ridge),
                at(right, eave),
                at(left, eave),
            ]),
            from: [left, 0],
            to: [right, slope],
        });
        addQuad(under, {
            corners: order([
                at(left, eave),
                at(right, eave),
                at(right, eave, lift),
                at(left, eave, lift),
            ]),
            from: [left, eave.y],
            to: [right, eave.y + lift],
        });
        for (const end of [left, right]) {
            const quad: Corners = [
                at(end, eave),
                at(end, ridge),
                at(end, ridge, lift),
                at(end, eave, lift),
            ];
            //  The right end faces +x, the left end -x, wherever the span
            //  lies.
            addQuad(under, {
                corners:
                    (end === right) === side > 0
                        ? quad
                        : [quad[1], quad[0], quad[3], quad[2]],
                from: [0, eave.y],
                to: [slope, eave.y + lift],
            });
        }
    };

    /** Each texture's faces as one geometry, with no index: the builders'
     *  boxes share no corner a merge would save. */
    const build = () =>
        [...parts].map(([texture, part]) => {
            const geometry = new BufferGeometry();
            geometry.setAttribute("position", part.positions.toAttribute(3));
            geometry.setAttribute("normal", part.normals.toAttribute(3));
            geometry.setAttribute("uv", part.uvs.toAttribute(2));
            geometry.setAttribute("color", part.colors.toAttribute(3));
            geometry.computeBoundingSphere();
            return { texture, geometry };
        });

    return {
        addQuad,
        addTriangle,
        addBox,
        addSlope,
        addRings,
        addDisc,
        /** Shades the faces added after it from `height`, as a forest's
         *  trees each from its own foot. */
        setGround: (height: number) => {
            ground = height;
        },
        build,
    };
}

/** One ring of a revolved run: its centre, its radius, and a shade its
 *  corners multiply into theirs. */
export interface Ring {
    center: Point;
    radius: number;
    shade?: number;
}

/** What `addRings` revolves. */
export interface RingsOptions {
    rings: readonly Ring[];
    sides: number;
}

/** What `addDisc` lays. */
export interface DiscOptions {
    center: Point;
    normal: Point;
    radius: number;
    sides: number;
    shade?: number;
}

/** A height and a depth along a slope's cross-section. */
export interface SlopeLine {
    y: number;
    z: number;
}

/** What `addSlope` lays. */
export interface SlopeOptions {
    top: PixelTexture;
    under: PixelTexture;
    span: readonly [number, number];
    eave: SlopeLine;
    ridge: SlopeLine;
    thickness: number;
}

/** The height of a slope's underside at `z`, between its eave and its
 *  ridge, so a post stops under it. */
export const measureSlopeUnderside = (
    { eave, ridge }: Pick<SlopeOptions, "eave" | "ridge">,
    z: number,
) => eave.y + ((ridge.y - eave.y) * (z - eave.z)) / (ridge.z - eave.z);

/** Turns a corner `yawRadians` about the vertical through `about`, as
 *  an object turns by its yaw: +x toward -z at a quarter turn. */
export const createTurn =
    (yawRadians: number, about: Point = [0, 0, 0]) =>
    ([x, y, z]: Point): Point => {
        const cos = cosine(yawRadians);
        const sin = sine(yawRadians);
        const dx = x - about[0];
        const dz = z - about[2];
        return [
            about[0] + dx * cos + dz * sin,
            y,
            about[2] - dx * sin + dz * cos,
        ];
    };

/** Leans a corner back toward -z by `radians` about the level `foot`
 *  height, as a bench's back tips. */
export const createLean =
    (leanRadians: number, foot: number) =>
    ([x, y, z]: Point): Point => [
        x,
        y,
        z - (y - foot) * (sine(leanRadians) / cosine(leanRadians)),
    ];

/** A face of a box, named from the object's front, +z. */
export type BoxFace = "front" | "back" | "left" | "right" | "top" | "bottom";

/** What `createMeshBuilder` returns. */
export type MeshBuilder = ReturnType<typeof createMeshBuilder>;

/** The triangles in `parts`, for a builder's budget. */
export const countTriangles = (
    parts: readonly { geometry: BufferGeometry }[],
) =>
    parts.reduce(
        (sum, { geometry }) =>
            sum + geometry.getAttribute("position").count / 3,
        0,
    );

/** What `measureFooting` samples: a `width` by `depth` footprint
 *  centred `centreX` to the right of the object's origin and `centreZ`
 *  in front of it. */
export interface FootingOptions {
    width: number;
    depth: number;
    centreX?: number;
    centreZ?: number;
    readGroundHeight: (x: number, z: number) => number;
}

/** The lowest ground under a footprint, and never above the origin's:
 *  sampled every half metre and at the edges, so a one-cell pit or a
 *  terrace's edge inside the footprint counts as well as its corners. */
export function measureFooting(options: FootingOptions) {
    return Math.min(0, measureGroundRange(options).lowest);
}

/** The lowest and the highest ground under a footprint, sampled every
 *  half metre and at its edges. */
export function measureGroundRange({
    width,
    depth,
    centreX = 0,
    centreZ = 0,
    readGroundHeight,
}: FootingOptions) {
    const along = (size: number) => {
        const steps = Math.max(1, Math.ceil(size / 0.5));
        return Array.from(
            { length: steps + 1 },
            (_, index) => -size / 2 + (size * index) / steps,
        );
    };
    let lowest = Infinity;
    let highest = -Infinity;
    for (const x of along(width))
        for (const z of along(depth)) {
            const ground = readGroundHeight(centreX + x, centreZ + z);
            lowest = Math.min(lowest, ground);
            highest = Math.max(highest, ground);
        }
    return { lowest, highest };
}

/** Bounds from their least and greatest corners, as a build returns them;
 *  each corner may be any number of boxes' joined. */
export function measureBoundsBetween(
    ...boxes: readonly { min: readonly number[]; max: readonly number[] }[]
) {
    const min = [0, 1, 2].map((axis) =>
        Math.min(...boxes.map((box) => box.min[axis])),
    );
    const max = [0, 1, 2].map((axis) =>
        Math.max(...boxes.map((box) => box.max[axis])),
    );
    return {
        size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as const,
        offset: [
            (max[0] + min[0]) / 2,
            (max[1] + min[1]) / 2,
            (max[2] + min[2]) / 2,
        ] as const,
    };
}

/** Where a fixture hung on a wall is mounted: `mountHeight` over the ground
 *  0.6 m in front of the wall, which stands behind the object's origin. */
export const measureWallMount = (
    readGroundHeight: (x: number, z: number) => number,
    mountHeight: number,
) => readGroundHeight(0, 0.6) + mountHeight;

/** A part of an object's mesh: a geometry and the texture it wears. */
export interface TexturedPart {
    texture: PixelTexture;
    geometry: BufferGeometry;
}

/** One geometry per texture from `parts`, each texture's merged and the
 *  pieces disposed, so an object built of several builders' parts draws
 *  once per texture. */
export function mergeByTexture(parts: readonly TexturedPart[]): TexturedPart[] {
    const byTexture = new Map<PixelTexture, BufferGeometry[]>();
    for (const { texture, geometry } of parts)
        byTexture.set(texture, [...(byTexture.get(texture) ?? []), geometry]);
    return [...byTexture].map(([texture, geometries]) => {
        if (geometries.length === 1)
            return { texture, geometry: geometries[0] };
        const geometry = mergeGeometries(geometries);
        for (const each of geometries) each.dispose();
        return { texture, geometry };
    });
}
