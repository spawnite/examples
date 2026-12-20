import { inverseExposure } from "@spawnite/engine/nodes";
import {
    Color,
    FrontSide,
    Mesh,
    NormalBlending,
    SphereGeometry,
    type Object3D,
} from "three";
import {
    abs,
    clamp,
    dot,
    float,
    max,
    mix,
    normalView,
    positionViewDirection,
    smoothstep,
    sqrt,
    uniform,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { Side } from "../../rules/sides";
import { readGlowHue } from "../effects/effectLook";

//  The lit flight's rim: a soft line of light hugging the ball's whole
//  outline in the hitter's side's colour, hot at the edge and glowing out
//  from it, so the hit reads from every camera, the striker's chase camera
//  with the ball flying away included. A sphere a little larger than the
//  ball, seen through: each pixel reads how near the ball's outline its
//  sight line passes, so the ball's face and seams stay plain inside it.
//  One draw.

/** The line's half width and the glow inside it over the ball's edge, in
 *  the ball's radii, how bright the glow outside it is, and how far the
 *  line's middle is lifted toward white. */
const lineWidth = 0.08;
const innerReach = 0.22;
const innerShare = 0.45;
const outerShare = 0.85;
const lineHeat = 0.3;
/** The rim's own hue for each side, a fiery orange and a clear sky blue,
 *  deepened for a glow, so it stands off the warm sand, the court's orange
 *  and the sky. The hit's light, glints and tail take it too. */
const rimHues = {
    [Side.Orange]: readGlowHue("#ff7414"),
    [Side.Blue]: readGlowHue("#3ea2ff"),
} as const;

/** Writes into `out` the rim's hue for a hit by `side`'s car, or
 *  `fallback` for a hit with no car. */
export function writeRimHue(out: Color, side: Side | null, fallback: Color) {
    return out.copy(side === null ? fallback : rimHues[side]);
}

/** Segments around and down the sphere above Low and at it. */
const segments = { full: [32, 20], low: [20, 12] } as const;

/** What a rim's look reads, set each frame: its opacity, its brightness,
 *  the hitter's side's colour, and its size against the ball's. */
function createRimLook() {
    return {
        opacity: { value: 0 },
        brightness: { value: 1 },
        tint: { value: new Color() },
        scale: { value: 1.1 },
    };
}

export type RimLook = ReturnType<typeof createRimLook>;

/** A rim and the look its material reads. */
export interface BallRim {
    mesh: Mesh<SphereGeometry, MeshBasicNodeMaterial>;
    look: RimLook;
}

const noLook = createRimLook();

/** The look of the rim being drawn, kept on its mesh. */
function readLook(object: Object3D | null | undefined): RimLook {
    return (object?.userData.rimLook as RimLook | undefined) ?? noLook;
}

const shared = {
    opacity: uniform(0).onObjectUpdate(
        ({ object }) => readLook(object).opacity.value,
    ),
    brightness: uniform(1).onObjectUpdate(
        ({ object }) => readLook(object).brightness.value,
    ),
    tint: uniform(new Color()).onObjectUpdate(
        ({ object }) => readLook(object).tint.value,
    ),
    scale: uniform(1.1).onObjectUpdate(
        ({ object }) => readLook(object).scale.value,
    ),
};

/** One material for every rim, built under the loading screen by its
 *  copy. */
let material: MeshBasicNodeMaterial | undefined;

/** The rim's material. */
function readRimMaterial() {
    if (material) return material;
    material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: FrontSide,
        blending: NormalBlending,
        toneMapped: false,
        name: "Ball rim",
    });
    //  How far from the ball's centre the sight line passes, in the
    //  ball's radii: 1 grazes the ball's outline, and the shell's own edge
    //  is its scale.
    const facing = clamp(abs(dot(normalView, positionViewDirection)), 0, 1);
    const reach = sqrt(float(1).sub(facing.mul(facing))).mul(shared.scale);
    const line = float(1).sub(smoothstep(0, lineWidth, abs(reach.sub(1))));
    //  Over the ball's edge only: past the line the outer glow alone
    //  falls to nothing at the shell's edge.
    const inner = smoothstep(1 - innerReach, 1, reach)
        .mul(float(1).sub(smoothstep(1, 1 + lineWidth, reach)))
        .mul(innerShare);
    //  Squared, so the glow outside thins out softly to the shell's edge.
    const fall = float(1).sub(smoothstep(1, shared.scale, reach));
    const outer = fall
        .mul(fall)
        .mul(smoothstep(1, 1 + lineWidth, reach))
        .mul(outerShare);
    const body = clamp(max(line, max(inner, outer)), 0, 1);
    //  The side's colour throughout, a little hotter on the line.
    const colour = mix(shared.tint, vec3(1, 1, 1), line.mul(lineHeat));
    material.colorNode = colour.mul(shared.brightness).mul(inverseExposure);
    material.opacityNode = body.mul(shared.opacity);
    return material;
}

/** A hidden rim of unit radius, which its owner scales to the ball's
 *  radius times its look's scale, with fewer segments at Low. */
export function createBallRim({ isLow }: { isLow: boolean }): BallRim {
    const [around, down] = isLow ? segments.low : segments.full;
    const look = createRimLook();
    const mesh = new Mesh(
        new SphereGeometry(1, around, down),
        readRimMaterial(),
    );
    mesh.userData.rimLook = look;
    //  Over the tail, which lies over the ball.
    mesh.renderOrder = 4;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return { mesh, look };
}
