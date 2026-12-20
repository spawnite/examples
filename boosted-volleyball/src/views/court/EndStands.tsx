import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    InstancedBufferAttribute,
    InstancedMesh,
    Matrix4,
    PlaneGeometry,
    Quaternion,
    Vector3,
} from "three";
import {
    abs,
    clamp,
    attribute,
    dot,
    float,
    fract,
    fwidth,
    length,
    max,
    mix,
    mx_noise_float,
    normalWorld,
    positionLocal,
    positionWorld,
    sign,
    smoothstep,
    step,
    uv,
    vec2,
    vec3,
} from "three/tsl";
import {
    MeshBasicNodeMaterial,
    MeshStandardNodeMaterial,
    type Node,
} from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import { readCurveRadius, readFlatWallTop } from "../../arena/surface";
import { readBoardRunShape, readBoardTop } from "./boardRun";
import { courtColors, fadeOut } from "./courtMaterials";
import { crowdDensity } from "./courtTuning";
import { useAppliedArena } from "./useAppliedArena";
import { afternoon, beachHaze, lobbyView, tone } from "../light/seasideLight";
import { lobbyLight } from "../light/lobbyLight";
import { matchLight } from "../light/matchLight";
import { bakeBeachLight } from "../light/beachBake";
import { FestivalRig, placePavilion, placeSign } from "../venue/FestivalRig";
import { useSceneWhere } from "../venue/useSceneWhere";
import { SceneWhere } from "../venue/sceneDetail";
import {
    measureEndStands,
    rows,
    outerRows,
    rowDepth,
    rowRise,
    aisleWidth,
    backReach,
    cheekFrame,
    cheekThickness,
} from "./standLayout";

//  The two end stands, one behind each end wall, built from the same
//  parts at the same sizes so both ends have the same sightlines past the far
//  wall: a timber walkway, then three neutral seating blocks, dark stained
//  concrete tiers and timber seats, split by two aisles above a timber arcade a
//  little wider than the flat end face. The middle block rises highest
//  and the outer two step down, with small groups under cloth sails.
//  The deck and tier strips light up at home and stay dim in play.
//  Stepped cheeks close the tiers above the open ends of the deck. The colour on the sails stays
//  low so the board remains the brightest line at the far end. The cage's uprights stand in a
//  draw of their own: a slim steel post outside each end of every corner
//  wall, ending in a low clamp on the board's rail.

/** Width of the sunlit shoulder at each exposed end of the deck. */
const shoulderWidth = 3.5;
/** The tier lights: a warm strip along each row's front, this tall, this
 *  far under the seat, and how bright it glows. The first row's front is
 *  above the deck, whose own strip runs under the rail. */
const tierLightHeight = 0.08;
const tierLightUnder = 0.16;
const tierLightGlow = 0.33;
/** The cage's uprights, short posts that end in a low clamp on the
 *  board's rail, as the car games end theirs: metres across, and how far
 *  each reaches into the wall it stands against, so it meets the shell and their faces never
 *  fight in the depth buffer. */
const uprightWidth = 0.28;
const uprightOverlap = 0.01;
/** The bracket where an upright meets the board's top: a plate on that
 *  top, metres tall and how far it reaches past the upright on each side
 *  but the court's, then a collar over it up to `collarHeight` metres
 *  above the board, and how far it stands past. */
const plateHeight = 0.1;
const platePast = 0.13;
/** Metres the plate reaches down over the board's rail, so it grips the
 *  cap as a saddle rather than resting on its round top. */
const plateGrip = 0.12;
const collarHeight = 0.16;
const collarPast = 0.05;
/** The cap that ends each upright over its collar: metres tall and how
 *  far it stands past the upright. Kept low, since a taller block over
 *  the rail, with no glass seen above it, reads as a stub left there. */
const capHeight = 0.04;
const capPast = 0.07;
/** Metres a fitting stops short of the middle of the stretch it stands
 *  on and of the next wall's upright, so it never meets either at a
 *  narrow end or a tight corner. */
const fittingGap = 0.005;
type Point = [x: number, y: number, z: number];
/** Strength of the grain across the boardwalk and plaster. */
const surfaceMottle = 0.075;
// Negative strength reverses the noise on wood and keeps it out of
// the plaster shadow and the boardwalk's joints.
const timberGrain = -0.58;
/** The floodlit sand's light on a face toward the court: how much it lifts
 *  it at the walkway, the metres up it fades over, and its warmth, the
 *  floods' on the sand. The stand takes a strong spill, so the court's
 *  light visibly reaches it, and the uprights' steel a faint one, so the
 *  posts beside a low ball's corner stay dark. */
interface Bounce {
    share: number;
    reach: number;
    tint: readonly [number, number, number];
}
const standBounce: Bounce = { share: 0.8, reach: 9, tint: [1.3, 1, 0.7] };
const fittingBounce: Bounce = { share: 0.45, reach: 4.5, tint: [1.2, 1, 0.78] };
/** How far the cheek rises past the tiers. */
const cheekRise = 0.5;
/** Metres between two seats along a row. */
const seatSpacing = 0.54;

/** A box's finish, as `BoxBatch.add` takes it. */
interface BoxFinish {
    roughness?: number;
    footShade?: number;
    mottle?: number;
    sandBounce?: number;
}

/** The stand's concrete and paint: matte. */
const standRoughness = 0.95;
/** The cage's steel: a painted upright and collar, and the plate and cap
 *  smoother, so each part reads apart from the board's rail beside it,
 *  and the plate darker at its foot, where it sits on the rail. */
const steel = {
    upright: { roughness: 0.6 },
    plate: { roughness: 0.32, footShade: 0.55 },
    collar: { roughness: 0.5 },
    cap: { roughness: 0.35 },
} as const satisfies Record<string, BoxFinish>;

/** A stand's back, as the world outside sees it: its panel's own glow,
 *  as the boardwalk lights it, metres between its steel columns, their
 *  width and the girts' height, and the band in the end's colour under
 *  the cap: metres under the cap's foot, tall, and its glow. */
const backGlow = 0.5;
/** Metres past the inner face of the back wall that the back's lit panel
 *  stands, and that its steel columns reach: the stand's furthest reach
 *  from the court. */
export const backPanel = 0.4;
const backColumnSpacing = 3.2;
const backColumn = 0.3;
const backGirt = 0.16;
const backBandTop = 0.25;
const backBandHeight = 0.3;
const backBandGlow = 1.2;
/** The back's bays between its columns: every other one lit this much
 *  more, so from the air the back reads in bays rather than as one slab. */
const backBayLift = 1.35;
/** The sign across the middle of each block's back, between its girts:
 *  its share of the block's width, its pale frame's width in metres, and
 *  its glow, in the end's colour, so the backs read as the arena's from
 *  the grand lap. */
const backSignShare = 0.55;
const backSignFrame = 0.12;
const backSignGlow = 0.35;
/** A small warm lamp on each column under the band, metres wide and tall,
 *  and its glow, and the metres under it that its light washes the panels
 *  this much brighter. */
const backLampSize = 0.22;
const backLampGlow = 1.6;
const backWashReach = 1.6;
const backWashLift = 1.5;
/** A pale stripe across each sign's middle, a share of its height. */
const backSignStripe = 0.16;
/** The sign's face, its end's colour mixed this far toward the panel's,
 *  so it reads as a muted sign rather than a bright plate. */
const backSignMute = 0.72;
/** Depth in the back, so it has scale from the air: metres that every
 *  other bay stands proud of the rest, short of the columns' faces, the plinth's height along its
 *  foot, and how far the cap reaches past the columns' faces, as far as
 *  their lamps. */
const backBayProud = 0.25;
const backPlinthHeight = 1.3;
const backCapPast = 0.06;
/** A stair tower where each outer block meets the middle one: metres
 *  across at most and its share of the outer block's width, the lit door
 *  at its foot, metres wide and tall, and the slit over it, metres wide,
 *  and each one's glow. */
const towerWidth = 2.6;
const towerShare = 0.4;
const towerDoorWidth = 1.1;
const towerDoorHeight = 2.3;
const towerDoorGlow = 1.1;
const towerSlitWidth = 0.3;
const towerSlitGlow = 0.7;

/** The dark stained concrete and timber of the tiers and their backing. */
const palette = {
    walkway: "#b68761",
    kick: "#4a4b52",
    riser: "#4d3b40",
    aisle: "#e8c68c",
    back: "#504345",
    cap: "#87654f",
    trim: "#c09f78",
    plank: "#d5b790",
    outerPlank: "#be9c76",
    tierLight: "#ffd9a6",
    riserLight: "#aa8862",
    upright: "#737981",
    collar: "#737981",
    plate: "#8a9099",
    cheek: "#b18d69",
} as const;

const shirts = ["#d5764c", "#4baad1", "#dbb571", "#466692"];
const jerseys = ["#b65364", "#d4bc9d", "#bc8959", "#47888e"];

// Friends sit together across three rows. Stagger the next group to
// avoid vertical stripes and repeat the whole pattern at both ends.
function festivalShirt(block: number, row: number, seat: number) {
    const tier = Math.floor(row / 3);
    const group = Math.floor((seat + (tier % 2) * 3) / 6);
    const colors = (block + group + tier) % 2 ? shirts : jerseys;
    return (
        colors[Math.floor(hash(block * 17 + tier, group) * colors.length)] ??
        "#92878a"
    );
}

const skins = ["#e0b896", "#c99a74", "#a8774f", "#7a5236"];

/** A pseudo-random number in 0..1 from two integers, the same every run. */
function hash(a: number, b: number) {
    const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return h - Math.floor(h);
}

/** How a stand box takes its baked light: the sign along x that faces the
 *  court, and for a face toward the court, its step shadow's phase at a
 *  height: 0 at the step's exposed inner corner, rising to 1 at the face's
 *  top, and under 0 where the step below hides it. */
interface BoxShade {
    courtward: number;
    step?: (y: number) => number;
    under?: boolean;
    rotation?: Quaternion;
}

/** A step phase in the light, so a face with no step shadow reads lit. */
const stepLit = 1;

/** The light baked into each stand face. The treads are brightest, the
 *  face toward the court a step under, the ends and the far side darker,
 *  and undersides in shade. */
function readFaceLight(normal: number[], courtward: number) {
    const [x = 0, y = 0] = normal;
    if (y > 0.5) return 1;
    if (y < -0.5) return 0.28;
    if (x * courtward > 0.5) return 0.82;
    if (x * courtward < -0.5) return 0.62;
    return 0.7;
}

interface BeamOptions {
    from: Point;
    to: Point;
    width: number;
    thickness?: number;
    color: string;
}

/** Boxes as one flat-shaded geometry with a colour a vertex. */
class BoxBatch {
    positions: number[] = [];
    normals: number[] = [];
    gains: number[] = [];
    colors: number[] = [];
    glows: number[] = [];
    steps: number[] = [];
    roughnesses: number[] = [];
    grain: number[] = [];

    /** A box from `low` to `high` corner, in `hex`, glowing `glow` times
     *  its colour past the stand's own faint glow. With `shade`, each face
     *  takes the light baked for where it faces, `shade.courtward` the
     *  sign along x that faces the court, `shade.step` gives a face
     *  toward the court its step shadow by height, and `shade.under`
     *  draws its underside. `finish` sets its roughness and how dark its
     *  sides turn at their foot, where it sits on what it stands on. */
    add(
        low: Vector3,
        high: Vector3,
        hex: string,
        glow = 0,
        shade?: BoxShade,
        finish: BoxFinish = {},
    ) {
        const {
            roughness = standRoughness,
            footShade = 1,
            mottle = 0,
            sandBounce = 0,
        } = finish;
        const c = new Color(hex);
        const [x0, y0, z0] = [low.x, low.y, low.z];
        const [x1, y1, z1] = [high.x, high.y, high.z];
        // Run the grain down the longest side of the unturned timber.
        // Stretch it across the cut so it shows as streaks at the rail.
        const longest = Math.max(x1 - x0, y1 - y0, z1 - z0);
        const scale = (span: number) =>
            mottle < 0 ? (span === longest ? 0.72 : 9) : 1.1;
        const grainX = scale(x1 - x0);
        const grainY = scale(y1 - y0);
        const grainZ = scale(z1 - z0);
        const faces: [number[][], number[]][] = [
            [
                [
                    [x1, y0, z0],
                    [x1, y1, z0],
                    [x1, y1, z1],
                    [x1, y0, z1],
                ],
                [1, 0, 0],
            ],
            [
                [
                    [x0, y0, z1],
                    [x0, y1, z1],
                    [x0, y1, z0],
                    [x0, y0, z0],
                ],
                [-1, 0, 0],
            ],
            [
                [
                    [x0, y1, z0],
                    [x0, y1, z1],
                    [x1, y1, z1],
                    [x1, y1, z0],
                ],
                [0, 1, 0],
            ],
            [
                [
                    [x0, y0, z1],
                    [x1, y0, z1],
                    [x1, y1, z1],
                    [x0, y1, z1],
                ],
                [0, 0, 1],
            ],
            [
                [
                    [x1, y0, z0],
                    [x0, y0, z0],
                    [x0, y1, z0],
                    [x1, y1, z0],
                ],
                [0, 0, -1],
            ],
        ];
        if (shade?.under)
            faces.push([
                [
                    [x0, y0, z0],
                    [x1, y0, z0],
                    [x1, y0, z1],
                    [x0, y0, z1],
                ],
                [0, -1, 0],
            ]);
        const corner = new Vector3();
        for (const [quad, normal] of faces) {
            if (shade?.rotation) {
                corner
                    .fromArray(normal)
                    .applyQuaternion(shade.rotation)
                    .toArray(normal);
            }
            const lift = shade ? readFaceLight(normal, shade.courtward) : 1;
            const towardCourt =
                shade !== undefined && (normal[0] ?? 0) * shade.courtward > 0.5;
            for (const at of [0, 1, 2, 0, 2, 3]) {
                const p = quad[at] ?? [0, 0, 0];
                corner.fromArray(p);
                this.grain.push(
                    corner.x * grainX,
                    corner.y * grainY,
                    corner.z * grainZ,
                    mottle,
                );
                if (shade?.rotation) corner.applyQuaternion(shade.rotation);
                this.positions.push(corner.x, corner.y, corner.z);
                this.normals.push(...normal);
                const atFoot =
                    normal[1] === 0 && (p[1] ?? 0) === y0 ? footShade : 1;
                this.gains.push(lift);
                // The sand reflects most strongly at the foot of the shutters.
                const bounce = sandBounce * ((p[1] ?? 0) === y0 ? 1 : 0.24);
                const [red, green, blue] = lobbyLight.sand.linear;
                this.colors.push(
                    (c.r * atFoot + bounce * red) * lift,
                    (c.g * atFoot + bounce * green) * lift,
                    (c.b * atFoot + bounce * blue) * lift,
                );
                this.roughnesses.push(roughness);
                this.glows.push(glow);
                this.steps.push(
                    towardCourt && shade?.step
                        ? shade.step(p[1] ?? 0)
                        : stepLit,
                );
            }
        }
    }

    /** Cut a square timber between two joints. Rotate the normals with
     * the faces before baking the beach light. */
    addBeam(
        sx: number,
        { from: a, to: b, width, thickness = width, color }: BeamOptions,
    ) {
        const from = new Vector3(sx * a[0], a[1], a[2]);
        const to = new Vector3(sx * b[0], b[1], b[2]);
        const start = this.positions.length;
        const radius = width / 2;
        const axis = to.clone().sub(from);
        const height = axis.length();
        const rotation = new Quaternion().setFromUnitVectors(
            new Vector3(0, 1, 0),
            axis.normalize(),
        );
        this.add(
            new Vector3(-radius, 0, -thickness / 2),
            new Vector3(radius, height, thickness / 2),
            color,
            0,
            { courtward: -sx, under: true, rotation },
            { mottle: timberGrain },
        );
        const point = new Vector3();
        for (let index = start; index < this.positions.length; index += 3) {
            point
                .fromArray(this.positions, index)
                .add(from)
                .toArray(this.positions, index);
        }
    }

    build() {
        const geometry = new BufferGeometry();
        geometry.setAttribute(
            "position",
            new Float32BufferAttribute(this.positions, 3),
        );
        geometry.setAttribute(
            "normal",
            new Float32BufferAttribute(this.normals, 3),
        );
        geometry.setAttribute(
            "color",
            new Float32BufferAttribute(this.colors, 3),
        );
        geometry.setAttribute(
            "glow",
            new Float32BufferAttribute(this.glows, 1),
        );
        geometry.setAttribute(
            "step",
            new Float32BufferAttribute(this.steps, 1),
        );
        geometry.setAttribute(
            "roughness",
            new Float32BufferAttribute(this.roughnesses, 1),
        );
        geometry.setAttribute(
            "grain",
            new Float32BufferAttribute(this.grain, 4),
        );
        geometry.computeBoundingSphere();
        return geometry;
    }
}

/** A seat: where a spectator's feet stand, and which way they face. */
interface Seat {
    at: Vector3;
    facing: number;
    /** Depth beneath the canopy, from the front rail to the back wall. */
    depth: number;
    /** How early the seat fills as the density rises, 0..1: seats in a
     *  group share a low rank, so a thin crowd sits in groups. */
    rank: number;
    skin: string;
    shirt: string;
}

/** One of the cage's uprights: where it stands, and the height of the
 *  wall's flat face it stands against, which caps its fittings. */
export interface Upright {
    x: number;
    z: number;
    height: number;
}

/** The cage's uprights, each overlapping a wall's flat face by a hair, so
 *  it meets the drawn shell, beside a flat stretch that runs up to where
 *  it ends under the roof. The stretches are the shell's own, from its core:
 *  a corner cut or a top edge the curve absorbs leaves none of its own. One
 *  stands beside each end of every flat end and side stretch at a corner,
 *  none on a stretch narrower than an upright, and one on a sharp square
 *  corner. */
function placeUprights(numbers: ArenaNumbers): Upright[] {
    const { length, width, cornerCut } = numbers;
    const radius = readCurveRadius(numbers);
    const half = uprightWidth / 2;
    const out = half - uprightOverlap;
    const height = readFlatWallTop(numbers);
    if (cornerCut <= 0 && radius <= 0)
        return [-1, 1].flatMap((sx) =>
            [-1, 1].map((sz) => ({
                x: sx * (length / 2 + out),
                z: sz * (width / 2 + out),
                height,
            })),
        );
    //  The core's straight runs end where the shell's flat faces do.
    const { sideEnd, endStart } = readBoardRunShape(
        { length, width, cornerCut },
        radius,
        1,
    );
    return [-1, 1].flatMap((sx) =>
        [-1, 1].flatMap((sz) => [
            ...(endStart[1] >= uprightWidth
                ? [
                      {
                          x: sx * (length / 2 + out),
                          z: sz * (endStart[1] - half),
                          height,
                      },
                  ]
                : []),
            ...(sideEnd[0] >= uprightWidth
                ? [
                      {
                          x: sx * (sideEnd[0] - half),
                          z: sz * (width / 2 + out),
                          height,
                      },
                  ]
                : []),
        ]),
    );
}

/** Lay out the timber in distances from the court's centre. Reflect
 * the joints before cutting a beam, so each face still winds outward. */
function createEndBuilder(batch: BoxBatch, sx: number, mottle = 0) {
    const box = (
        near: number,
        far: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
        hex: string,
        glow = 0,
        options: Omit<BoxShade, "courtward"> = {},
        finish: BoxFinish = {},
    ) => {
        const a = sx * near;
        const b = sx * far;
        batch.add(
            new Vector3(Math.min(a, b), y0, Math.min(z0, z1)),
            new Vector3(Math.max(a, b), y1, Math.max(z0, z1)),
            hex,
            glow,
            { courtward: -sx, ...options },
            { mottle, ...finish },
        );
    };

    const beam = (options: BeamOptions) => batch.addBeam(sx, options);
    return { box, beam };
}

/** A continuous shaded deck and two flights up from the beach. */
function addPavilion(
    stand: ReturnType<typeof measureEndStands>,
    { box, beam }: ReturnType<typeof createEndBuilder>,
) {
    const { front, total, quietTop: floor } = stand;
    const masts = placePavilion(stand);

    const edge = total / 2;
    // The extended camera can travel five metres past the boards.
    // Recess the concourse into the tiers so even the landings
    // leave the walk clear.
    const { lip, wall } = masts;
    const girder = floor - 0.52;
    const bayWidth = total / 9;
    const { post } = masts;
    const timber = "#c5814d";
    const cedar = "#edb371";
    const shade = "#5c4b49";
    // Close the middle seven bays. Leave the ends open to side
    // light beneath the stairs and carry the deck across both openings.
    const panelEnd = (masts.edge * 7) / 9;
    box(
        wall,
        wall + 0.3,
        -0.2,
        floor,
        -panelEnd,
        panelEnd,
        "#726166",
        0,
        {},
        { mottle: surfaceMottle, sandBounce: 0.22 },
    );
    box(wall - 0.12, wall, -0.1, 0.6, -panelEnd, panelEnd, "#785949");
    box(lip, wall + 0.3, floor - 0.24, floor, -edge, edge, timber, 0, {
        under: true,
    });
    box(lip - 0.06, lip + 0.34, girder, floor - 0.24, -edge, edge, shade, 0, {
        under: true,
    });
    box(lip - 0.08, lip, floor - 0.18, floor, -edge, edge, cedar);
    for (let bay = 0; bay <= 9; bay++) {
        const z = -edge + post / 2 + ((total - post) * bay) / 9;
        const x = masts.front;
        box(
            x - post / 2,
            x + post / 2,
            0.03,
            girder,
            z - post / 2,
            z + post / 2,
            timber,
            0,
            {},
            { footShade: 0.48 },
        );
        box(
            x - post * 0.61,
            x + post * 0.61,
            girder - 0.28,
            girder,
            z - post * 0.61,
            z + post * 0.61,
            "#775343",
        );
        box(
            x - post / 2,
            wall,
            girder - 0.13,
            floor - 0.24,
            z - post * 0.35,
            z + post * 0.35,
            shade,
            0,
            { under: true },
        );
        if (bay === 9) break;
        const next = z + (total - post) / 9;
        const span = Math.min(1.22, (next - z) * 0.35);
        for (const side of [-1, 1]) {
            const joint = side === 1 ? z : next;
            beam({
                from: [x, girder - span, joint],
                to: [x, girder, joint + side * span],
                width: post * 0.62,
                color: timber,
            });
        }
        if (bay === 0 || bay === 8) continue;
        // Long, low openings give the shaded arcade a human scale.
        const inset = bayWidth * (bay % 2 ? 0.12 : 0.18);
        // Open the shutters by the stairs, leaving the three central
        // bays dark behind the ball. The outer bays catch the evening light.
        const open = bay < 3 || bay > 5;
        box(
            wall - 0.04,
            wall,
            1.18,
            girder - 0.64,
            z + inset,
            next - inset,
            open ? "#d98746" : "#433136",
            0,
            {},
            {
                sandBounce: 0.12,
                mottle: open ? 0 : surfaceMottle,
                footShade: open ? 0.28 : 1,
            },
        );
        box(
            wall - 0.18,
            wall,
            1.08,
            1.18,
            z + inset * 0.75,
            next - inset * 0.75,
            timber,
        );
        for (let slat = 0; slat < 4; slat++) {
            const y = girder - 0.78 - slat * (open ? 0.14 : 0.33);
            box(
                wall - 0.09,
                wall - 0.04,
                y - 0.13,
                y,
                z + inset,
                next - inset,
                open ? "#634033" : "#b4845a",
                0,
                {},
                { footShade: 0.55, mottle: timberGrain },
            );
        }
    }
    // The rail turns around two landings. Keep each flight inside
    // the width of the stand, even on a court with deep corner cuts.
    const { flight, turn } = masts;
    const rail = floor + 1.05;
    const apron = front - 0.15;
    const banister = (x: number, [start, end]: [number, number]) => {
        const count = Math.ceil(Math.abs(end - start) / 1.8);
        for (let index = 0; index <= count; index++) {
            const z = start + ((end - start) * index) / count;
            box(x - 0.055, x + 0.055, floor, rail, z - 0.055, z + 0.055, shade);
        }
        for (const y of [rail - 0.49, rail]) {
            box(
                x - 0.08,
                x + 0.08,
                y,
                y + 0.085,
                start,
                end,
                y === rail ? cedar : timber,
            );
        }
    };
    banister(lip + 0.1, [-turn, turn]);
    box(lip - 0.04, lip + 0.24, floor, floor + 0.31, -turn, turn, "#815944");
    box(lip - 0.07, lip + 0.26, floor + 0.31, floor + 0.4, -turn, turn, cedar);
    box(
        lip - 0.055,
        lip - 0.04,
        floor + 0.13,
        floor + 0.2,
        -turn,
        turn,
        palette.riserLight,
        0.12,
        {},
        { mottle: 0 },
    );
    for (const side of [-1, 1]) {
        const inner = side * turn;
        const top = side * (edge - flight);
        const foot = side * edge;
        box(apron, lip, floor - 0.4, floor, inner, top, timber, 0, {
            under: true,
        });
        box(apron - 0.05, apron, floor - 0.15, floor, inner, top, cedar);
        banister(apron + 0.08, [inner, top]);
        banister(lip + 0.1, [top, foot]);
        // Turn the rail back from the corner mast to the stepped cheek.
        const end = side * (edge - 0.05);
        for (const y of [rail - 0.49, rail])
            box(
                masts.front,
                masts.seatsStart + cheekFrame,
                y,
                y + 0.085,
                end - 0.075,
                end + 0.075,
                y === rail ? cedar : timber,
            );
        for (const z of [inner, top]) {
            box(
                apron + 0.04,
                apron + 0.33,
                0.03,
                floor - 0.4,
                z - 0.145,
                z + 0.145,
                timber,
            );
            beam({
                from: [apron + 0.18, floor - 1.75, z],
                to: [lip + 0.08, girder, z],
                width: 0.21,
                color: timber,
            });
        }
        for (const y of [rail, rail - 0.49])
            box(
                apron,
                lip + 0.16,
                y,
                y + 0.085,
                inner - 0.07,
                inner + 0.07,
                cedar,
            );
        // Two stringers carry the treads and the sloping rails.
        const steps = Math.ceil(floor / 0.22);
        const drop = (floor - 0.03) / steps;
        const run = (foot - top) / steps;
        for (let step = 0; step < steps; step++) {
            const y = floor - (step + 1) * drop;
            const z = top + step * run;
            box(
                apron,
                lip,
                y - 0.11,
                y,
                z,
                z + run,
                step % 2 ? timber : cedar,
                0,
                { under: true },
            );
        }
        for (const x of [apron + 0.11, lip - 0.11]) {
            beam({
                from: [x, floor - 0.25, top],
                to: [x, -0.1, foot],
                width: 0.24,
                color: shade,
            });
            beam({
                from: [x, rail, top],
                to: [x, 1.08, foot],
                width: 0.135,
                color: cedar,
            });
            for (let index = 1; index <= 4; index++) {
                const z = top + ((foot - top) * index) / 4;
                const y = floor - ((floor - 0.03) * index) / 4;
                box(
                    x - 0.06,
                    x + 0.06,
                    y - 0.17,
                    y + 1.05,
                    z - 0.06,
                    z + 0.06,
                    timber,
                );
            }
        }
    }
    // Seat the four masts in collars over the arcade posts.
    for (const side of [-1, 1]) {
        const cap = masts.bar;
        const first = side * masts.inner;
        const last = side * masts.edge;
        const span = masts.braceSpan;
        const x = masts.front;
        beam({
            from: [x + 0.19, cap, first],
            to: [x + 0.19, cap, last],
            width: 0.22,
            color: timber,
        });
        for (const offset of [masts.edge, masts.inner]) {
            const z = side * offset;
            const direction = offset === masts.inner ? side : -side;
            beam({
                from: [x + 0.11, cap - span, z],
                to: [x + 0.19, cap, z + direction * span],
                width: 0.19,
                color: cedar,
            });
            box(
                lip - 0.02,
                lip + 0.4,
                floor,
                floor + 0.58,
                z - 0.21,
                z + 0.21,
                shade,
            );
            box(
                lip - 0.08,
                lip + 0.45,
                floor + 0.41,
                floor + 0.57,
                z - 0.25,
                z + 0.25,
                timber,
            );
            // Keep these braces in the rail, clear of the concourse.
            beam({
                from: [x, floor + 1.75, z],
                to: [x, rail, z + direction * Math.min(0.78, span)],
                width: 0.16,
                color: timber,
            });
        }
    }
}

/** Both stands' build and every seat, for `numbers`. A box's x runs
 *  from the court outward, mirrored for the other end. */
export function buildEndStands(numbers: ArenaNumbers) {
    const { length, width } = numbers;
    const batch = new BoxBatch();
    //  The uprights and their steel fittings, drawn apart from the stand
    //  without the floods' shadow map, whose soft edge breaks into a
    //  pattern on faces this small. The fittings stay darker than the
    //  cap, where the crease's shading would show its grain.
    const fittings = new BoxBatch();
    const seats: Seat[] = [];
    const stand = measureEndStands(numbers);
    const { front, total, quietTop: firstSeat } = stand;
    const blockWidth = (total - 2 * aisleWidth) / 3;
    const { wall: arcadeWall, seatsStart } = placePavilion(stand);
    const uprights = placeUprights(numbers);
    const boardTop = readBoardTop(numbers);
    for (const { x, z, height } of uprights) {
        const half = uprightWidth / 2;
        //  An axis faces the court where the upright stands past the
        //  court's edge along it, as on an end wall for x, and on a sharp
        //  square corner for both. A fitting stays flush with the upright
        //  on the court's side of such an axis, so nothing stands into
        //  the court. Along the other it grows both ways: short of the
        //  middle, where the mirrored upright's fitting grows to meet it,
        //  and short of the court's edge, where the corner's other upright
        //  stands against the next wall.
        const grow = (
            at: number,
            edge: number,
            past: number,
        ): [number, number] => {
            const out = Math.sign(at);
            const room = (gap: number) =>
                Math.max(Math.min(past, gap - fittingGap), 0);
            const facesCourt = Math.abs(at) > edge;
            const inward = facesCourt ? 0 : room(Math.abs(at) - half);
            const outward = facesCourt
                ? past
                : room(edge - uprightOverlap - Math.abs(at) - half);
            const ends = [
                at - out * (half + inward),
                at + out * (half + outward),
            ];
            return [Math.min(...ends), Math.max(...ends)];
        };
        //  Steel from the sand up, darker than the ball's white so a low
        //  ball at a far corner never sits on the palest thing behind it,
        //  under a lighter plate and cap. At the board's top a plate, then a collar clamp it,
        //  and a cap ends it, so nothing stands bare in the air above the
        //  board. Each is a section of its own in place of the upright, so
        //  no two boxes share a face to fight over in the depth buffer.
        const plateTop = Math.min(boardTop + plateHeight, height);
        const collarTop = Math.min(boardTop + collarHeight, height);
        const capTop = Math.min(collarTop + capHeight, height);
        for (const [from, to, past, hex, finish] of [
            [-0.2, boardTop - plateGrip, 0, palette.upright, steel.upright],
            [
                boardTop - plateGrip,
                plateTop,
                platePast,
                palette.plate,
                steel.plate,
            ],
            [plateTop, collarTop, collarPast, palette.collar, steel.collar],
            [collarTop, capTop, capPast, palette.plate, steel.cap],
        ] as const) {
            if (to <= from) continue;
            const [x0, x1] = grow(x, length / 2, past);
            const [z0, z1] = grow(z, width / 2, past);
            fittings.add(
                new Vector3(x0, from, z0),
                new Vector3(x1, to, z1),
                hex,
                0,
                undefined,
                finish,
            );
        }
    }
    for (const sx of [-1, 1]) {
        const end = createEndBuilder(batch, sx);
        const { box } = end;
        // Carry the beach's warm timber up to the base of each stand.
        box(
            length / 2 + 0.05,
            arcadeWall + 0.3,
            -0.2,
            0.03,
            -total / 2,
            total / 2,
            palette.walkway,
            0,
            undefined,
            { mottle: surfaceMottle },
        );
        addPavilion(stand, createEndBuilder(batch, sx, timberGrain));
        // Trade the first two rows for the concourse. The last
        // tread stays against the same back wall at the same height.
        const tread = (count: number) =>
            (front + 0.3 + count * rowDepth - seatsStart) / (count - 2);
        const rise = (count: number) => ((count - 2) * rowRise) / (count - 3);
        for (let block = 0; block < 3; block++) {
            const z0 = -total / 2 + block * (blockWidth + aisleWidth);
            const z1 = z0 + blockWidth;
            const blockRows = block === 1 ? rows : outerRows;
            for (let row = 0; row < blockRows - 2; row++) {
                const near = seatsStart + row * tread(blockRows);
                const seatY = firstSeat + rowRise + row * rise(blockRows);
                if (row > 0)
                    box(
                        near - 0.02,
                        near + 0.01,
                        seatY - tierLightUnder - tierLightHeight,
                        seatY - tierLightUnder,
                        z0 + 0.1,
                        z1 - 0.1,
                        palette.riserLight,
                        tierLightGlow,
                    );
                box(
                    near,
                    near + tread(blockRows),
                    firstSeat,
                    seatY - 0.08,
                    z0,
                    z1,
                    palette.riser,
                    0,
                    {
                        step: (y) =>
                            (y - (seatY - 0.08)) / rise(blockRows) + 0.64,
                    },
                );
                box(
                    near + 0.05,
                    near + 0.45,
                    seatY - 0.08,
                    seatY,
                    z0,
                    z1,
                    block === 1 ? palette.plank : palette.outerPlank,
                );
                const count = Math.floor(blockWidth / seatSpacing);
                const depth = row / (blockRows - 3);
                // Stagger neighbouring rows by nearly half a seat. Vary how
                // far each group spreads out towards the side rail.
                const pitch = blockWidth / Math.max(1, count);
                const shift = row % 2 ? 0.22 : -0.22;
                const margin = Math.min(
                    blockWidth * 0.34,
                    0.65 + 2.45 * hash(row + 11, block + 2),
                );
                const offset = Math.floor(hash(row, block + 8) * 7);
                for (let seat = 0; seat < count; seat++) {
                    const z = z0 + (seat + 0.5 + shift) * pitch;
                    if (Math.abs(z) > total / 2 - margin) continue;
                    const id = block * 97 + row * 29 + seat;
                    const group = Math.floor((seat + offset) / 7);
                    // Leave one or two places between groups. On a small
                    // court a short row is one group in its own right.
                    const gap =
                        count >= 6 &&
                        (seat + offset) % 7 <
                            1 + Math.floor(1.5 * hash(group, row + block)) &&
                        hash(group + 7, row + block) <
                            (block === 1 ? 0.52 : 0.7) + depth * 0.23;
                    const rank = gap
                        ? 0.62 + 0.37 * hash(id, 2)
                        : 0.02 +
                          0.35 * hash(31 + block * 7 + row, group) +
                          0.08 * hash(id, 1) +
                          0.08 * depth +
                          (block === 1 ? 0 : 0.065);
                    seats.push({
                        at: new Vector3(sx * (near + 0.3), seatY, z),
                        facing: sx,
                        depth,
                        rank,
                        shirt: festivalShirt(block, row, seat),
                        skin:
                            skins[Math.floor(hash(id, 5) * skins.length)] ??
                            "#c99a74",
                    });
                }
            }
            // The next step hides all but the top of the riser. Give that
            // face a deep shade and leave the tread in warm skylight.
            if (block < 2)
                for (let step = 0; step < (rows - 2) * 3; step++) {
                    const near = seatsStart + step * (tread(rows) / 3);
                    const height = ((rows - 1) * rowRise) / ((rows - 2) * 3);
                    const y = firstSeat + (step + 1) * height;
                    box(
                        near,
                        near + tread(rows) / 3,
                        firstSeat,
                        y,
                        z1,
                        z1 + aisleWidth,
                        palette.aisle,
                        0,
                        { step: (at) => (at - y) / height + 0.45 },
                    );
                }
        }
        //  A cheek closes each end of the stand, stepped up with the
        //  outer block's tiers, each step a cheek's rise over its row, to
        //  a pier past its back wall's cap, framed in the trim along its
        //  front. A continuous timber board and handrail follow the pitch.
        {
            const wall = front + 0.3 + outerRows * rowDepth;
            const capTop = firstSeat + (outerRows - 1) * rowRise + 0.85;
            const stepTop = (row: number) =>
                firstSeat + rowRise + row * rise(outerRows) + cheekRise;
            for (const side of [-1, 1]) {
                const inner = (side * total) / 2;
                const outer = inner + side * cheekThickness;
                const z = (inner + outer) / 2;
                const last = outerRows - 3;
                const joint = (row: number, lift: number): Point => [
                    seatsStart + row * tread(outerRows),
                    stepTop(row) + lift,
                    z,
                ];
                // Cover the noses of the steps, then carry the rail on
                // short uprights from the front pier to the back cap.
                end.beam({
                    from: joint(0, 0.02),
                    to: joint(last, 0.02),
                    width: 0.55,
                    thickness: cheekThickness + 0.06,
                    color: palette.trim,
                });
                for (let row = 0; row <= last; row += 2)
                    end.beam({
                        from: joint(row, 0.12),
                        to: joint(row, 0.74),
                        width: 0.11,
                        color: palette.back,
                    });
                end.beam({
                    from: joint(0, 0.74),
                    to: joint(last, 0.74),
                    width: 0.15,
                    color: palette.plank,
                });
                const z0 = Math.min(inner, outer);
                const z1 = Math.max(inner, outer);
                for (let row = 0; row < outerRows - 2; row++)
                    box(
                        seatsStart + row * tread(outerRows),
                        row === outerRows - 3
                            ? wall - 0.1
                            : seatsStart + (row + 1) * tread(outerRows),
                        firstSeat,
                        stepTop(row),
                        z0,
                        z1,
                        palette.cheek,
                        0,
                        {
                            step: (y) => (y - stepTop(row)) / rowRise + 1,
                        },
                    );
                box(
                    wall - 0.1,
                    wall + 0.5,
                    -0.2,
                    capTop + cheekFrame,
                    z0,
                    z1,
                    palette.cheek,
                );
                box(
                    seatsStart - 0.02,
                    seatsStart + cheekFrame,
                    firstSeat,
                    stepTop(0) + cheekFrame,
                    z0 - 0.02,
                    z1 + 0.02,
                    palette.trim,
                );
            }
        }
        //  Each block's back wall behind its last row, highest behind the
        //  middle block, with a timber cap.
        const middleWall = front + 0.3 + rows * rowDepth;
        for (let block = 0; block < 3; block++) {
            const blockRows = block === 1 ? rows : outerRows;
            const z0 = -total / 2 + block * (blockWidth + aisleWidth);
            const z1 = z0 + blockWidth;
            //  The middle block's wall closes both aisles, whose stairs
            //  climb beside it to its last row.
            const aisles = block === 1 ? aisleWidth : 0;
            const wall = front + 0.3 + blockRows * rowDepth;
            const height = firstSeat + (blockRows - 1) * rowRise + 0.52;
            // The raised centre carries the painted board. Leave sky
            // behind the groups at either side of it.
            if (block === 1) {
                const sign = placeSign(stand);
                const half = sign.width / 2;
                const sill = height + 0.15;
                const eave = sign.y - sign.height / 2;
                // A shaded commentary booth under the sign. Its canopy
                // projects over the glazing, leaving a dark brow above it.
                const ceiling = eave - 0.22;
                box(wall, wall + 0.4, sill, ceiling, -half, half, palette.back);
                box(
                    wall - 0.62,
                    wall + 0.42,
                    ceiling,
                    eave,
                    -half - 0.24,
                    half + 0.24,
                    palette.trim,
                    0,
                    { under: true },
                );
                for (const pane of [-1, 0, 1]) {
                    const center = (pane * half * 2) / 3;
                    const span = half * 0.29;
                    box(
                        wall - 0.05,
                        wall,
                        sill + 0.13,
                        ceiling - 0.13,
                        center - span,
                        center + span,
                        pane === 0 ? "#544341" : "#aa7451",
                        pane === 0 ? 0 : 0.46,
                        {},
                        { footShade: 0.35 },
                    );
                }
            }
            box(
                wall,
                wall + 0.4,
                -0.2,
                height,
                z0 - aisles,
                z1 + aisles,
                palette.back,
            );
            //  The cap, out past the columns' faces, so from the air its
            //  lit top and the shade under it outline the back.
            box(
                wall - 0.1,
                wall + backReach + backCapPast,
                height,
                height + 0.15,
                z0 - aisles,
                z1 + aisles,
                palette.cap,
            );
            //  Its back, as the world outside sees it: bays between steel
            //  columns, every other bay lit a step more and standing proud
            //  of the rest, two girts across the bays set back, a plinth
            //  along its foot, a muted sign in the end's colour, a small
            //  lamp on each column and a band in the end's colour lit under
            //  the cap. Each outer block gives its inner end to a stair
            //  tower against the middle block.
            const back = wall + backPanel;
            const tower =
                block === 1 ? 0 : Math.min(towerWidth, blockWidth * towerShare);
            const from = z0 - aisles + (block === 2 ? tower : 0);
            const to = z1 + aisles - (block === 0 ? tower : 0);
            const endColor = sx > 0 ? courtColors.blue : courtColors.orange;
            const signColor = `#${new Color(endColor)
                .lerp(new Color(palette.back), backSignMute)
                .getHexString()}`;
            const columns = Math.max(
                2,
                Math.round((to - from) / backColumnSpacing) + 1,
            );
            const columnAt = (column: number) =>
                from +
                backColumn / 2 +
                ((to - from - backColumn) * column) / (columns - 1);
            const lampTop = height - backBandTop - backBandHeight - 0.15;
            const washFrom = Math.max(lampTop - backWashReach, 0);
            for (let bay = 0; bay + 1 < columns; bay++) {
                const isProud = bay % 2 === 1;
                const glow = isProud ? backGlow * backBayLift : backGlow;
                const face = back + (isProud ? backBayProud : 0.02);
                const bay0 = Math.max(columnAt(bay), from + 0.1);
                const bay1 = Math.min(columnAt(bay + 1), to - 0.1);
                box(back, face, 0, washFrom, bay0, bay1, palette.back, glow);
                box(
                    back,
                    face,
                    washFrom,
                    height - 0.1,
                    bay0,
                    bay1,
                    palette.back,
                    glow * backWashLift,
                );
            }
            for (const share of [1 / 3, 2 / 3])
                box(
                    back + 0.02,
                    back + 0.14,
                    height * share - backGirt / 2,
                    height * share + backGirt / 2,
                    from,
                    to,
                    palette.kick,
                );
            const signMiddle = (from + to) / 2;
            const signHalf = ((to - from) * backSignShare) / 2;
            const signBottom = height / 3 + backGirt;
            const signTop = (height * 2) / 3 - backGirt;
            //  Hung on the columns' outer faces where it spans one, so no
            //  column cuts it, and on its bay's face where it spans none.
            const spansColumn = Array.from({ length: columns }, (_, column) =>
                columnAt(column),
            ).some(
                (zc) =>
                    zc + backColumn / 2 > signMiddle - signHalf &&
                    zc - backColumn / 2 < signMiddle + signHalf,
            );
            let signBay = 0;
            while (signBay + 2 < columns && columnAt(signBay + 1) <= signMiddle)
                signBay++;
            const sign = spansColumn
                ? wall + backReach
                : back + (signBay % 2 === 1 ? backBayProud : 0.02);
            box(
                sign,
                sign + 0.03,
                signBottom,
                signTop,
                signMiddle - signHalf,
                signMiddle + signHalf,
                palette.kick,
            );
            box(
                sign + 0.03,
                sign + 0.05,
                signBottom + backSignFrame,
                signTop - backSignFrame,
                signMiddle - signHalf + backSignFrame,
                signMiddle + signHalf - backSignFrame,
                signColor,
                backSignGlow,
            );
            const stripeHalf =
                ((signTop - signBottom - backSignFrame * 2) * backSignStripe) /
                2;
            box(
                sign + 0.05,
                sign + 0.06,
                (signBottom + signTop) / 2 - stripeHalf,
                (signBottom + signTop) / 2 + stripeHalf,
                signMiddle - signHalf + backSignFrame,
                signMiddle + signHalf - backSignFrame,
                palette.cap,
                backSignGlow,
            );
            for (let column = 0; column < columns; column++) {
                const zc = columnAt(column);
                box(
                    back + 0.02,
                    wall + backReach,
                    -0.2,
                    height,
                    zc - backColumn / 2,
                    zc + backColumn / 2,
                    palette.upright,
                    0,
                    {},
                    steel.upright,
                );
                box(
                    wall + backReach,
                    wall + backReach + 0.06,
                    lampTop - backLampSize,
                    lampTop,
                    zc - backLampSize / 2,
                    zc + backLampSize / 2,
                    palette.tierLight,
                    backLampGlow,
                );
            }
            //  The plinth, a little past the columns' faces so it covers
            //  their feet.
            box(
                back,
                wall + backReach + 0.04,
                -0.2,
                backPlinthHeight,
                from,
                to,
                palette.kick,
                backGlow,
            );
            box(
                back + 0.14,
                back + 0.18,
                height - backBandTop - backBandHeight,
                height - backBandTop,
                from + backColumn,
                to - backColumn,
                endColor,
                backBandGlow,
            );
            if (tower === 0) continue;
            //  The stair tower: from the outer block's back out to the
            //  middle block's columns, as high as the outer block, with a
            //  lit door at its foot and a lit slit over it.
            const towerStart = block === 0 ? z1 - tower : z0;
            const towerEnd = towerStart + tower;
            const towerFace = middleWall + backReach;
            box(
                wall + 0.4,
                towerFace,
                -0.2,
                height,
                towerStart,
                towerEnd,
                palette.back,
                backGlow,
            );
            box(
                wall + 0.3,
                towerFace + backCapPast,
                height,
                height + 0.15,
                towerStart - 0.1,
                towerEnd + 0.1,
                palette.cap,
            );
            const towerMiddle = (towerStart + towerEnd) / 2;
            //  Fitted to a narrow tower, a little in from its edges.
            const doorHalf =
                Math.max(Math.min(towerDoorWidth, tower - 0.3), 0.1) / 2;
            const slitHalf =
                Math.max(Math.min(towerSlitWidth, tower - 0.3), 0.1) / 2;
            box(
                towerFace,
                towerFace + 0.03,
                0,
                towerDoorHeight,
                towerMiddle - doorHalf,
                towerMiddle + doorHalf,
                palette.tierLight,
                towerDoorGlow,
            );
            box(
                towerFace,
                towerFace + 0.03,
                towerDoorHeight + 0.8,
                height - 0.8,
                towerMiddle - slitHalf,
                towerMiddle + slitHalf,
                palette.tierLight,
                towerSlitGlow,
            );
        }
    }
    return {
        geometry: bakeBeachLight(batch.build(), [], batch.gains),
        fittings: bakeBeachLight(fittings.build(), [], fittings.gains),
        seats,
        uprights,
    };
}

/** Leave room for the glass and net in front of the sunlit wings.
 * Limit reflected light in play without bleaching the timber or shirts. */
function limitStandLight(color: Node<"vec3">, limit: number) {
    const brightness = dot(color, vec3(0.2126, 0.7152, 0.0722));
    const gain = float(limit).div(max(brightness, limit));
    return color.mul(mix(gain, float(1), lobbyView));
}

/** The stand: lit by the court's key where the mask lets it, with a faint
 *  glow of its own so the stand reads as a shape in the dark, and the tier
 *  lights' glow on top. */
function createStandMaterial(
    { share, reach, tint }: Bounce,
    stand?: ReturnType<typeof measureEndStands>,
) {
    const mottled = stand !== undefined;
    const rail = stand?.quietTop ?? 0;
    const material = new MeshStandardNodeMaterial();
    material.roughnessNode = attribute("roughness", "float");
    const baked = attribute("color", "vec3") as unknown as Node<"vec3">;
    const glow = attribute("glow", "float") as unknown as Node<"float">;
    const phase = attribute("step", "float") as unknown as Node<"float">;
    //  The floodlit sand's light on the faces toward the court, from
    //  the walkway up.
    const towardCourt = smoothstep(
        0.5,
        0.9,
        normalWorld.x.mul(sign(positionWorld.x)).negate(),
    );
    const bounce = vec3(...tint).mul(
        fadeOut(0, reach, positionWorld.y).mul(towardCourt).mul(share),
    );
    //  Each step's inner corner in shade, lighter up its face, and a
    //  little variation across the boards and plaster.
    const grain = attribute<"vec4">("grain", "vec4");
    const mottle = grain.w;
    // The walkway is the only mottled top at sand level. Fade out
    // the joints between 40 cm boards before they crowd into a pixel.
    const plank = abs(positionWorld.x).mul(2.5);
    const seam = fadeOut(0.008, 0.045, abs(fract(plank).sub(0.5)));
    const joint = mottled
        ? seam
              .mul(fadeOut(0.04, 0.3, fwidth(plank)))
              .mul(fadeOut(0.04, 0.1, positionWorld.y))
              .mul(step(0.9, normalWorld.y))
              .mul(step(0.01, mottle))
        : float(0);
    const shaded = baked
        .mul(joint.mul(0.33).oneMinus())
        .mul(mix(float(0.32), float(1), smoothstep(0, 0.55, phase)))
        .mul(
            mottled
                ? float(1).add(mx_noise_float(grain.xyz).mul(mottle))
                : float(1),
        );
    // The frame catches the bounce. Shade the arcade below the
    // seats without touching the uprights or the daylight stream.
    const underRail = mottled
        ? mix(
              float(0.81),
              float(1),
              smoothstep(rail - 0.4, rail + 0.6, positionWorld.y),
          )
        : float(1);
    const color = shaded.mul(vec3(1).add(bounce)).mul(underRail);
    // The court lights still shade the match. In the lobby the
    // prelit stream already carries the key and bounce.
    const light = attribute<"vec3">("beachLight", "vec3");
    material.colorNode = color.mul(afternoon.oneMinus());
    // Under the canopy a player looks into shade at either end. Keep
    // a trace of the low sun on the steps and let the sky fill both
    // stands equally. Home looks in from the open side of the stand.
    const covered = vec3(...lobbyLight.sky.linear)
        .mul(0.72)
        .add(tone(matchLight.flood.color).mul(0.18));
    // The deck and back wall span the whole stand. Both corners
    // lie in sun, so mask the baked light at the pixel being drawn.
    let canopyShade: Node<"float"> = float(1);
    let exposure: Node<"float"> = float(0.04);
    if (stand) {
        const { lip, wall } = placePavilion(stand);
        // The central sail shades the ball lane, including the rail in
        // front of the first row. Let the sun back in towards the stairs.
        canopyShade = mix(
            float(0.68),
            float(1),
            smoothstep(
                stand.middle.half * 0.8,
                stand.middle.half * 1.6,
                abs(positionWorld.z),
            ),
        );
        const shoulder = clamp(
            abs(positionWorld.z)
                .sub(stand.total / 2 - shoulderWidth)
                .div(shoulderWidth),
            0,
            1,
        );
        const open = clamp(
            float(wall)
                .sub(abs(positionWorld.x))
                .div(wall - lip),
            0,
            1,
        );
        const gain = mix(
            float(0.14),
            float(0.44),
            smoothstep(rail - 0.65, rail, positionWorld.y),
        );
        exposure = exposure.add(max(shoulder, open).mul(gain));
    }
    const seen = mix(covered, light, mix(exposure, float(1), lobbyView));
    // The walkway and the plaster share the shade at ground
    // level. The deck shades the plaster directly beneath it.
    const recess = mottled ? smoothstep(0.01, surfaceMottle, mottle) : float(0);
    const shelter = smoothstep(rail - 4.5, rail - 0.48, positionWorld.y);
    const shadow = recess.mul(shelter.mul(0.81).add(0.09)).oneMinus();
    const day = beachHaze(
        shaded
            .mul(seen.add(glow))
            .mul(shadow)
            .mul(mix(canopyShade, float(1), lobbyView)),
        positionWorld,
    );
    material.emissiveNode = mix(
        shaded
            .mul(glow)
            .mul(mottled ? 0.02 : 1)
            .add(color.mul(0.2)),
        limitStandLight(day, stand ? 0.24 : 0.15),
        afternoon,
    );
    material.name = "End stand";
    return material;
}

/** One spectator's card: a head and cap above a pair of
 *  shoulders, drawn in the card's square and cut out, in its seat's shirt
 *  and skin. A seat above the crowd's density draws nothing. */
function createCrowdMaterial(middle: number) {
    const shirt = attribute("crowdShirt", "vec3") as unknown as Node<"vec3">;
    const skin = attribute("crowdSkin", "vec3") as unknown as Node<"vec3">;
    const rank = attribute("crowdRank", "float") as unknown as Node<"float">;
    const shown = step(rank, crowdDensity);
    const p = uv();
    // A seated figure, from the waist to the cap. Overlap the neck
    // and shoulders so even a distant head stays on its shirt.
    const pose = fract(rank.mul(271));
    // A fan leans from the waist. Keep the hand and cap in the same
    // frame as the head, and leave room at the card edge for the wave.
    const lean = fract(pose.mul(13)).sub(0.5).mul(0.16);
    const side = mix(p.x, p.x.oneMinus(), step(0.5, pose)).add(lean.mul(p.y));
    const head = length(vec2(side.sub(0.48), p.y.sub(0.69).mul(1.24)));
    const isHead = fadeOut(0.202, 0.225, head);
    const neck = fadeOut(0.082, 0.11, abs(side.sub(0.48))).mul(
        fadeOut(0.56, 0.62, p.y),
    );
    const build = fract(pose.mul(17)).mul(0.23).add(0.91);
    const body = length(
        vec2(side.sub(0.5).mul(build), p.y.sub(0.12).mul(1.12)),
    );
    const isBody = fadeOut(0.398, 0.428, body);
    const material = new MeshBasicNodeMaterial({ alphaTest: 0.5 });
    // One in five raises a hand. The sleeve joins the arm behind
    // the shoulder. Turn down small details as faces fall below 5 px.
    const detail = fadeOut(0.07, 0.15, fwidth(p.x));
    const waving = step(0.8, fract(pose.mul(2)));
    const reach = side.sub(p.y.mul(0.4).add(0.54));
    const arm = fadeOut(0.043, 0.069, abs(reach))
        .mul(smoothstep(0.25, 0.32, p.y))
        .mul(fadeOut(0.81, 0.89, p.y))
        .mul(waving);
    const hand = fadeOut(
        0.074,
        0.095,
        length(vec2(side.sub(0.88), p.y.sub(0.855).mul(0.84))),
    ).mul(waving);
    const hasCap = step(0.75, fract(pose.mul(9)));
    const cap = fadeOut(0.218, 0.234, head)
        .mul(smoothstep(0.713, 0.75, p.y))
        .mul(hasCap);
    const brim = fadeOut(
        0.016,
        0.036,
        abs(p.y.sub(0.75).add(side.sub(0.48).mul(0.085))),
    )
        .mul(fadeOut(0.246, 0.276, abs(side.sub(0.428))))
        .mul(hasCap);
    const lens = vec2(abs(side.sub(0.48)).sub(0.062), p.y.sub(0.676).mul(1.65));
    const glasses = fadeOut(0.044, 0.063, length(lens))
        .mul(step(0.9, fract(pose.mul(11))))
        .mul(detail);
    const hairline = fract(pose.mul(7)).mul(0.11).add(0.714);
    const hair = smoothstep(
        0,
        0.036,
        p.y.sub(hairline).add(side.sub(0.48).abs().mul(0.28)),
    );
    const face = mix(skin, vec3(0.035, 0.024, 0.04), max(hair, glasses));
    const hat = max(cap, brim);
    const outline = max(max(isHead, hat), max(neck, isBody));
    const jersey = mix(
        shirt,
        skin.mul(0.54),
        neck.mul(smoothstep(0.395, 0.47, p.y)),
    );
    const person = mix(
        mix(jersey, face, isHead),
        mix(shirt.mul(1.42), vec3(0.72, 0.6, 0.44), step(0.65, pose)),
        hat,
    );
    const wave = max(arm, hand);
    const fabric = mix(person, skin, wave.mul(smoothstep(0.38, 0.44, p.y)));
    // Roll off the cheeks and shoulders toward the sides. The rim
    // always faces the sea, including behind the opposite end.
    const edge = mix(
        smoothstep(0.12, 0.4, body),
        smoothstep(0.055, 0.21, head),
        isHead,
    );
    const sea = mix(p.x, p.x.oneMinus(), step(0, positionWorld.x));
    const sun = edge.mul(smoothstep(0.32, 0.78, sea));
    const sky = vec3(...lobbyLight.sky.linear).mul(
        smoothstep(0.08, 0.78, p.y).mul(0.48).add(0.4),
    );
    const light = sky
        .mul(edge.mul(-0.3).add(1))
        .add(vec3(...lobbyLight.sun.linear).mul(sun.mul(0.62)));
    // The outer blocks catch a little more spill. Compress bright
    // shirts and let the same cool fill run across adjoining seats.
    const outer = step(middle, abs(positionWorld.z));
    const night = fabric
        .div(fabric.add(0.62))
        .mul(vec3(0.125, 0.142, 0.17))
        .mul(smoothstep(0.06, 0.83, p.y).mul(0.46).add(0.54))
        .add(vec3(0.026, 0.032, 0.051))
        .mul(outer.mul(0.89).add(1.05));
    // Keep individual shirts below the white panels of a passing ball.
    const daylight = fabric.mul(light);
    const shaded = daylight
        .div(daylight.add(0.62))
        .mul(outer.mul(0.21).add(0.28))
        .add(vec3(0.022, 0.026, 0.037));
    const crowd = mix(shaded, daylight, lobbyView);
    material.colorNode = mix(
        night,
        limitStandLight(beachHaze(crowd, positionWorld), 0.24),
        afternoon,
    );
    material.opacityNode = max(outline, wave);
    //  Folded to nothing above the density, so the draw skips its pixels.
    material.positionNode = positionLocal.mul(shown);
    material.name = "Crowd";
    return material;
}

const card = new PlaneGeometry(0.6, 0.78);
card.translate(0, 0.39, 0);

/** The two end stands, drawn from the arena's record. */
export function EndStands() {
    const numbers = useAppliedArena();
    if (!numbers) return null;
    return <Stands numbers={numbers} />;
}

function Stands({ numbers }: { numbers: ArenaNumbers }) {
    const built = useMemo(() => buildEndStands(numbers), [numbers]);
    const lobby = useSceneWhere() === SceneWhere.Lobby;
    const stand = useMemo(() => measureEndStands(numbers), [numbers]);
    const standMaterial = useMemo(
        () => createStandMaterial(standBounce, stand),
        [stand],
    );
    const fittingMaterial = useMemo(
        () => createStandMaterial(fittingBounce),
        [],
    );
    const crowd = useMemo(
        () => createCrowdMaterial(stand.middle.half),
        [stand.middle.half],
    );
    useEffect(
        () => () => {
            built.geometry.dispose();
            built.fittings.dispose();
        },
        [built],
    );
    useEffect(() => () => fittingMaterial.dispose(), [fittingMaterial]);
    useEffect(() => () => crowd.dispose(), [crowd]);
    useEffect(() => () => standMaterial.dispose(), [standMaterial]);
    return (
        <group>
            <mesh
                geometry={built.geometry}
                material={standMaterial}
                receiveShadow
            />
            <mesh geometry={built.fittings} material={fittingMaterial} />
            <Crowd seats={built.seats} material={crowd} />
            <FestivalRig stand={stand} lobby={lobby} />
        </group>
    );
}

function Crowd({
    seats,
    material,
}: {
    seats: readonly Seat[];
    material: MeshBasicNodeMaterial;
}) {
    const geometry = useMemo(() => {
        const geometry = card.clone();
        const shirt = new Float32Array(seats.length * 3);
        const skin = new Float32Array(seats.length * 3);
        const rank = new Float32Array(seats.length);
        const c = new Color();
        seats.forEach((seat, index) => {
            const fill =
                (1.32 - 0.68 * seat.depth) * (0.67 + 0.57 * hash(index, 6));
            // Keep a group's shirt colour recognisable through small
            // variations in dye and fading from the sun.
            c.set(seat.shirt)
                .offsetHSL(
                    (hash(index, 31) - 0.5) * 0.064,
                    (hash(index, 32) - 0.5) * 0.16,
                    (hash(index, 33) - 0.5) * 0.16,
                )
                .multiplyScalar(fill)
                .toArray(shirt, index * 3);
            c.set(seat.skin)
                .multiplyScalar(fill)
                .toArray(skin, index * 3);
            // Keep an empty stand at zero density.
            rank[index] = seat.rank;
        });
        geometry.setAttribute(
            "crowdShirt",
            new InstancedBufferAttribute(shirt, 3),
        );
        geometry.setAttribute(
            "crowdSkin",
            new InstancedBufferAttribute(skin, 3),
        );
        geometry.setAttribute(
            "crowdRank",
            new InstancedBufferAttribute(rank, 1),
        );
        return geometry;
    }, [seats]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    const meshRef = useRef<InstancedMesh>(null);
    useLayoutEffect(() => {
        const instances = meshRef.current;
        if (!instances) return;
        const matrix = new Matrix4();
        const turn = new Quaternion();
        const up = new Vector3(0, 1, 0);
        const one = new Vector3(1, 1, 1);
        const at = new Vector3();
        seats.forEach((seat, index) => {
            //  A card faces +z; a seat behind +x faces -x.
            turn.setFromAxisAngle(up, (-seat.facing * Math.PI) / 2);
            at.copy(seat.at);
            // Keep the pivot on the 40 cm bench. Friends lean forward or
            // sit back together without the whole row lining up.
            at.x += (hash(index, 17) - 0.5) * 0.26;
            at.z += (hash(index, 7) - 0.5) * 0.26;
            one.set(
                0.9 + 0.31 * hash(index, 11),
                1.04 + 0.61 * hash(index, 19),
                1,
            );
            instances.setMatrixAt(index, matrix.compose(at, turn, one));
        });
        instances.instanceMatrix.needsUpdate = true;
        instances.computeBoundingSphere();
    }, [seats]);
    return (
        <instancedMesh
            key={seats.length}
            ref={meshRef}
            args={[geometry, material, seats.length]}
            frustumCulled={false}
        />
    );
}
