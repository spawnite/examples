import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    Quaternion,
    Vector3,
} from "three";
import { lobbyLight } from "../light/lobbyLight";

export type Point = [x: number, y: number, z: number];
/** Strength of the grain across the boardwalk and plaster. */
export const surfaceMottle = 0.075;
// Negative strength reverses the noise on wood and keeps it out of
// the plaster shadow and the boardwalk's joints.
export const timberGrain = -0.58;

/** A box's finish, as `BoxBatch.add` takes it. */
export interface BoxFinish {
    roughness?: number;
    footShade?: number;
    mottle?: number;
    sandBounce?: number;
}

/** The stand's concrete and paint: matte. */
const standRoughness = 0.95;

/** The dark stained concrete and timber of the tiers and their backing. */
export const palette = {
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

/** A pseudo-random number in 0..1 from two integers, the same every run. */
export function hash(a: number, b: number) {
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
export class BoxBatch {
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

/** Lay out the timber in distances from the court's centre. Reflect
 * the joints before cutting a beam, so each face still winds outward. */
export function createEndBuilder(batch: BoxBatch, sx: number, mottle = 0) {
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
