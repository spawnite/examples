import { dinghyHull, dinghyTravel } from "../../arena/coast";
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    Matrix3,
    Matrix4,
    Mesh,
    type Object3D,
    Quaternion,
    Vector3,
} from "three";
import models from "../../models.json";
import {
    Fixture,
    gatherFixtures,
    lampFace,
    type LitFace,
} from "../light/glowRule";
import type { VenueLight } from "./groundMap";
import type { LightPool } from "./venueLayout";

//  The venue kit's meshes as plain geometry the fair merges: float corners
//  placed in the world, a colour, and how each corner moves. The vertex
//  shaders do all the moving, from the game's clock, so no script runs a
//  frame.

type Model = keyof typeof models;
/** A model that has a Low form beside it. */
type Paired = {
    [Key in Model]: `${Key}-low` extends Model ? Key : never;
}[Model];
/** A piece of the kit, by its file's name under `assets/venue/`: one with both
 *  forms, or the Low form alone for what always stands far off. */
export type VenuePiece = Paired | `${Paired}-low`;

/** The file a piece draws from: its Low form on Low. */
export function readPiecePath(piece: VenuePiece, low: boolean) {
    const isLow = (name: VenuePiece): name is `${Paired}-low` =>
        name.endsWith("-low");
    return models[low && !isLow(piece) ? (`${piece}-low` as const) : piece]
        .path;
}

/** A placement's turn, place and size, as a matrix. */
export function readPlacementMatrix(
    {
        x,
        z,
        turn,
        size = 1,
    }: { x: number; z: number; turn: number; size?: number },
    y = 0,
    scale = 1,
) {
    return new Matrix4().compose(
        new Vector3(x, y, z),
        new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            (turn * Math.PI) / 180,
        ),
        new Vector3().setScalar(scale * size),
    );
}

/** The pieces' materials, by the name the kit gives each. */
export type KitMaterial = "matte" | "glow" | "leaf";

/** How a whole piece moves on the water: metres it bobs, and metres each
 *  way along x it sails, and where in both it starts. */
export interface Drift {
    bob: number;
    sail: number;
    phase: number;
}

export const still: Drift = { bob: 0, sail: 0, phase: 0 };

interface KitMesh {
    mesh: Mesh;
    matrix: Matrix4;
    material: KitMaterial;
}

/** The meshes under `root`, each with its matrix from the root, leaving out
 *  the subtrees under `skip`. */
export function readMeshes(root: Object3D, skip: readonly Object3D[] = []) {
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert();
    const found: KitMesh[] = [];
    const visit = (node: Object3D) => {
        if (skip.includes(node)) return;
        if (node instanceof Mesh && !Array.isArray(node.material))
            found.push({
                mesh: node,
                matrix: inverse.clone().multiply(node.matrixWorld),
                material: node.material.name as KitMaterial,
            });
        for (const child of node.children) visit(child);
    };
    visit(root);
    return found;
}

/** A mesh as plain float corners placed by `matrix`, with the kit's colour
 *  times `tint` and, as `drift`, metres of sway, bob and sail and a phase. */
export function readPlain(
    geometry: BufferGeometry,
    matrix: Matrix4,
    drift: Drift = still,
    tint: readonly [number, number, number] = [1, 1, 1],
) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const color = geometry.getAttribute("color");
    const count = position.count;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3).fill(1);
    const moves = new Float32Array(count * 4);
    const turn = new Matrix3().getNormalMatrix(matrix);
    const at = new Vector3();
    //  Written field by field rather than by `toArray`, which every kind of
    //  array in the app passes through.
    for (let i = 0; i < count; i++) {
        at.fromBufferAttribute(position, i).applyMatrix4(matrix);
        positions[i * 3] = at.x;
        positions[i * 3 + 1] = at.y;
        positions[i * 3 + 2] = at.z;
        if (normal) {
            at.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
            normals[i * 3] = at.x;
            normals[i * 3 + 1] = at.y;
            normals[i * 3 + 2] = at.z;
        }
        if (color) {
            colors[i * 3] = color.getX(i) * tint[0];
            colors[i * 3 + 1] = color.getY(i) * tint[1];
            colors[i * 3 + 2] = color.getZ(i) * tint[2];
        }
        //  The kit keeps the wind's reach in the colour's alpha.
        moves[i * 4] =
            color?.itemSize === 4 ? Math.max(1 - color.getW(i), 0) : 0;
        moves[i * 4 + 1] = drift.bob;
        moves[i * 4 + 2] = drift.sail;
        moves[i * 4 + 3] = drift.phase;
    }
    const plain = new BufferGeometry();
    plain.setAttribute("position", new BufferAttribute(positions, 3));
    plain.setAttribute("normal", new BufferAttribute(normals, 3));
    plain.setAttribute("color", new BufferAttribute(colors, 3));
    plain.setAttribute("drift", new BufferAttribute(moves, 4));
    //  Every part indexed alike, so the parts merge.
    const index = geometry.getIndex();
    let order: Uint32Array;
    if (index) order = new Uint32Array(index.array);
    else {
        order = new Uint32Array(count);
        for (let corner = 0; corner < count; corner++) order[corner] = corner;
    }
    plain.setIndex(new BufferAttribute(order, 1));
    return plain;
}

/** The dinghies share a two-sided draw with the leaves. Use the
 * waterline's own curve for the hull and the contact in the water. */
export function buildDinghy(
    x: number,
    y: number,
    z: number,
    size: number,
    accent: string,
) {
    const points: number[] = [];
    const colors: number[] = [];
    const normals: number[] = [];
    const tint = new Color();
    type Point = [number, number, number];
    function corner(at: Point, normal: Point, color: string) {
        points.push(...at);
        normals.push(...normal);
        tint.set(color);
        colors.push(tint.r, tint.g, tint.b);
    }
    const { halfLength, halfWidth, taper } = dinghyHull;
    // Each change of paint keeps the same normal on both sides.
    const station = (u: number, side: number) => {
        const beam = halfWidth * (1 - taper * u - (1 - taper) * u ** 2);
        const high = 0.86 + 0.82 * u ** 4 + 0.18 * u;
        const normal: Point = [
            ((taper + 2 * (1 - taper) * u) * halfWidth) / halfLength,
            -0.23,
            side,
        ];
        const point = (h: number): Point => [
            // Rake the stem out above the waterline. Leave the immersed
            // section on the curve the water uses for contact and foam.
            halfLength * u + Math.max(h, 0) * u ** 5 * (u > 0 ? 0.52 : 0.24),
            h,
            side * beam * (1 + 0.23 * h),
        ];
        return {
            normal,
            row: [
                point(-0.55),
                point(0.14),
                point(high - 0.19),
                point(high),
            ] as const,
        };
    };
    const bands = ["#152d51", "#fff3d9", accent] as const;
    function plank(
        a: ReturnType<typeof station>,
        b: ReturnType<typeof station>,
        stern = false,
    ) {
        const left: Point = stern ? [-1, 0, 0] : a.normal;
        const right: Point = stern ? left : b.normal;
        for (const [lo, hi] of [
            [0, 1],
            [1, 2],
            [2, 3],
        ] as const) {
            const paint = bands[lo];
            corner(a.row[lo], left, paint);
            corner(b.row[lo], right, paint);
            corner(b.row[hi], right, paint);
            corner(a.row[lo], left, paint);
            corner(b.row[hi], right, paint);
            corner(a.row[hi], left, paint);
        }
    }
    const aft = -1;
    plank(station(aft, -1), station(aft, 1), true);
    for (let i = 0; i < 10; i++) {
        const a = aft + i * 0.2;
        const b = a + 0.2;
        for (const side of [-1, 1]) {
            const left = station(a, side);
            const right = station(b, side);
            plank(left, right);
            const p = left.row[3],
                q = right.row[3];
            const m: Point = [p[0], p[1], 0],
                n: Point = [q[0], q[1], 0];
            for (const at of [p, q, m, q, m, n])
                corner(at, [0, 1, 0], "#ab6339");
        }
    }
    // The low sun passes through the taut cloth. Light both faces
    // from the seaward normal, turning it across the belly of the sail.
    function sail(start: number, span: number, foot: number, top: number) {
        const point = (u: number, t: number): Point => [
            start + span * u * (1 - t),
            foot + (top - foot) * t + (1 - t) * u * 0.42,
            0.65 * Math.sin(Math.PI * u) * (1 - t),
        ];
        const normal = (u: number): Point => [
            (0.65 * Math.PI * Math.cos(Math.PI * u)) / span,
            0.04,
            -1,
        ];
        for (let i = 0; i < 6; i++) {
            const a = i / 6,
                b = (i + 1) / 6;
            const paint = i === 5 || (span < 0 && i === 4) ? accent : "#fff3d5";
            corner(point(a, 0), normal(a), paint);
            corner(point(b, 0), normal(b), paint);
            corner(point(0, 1), normal(0.5), paint);
        }
    }
    sail(-0.045, -3.64, 2.5, 12.8);
    sail(0.04, 3.62, 2.09, 11.3);
    const spar = (a: Point, b: Point) => {
        const [ax, ay, az] = a,
            [bx, by, bz] = b;
        const c: Point = [ax + 0.105, ay, az],
            d: Point = [bx + 0.105, by, bz];
        for (const at of [a, b, c, b, c, d]) corner(at, [0, 0, 1], "#422a29");
    };
    spar([-0.06, 0.84, 0], [-0.06, 13.1, 0]);
    spar([3.6, 2.52, 0], station(1, 1).row[3]);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    const matrix = new Matrix4()
        .makeScale(size, size, size)
        .setPosition(x, y, z);
    const boat = readPlain(geometry, matrix, {
        bob: 0.23,
        phase: x,
        sail: dinghyTravel,
    });
    geometry.dispose();
    return boat;
}

/** Sets one value on every corner of `geometry` as the attribute `name`. */
export function fillAttribute(
    geometry: BufferGeometry,
    name: string,
    value: readonly number[],
) {
    const count = geometry.getAttribute("position").count;
    const data = new Float32Array(count * value.length);
    for (let i = 0; i < count; i++) data.set(value, i * value.length);
    geometry.setAttribute(name, new BufferAttribute(data, value.length));
    return geometry;
}

/** A light of the fair with how it moves, and whether it is a small lamp
 *  rather than a lit window. */
export interface FairLight extends VenueLight {
    isLamp: boolean;
    drift: Drift;
}

/** What a piece's lit fixtures are: the kind of one of lamp-sized faces
 *  and of a larger one, and, for a piece whose kit lays marks, the kind of
 *  the fixture they mark. */
export interface FixtureClass {
    lamp: Fixture;
    window: Fixture;
    marks?: Fixture;
}

const byArea: FixtureClass = { lamp: Fixture.Lamp, window: Fixture.Window };
/** Lit faces without a halo or streak of their own. A ride may still
 *  mark individual bulbs on its trim. */
export const litTrim: FixtureClass = {
    lamp: Fixture.Trim,
    window: Fixture.Trim,
};
//  Everything afloat: its lamps and its cabins keep a boat's short streak.
const ship: FixtureClass = {
    lamp: Fixture.ShipLamp,
    window: Fixture.ShipWindow,
};
//  The breakwater's heads are lamps whose faces are a window's size.
const harbour: FixtureClass = {
    lamp: Fixture.HarbourLamp,
    window: Fixture.HarbourLamp,
};
const uplight: FixtureClass = {
    lamp: Fixture.Uplight,
    window: Fixture.Uplight,
};

/** Every piece's fixtures, declared, so a new piece has none until it is
 *  given a row. */
const fixtureClasses: Readonly<Record<Paired, FixtureClass>> = {
    "beach-bar": byArea,
    "beach-huts": byArea,
    "bench-lamp": byArea,
    boardrack: byArea,
    "boat-fish": ship,
    "boat-sail": ship,
    "boat-yacht": ship,
    buoy: ship,
    chapel: byArea,
    club: byArea,
    coaster: { ...byArea, marks: Fixture.Bulb },
    "corner-screen": byArea,
    ferry: ship,
    fountain: byArea,
    grand: byArea,
    grove: byArea,
    "hotel-slab": byArea,
    lighthouse: { ...byArea, marks: Fixture.Lamp },
    liner: ship,
    lookout: byArea,
    mole: harbour,
    "net-court": byArea,
    palace: byArea,
    "palm-coconut": byArea,
    "palm-clump": byArea,
    "palm-lean": byArea,
    "palm-ring": byArea,
    "palm-royal": byArea,
    "palm-tall": byArea,
    "park-gate": byArea,
    pier: { ...byArea, marks: Fixture.Bulb },
    pine: byArea,
    planter: byArea,
    "promenade-a": byArea,
    "promenade-b": byArea,
    "range-bluff": byArea,
    "range-cape": byArea,
    "rim-banner-blue": byArea,
    "rim-banner-orange": byArea,
    "road-car": byArea,
    "row-arcade": byArea,
    "row-houses": byArea,
    "sea-rock": byArea,
    stalls: byArea,
    "swing-ride": byArea,
    "terrace-a": byArea,
    "terrace-b": byArea,
    "terrace-c": byArea,
    umbrella: byArea,
    uplight: uplight,
    "villa-a": byArea,
    "villa-b": byArea,
};

/** What the lit fixtures of `piece`, in either form, are. */
export function readFixtureClass(piece: VenuePiece): FixtureClass {
    return fixtureClasses[piece.replace(/-low$/, "") as Paired];
}

/** The lit faces of a glow geometry, each with its light, the mean of its
 *  corners', since a window is brightest at its lamp. */
export function readLitFaces(geometry: BufferGeometry): LitFace[] {
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const index = geometry.getIndex();
    if (!index) return [];
    const faces: LitFace[] = [];
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < index.count; i += 3) {
        const first = index.getX(i);
        const second = index.getX(i + 1);
        const third = index.getX(i + 2);
        a.fromBufferAttribute(position, first);
        b.fromBufferAttribute(position, second);
        c.fromBufferAttribute(position, third);
        //  Read before the area's sums move b and c.
        const points = [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z];
        const area = b.sub(a).cross(c.sub(a)).length() / 2;
        const tint = [
            color.getX(first) / 3 +
                color.getX(second) / 3 +
                color.getX(third) / 3,
            color.getY(first) / 3 +
                color.getY(second) / 3 +
                color.getY(third) / 3,
            color.getZ(first) / 3 +
                color.getZ(second) / 3 +
                color.getZ(third) / 3,
        ];
        faces.push({ corners: points, area, tint });
    }
    return faces;
}

/** The club's high veranda and square lantern have deep, unlit returns
 * in the day kit. Let the windows warm the plaster most at the eaves.
 * Use the placed copy so this never changes the colours at home. */
export function lightClub(geometry: BufferGeometry, ground: number) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const color = geometry.getAttribute("color");
    for (let i = 0; i < position.count; i++) {
        const y = position.getY(i) - ground;
        const gap = Math.min(
            Math.abs(y - 5),
            Math.abs(y - 10.1),
            Math.abs(y - 14.8),
        );
        const spill =
            Math.max(0, 1 - gap / 2) * (1 - Math.max(0, normal.getY(i)));
        const wall = 1 - Math.abs(normal.getY(i));
        const fill =
            0.012 + 0.008 * wall + 0.024 * Math.max(0, -normal.getY(i));
        color.setXYZ(
            i,
            color.getX(i) * 1.02 + fill + 0.043 * spill,
            color.getY(i) * 1.1 + fill + 0.022 * spill,
            color.getZ(i) * 1.28 + fill * 1.5 + 0.013 * spill,
        );
    }
}

/** Each lit pane keeps its own gradient. Use its triangles a second time
 * just behind the glass for the timber trim the Low kit leaves out. */
export function lightWindows(geometry: BufferGeometry, low: boolean) {
    const panes = gatherFixtures(readLitFaces(geometry)).filter(
        ({ isLamp }) => !isLamp,
    );
    const trim = low
        ? keepTriangles(
              geometry,
              panes.flatMap(({ faces }) => faces),
          )
        : undefined;
    const color = geometry.getAttribute("color");
    const holes = geometry.getIndex();
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    if (!holes) throw new Error("The club needs indexed window panes");
    for (const pane of panes) {
        const vertices = new Set(
            pane.faces.flatMap((face) =>
                [0, 1, 2].map((i) => holes.getX(3 * face + i)),
            ),
        );
        for (const i of vertices) {
            color.setXYZ(
                i,
                Math.min(0.57, 0.072 + color.getX(i) * 2.5),
                Math.min(0.3, 0.037 + color.getY(i) * 2.8),
                Math.min(0.14, 0.022 + color.getZ(i) * 3.2),
            );
            if (!trim) continue;
            trim.getAttribute("color").setXYZ(i, 0.28, 0.2, 0.13);
            const x = position.getX(i),
                y = position.getY(i),
                z = position.getZ(i);
            trim.getAttribute("position").setXYZ(
                i,
                x + (x - pane.x) * 0.09 - normal.getX(i) * 0.015,
                y + (y - pane.y) * 0.12,
                z + (z - pane.z) * 0.09 - normal.getZ(i) * 0.015,
            );
        }
    }
    return trim;
}

/** The lights a glow geometry casts on the walls and the ground: its faces
 *  gathered into cells `cell` metres wide, lamps and windows apart, so a
 *  long lit front lights along its length. Its glows in the air and on the
 *  sea are its fixtures', which `gatherFixtures` reads. */
export function readLights(
    geometry: BufferGeometry,
    cell: number,
    drift: Drift = still,
): FairLight[] {
    return readFaceLights(readLitFaces(geometry), cell, drift);
}

/** `readLights` from the lit faces `readLitFaces` already read, so one read
 *  serves a piece's lights and its glows. */
export function readFaceLights(
    faces: readonly LitFace[],
    cell: number,
    drift: Drift = still,
): FairLight[] {
    const cells = new Map<
        string,
        { sum: number[]; area: number; isLamp: boolean }
    >();
    for (const { corners, area, tint } of faces) {
        if (area === 0) continue;
        const x = readFaceMiddle(corners, 0);
        const y = readFaceMiddle(corners, 1);
        const z = readFaceMiddle(corners, 2);
        const isLamp = area < lampFace;
        const key = `${isLamp}:${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
        let found = cells.get(key);
        if (!found) {
            found = { sum: [0, 0, 0, 0, 0, 0], area: 0, isLamp };
            cells.set(key, found);
        }
        found.area += area;
        const { sum } = found;
        sum[0] = (sum[0] ?? 0) + x * area;
        sum[1] = (sum[1] ?? 0) + y * area;
        sum[2] = (sum[2] ?? 0) + z * area;
        sum[3] = (sum[3] ?? 0) + (tint[0] ?? 0) * area;
        sum[4] = (sum[4] ?? 0) + (tint[1] ?? 0) * area;
        sum[5] = (sum[5] ?? 0) + (tint[2] ?? 0) * area;
    }
    return [...cells.values()].map(({ sum, area, isLamp }) => {
        const [x = 0, y = 0, z = 0, r = 0, g = 0, blue = 0] = sum.map(
            (v) => v / area,
        );
        return { x, y, z, color: [r, g, blue] as const, area, isLamp, drift };
    });
}

/** The mean of a face's three corners along `axis`: 0 for x, 1 for y and 2
 *  for z. */
function readFaceMiddle(corners: readonly number[], axis: number) {
    return (
        ((corners[axis] ?? 0) +
            (corners[axis + 3] ?? 0) +
            (corners[axis + 6] ?? 0)) /
        3
    );
}

/** A soft glow in the air: its half width, metres, and, on the wheel, how it
 *  goes round `x`, `y`, `z` as `orbit`: metres out, the angle it starts at, the
 *  angle the wheel stands at about the upright and its radians a second. */
export interface Halo {
    x: number;
    y: number;
    z: number;
    color: readonly number[];
    size: number;
    drift: Drift;
    orbit?: readonly [number, number, number, number];
}

/** The glows a piece's node "halos" marks: one to a triangle, whose corners
 *  stand the glow's half width from its middle. */
export function readHalos(
    geometry: BufferGeometry,
    drift: Drift = still,
): Halo[] {
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const index = geometry.getIndex();
    const halos: Halo[] = [];
    const corner = new Vector3();
    const middle = new Vector3();
    for (let i = 0; i < (index?.count ?? 0); i += 3) {
        const corners = [0, 1, 2].map((k) => index?.getX(i + k) ?? 0);
        middle.set(0, 0, 0);
        for (const at of corners)
            middle.add(corner.fromBufferAttribute(position, at));
        middle.divideScalar(3);
        const [first = 0] = corners;
        halos.push({
            x: middle.x,
            y: middle.y,
            z: middle.z,
            color: [color.getX(first), color.getY(first), color.getZ(first)],
            size: corner
                .fromBufferAttribute(position, first)
                .distanceTo(middle),
            drift,
        });
    }
    return halos;
}

/** Metres a lamp or a lit window reaches on the walls and decks round it. */
const warmReach = 8;
/** The broad pools' light: low tungsten. */
export const poolColor = [1, 0.6, 0.3] as const;
/** The light a matte corner takes where no lamp is near, which the lamps'
 *  share is laid over. */
const coolLight = [0.5, 0.48, 0.72] as const;

/** Metres past its reach a light or a pool is still kept for a cell, so
 *  rounding never drops one that reaches a corner of it. */
const warmMargin = 0.01;
/** Cells along one axis that a number key tells apart. */
const keySpan = 2 ** 20;

/** The lights that can reach a cell, packed six numbers each as `warmCorners`
 *  reads them, and the pools that can. */
interface WarmNeighbours {
    lights: Float64Array;
    pools: readonly LightPool[];
}

/** A cell's key, a number inside `keySpan` and text past it. */
function readCellKey(column: number, row: number): number | string {
    return Math.abs(column) < keySpan && Math.abs(row) < keySpan
        ? column * keySpan * 2 + row
        : `${column}:${row}`;
}

/** A square on the ground: its least corner's x and z, and its width,
 *  metres. */
interface GroundSquare {
    x: number;
    z: number;
    size: number;
}

/** The square of the metres along the ground from `x`, `z` to the nearest
 *  point of `square`. */
function measureSquaredDistance(x: number, z: number, square: GroundSquare) {
    const across = Math.max(square.x - x, x - (square.x + square.size), 0);
    const along = Math.max(square.z - z, z - (square.z + square.size), 0);
    return across * across + along * along;
}

/** Whether a light or a pool `square` square metres along the ground from a
 *  cell stands past `reach` metres, and the margin, from every corner in it. */
function isOutOfReach(square: number, reach: number) {
    return square >= (reach + warmMargin) ** 2;
}

/** Lays the `lights` and the broad `pools` on the corners of `geometries`, in
 *  their colours: what stands near a lamp and faces it is lit warm, and what
 *  faces away stays cool. */
export function* warmCorners(
    geometries: readonly BufferGeometry[],
    lights: readonly FairLight[],
    pools: readonly LightPool[],
) {
    const cells = new Map<string, FairLight[]>();
    for (const light of lights) {
        if (light.drift !== still) continue;
        const cell = `${Math.floor(light.x / warmReach)}:${Math.floor(light.z / warmReach)}`;
        const found = cells.get(cell);
        if (found) found.push(light);
        else cells.set(cell, [light]);
    }
    //  The lights and pools that can reach a cell: one build of it serves
    //  every corner in the cell, of which the kit has hundreds of thousands.
    //  What lies past a light's reach from the whole cell is left out, in the
    //  order the rest is summed, so each corner sums the same lights.
    const nearby = new Map<number | string, WarmNeighbours>();
    const readNear = (column: number, row: number) => {
        const key = readCellKey(column, row);
        const found = nearby.get(key);
        if (found) return found;
        const cell: GroundSquare = {
            x: column * warmReach,
            z: row * warmReach,
            size: warmReach,
        };
        const near = [-1, 0, 1]
            .flatMap((x) =>
                [-1, 0, 1].flatMap(
                    (z) => cells.get(`${column + x}:${row + z}`) ?? [],
                ),
            )
            .filter(
                ({ x, z }) =>
                    !isOutOfReach(
                        measureSquaredDistance(x, z, cell),
                        warmReach,
                    ),
            );
        const packed = new Float64Array(near.length * 6);
        near.forEach(({ x, y, z, color, area }, index) => {
            const gain = 0.25 + Math.min(area, 2.5) * 0.55;
            packed.set(
                [x, y, z, color[0] * gain, color[1] * gain, color[2] * gain],
                index * 6,
            );
        });
        const made: WarmNeighbours = {
            lights: packed,
            pools: pools.filter(
                (pool) =>
                    !isOutOfReach(
                        measureSquaredDistance(pool.x, pool.z, cell),
                        pool.reach,
                    ),
            ),
        };
        nearby.set(key, made);
        return made;
    };
    for (const geometry of geometries) {
        yield;
        const position = geometry.getAttribute("position").array;
        const normal = geometry.getAttribute("normal").array;
        const color = geometry.getAttribute("color").array;
        for (let i = 0; i < position.length; i += 3) {
            const x = position[i] ?? 0;
            const y = position[i + 1] ?? 0;
            const z = position[i + 2] ?? 0;
            const nx = normal[i] ?? 0;
            const ny = normal[i + 1] ?? 0;
            const nz = normal[i + 2] ?? 0;
            const neighbours = readNear(
                Math.floor(x / warmReach),
                Math.floor(z / warmReach),
            );
            const near = neighbours.lights;
            let red = 0;
            let green = 0;
            let blue = 0;
            for (let k = 0; k < near.length; k += 6) {
                const dx = (near[k] ?? 0) - x;
                const dy = (near[k + 1] ?? 0) - y;
                const dz = (near[k + 2] ?? 0) - z;
                const square = dx * dx + dy * dy + dz * dz;
                if (square >= warmReach * warmReach) continue;
                const away = Math.sqrt(square);
                const facing = Math.max(
                    (dx * nx + dy * ny + dz * nz) / (away + 0.01),
                    0,
                );
                const share =
                    ((1 - square / (warmReach * warmReach)) ** 2 *
                        (facing * 0.85 + 0.15)) /
                    (1 + away * 0.35);
                red += share * (near[k + 3] ?? 0);
                green += share * (near[k + 4] ?? 0);
                blue += share * (near[k + 5] ?? 0);
            }
            for (const pool of neighbours.pools) {
                const dx = pool.x - x;
                const dy = pool.y - y;
                const dz = pool.z - z;
                const away = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (away >= pool.reach) continue;
                const facing = dx * nx + dy * ny + dz * nz;
                const share =
                    (1 - (away / pool.reach) ** 2) ** 2 *
                    Math.max(facing / (away + 0.01), 0) *
                    pool.gain;
                red += share * poolColor[0];
                green += share * poolColor[1];
                blue += share * poolColor[2];
            }
            color[i] = (color[i] ?? 0) * warm(red, coolLight[0]);
            color[i + 1] = (color[i + 1] ?? 0) * warm(green, coolLight[1]);
            color[i + 2] = (color[i + 2] ?? 0) * warm(blue, coolLight[2]);
        }
    }
}

/** What a corner's colour is multiplied by for the lamps' light on it, in one
 *  channel over its cool light. Many lamps close together level off. */
function warm(light: number, cool: number) {
    return 1 + ((light / (1 + light * 0.95)) * 1.2) / cool;
}

/** What of a matte geometry shades the ground at `ground`: its triangles'
 *  corners up to 16 m over it, x, the height over it and z by turns. */
export function readFeet(
    geometry: BufferGeometry,
    ground: number,
    into: number[],
) {
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex();
    if (!index) return;
    for (let i = 0; i < index.count; i += 3) {
        const first = index.getX(i);
        const second = index.getX(i + 1);
        const third = index.getX(i + 2);
        if (
            Math.min(
                position.getY(first),
                position.getY(second),
                position.getY(third),
            ) >
            ground + 16
        )
            continue;
        into.push(
            position.getX(first),
            position.getY(first) - ground,
            position.getZ(first),
            position.getX(second),
            position.getY(second) - ground,
            position.getZ(second),
            position.getX(third),
            position.getY(third) - ground,
            position.getZ(third),
        );
    }
}

/** A quad for each of `count`, its corners from -1 to 1 along x and y, and the
 *  attributes `write` gives each. The vertex shader places its corners. */
export function buildQuads(
    count: number,
    attributes: Record<
        string,
        { size: number; read: (i: number) => readonly number[] }
    >,
) {
    const geometry = new BufferGeometry();
    const corners: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < count; i++) {
        corners.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0);
        const at = i * 4;
        index.push(at, at + 1, at + 2, at, at + 2, at + 3);
    }
    geometry.setAttribute("position", new Float32BufferAttribute(corners, 3));
    for (const [name, { size, read }] of Object.entries(attributes)) {
        const data = new Float32Array(count * 4 * size);
        for (let i = 0; i < count; i++) {
            const value = read(i);
            for (let k = 0; k < 4; k++) data.set(value, (i * 4 + k) * size);
        }
        geometry.setAttribute(name, new BufferAttribute(data, size));
    }
    geometry.setIndex(index);
    return geometry;
}

/** Whether `geometry` holds a triangle to draw: a group's lamps can come
 *  out empty, such as inland windows with no streak on the sea, and an
 *  empty mesh still costs a draw. */
export function hasTriangles(geometry: BufferGeometry) {
    const corners =
        geometry.index?.count ?? geometry.getAttribute("position")?.count ?? 0;
    return corners >= 3;
}

/** `geometry` with only the triangles `triangles` names, by their order in
 *  its index. */
export function keepTriangles(
    geometry: BufferGeometry,
    triangles: readonly number[],
) {
    const index = geometry.getIndex();
    const kept = new BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
        kept.setAttribute(name, attribute.clone());
    kept.setIndex(
        new BufferAttribute(
            Uint32Array.from(
                triangles.flatMap((triangle) =>
                    [0, 1, 2].map((k) => index?.getX(triangle * 3 + k) ?? 0),
                ),
            ),
            1,
        ),
    );
    return kept;
}

/** The lit face a light with no piece round it is drawn as: a square of
 *  1 m² on its point, turned toward the court, in its own light. */
export function buildLightFace({
    x,
    y,
    z,
    color,
}: {
    x: number;
    y: number;
    z: number;
    color: readonly number[];
}) {
    const toward = new Vector3(-x, 0, -z).normalize();
    const side = new Vector3().crossVectors(toward, new Vector3(0, 1, 0));
    const reach = Math.SQRT1_2;
    const middle = new Vector3(x, y, z);
    const corners = [
        middle.clone().addScaledVector(new Vector3(0, 1, 0), reach),
        middle.clone().addScaledVector(side, reach),
        middle.clone().addScaledVector(new Vector3(0, 1, 0), -reach),
        middle.clone().addScaledVector(side, -reach),
    ];
    const face = new BufferGeometry();
    face.setAttribute(
        "position",
        new Float32BufferAttribute(
            corners.flatMap((corner) => corner.toArray()),
            3,
        ),
    );
    face.setAttribute(
        "normal",
        new Float32BufferAttribute(
            corners.flatMap(() => toward.toArray()),
            3,
        ),
    );
    face.setAttribute(
        "color",
        new Float32BufferAttribute(
            corners.flatMap(() => [...color].slice(0, 3)),
            3,
        ),
    );
    face.setIndex([0, 1, 2, 0, 2, 3]);
    const plain = readPlain(face, new Matrix4());
    face.dispose();
    return plain;
}
