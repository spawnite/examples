import { measureLength } from "@spawnite/engine/core";
import { inverseExposure } from "@spawnite/engine/nodes";
import {
    Color,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedMesh,
    MathUtils,
    Matrix4,
    NormalBlending,
    Quaternion,
    SphereGeometry,
    Vector3,
} from "three";
import {
    abs,
    acos,
    atan,
    cameraPosition,
    clamp,
    cos,
    dFdx,
    dFdy,
    dot,
    faceDirection,
    float,
    floor as roundDown,
    fract,
    instancedBufferAttribute,
    length,
    max,
    mix,
    mod,
    normalize,
    normalWorld,
    positionGeometry,
    positionView,
    positionWorld,
    pow,
    select,
    sin,
    smoothstep,
    step,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
    measureDomeShare,
    readSetDome,
    readSetShell,
    readShellFit,
} from "../../ball/setDome";
import type { Tuning } from "../../tuning/defaults";
import { Side } from "../../rules/sides";
import { readBallClearNode, type BallClear } from "../ball/ballClear";
import { measureLatticeGap } from "../court/courtMaterials";

//  A shell of hexagons marks how near the ball's surface must come. A set
//  grows it from the roof in the side's color. A miss stands it in gray at
//  once, as the press was judged, then drops it, and draws it back from a
//  ball that comes in late. The room's word on the page's guess changes the
//  color, and the size only goes on from what was drawn.

/** The lantern's clock, sizes and inks. */
export const lanternLook = {
    /** A set's shell reaches full size in this time. */
    swellSeconds: 0.4,
    rimInSeconds: 0.1,
    /** The second beat lights the edge just as it reaches full size.
     *  The front holds there while the rim and band fade together. */
    set: {
        front: { from: 0.14, to: 1, seconds: 0.4 },
        onset: { from: 0, at: 0.14, to: 0.26, light: 0.9 },
        crest: { from: 0.26, at: 0.4, to: 0.58 },
        out: { from: 0.68, to: 0.96 },
    },
    /** A miss stands whole from its first frame, then its front falls and
     *  it shrinks to `dropTo` of its size. Its cells go out in mirrored
     *  groups around the car. An incoming ball can shrink it to the smaller
     *  of its final radius and `leastRadius` in meters. */
    miss: {
        holdSeconds: 0.25,
        dropSeconds: 0.5,
        dropTo: 0.4,
        frontTo: 0.2,
        leastRadius: 0.4,
        crestLight: 0.85,
        foot: 0.35,
        footLight: 0.9,
        fizzle: { from: 0.3, to: 0.5 },
        groupSpread: 0.5,
        out: { from: 0.36, to: 0.5 },
        light: 0.95,
    },
    /** The court lattice projected from the crown. The cell radius counts
     *  cells from the crown to the base. Line width is capped in pixels. */
    hex: {
        cellRadius: 4.5,
        cell: 1.2,
        line: 0.045,
        insideLine: 0.55,
        tail: 1.25,
        hotDepth: 0.1,
        hotWidth: 0.6,
        sand: { from: 0.02, to: 0.14 },
        faceLight: 0.9,
        sideLight: 1.4,
        row: { from: -0.08, to: 0 },
        widestPixels: 4,
    },
    /** Each strut: a narrow hot core, as a share of its half width, in a
     *  saturated glow as wide again as `glow` times it, at `glowLight`;
     *  and how much a beat lights the struts. */
    strut: {
        core: 0.5,
        glow: 2.4,
        glowLight: 0.9,
        crestLight: 0.7,
    },
    /** The rim where the shell turns edge on to the eye: where it starts
     *  and where it is whole, as shares of the way to edge on, and its
     *  light. It shows only where the band is: from `ahead` above the
     *  front, about a cell, brightest at it, out by `behind` below it, and
     *  it closes round over the crown as the front reaches it. */
    rim: {
        from: 0.8,
        to: 0.97,
        light: 0.75,
        ahead: 0.1,
        behind: 0.18,
        feet: 0.12,
    },
    /** How light the far half of the shell draws for a camera outside it,
     *  so its near and far lattices part. */
    farLight: 0.4,
    /** How far the middle of the view clears for a camera inside the
     *  shell, from the middle out, as the tangent of the angle off the
     *  view's middle, the most it clears, and how far out it reaches as a
     *  miss opens: the lattice lives at the sides of the view. A miss keeps
     *  a faint arc below the middle, between the car and the ball, at
     *  `missLow`. The clear holds for a camera up to `reach` times the
     *  reach from the dome base. */
    insideClear: {
        from: 0.2,
        to: 0.85,
        most: 1,
        opened: { from: 0.65, to: 1.05 },
        missLow: 0.5,
        reach: 1.7,
    },
    /** The sphere's segments round and up: enough that the rim stays round
     *  at a teammate's distance. */
    segments: { around: 64, up: 16 },
    /** Metres from any camera inside which it fades out. */
    nearEye: { gone: 0.7, whole: 1.5 },
    /** How far it dims over the ball's disc. */
    ballDim: 0.95,
    /** Each side's inks, linear: the hot core at the front, the core
     *  behind it, and the saturated glow round both, vivid off the sand
     *  and the night sky alike; and a miss's, a pale cool grey whose glow
     *  is never darker than the sand, and draws at `missGlow`. */
    inks: {
        [Side.Orange]: {
            hot: new Color(1.55, 0.78, 0.21),
            core: new Color(1.28, 0.39, 0.055),
            glow: new Color(1, 0.105, 0.006),
        },
        [Side.Blue]: {
            hot: new Color(0.25, 0.85, 1.6),
            core: new Color(0.045, 0.49, 1.32),
            glow: new Color(0.008, 0.15, 1.1),
        },
        miss: {
            hot: new Color(0.78, 0.86, 1),
            core: new Color(0.56, 0.65, 0.82),
            glow: new Color(0.3, 0.4, 0.56),
        },
    },
    missGlow: 0.75,
    /** The band over the ball: its half width, metres, how far out from
     *  the ball's surface it draws, a set's near-white flare, its seconds
     *  and how much it veils the ball's middle and its outline, so the
     *  panels read through it, and the sharpness of the rim a set leaves
     *  round the ball while the lantern lasts. */
    band: {
        halfWidth: 0.05,
        lift: 1.04,
        flareSeconds: 0.1,
        flareCover: { middle: 0.08, outline: 0.5 },
        rimSharpness: 4,
    },
};

/** Development's switch for the band over the ball: off by default, since
 *  a set is told by its tether and the pop at the ball. */
export const setLanternDev = { isBandShown: false };

/** One press on the page. */
export interface LanternPress {
    side: Side;
    took: boolean;
    startSeconds: number;
    /** A miss on a ball in reach, refused at the net or for its speed, as
     *  the presser's own page guessed it: its shell stays whole on the
     *  ball. */
    isReached?: boolean;
    /** What `draw` keeps on this page alone: the most of its size a miss
     *  still shows, since a ball came in or the room turned a set into a
     *  miss, and the least a set shows, since the room turned a miss into
     *  one. */
    mostSize?: number;
    leastSize?: number;
    /** Also `draw`'s: the size and outcome it last drew. */
    drawn?: { size: number; took: boolean };
}

/** One frame of a press's lantern. */
export interface LanternFrame {
    /** How far the shell has expanded from the roof to the dome. */
    swell: number;
    /** Horizontal radius in meters, and how much of the band stands. */
    radius: number;
    fade: number;
    /** The band's front, as a share of the way from the base to the
     *  crown; the rim's light against the band's; the crest's beat, 0 to
     *  1; whether it draws in the miss's slate; how far the middle of an
     *  inside view has opened; and the share of its cells gone out. */
    front: number;
    rim: number;
    crest: number;
    cool: number;
    open: number;
    fizzle: number;
}

/** The frame of `press` `age` seconds in, growing to radius `reach`;
 *  null before it starts and once it is gone. */
export function readLanternFrame(
    press: Pick<LanternPress, "took">,
    age: number,
    reach: number,
): LanternFrame | null {
    if (age < 0) return null;
    if (press.took) {
        const swell = easeOutQuad(age / lanternLook.swellSeconds);
        const radius = reach * swell;
        const look = lanternLook.set;
        if (age >= look.out.to) return null;
        const { front } = look;
        return {
            swell,
            radius,
            fade: 1 - MathUtils.smoothstep(age, look.out.from, look.out.to),
            front: MathUtils.lerp(
                front.from,
                front.to,
                easeOutQuad(age / front.seconds),
            ),
            rim: MathUtils.smoothstep(age, 0, lanternLook.rimInSeconds),
            crest: Math.max(
                look.onset.light * readPulse(age, look.onset),
                readPulse(age, look.crest),
            ),
            cool: 0,
            open: 0,
            fizzle: 0,
        };
    }
    const look = lanternLook.miss;
    if (age >= look.out.to) return null;
    const drop = MathUtils.smoothstep(age, look.holdSeconds, look.dropSeconds);
    const size = MathUtils.lerp(1, look.dropTo, drop);
    return {
        swell: size,
        radius: reach * size,
        fade:
            look.light *
            (1 - MathUtils.smoothstep(age, look.out.from, look.out.to)),
        front: MathUtils.lerp(1, look.frontTo, drop),
        rim: 1,
        crest:
            look.crestLight *
            (1 - MathUtils.smoothstep(age, 0, look.holdSeconds)),
        cool: 1,
        open: drop,
        fizzle: MathUtils.smoothstep(age, look.fizzle.from, look.fizzle.to),
    };
}

/** The most light the band's lattice shows anywhere up the shell with
 *  its front at `front`, 0 to 1, as the shader lights it, so a test can
 *  hold the rim to it. */
export function readBandLight(front: number) {
    if (front < 0) return 0;
    const { hex } = lanternLook;
    const sand = (rise: number) =>
        MathUtils.smoothstep(rise, hex.sand.from, hex.sand.to);
    let most = 0;
    for (let rise = 0; rise <= 1; rise += 0.01) {
        const behind = front - rise;
        if (behind < 0) break;
        const left = 1 - behind / hex.tail;
        const taper = (left > 0 ? left * Math.sqrt(left) : 0) * sand(rise);
        most = Math.max(most, taper);
    }
    return most;
}

/** The longest any press's lantern lasts, seconds. */
export const lanternSeconds = Math.max(
    lanternLook.set.out.to,
    lanternLook.miss.out.to,
);

/** A share eased out, clamped to 0 to 1. */
function easeOutQuad(share: number) {
    const rest = 1 - MathUtils.clamp(share, 0, 1);
    return 1 - rest * rest;
}

/** A pulse that rises from `from` to its peak `at` and falls by `to`. */
function readPulse(
    age: number,
    { from, at, to }: { from: number; at: number; to: number },
) {
    return (
        MathUtils.smoothstep(age, from, at) *
        (1 - MathUtils.smoothstep(age, at, to))
    );
}

/** When a heard press starts on this page: the page's own press at its
 *  tick, since its car is drawn at the page's own clock; another car's
 *  when the page hears it, since that car is drawn behind by the stream's
 *  delay, so its lantern swells in full alongside it. */
export function readLanternStart(
    heard: { startSeconds: number },
    isOwn: boolean,
    nowSeconds: number,
) {
    return isOwn ? heard.startSeconds : nowSeconds;
}

/** Eight domes. The optional guide uses two more halves per ball. */
const mostInstances = 24;

/** One hemisphere scaled to where a touching ball is in the press's reach. */
export function createLanterns(clear: BallClear) {
    const geometry = new SphereGeometry(
        1,
        lanternLook.segments.around,
        lanternLook.segments.up,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2,
    );
    const attribute = (name: string, size = 4) => {
        const values = new InstancedBufferAttribute(
            new Float32Array(mostInstances * size),
            size,
        );
        values.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, values);
        return values;
    };
    const look = attribute("lanternLook");
    const body = attribute("lanternBody");
    const base = attribute("lanternBase", 3);
    const sweeps = attribute("lanternSweep");
    const attributes = { look, body, base, sweeps };
    const all = Object.values(attributes);
    const mesh = new InstancedMesh(
        geometry,
        createLanternMaterial(clear, attributes),
        mostInstances,
    );
    mesh.name = "set range";
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.count = 0;
    mesh.visible = false;
    let count = 0;
    return {
        mesh,
        begin() {
            count = 0;
        },
        /** Draw at the moving roof, including when the press misses a distant ball. */
        draw(
            press: LanternPress,
            {
                age,
                centre,
                tuning,
                ball,
                ballRadius,
            }: {
                age: number;
                centre: Readonly<Vector3>;
                tuning: Readonly<Tuning>;
                ball: Readonly<Vector3> | null;
                ballRadius: number;
            },
        ) {
            const dome = readSetDome(tuning.setReach, tuning, ballRadius);
            const shell = readSetShell(dome, ballRadius);
            const frame = readLanternFrame(press, age, shell.radius);
            if (!frame || frame.fade <= 0) return false;
            const last = press.drawn;
            if (last && last.took !== press.took) {
                if (press.took) press.leastSize = last.size;
                else press.mostSize = Math.min(press.mostSize ?? 1, last.size);
            }
            if (!press.took && ball) {
                const fit = readShellFit(
                    measureLength(ball.x - centre.x, ball.z - centre.z),
                    ball.y - centre.y,
                    ballRadius,
                    shell,
                );
                //  A ball that comes in after a miss pushes the shell back,
                //  so it is never shown reaching a ball it did not take.
                const most = press.mostSize ?? 1;
                if (!press.isReached)
                    press.mostSize = MathUtils.clamp(
                        fit,
                        Math.min(
                            most,
                            lanternLook.miss.dropTo,
                            lanternLook.miss.leastRadius / shell.radius,
                        ),
                        most,
                    );
            }
            const size = press.took
                ? Math.max(frame.swell, press.leastSize ?? 0)
                : Math.min(frame.swell, press.mostSize ?? 1);
            press.drawn = { size, took: press.took };
            // Keep the matrix invertible at the first frame's zero size.
            const radius = Math.max(0.001, shell.radius * size);
            const height = Math.max(0.001, shell.height * size);
            const write = (
                at: Readonly<Vector3>,
                rotation: Quaternion,
                flare?: number,
            ) => {
                if (count >= mostInstances) return;
                const isBand = flare !== undefined;
                matrix.compose(at, rotation, scale);
                mesh.setMatrixAt(count, matrix);
                look.setXYZW(
                    count,
                    frame.fade,
                    frame.fizzle,
                    press.side === Side.Blue ? 1 : 0,
                    isBand ? 1 : 0,
                );
                body.setXYZW(
                    count,
                    height,
                    radius,
                    flare ?? frame.open,
                    press.took ? 1 : 0,
                );
                base.setXYZ(count, centre.x, centre.y, centre.z);
                sweeps.setXYZW(
                    count,
                    frame.front,
                    frame.rim,
                    frame.crest,
                    frame.cool,
                );
                count++;
            };
            scale.set(radius, height, radius);
            write(centre, noTurn);
            if (!ball || !setLanternDev.isBandShown || !press.took) return true;
            const near = measureDomeShare(
                measureLength(ball.x - centre.x, ball.z - centre.z),
                ball.y - centre.y,
                dome,
            );
            if (frame.swell < near) return true;
            // Invert the quadratic swell to time the optional flare.
            const arrival =
                lanternLook.swellSeconds * (1 - Math.sqrt(1 - near));
            const flare =
                1 -
                MathUtils.smoothstep(
                    age - arrival,
                    0,
                    lanternLook.band.flareSeconds,
                );
            scale.setScalar(ballRadius * lanternLook.band.lift);
            write(ball, noTurn, flare);
            write(ball, inverted, flare);
            return true;
        },
        finish() {
            mesh.count = count;
            mesh.visible = count > 0;
            mesh.instanceMatrix.needsUpdate = true;
            for (const attribute of all) {
                attribute.needsUpdate = true;
                attribute.clearUpdateRanges();
                attribute.addUpdateRange(0, count * attribute.itemSize);
            }
        },
    };
}

const matrix = new Matrix4();
const scale = new Vector3();
const noTurn = new Quaternion();
const inverted = new Quaternion(1, 0, 0, 0);

/** The lantern's paint: the hex band, its hot edge and the rim, their
 *  fades, and the band over the ball. */
function createLanternMaterial(
    clear: BallClear,
    attributes: Record<
        "look" | "body" | "base" | "sweeps",
        InstancedBufferAttribute
    >,
) {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        blending: NormalBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
        forceSinglePass: true,
        name: "Set range",
    });
    const look = instancedBufferAttribute<"vec4">(attributes.look, "vec4");
    const body = instancedBufferAttribute<"vec4">(attributes.body, "vec4");
    const car = instancedBufferAttribute<"vec3">(attributes.base, "vec3");
    const sweeps = instancedBufferAttribute<"vec4">(attributes.sweeps, "vec4");
    const fade = look.x;
    const fizzle = look.y;
    const isBlue = look.z;
    const isBand = look.w;
    const height = body.x;
    const radius = body.y;
    //  The band's flare over the ball, or how far a lantern's inside view
    //  has opened.
    const flare = body.z;
    const open = body.z;
    const isSet = body.w;
    const front = sweeps.x;
    const rimLife = sweeps.y;
    const crest = sweeps.z;
    const cool = sweeps.w;
    const way = normalize(positionGeometry.toVarying("lanternWay"));
    const toEye = normalize(cameraPosition.sub(positionWorld));
    const edge = float(1).sub(abs(normalWorld.dot(toEye)));
    const rise = clamp(way.y, 0, 1);
    const { hex, strut, rim: rimLook, insideClear } = lanternLook;
    const axes = vec3(radius, height, radius);
    const eye = cameraPosition.sub(car).div(axes);
    const inside = float(1).sub(smoothstep(1, insideClear.reach, length(eye)));
    //  Lay the hexagons flat over the crown, then bend them down the
    //  meridians. Each step on the plane covers the same angle of arc.
    const angleStep = Math.PI / (2 * hex.cellRadius);
    const plane = way.xz
        .div(max(length(way.xz), 0.0001))
        .mul(acos(rise))
        .mul(hex.cell / angleStep);
    const gap = measureLatticeGap(plane, hex.cell);
    //  Each cell's centre, as `measureLatticeGap` finds it.
    const inCells = plane.div(hex.cell);
    const span = vec2(1, Math.sqrt(3));
    const a = mod(inCells, span).sub(span.mul(0.5));
    const b = mod(inCells.sub(span.mul(0.5)), span).sub(span.mul(0.5));
    const near = select(dot(a, a).lessThan(dot(b, b)), a, b);
    const centre = inCells.sub(near);
    //  The front lights whole rows of cells: a strut takes the light of
    //  the lower of the two cells it parts, the neighbour across the edge
    //  nearest it, a cell apart in one of six ways. So the band's top is
    //  the closed upper edges of its top row, never loose struts.
    const sixths = roundDown(
        atan(near.y, near.x)
            .div(Math.PI / 3)
            .add(0.5),
    );
    const acrossWay = sixths.mul(Math.PI / 3);
    const across = vec2(cos(acrossWay), sin(acrossWay));
    const neighbor = centre.add(across);
    const lower = cos(max(length(centre), length(neighbor)).mul(angleStep));
    const rowLit = smoothstep(hex.row.from, hex.row.to, front.sub(lower));
    const behind = front.sub(rise);
    const taper = pow(clamp(float(1).sub(behind.div(hex.tail)), 0, 1), 1.5)
        .mul(rowLit)
        .mul(smoothstep(hex.sand.from, hex.sand.to, rise));
    //  A miss keeps a ring at its foot, a pulse round the car.
    const { miss } = lanternLook;
    const missFoot = float(1)
        .sub(smoothstep(miss.foot * 0.5, miss.foot, rise))
        .mul(smoothstep(hex.sand.from, hex.sand.to, rise))
        .mul(miss.footLight)
        .mul(cool);
    const banded = max(taper, missFoot);
    //  Hot only on the joined rows at the front.
    const hotShare = float(1)
        .sub(smoothstep(0, hex.hotDepth, behind))
        .mul(rowLit);
    const hot = hotShare.mul(taper);
    //  A miss puts its cells out in small groups, two cells across, each
    //  group fading whole with its mirror across the car, so both sides of
    //  a view go out together, all gone as the fizzle ends.
    const group = roundDown(
        vec2(abs(centre.x), centre.y).div(vec2(2, Math.sqrt(3))),
    );
    const groupNumber = fract(
        sin(dot(group, vec2(39.3468, 11.1353))).mul(24634.6345),
    ).mul(miss.groupSpread);
    const kept = float(1).sub(
        smoothstep(groupNumber, groupNumber.add(1 - miss.groupSpread), fizzle),
    );
    //  Measure only across this edge, as on the court glass. Near the
    //  silhouette a pixel spans a long way along a strut. Counting that
    //  distance in its width smears it across the cell.
    const spanAcross = vec2(dot(across, dFdx(plane)), dot(across, dFdy(plane)));
    const footprint = max(length(spanAcross), 1e-4);
    //  Each strut: a narrow hot core in a saturated glow, wider at the
    //  front and at the crest, thinner for a camera inside, and never
    //  wider on screen than a few pixels close to the eye.
    const halfWidth = clamp(
        float(hex.line)
            .mul(float(1).add(hot.mul(hex.hotWidth).mul(float(1).add(crest))))
            .mul(mix(float(1), float(hex.insideLine), inside)),
        footprint.mul(0.6),
        footprint.mul(hex.widestPixels),
    );
    const coreHalf = max(halfWidth.mul(strut.core), footprint.mul(0.5));
    const feather = footprint.mul(0.6);
    const strutCore = float(1).sub(
        smoothstep(coreHalf.sub(feather), coreHalf.add(feather), gap),
    );
    //  A miss's glow is fainter, so it draws no outline round its core.
    const strutGlow = float(1)
        .sub(
            smoothstep(coreHalf, halfWidth.mul(strut.glow).add(footprint), gap),
        )
        .mul(strut.glowLight)
        .mul(mix(float(1), float(lanternLook.missGlow), cool));
    //  Brightest where the shell curves into its sides, edge on to the eye,
    //  so the reach holds through the net.
    const sides = mix(
        float(hex.faceLight),
        float(hex.sideLight),
        smoothstep(0.3, 0.95, edge),
    );
    //  At a grazing angle a pixel can span several edges. Ease the last
    //  compressed cells into the rim before they become solid wedges.
    const resolved = mix(
        float(1),
        float(0.35),
        smoothstep(hex.cell / 14, hex.cell / 5, footprint),
    );
    const lattice = max(strutCore, strutGlow)
        .mul(resolved)
        .mul(banded)
        .mul(kept)
        .mul(sides)
        .mul(float(1).add(crest.mul(strut.crestLight)));
    //  The rim where the shell turns edge on shows only where the band is:
    //  from about a cell ahead of the front, brightest at it, out a little
    //  behind it, closing round over the crown; its feet fade in over the
    //  sand.
    const ahead = rise.sub(front);
    const wave = mix(
        float(1).sub(smoothstep(0, rimLook.behind, behind)),
        float(1).sub(smoothstep(0, rimLook.ahead, ahead)),
        step(0, ahead),
    );
    const rim = smoothstep(rimLook.from, rimLook.to, edge)
        .mul(rimLook.light)
        .mul(smoothstep(0, rimLook.feet, rise))
        .mul(wave)
        .mul(rimLife)
        .mul(float(1).sub(fizzle));
    //  For a camera inside the shell the middle of its view clears, the
    //  same rule for every camera, so the presser's own view stays open
    //  and the lattice lives at its sides; a miss opens it wider.
    const offMiddle = length(positionView.xy).div(
        max(positionView.z.negate(), 0.01),
    );
    //  A miss keeps a faint arc below the middle, between the car and the
    //  ball.
    const belowMiddle = float(1).sub(
        smoothstep(
            -0.02,
            0.06,
            positionView.y.div(max(positionView.z.negate(), 0.01)),
        ),
    );
    const middleCover = mix(
        float(1),
        max(
            smoothstep(
                mix(
                    float(insideClear.from),
                    float(insideClear.opened.from),
                    open,
                ),
                mix(float(insideClear.to), float(insideClear.opened.to), open),
                offMiddle,
            ),
            belowMiddle.mul(cool).mul(insideClear.missLow),
        ),
        inside.mul(insideClear.most),
    );
    //  For a camera outside it, the far half draws fainter, so its near
    //  and far lattices part. Inside, every face is the far half.
    const isFar = step(faceDirection, float(0));
    const farCover = mix(
        float(1),
        float(lanternLook.farLight),
        isFar.mul(float(1).sub(inside)),
    );
    //  A fine dark stroke around the bright base reads against lit sand.
    const pixel = max(length(vec2(dFdx(rise), dFdy(rise))), 1e-4);
    const border = float(1)
        .sub(smoothstep(pixel.mul(3), pixel.mul(4), rise))
        .mul(rimLife);
    const bright = float(1).sub(
        smoothstep(
            pixel.mul(0.55),
            pixel.mul(1.65),
            abs(rise.sub(pixel.mul(1.8))),
        ),
    );
    const lantern = max(max(lattice, rim), border)
        .mul(middleCover)
        .mul(farCover);
    const fromCar = positionWorld.sub(car);
    const out = length(fromCar.div(axes)).mul(radius);
    const ballFront = radius;
    const onFront = float(1).sub(
        smoothstep(
            lanternLook.band.halfWidth,
            lanternLook.band.halfWidth * 2,
            abs(out.sub(ballFront)),
        ),
    );
    const passed = float(1)
        .sub(smoothstep(ballFront.sub(0.25), ballFront.add(0.05), out))
        .mul(flare);
    //  A set rings the ball's outline in its team's colour while it lasts,
    //  so the ball reads as the one it took; the flare veils it, never hides.
    const ringed = pow(edge, lanternLook.band.rimSharpness)
        .mul(isSet)
        .mul(0.85);
    const bandCover = max(
        max(onFront.mul(step(0, fromCar.y)), ringed),
        passed.mul(
            mix(
                lanternLook.band.flareCover.middle,
                lanternLook.band.flareCover.outline,
                pow(edge, 1.5),
            ),
        ),
    );
    const eyeCover = smoothstep(
        lanternLook.nearEye.gone,
        lanternLook.nearEye.whole,
        positionWorld.sub(cameraPosition).length(),
    );
    const ballCover = mix(
        float(1),
        readBallClearNode(clear),
        lanternLook.ballDim,
    );
    const cover = mix(lantern.mul(ballCover), bandCover, isBand)
        .mul(eyeCover)
        .mul(fade);
    //  Each ink by side, or a miss's slate.
    const { inks } = lanternLook;
    const readInk = (kind: "hot" | "core" | "glow") =>
        mix(
            mix(
                uniform(inks[Side.Orange][kind]),
                uniform(inks[Side.Blue][kind]),
                isBlue,
            ),
            uniform(inks.miss[kind]),
            cool,
        );
    const glowInk = readInk("glow");
    const coreInk = mix(
        readInk("core"),
        readInk("hot"),
        max(hotShare, crest.mul(0.7)),
    );
    const strutInk = mix(glowInk, coreInk, strutCore);
    const rimInk = mix(glowInk, readInk("core"), 0.35);
    const baseInk = mix(
        vec3(0.025, 0.03, 0.05),
        mix(readInk("hot"), vec3(1), 0.3),
        bright,
    );
    const inked = mix(
        mix(rimInk, strutInk, step(rim, lattice)),
        baseInk,
        border,
    );
    const stroke = mix(inked, mix(glowInk, readInk("core"), 0.5), isBand);
    const flared = mix(stroke, vec3(1, 0.97, 0.9), passed.mul(isBand));
    material.colorNode = flared.mul(inverseExposure);
    material.opacityNode = clamp(cover, 0, 1);
    return material;
}
