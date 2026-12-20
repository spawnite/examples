import {
    box,
    flight,
    measureLength,
    type EulerAngles,
    type FlightSurface,
} from "@spawnite/engine/core";
import { Euler, Quaternion, Vector3 } from "three";
import { Side } from "../rules/sides";
import type { Tuning } from "../tuning/defaults";
import {
    measureCoreReach,
    readCoreShape,
    readFacetNormals,
    readToeNormals,
    type FacetChords,
    type Vec,
} from "./facets";
import {
    buildArenaSurface,
    makeSurfaceHit,
    measureShell,
    readCurveRadius,
} from "./surface";

//  The arena's numbers to every box it is made of, in one pure function, so
//  what a car drives against and what the ball bounces off are the same
//  boxes. The origin is the floor's centre under the net wall, +x towards
//  the blue side and +y up, the floor's top at y = 0.

/** The numbers the arena is built from: the Arena group's sliders. */
export interface ArenaNumbers {
    /** The floor along x, metres, both halves. */
    length: number;
    /** The floor along z, metres. */
    width: number;
    /** The net wall's top above the floor. */
    netHeight: number;
    /** The roof's underside above the floor. */
    roofHeight: number;
    /** How far each 45° corner wall cuts into both walls it joins, 0 for
     *  square corners. */
    cornerCut: number;
    /** How wide each 45° face along a wall's top edge is, 0 for square top
     *  edges. */
    topEdge: number;
    /** How thick the net wall and the car barrier above it are. */
    netThickness: number;
    /** The radius every edge of the court is rounded by, 0 for the flat
     *  court: the raw slider, which `readCurveRadius` clamps. */
    curveRadius: number;
}

/** The arena's numbers as `tuning` holds them. */
export function readArenaNumbers(tuning: Readonly<Tuning>): ArenaNumbers {
    return {
        length: tuning.arenaLength,
        width: tuning.arenaWidth,
        netHeight: tuning.netHeight,
        roofHeight: tuning.roofHeight,
        cornerCut: tuning.cornerCut,
        topEdge: tuning.topEdge,
        netThickness: tuning.netThickness,
        curveRadius: tuning.curveRadius,
    };
}

/** What a box of the arena is. */
export enum ArenaPart {
    /** The floor the cars drive on, both halves in one box. */
    Floor = "floor",
    /** An end wall, across x, or a side wall, across z. */
    Wall = "wall",
    /** A 45° wall cutting a vertical corner. */
    Corner = "corner",
    /** A 45° face along a wall's top edge. */
    TopEdge = "top-edge",
    Roof = "roof",
    /** The see-through wall that splits the floor, up to `netHeight`. */
    NetWall = "net-wall",
    /** Above the net wall to the roof, for the cars alone. */
    CarBarrier = "car-barrier",
    /** One half's whole floor, which the ball lands on and scores on. */
    HalfFloor = "half-floor",
    /** One flat plane of the curved court the ball bounces off: a face of
     *  the rounded shell, or one step of a curve. */
    Facet = "facet",
}

type Triple = readonly [x: number, y: number, z: number];

/** A box's turn as a quaternion, x, y, z and w. */
export type BoxTurn = readonly [x: number, y: number, z: number, w: number];

/** One box of the arena, in world space. */
export interface ArenaBox {
    part: ArenaPart;
    /** Full extents, metres. */
    size: Triple;
    /** The centre. */
    position: Triple;
    /** Euler angles in radians, XYZ order, or a quaternion. */
    rotation: EulerAngles | BoxTurn;
    /** The half a half's floor belongs to, null for the rest. */
    side: Side | null;
}

/** Every box of the arena, by what meets it. */
export interface ArenaBoxes {
    /** What the cars meet, as fixed colliders: the floor, the walls, the cut
     *  faces, the roof, the net wall and the car barrier. */
    colliders: readonly ArenaBox[];
    /** What the ball's flight bounces off: the net wall, the walls, the cut
     *  faces and the roof, or on a curved court the net wall and the
     *  curved shell's facets. */
    bounceOff: readonly ArenaBox[];
    /** What the ball's flight lands on: each half's whole floor, orange
     *  then blue. */
    landOn: readonly ArenaBox[];
}

/** How thick the floor, the walls and the roof are, metres: thick enough
 *  that their boxes overlap at every seam. */
export const shellThickness = 2;

const quarterTurn = Math.PI / 4;
const unturned: EulerAngles = [0, 0, 0];

/** Every box of the arena `numbers` describe. */
export function buildArena(numbers: ArenaNumbers): ArenaBoxes {
    const {
        length,
        width,
        netHeight,
        roofHeight,
        cornerCut,
        topEdge,
        netThickness,
    } = numbers;
    const t = shellThickness;
    const halfLength = length / 2;
    const halfWidth = width / 2;
    const span = width + 2 * t;

    const floor = makeBox(
        ArenaPart.Floor,
        [length + 2 * t, t, span],
        [0, -t / 2, 0],
    );
    const roof = makeBox(
        ArenaPart.Roof,
        [length + 2 * t, t, span],
        [0, roofHeight + t / 2, 0],
    );
    //  The walls run from under the floor to over the roof, so no seam
    //  opens at an edge.
    const walls = [
        ...[-1, 1].map((sx) =>
            makeBox(
                ArenaPart.Wall,
                [t, roofHeight + 2 * t, span],
                [sx * (halfLength + t / 2), roofHeight / 2, 0],
            ),
        ),
        ...[-1, 1].map((sz) =>
            makeBox(
                ArenaPart.Wall,
                [length + 2 * t, roofHeight + 2 * t, t],
                [0, roofHeight / 2, sz * (halfWidth + t / 2)],
            ),
        ),
    ];
    const corners = cornerCut <= 0 ? [] : buildCorners(numbers);
    const topEdges = topEdge <= 0 ? [] : buildTopEdges(numbers);
    //  From under the floor to `netHeight`, the full width.
    const netWall = makeBox(
        ArenaPart.NetWall,
        [netThickness, netHeight + t, span],
        [0, (netHeight - t) / 2, 0],
    );
    const carBarrier = makeBox(
        ArenaPart.CarBarrier,
        [netThickness, roofHeight + t - netHeight, span],
        [0, (netHeight + roofHeight + t) / 2, 0],
    );
    const halves = [Side.Orange, Side.Blue].map((side) =>
        buildHalfFloor(numbers, side),
    );
    return {
        colliders: [
            floor,
            ...walls,
            ...corners,
            ...topEdges,
            roof,
            netWall,
            carBarrier,
        ],
        bounceOff:
            readCurveRadius(numbers) > 0
                ? [netWall, ...buildFacets(numbers)]
                : [netWall, ...walls, ...corners, ...topEdges, roof],
        landOn: halves,
    };
}

/** How finely the ball's facets follow a curve: about 23° a step at the
 *  floor's corners, so a foot curve takes four facets, and about 45° above
 *  them. Chords between unit normals, as `readFacetNormals` takes them.
 *  ponytail: ball flight supports box colliders, so facets approximate the curve.
 *  Support for curved surfaces in ball flight would replace the facets. */
export const ballFacetChords: FacetChords = { foot: 0.4, upper: 0.77 };

/** How far the toe planes tilt up from the floor, in radians: 1°. A ball
 *  that comes down past the sand's edge meets one and bounces back toward
 *  the court, as the curve would turn it, and its centre must be about
 *  its radius times half this inside the edge to land. */
export const ballToeAngle = Math.PI / 180;

/** The quaternion that turns +z onto `normal`, at the four decimals a
 *  flight streams a turn at, so the room and every page meet the plane
 *  built from it. */
function turnOnto([x, y, z]: Vec): BoxTurn {
    const round = (value: number) => Math.round(value * 1e4) / 1e4 + 0;
    if (1 + z < 1e-9) return [1, 0, 0, 0];
    const size = Math.sqrt(y * y + x * x + (1 + z) * (1 + z));
    return [round(-y / size), round(x / size), 0, round((1 + z) / size)];
}

/** `value` at the four decimals the flight streams a box at. */
function streamed(value: number) {
    return Math.round(value * 1e4) / 1e4 + 0;
}

/** Where `turn` takes +z, the turn made unit first, as the flight turns a
 *  box. */
function readForward([x, y, z, w]: BoxTurn): Vec {
    const size = Math.sqrt(x * x + y * y + z * z + w * w);
    const qx = x / size;
    const qy = y / size;
    const qz = z / size;
    const qw = w / size;
    return [
        2 * (qw * qy + qz * qx),
        2 * (qz * qy - qw * qx),
        1 - 2 * (qx * qx + qy * qy),
    ];
}

/** One box for each plane of the polytope that holds the curved court
 *  from outside, its inner face on the plane, so the ball's surfaces meet
 *  only along the polytope's own joins and no box ends inside the court.
 *  The floor is left to the halves' floors. */
function buildFacets(numbers: ArenaNumbers): ArenaBox[] {
    const t = shellThickness;
    const surface = buildArenaSurface(numbers);
    const shape = readCoreShape(surface);
    //  Wide enough to cover the whole court from any point of it.
    const span =
        2 * measureLength(numbers.length, numbers.roofHeight, numbers.width);
    const centre: Vec = [0, numbers.roofHeight / 2, 0];
    const facets: ArenaBox[] = [];
    const toes = readToeNormals(shape, ballToeAngle);
    for (const wanted of [
        ...readFacetNormals(shape, ballFacetChords),
        ...toes,
    ]) {
        if (wanted[1] === -1) continue;
        const turn = turnOnto(wanted);
        const normal = readForward(turn);
        //  A toe plane runs through the floor's edge, the rest touch the
        //  curve.
        const lift = toes.includes(wanted) ? -normal[1] : 1;
        const reach = measureCoreReach(shape, normal) + surface.radius * lift;
        const out =
            reach -
            (normal[0] * centre[0] +
                normal[1] * centre[1] +
                normal[2] * centre[2]) +
            t / 2;
        //  The centre at the four decimals the flight streams it at, then
        //  the depth rounded up there, so the streamed inner face never
        //  stands outside its plane: past a toe's edge the toe always meets
        //  the ball first.
        const position: Triple = [
            streamed(centre[0] + normal[0] * out),
            streamed(centre[1] + normal[1] * out),
            streamed(centre[2] + normal[2] * out),
        ];
        const half =
            Math.ceil(
                (normal[0] * position[0] +
                    normal[1] * position[1] +
                    normal[2] * position[2] -
                    reach) *
                    1e4 -
                    1e-6,
            ) / 1e4;
        facets.push(
            makeBox(ArenaPart.Facet, [span, span, 2 * half], position, turn),
        );
    }
    return facets;
}

/** The inner face of one of the ball's facets as a plane: a point is on
 *  the court's side where `normal · point <= reach`. */
export interface FacetPlane {
    normal: Vec;
    reach: number;
}

/** The inner faces of the ball's facets on the curved court, as the
 *  flight meets them: each box's turn and streamed place, so a check
 *  against them keeps off what the ball bounces off. The toes are among
 *  them. None on a flat court. */
export function readBallFacetPlanes(
    numbers: ArenaNumbers,
): readonly FacetPlane[] {
    if (readCurveRadius(numbers) <= 0) return [];
    const key = JSON.stringify(numbers);
    const held = facetPlanes.get(key);
    if (held) return held;
    const planes = buildFacets(numbers).map(({ rotation, position, size }) => {
        const normal = readForward(rotation as BoxTurn);
        return {
            normal,
            reach:
                normal[0] * position[0] +
                normal[1] * position[1] +
                normal[2] * position[2] -
                size[2] / 2,
        };
    });
    //  A few courts at once at most: the room's, and a test's or a tool's.
    if (facetPlanes.size >= 8) facetPlanes.clear();
    facetPlanes.set(key, planes);
    return planes;
}

/** The facet planes of each court read, by its numbers. */
const facetPlanes = new Map<string, readonly FacetPlane[]>();

function makeBox(
    part: ArenaPart,
    size: Triple,
    position: Triple,
    rotation: EulerAngles | BoxTurn = unturned,
    side: Side | null = null,
): ArenaBox {
    return { part, size, position, rotation, side };
}

/** A 45° wall at each vertical corner, its inner face through the points
 *  `cornerCut` in from the corner along both walls. Each box runs past
 *  both ends of its face into the walls. */
function buildCorners({
    length,
    width,
    roofHeight,
    cornerCut,
}: ArenaNumbers): ArenaBox[] {
    const t = shellThickness;
    const corners: ArenaBox[] = [];
    for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
            //  The face's middle, pushed out along its normal by half the
            //  box, so the inner face lies on the cut.
            const push = t / 2 / Math.SQRT2;
            corners.push(
                makeBox(
                    ArenaPart.Corner,
                    [cornerCut * Math.SQRT2 + 2 * t, roofHeight + 2 * t, t],
                    [
                        sx * (length / 2 - cornerCut / 2 + push),
                        roofHeight / 2,
                        sz * (width / 2 - cornerCut / 2 + push),
                    ],
                    //  Turns the box's thickness, its z, onto the face's
                    //  normal, (sx, 0, sz).
                    [0, sx * sz * quarterTurn, 0],
                ),
            );
        }
    return corners;
}

/** A 45° face along each wall's top edge, `topEdge` across, cutting
 *  `topEdge / √2` off the wall and the roof. Each box runs past both
 *  ends of its face into the wall and the roof. */
function buildTopEdges({
    length,
    width,
    roofHeight,
    topEdge,
}: ArenaNumbers): ArenaBox[] {
    const t = shellThickness;
    const cut = topEdge / Math.SQRT2;
    const push = t / 2 / Math.SQRT2;
    const y = roofHeight - cut / 2 + push;
    return [
        //  Along the end walls: the box's y turned onto (sx, 1, 0).
        ...[-1, 1].map((sx) =>
            makeBox(
                ArenaPart.TopEdge,
                [topEdge + 2 * t, t, width + 2 * t],
                [sx * (length / 2 - cut / 2 + push), y, 0],
                [0, 0, -sx * quarterTurn],
            ),
        ),
        //  Along the side walls: the box's y turned onto (0, 1, sz).
        ...[-1, 1].map((sz) =>
            makeBox(
                ArenaPart.TopEdge,
                [length + 2 * t, t, topEdge + 2 * t],
                [0, y, sz * (width / 2 - cut / 2 + push)],
                [sz * quarterTurn, 0, 0],
            ),
        ),
    ];
}

/** One half's whole floor for the ball, which it lands on. */
function buildHalfFloor({ length, width }: ArenaNumbers, side: Side): ArenaBox {
    const t = shellThickness;
    const sign = side === Side.Orange ? -1 : 1;
    return makeBox(
        ArenaPart.HalfFloor,
        [length / 2, t, width],
        [(sign * length) / 4, -t / 2, 0],
        unturned,
        side,
    );
}

/** `box` as the ball's flight takes it. */
export function toFlightSurface(arenaBox: ArenaBox): FlightSurface {
    return {
        shape: box({ size: [...arenaBox.size] }),
        position: [...arenaBox.position],
        rotation: readBoxTurn(arenaBox),
    };
}

/** `arenaBox`'s turn as a quaternion. */
export function readBoxTurn({ rotation }: ArenaBox): Quaternion {
    return rotation.length === 4
        ? new Quaternion(...rotation)
        : new Quaternion().setFromEuler(new Euler(...rotation));
}

/** The flight's surfaces for `arena`: what the ball's `flight({...})` and
 *  `setBody` take beside its gravity, drag and bounce. */
export function readArenaFlight(arena: ArenaBoxes): {
    bounceOff: FlightSurface[];
    landOn: FlightSurface[];
} {
    return {
        bounceOff: arena.bounceOff.map(toFlightSurface),
        landOn: arena.landOn.map(toFlightSurface),
    };
}

/** Whether a circle of `radius` metres at `x`, `z` on the floor stands
 *  wholly on the court's flat floor: inside its walls and its corner walls
 *  by the curve's radius too, so nothing stands on a foot curve. */
export function isInsideCourt(
    numbers: ArenaNumbers,
    x: number,
    z: number,
    radius: number,
): boolean {
    const { length, width, cornerCut } = numbers;
    //  The flat floor ends where the curve starts, the radius in from each
    //  wall.
    const margin = radius + readCurveRadius(numbers);
    const along = Math.abs(x);
    const across = Math.abs(z);
    if (along > length / 2 - margin || across > width / 2 - margin)
        return false;
    if (cornerCut <= 0) return true;
    //  The corner wall's face is the line |x| + |z| = L/2 + W/2 - cut, and
    //  a point's distance in from it is the gap over √2.
    const gap = length / 2 + width / 2 - cornerCut - along - across;
    return gap / Math.SQRT2 >= margin;
}

//  Scratch for the sphere test, which a rebuild runs once a car.
const turn = new Quaternion();
const local = new Vector3();

/** How far `point` lies from `arenaBox`, 0 inside it. */
function measureToBox(arenaBox: ArenaBox, point: Vector3) {
    //  Unit first: a facet's turn is streamed at four decimals.
    turn.copy(readBoxTurn(arenaBox)).normalize().invert();
    local
        .set(
            point.x - arenaBox.position[0],
            point.y - arenaBox.position[1],
            point.z - arenaBox.position[2],
        )
        .applyQuaternion(turn);
    const [x, y, z] = arenaBox.size.map((size, axis) =>
        Math.max(0, Math.abs(local.getComponent(axis)) - size / 2),
    );
    return measureLength(x ?? 0, y ?? 0, z ?? 0);
}

/** Whether a sphere of `radius` metres at `position` lies wholly inside
 *  the court's volume: its centre inside the walls and corner walls and
 *  under the roof, and the sphere clear of every collider the cars meet but
 *  the floor, which a car rests on, and of every box the ball bounces off,
 *  the curved court's facets among them. A car's sphere is its
 *  half-diagonal. */
export function isInsideCourtVolume(
    numbers: ArenaNumbers,
    position: { x: number; y: number; z: number },
    radius: number,
): boolean {
    const { x, y, z } = position;
    if (!isInsideCourt({ ...numbers, curveRadius: 0 }, x, z, 0)) return false;
    if (y < 0 || y > numbers.roofHeight) return false;
    const point = new Vector3(x, y, z);
    const { colliders, bounceOff } = buildArena(numbers);
    return [...colliders, ...bounceOff].every(
        (arenaBox) =>
            arenaBox.part === ArenaPart.Floor ||
            measureToBox(arenaBox, point) >= radius,
    );
}

//  Scratch for the floor's outline: a rectangle clipped four times, and
//  once more by the net's clearance, has at most nine corners.
const outlineA = new Float64Array(18);
const outlineB = new Float64Array(18);

let outlineCount = 0;

/** Keeps the part of the outline in `outlineA` where `sx·x + sz·z <=
 *  reach`, clipped through `outlineB` with no new arrays. */
function clipOutline(sx: number, sz: number, reach: number) {
    let kept = 0;
    for (let index = 0; index < outlineCount; index++) {
        const next = (index + 1) % outlineCount;
        const ax = outlineA[2 * index] ?? 0;
        const az = outlineA[2 * index + 1] ?? 0;
        const bx = outlineA[2 * next] ?? 0;
        const bz = outlineA[2 * next + 1] ?? 0;
        const aSide = sx * ax + sz * az - reach;
        const bSide = sx * bx + sz * bz - reach;
        if (aSide <= 0) {
            outlineB[2 * kept] = ax;
            outlineB[2 * kept + 1] = az;
            kept++;
        }
        if (aSide <= 0 !== bSide <= 0) {
            const share = aSide / (aSide - bSide);
            outlineB[2 * kept] = ax + (bx - ax) * share;
            outlineB[2 * kept + 1] = az + (bz - az) * share;
            kept++;
        }
    }
    for (let index = 0; index < 2 * kept; index++)
        outlineA[index] = outlineB[index] ?? 0;
    outlineCount = kept;
}

/** The nearest point to `x`, `z` on the flat floor `margin` metres in from
 *  every wall and corner wall, and from their curves: `x`, `z` itself where
 *  it is there already, as `isInsideCourt` reads it. The floor is the
 *  rectangle cut by the four corner walls, so where two deep cuts meet the
 *  nearest point can be their join. With `half`, the floor ends `half.clear`
 *  from the net's plane on the side `half.sign` gives. */
export function clampToFlatFloor(
    numbers: ArenaNumbers,
    x: number,
    z: number,
    margin: number,
    half?: { sign: -1 | 1; clear: number },
): { x: number; z: number } {
    const inset = margin + readCurveRadius(numbers);
    const a = numbers.length / 2 - inset;
    const b = numbers.width / 2 - inset;
    if (a <= 0 || b <= 0) return { x: 0, z: 0 };
    const reach =
        numbers.cornerCut > 0
            ? numbers.length / 2 +
              numbers.width / 2 -
              numbers.cornerCut -
              inset * Math.SQRT2
            : Infinity;
    if (
        Math.abs(x) <= a &&
        Math.abs(z) <= b &&
        Math.abs(x) + Math.abs(z) <= reach &&
        (half === undefined || half.sign * x >= half.clear)
    )
        return { x, z };
    //  The floor's outline: the rectangle clipped by each cut's line, and
    //  by the net's clearance on a half, in scratch, x and z in turn.
    outlineA[0] = a;
    outlineA[1] = b;
    outlineA[2] = -a;
    outlineA[3] = b;
    outlineA[4] = -a;
    outlineA[5] = -b;
    outlineA[6] = a;
    outlineA[7] = -b;
    outlineCount = 4;
    if (reach < Infinity) {
        clipOutline(1, 1, reach);
        clipOutline(-1, 1, reach);
        clipOutline(-1, -1, reach);
        clipOutline(1, -1, reach);
    }
    if (half !== undefined) clipOutline(-half.sign, 0, -half.clear);
    if (outlineCount === 0) return { x: 0, z: 0 };
    let nearestX = 0;
    let nearestZ = 0;
    let least = Infinity;
    for (let index = 0; index < outlineCount; index++) {
        const next = (index + 1) % outlineCount;
        const ax = outlineA[2 * index] ?? 0;
        const az = outlineA[2 * index + 1] ?? 0;
        const dx = (outlineA[2 * next] ?? 0) - ax;
        const dz = (outlineA[2 * next + 1] ?? 0) - az;
        const length = dx * dx + dz * dz;
        const share =
            length > 0
                ? Math.max(
                      0,
                      Math.min(1, ((x - ax) * dx + (z - az) * dz) / length),
                  )
                : 0;
        const px = ax + dx * share;
        const pz = az + dz * share;
        const gap = (px - x) * (px - x) + (pz - z) * (pz - z);
        if (gap < least) {
            least = gap;
            nearestX = px;
            nearestZ = pz;
        }
    }
    return { x: nearestX, z: nearestZ };
}

/** Metres a fitted ball clears the curved court's shell by. */
const shellMargin = 0.01;

/** `at` moved into a curved court, along the shell's normal into the
 *  court, until a ball of `radius` there clears the rounded shell: `at`
 *  itself where it clears already, or on a flat court. The shell is
 *  convex, so each push meets the nearest feature, and a few settle a
 *  corner. */
export function fitInsideShell(
    numbers: ArenaNumbers,
    at: { x: number; y: number; z: number },
    radius: number,
): Vector3 {
    const fitted = new Vector3(at.x, at.y, at.z);
    if (readCurveRadius(numbers) <= 0) return fitted;
    const surface = buildArenaSurface(numbers);
    const hit = makeSurfaceHit();
    for (let round = 0; round < 8; round++) {
        measureShell(surface, fitted, hit);
        const short = radius + shellMargin - hit.clearance;
        if (short <= 0) break;
        fitted.x += hit.normal[0] * short;
        fitted.y += hit.normal[1] * short;
        fitted.z += hit.normal[2] * short;
    }
    return fitted;
}

/** Whether a creator may place a ball of `radius` at `at`: clear, as
 *  `isBallClear` reads it, on a curved court, and anywhere on a flat one. */
export function isBallPlaceable(
    numbers: ArenaNumbers,
    at: { x: number; y: number; z: number },
    radius: number,
): boolean {
    return readCurveRadius(numbers) <= 0 || isBallClear(numbers, at, radius);
}

/** Whether a ball of `radius` at `at` stands clear of everything its
 *  flight meets: its centre inside the walls and under the roof, over the
 *  floor, and clear of every box it bounces off, the net wall, the facets
 *  and the toes. Each is read as the flight streams it, the ball's centre
 *  and radius at four decimals too, a touch allowed. The car barrier is the
 *  cars' alone. */
export function isBallClear(
    numbers: ArenaNumbers,
    at: { x: number; y: number; z: number },
    radius: number,
): boolean {
    const centre = new Vector3(streamed(at.x), streamed(at.y), streamed(at.z));
    const touch = streamed(radius) - 1e-6;
    if (!isInsideCourt({ ...numbers, curveRadius: 0 }, centre.x, centre.z, 0))
        return false;
    if (centre.y < touch || centre.y > numbers.roofHeight) return false;
    const { bounceOff } = flight(readArenaFlight(buildArena(numbers)));
    return bounceOff.every(
        ({ position, halfSize, rotation }) =>
            measureToFlightBox(position, halfSize, rotation, centre) >= touch,
    );
}

/** How far `point` lies from a box as a flight holds it, 0 inside it. */
function measureToFlightBox(
    [px, py, pz]: readonly number[],
    half: readonly number[],
    [qx, qy, qz, qw]: readonly number[],
    point: Vector3,
) {
    turn.set(qx ?? 0, qy ?? 0, qz ?? 0, qw ?? 1)
        .normalize()
        .invert();
    local
        .set(point.x - (px ?? 0), point.y - (py ?? 0), point.z - (pz ?? 0))
        .applyQuaternion(turn);
    return measureLength(
        Math.max(0, Math.abs(local.x) - (half[0] ?? 0)),
        Math.max(0, Math.abs(local.y) - (half[1] ?? 0)),
        Math.max(0, Math.abs(local.z) - (half[2] ?? 0)),
    );
}

/** A footprint on the floor that a placement must clear. */
export interface CourtSpotObstacle {
    x: number;
    z: number;
    radius: number;
}

/** Where a thing of `radius` may stand on the half `from` is on: the spot
 *  nearest `from` on a grid `spacing` apart, centred on `from`, inside the
 *  court, clear of the net wall and obstacles, and `spacing` from every spot in `taken`.
 *  Null when the half holds no such spot. */
export function findCourtSpot(
    numbers: ArenaNumbers,
    from: { x: number; z: number },
    taken: readonly { x: number; z: number }[],
    {
        radius,
        spacing,
        obstacles = [],
    }: {
        radius: number;
        spacing: number;
        obstacles?: readonly CourtSpotObstacle[];
    },
): { x: number; z: number } | null {
    const sign = from.x < 0 ? -1 : 1;
    const nearNet = numbers.netThickness / 2 + radius;
    //  Far enough to reach every spot of the court from a `from` outside it.
    const reach =
        Math.abs(from.x) + Math.abs(from.z) + numbers.length + numbers.width;
    const steps = Math.ceil(reach / spacing);
    let best: { x: number; z: number; distance: number } | null = null;
    for (let i = -steps; i <= steps; i++)
        for (let j = -steps; j <= steps; j++) {
            const x = from.x + i * spacing;
            const z = from.z + j * spacing;
            if (sign * x < nearNet) continue;
            if (!isInsideCourt(numbers, x, z, radius)) continue;
            const isClear = taken.every(
                (other) => measureLength(other.x - x, other.z - z) >= spacing,
            );
            if (!isClear) continue;
            if (
                !obstacles.every(
                    (obstacle) =>
                        measureLength(obstacle.x - x, obstacle.z - z) >
                        radius + obstacle.radius,
                )
            )
                continue;
            const distance = measureLength(x - from.x, z - from.z);
            if (!best || distance < best.distance) best = { x, z, distance };
        }
    return best ? { x: best.x, z: best.z } : null;
}
