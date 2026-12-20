import {
    BoxGeometry,
    BufferGeometry,
    Color,
    CylinderGeometry,
    DoubleSide,
    Float32BufferAttribute,
    MathUtils,
    Matrix4,
    Quaternion,
    Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
    abs,
    attribute,
    cameraPosition,
    clamp,
    float,
    fract,
    fwidth,
    length,
    materialOpacity,
    max,
    min,
    mix,
    positionWorld,
    select,
    sign,
    normalize,
    dot,
    smoothstep,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import {
    MeshBasicNodeMaterial,
    MeshStandardNodeMaterial,
    type Node,
} from "three/webgpu";
import type { ArenaNumbers } from "../../arena/dimensions";
import { belowCourtBloom } from "../light/courtBloom";
import { matchLight } from "../light/matchLight";
import { fadeOut } from "./courtMaterials";
import { ballAt, ballRadius, matchView } from "./courtTuning";
import { buildNetWall, type Point } from "./courtShape";

//  The net as a beach tour net: a white tape over a lit band of square
//  mesh, a tape at the band's foot, the same grid fading darker and
//  thinner down to the sand so it reads as a wall, and padded posts
//  outside the glass with striped antennas. Two draws: the see-through mesh, which also lays a
//  soft shade on the sand, and one lit trim mesh for everything solid.

/** The top tape's height, metres. */
export const tapeHeight = 0.3;

/** Keep the net as a height marker until the ball camera is close
 *  enough for the cords and tape to cover the play. */
export function readNetOpacity(eyeX: number, isBallCam: boolean) {
    return isBallCam ? MathUtils.smoothstep(Math.abs(eyeX), 0.5, 2.5) : 1;
}

/** How far under the top tape the band of fine mesh reaches, metres, on a
 *  net `netHeight` tall: 1 m, or a third of what lies under the tape on a
 *  net too short for that. */
export function readBandDepth(netHeight: number) {
    return Math.min(1, Math.max(0, netHeight - tapeHeight) / 3);
}
/** The mesh's square, the band's cord, and the fence's cord, which it
 *  thins to over `fenceFade` metres under the band's foot, or over what
 *  fence a short net has. */
const cell = 0.25;
const bandCord = 0.022;
const fenceCord = 0.015;
const fenceFade = 1.5;
/** How much a cord hides in the band and in the fence below, near the
 *  eye, and the band's light veil. */
const bandAlpha = 0.75;
const fenceAlpha = 0.225;
const veilAlpha = 0.12;
/** Metres either side of the band's foot the veil fades over. */
const veilFade = 0.4;
/** The cord's value where the eye sees it against a stand past the far
 *  wall, the fence's and the band's, as shares of their own, so the mesh
 *  lays no pale grid over the dark tiers. Only the colour reads the stand,
 *  since the long test in the opacity as well measured costly at Low. */
const overStand = 0.62;
const overStandBand = 0.2;
/** Metres out from the net the shade on the sand reaches, and its
 *  darkness at the net's foot. */
const shadeReach = 1.8;
const shadeDarkness = 0.14;

/** Colours, as hex. The band stands above a chase camera's eye, against
 *  the night sky and the far stands, so its cord is a floodlit grey; the
 *  fence below is seen against the sand, so its cord darkens down to it.
 *  The bottom cord is a muted steel, which reads as cord on pale sand.
 *  The top tape's lip is a darker tone of it.
 *  The band's foot is bound in a thin mid-grey cord near the value of the
 *  stands and sky behind it, so it lays neither a pale line across a
 *  stand nor a dark one across a ball at the band's height.
 *  The top tape is the net's brightest line, so the eye finds it first,
 *  and a tone under the ball's white panels, which stand off it as the
 *  ball crosses the net. */
const colors = {
    bandCord: "#969fab",
    fenceCord: "#1c1f25",
    veil: "#0b0d12",
    tape: "#f4efe4",
    binding: "#8a9099",
    topTape: "#f2ecdf",
    tapeLip: "#8f897d",
    cordLine: "#7d838c",
    pole: "#b9bec6",
    pad: "#2d3138",
    tie: "#2a2d33",
    antennaRed: "#e8332a",
    antennaWhite: "#f4efe4",
} as const;

/** Linear colour as a node. */
function tone(hex: string) {
    const c = new Color(hex);
    return vec3(c.r, c.g, c.b);
}

/** How strongly the cords that run across `along` cover a point, for a
 *  grid of `cell` metres and cords `cord` wide: 1 on a cord near the eye,
 *  its share of the pixel farther off, and the cords' average cover of a
 *  cell once a pixel spans one, so a far or glancing net neither shimmers
 *  nor flickers. The pixel's footprint is measured before the fold. */
function measureCordSet(
    along: Node<"float">,
    cell: Node<"float">,
    cord: Node<"float">,
) {
    const pixel = fwidth(along);
    const across = cell
        .mul(0.5)
        .sub(abs(fract(along.div(cell)).sub(0.5)).mul(cell));
    const width = max(cord.mul(0.5), pixel.mul(0.6));
    const sharp = fadeOut(width, width.add(pixel), across).mul(
        clamp(cord.div(max(pixel.mul(2), 1e-4)), 0.15, 1),
    );
    return mix(sharp, cord.div(cell), smoothstep(cell.mul(0.3), cell, pixel));
}

/** How strongly a square cord grid of `cell` metres, `cord` wide, covers
 *  a point at `at` on the net's plane, both cord sets together. */
function measureCords(
    at: Node<"vec2">,
    cell: Node<"float">,
    cord: Node<"float">,
) {
    const a = measureCordSet(at.x, cell, cord);
    const b = measureCordSet(at.y, cell, cord);
    return float(1).sub(float(1).sub(a).mul(float(1).sub(b)));
}

/** 1 where the eye's ray through this point of the net passes clear of
 *  the ball, falling to 0 where it meets the ball or nearly does, so no
 *  cord crosses a ball seen through the net, at any angle and on either
 *  side. The ray runs from the net onward, away from the eye. */
function measureBallWindow(ray: Node<"vec3">, toNet: Node<"float">) {
    const eye = cameraPosition;
    const along = max(dot(ballAt.sub(eye), ray), toNet);
    const miss = length(ballAt.sub(eye.add(ray.mul(along))));
    const clear = smoothstep(ballRadius.mul(1.05), ballRadius.mul(1.5), miss);
    return select(ballAt.y.greaterThan(-100), clear, float(1));
}

/** A stand block as the net's mask reads it: its half-width across the
 *  court's middle line, the back of its back wall and its top, metres. */
interface StandVolume {
    half: number;
    back: number;
    top: number;
}

/** The stands past each end as the net's mask reads them: the front, the
 *  fascia's rail and the middle and outer blocks. */
export interface StandShape {
    front: number;
    railTop: number;
    middle: StandVolume;
    outerBlocks: StandVolume;
}

/** The arithmetic the stand mask is written in once: on numbers for its
 *  test, on shader nodes for the net. `guard` keeps a divisor off zero. */
export interface Arith<T> {
    lift: (value: number) => T;
    add: (a: T, b: T) => T;
    sub: (a: T, b: T) => T;
    mul: (a: T, b: T) => T;
    div: (a: T, b: T) => T;
    min: (a: T, b: T) => T;
    max: (a: T, b: T) => T;
    abs: (a: T) => T;
    sign: (a: T) => T;
    clamp: (a: T, low: number, high: number) => T;
    guard: (a: T) => T;
}

/** Plain numbers, for the mask's test. */
export const numberArith: Arith<number> = {
    lift: (value) => value,
    add: (a, b) => a + b,
    sub: (a, b) => a - b,
    mul: (a, b) => a * b,
    div: (a, b) => a / b,
    min: Math.min,
    max: Math.max,
    abs: Math.abs,
    sign: Math.sign,
    clamp: (a, low, high) => Math.min(Math.max(a, low), high),
    guard: (a) => (Math.abs(a) < 1e-6 ? 1e-6 : a),
};

const nodeArith: Arith<Node<"float">> = {
    lift: (value) => float(value),
    add: (a, b) => a.add(b),
    sub: (a, b) => a.sub(b),
    mul: (a, b) => a.mul(b),
    div: (a, b) => a.div(b),
    min: (a, b) => min(a, b),
    max: (a, b) => max(a, b),
    abs: (a) => abs(a),
    sign: (a) => sign(a),
    clamp: (a, low, high) => clamp(a, low, high),
    guard: (a) => select(abs(a).lessThan(1e-6), float(1e-6), a),
};

/** A point or a direction, one value an axis. */
interface Triple<T> {
    x: T;
    y: T;
    z: T;
}

/** A margin along the eye's ray, `at + slope * t` at `t` metres from the
 *  eye: above 0 inside, 1 a soft edge's width in. */
interface Margin<T> {
    at: T;
    slope: T;
}

/** How soft the mask's edges are, metres: on a height, along the court,
 *  and across it. */
const standSoft = { height: 0.3, depth: 0.3, across: 0.5 };

/** The farthest along the eye's ray the mask looks, metres: past the far
 *  corner of the back wall of the largest court's stand from any eye in
 *  its cage. */
const farthest = 400;

/** 1 where the eye's ray `ray` from `eye` goes on into a stand past the end
 *  wall it heads for, 0 where it passes over, under or beside every block,
 *  soft at the edges. A block is the box from its front to its back wall
 *  and between its sides, from the ground to a roof running straight from
 *  the fascia's rail to its back wall's top: the hull of its tiers in
 *  side view. Each face is a margin that runs straight along the ray,
 *  so the deepest the ray gets inside, the largest of their smallest, lies
 *  where two margins cross.
 *  ponytail: a ray leaving through a block's side above its stepped cheek
 *  but under the hull reads as meeting it; a margin per tier lifts that. */
export function readStandReach<T>(
    o: Arith<T>,
    eye: Triple<T>,
    ray: Triple<T>,
    stand: StandShape,
): T {
    const n = o.lift;
    const way = o.sign(ray.x);
    const eyeDepth = o.mul(way, eye.x);
    const depthRate = o.abs(ray.x);
    const margin = (at: T, slope: T, soft: number): Margin<T> => ({
        at: o.mul(at, n(1 / soft)),
        slope: o.mul(slope, n(1 / soft)),
    });
    const deepest = (margins: Margin<T>[]) => {
        const value = (t: T) =>
            margins
                .map((m) => o.add(m.at, o.mul(m.slope, t)))
                .reduce((a, b) => o.min(a, b));
        let best = o.max(value(n(0)), value(n(farthest)));
        margins.forEach((a, i) =>
            margins.slice(i + 1).forEach((b) => {
                const t = o.clamp(
                    o.div(o.sub(b.at, a.at), o.guard(o.sub(a.slope, b.slope))),
                    0,
                    farthest,
                );
                best = o.max(best, value(t));
            }),
        );
        return best;
    };
    const block = (volume: StandVolume, across: Margin<T>[]) => {
        const { front } = stand;
        const rise = (volume.top - stand.railTop) / (volume.back - front);
        const roof = stand.railTop - rise * front;
        return deepest([
            margin(o.sub(eyeDepth, n(front)), depthRate, standSoft.depth),
            margin(
                o.sub(n(volume.back), eyeDepth),
                o.mul(depthRate, n(-1)),
                standSoft.depth,
            ),
            margin(
                o.sub(o.add(n(roof), o.mul(eyeDepth, n(rise))), eye.y),
                o.sub(o.mul(depthRate, n(rise)), ray.y),
                standSoft.height,
            ),
            margin(eye.y, ray.y, standSoft.height),
            ...across,
        ]);
    };
    const side = (from: number, to: number) => [
        margin(o.sub(eye.z, n(from)), ray.z, standSoft.across),
        margin(o.sub(n(to), eye.z), o.mul(ray.z, n(-1)), standSoft.across),
    ];
    const { middle, outerBlocks } = stand;
    //  The outer blocks' hull runs the stand's whole width under the
    //  middle block's taller, deeper one, so the two overlap rather than
    //  meet at a soft edge a ray along it would read as half.
    const reach = o.max(
        block(middle, side(-middle.half, middle.half)),
        block(outerBlocks, side(-outerBlocks.half, outerBlocks.half)),
    );
    const t = o.clamp(o.mul(o.add(reach, n(1)), n(0.5)), 0, 1);
    return o.mul(o.mul(t, t), o.sub(n(3), o.mul(t, n(2))));
}

/** The see-through mesh, drawn on both faces: one square grid, a lit
 *  band under the tape and a darker, thinner, fainter fence to the sand,
 *  with a clear window round a
 *  ball seen through it. Its geometry's sand strip, marked by `onSand`,
 *  draws the soft shade either side of the net's foot. */
export function createNetMaterial(netHeight: number, stand: StandShape) {
    const onSand = attribute("onSand", "float") as unknown as Node<"float">;
    const at = vec2(positionWorld.z, positionWorld.y);
    const underTape = float(netHeight - tapeHeight).sub(positionWorld.y);
    const band = readBandDepth(netHeight);
    const inBand = fadeOut(band - 0.03, band + 0.03, underTape);
    //  The veil fades out over a cell and more under the band's foot, so
    //  its edge lays no pale line across the net under the tape.
    const veiled = fadeOut(band - veilFade, band + veilFade, underTape);
    //  One square grid from the tape to the sand: under the band's foot
    //  its cord thins, darkens and fades, so the band runs into the fence
    //  with no step to a coarser cage.
    const fade = Math.max(
        0.05,
        Math.min(fenceFade, netHeight - tapeHeight - band),
    );
    const down = clamp(underTape.sub(band).div(fade), 0, 1);
    const cords = measureCords(
        at,
        float(cell),
        mix(float(bandCord), float(fenceCord), down),
    ).mul(mix(float(bandAlpha), float(fenceAlpha), down));
    const fromEye = positionWorld.sub(cameraPosition);
    const eye = length(fromEye);
    const ray = normalize(fromEye);
    //  Far off the cords fade, the fence's most, so the tapes carry the
    //  net's read and the fence lays no dark band where a far ball flies.
    const far = mix(
        mix(float(1), float(0.5), smoothstep(25, 70, eye)),
        mix(float(1), float(0.3), smoothstep(15, 60, eye)),
        down,
    );
    //  Seen along its plane the grid packs into a milky strip, so the
    //  cords fade as the eye's ray turns toward the plane.
    const facing = abs(ray.x);
    const graze = mix(float(0.3), float(1), smoothstep(0.08, 0.45, facing));
    const clear = measureBallWindow(ray, eye);
    const seen = far.mul(graze).mul(clear);
    const cord = cords.mul(seen);
    const veil = veiled.mul(veilAlpha).mul(seen);
    const netOpacity = max(cord, veil);
    //  The floodlights reach the top of the net more than its foot.
    //  Where the eye's ray goes on to a stand past the far wall, the
    //  stand mask dims the fence's cords and the band's more, so the mesh
    //  lays no bright grid over its tiers.
    const lit = mix(
        float(0.75),
        float(1.15),
        clamp(positionWorld.y.div(netHeight), 0, 1),
    ).mul(
        mix(
            float(1),
            mix(float(overStand), float(overStandBand), inBand),
            readStandReach(nodeArith, cameraPosition, ray, stand),
        ),
    );
    //  The bottom cord, drawn here rather than as a beam, so a far one
    //  fades by its share of the pixel, the overlap of the cord's height
    //  with the pixel's, and never breaks into dashes where nothing
    //  smooths its edges, as at Low. It fades as the eye's ray turns
    //  along the net and clears round a ball seen through it, as the
    //  mesh does.
    const yPixel = max(fwidth(positionWorld.y), 1e-4);
    const cordLow = positionWorld.y.sub(yPixel.mul(0.5));
    const cordHigh = positionWorld.y.add(yPixel.mul(0.5));
    const bottom = max(
        min(cordHigh, float(bottomLift + bottomCord / 2)).sub(
            max(cordLow, float(bottomLift - bottomCord / 2)),
        ),
        0,
    )
        .div(yPixel)
        .mul(bottomAlpha)
        .mul(graze)
        .mul(clear);
    const meshOpacity = max(netOpacity, bottom);
    const netColor = mix(
        mix(
            tone(colors.veil),
            mix(tone(colors.bandCord), tone(colors.fenceCord), down).mul(lit),
            cord.div(max(netOpacity, 1e-3)),
        ),
        tone(colors.cordLine).mul(lit),
        bottom.div(max(meshOpacity, 1e-3)),
    );
    const shade = fadeOut(0, shadeReach, abs(positionWorld.x)).mul(
        shadeDarkness,
    );
    const isSand = onSand.greaterThan(0.5);
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    });
    material.colorNode = select(isSand, vec3(0.18, 0.075, 0.035), netColor);
    material.opacityNode = select(
        isSand,
        shade,
        meshOpacity.mul(materialOpacity),
    );
    material.name = "Net mesh";
    return material;
}

/** The trim: lit, each vertex with its colour and how much it glows. */
export function createNetTrimMaterial(low: boolean) {
    const material = new MeshStandardNodeMaterial({
        roughness: 0.6,
        alphaHash: true,
    });
    const color = attribute("color", "vec3") as unknown as Node<"vec3">;
    const glow = attribute("glow", "float") as unknown as Node<"float">;
    material.colorNode = color;
    material.emissiveNode = color.mul(glow);
    // Both players judge clearance against the same tape. Let the
    // banks supply most of its light, keeping a little sun on the posts.
    if (matchLight.sunlit) {
        // Bloom adds a second wash over the white tape above Low.
        // Leave the darker lip and the striped antennae alone.
        const tape = abs(glow.sub(topTapeGlow))
            .lessThan(0.01)
            .select(matchView, float(0));
        const light = glow.add(0.47);
        const trim = mix(
            vec4(color.mul(light), 1),
            belowCourtBloom(0.18, 0.96),
            0.2,
        );
        // A trace of key light sent one face over the bloom threshold
        // while the other stayed below it. Give the tape an even white
        // on both faces, with less gain on levels that add bloom.
        material.outputNode = mix(
            trim,
            vec4(color.mul(low ? 1.645 : 1.502), 1),
            tape,
        );
    }
    material.name = "Net trim";
    return material;
}

const up = new Vector3(0, 1, 0);

/** One box from `from` to `to`, `across` wide along x and `deep` wide in
 *  the net's plane, coloured. */
function beam(
    from: Vector3,
    to: Vector3,
    across: number,
    deep: number,
    hex: string,
    glow: number,
) {
    const geometry = new BoxGeometry(across, from.distanceTo(to), deep);
    const turn = new Quaternion().setFromUnitVectors(
        up,
        to.clone().sub(from).normalize(),
    );
    geometry.applyMatrix4(
        new Matrix4().compose(
            from.clone().lerp(to, 0.5),
            turn,
            new Vector3(1, 1, 1),
        ),
    );
    return paint(geometry, hex, glow);
}

/** A cylinder standing from `foot` to `top` metres at `place`. */
function pole(
    place: Vector3,
    foot: number,
    top: number,
    radius: number,
    hex: string,
    glow: number,
) {
    const geometry = new CylinderGeometry(radius, radius, top - foot, 12);
    geometry.translate(place.x, (foot + top) / 2, place.z);
    return paint(geometry, hex, glow);
}

/** Gives every vertex of `geometry` one colour and glow, indexless. */
function paint(geometry: BufferGeometry, hex: string, glow: number) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    const count = flat.getAttribute("position").count;
    const c = new Color(hex);
    flat.setAttribute(
        "color",
        new Float32BufferAttribute(
            Array.from({ length: count }, () => [c.r, c.g, c.b]).flat(),
            3,
        ),
    );
    flat.setAttribute(
        "glow",
        new Float32BufferAttribute(new Array<number>(count).fill(glow), 1),
    );
    flat.deleteAttribute("uv");
    return flat;
}

/** `geometry` with no vertex above `top`: a side band's square end,
 *  where its edge leans out under the top tape, would rise past it. */
function capAt(geometry: BufferGeometry, top: number) {
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++)
        position.setY(i, Math.min(position.getY(i), top));
    return geometry;
}

/** Metres outside the side wall's glass each post stands, its radius,
 *  how far it rises past the net's top, and its pad round its foot. */
export const postOut = 0.45;
const postRadius = 0.1;
const postRise = 0.4;
const padRadius = 0.17;
/** The pad's height: 2.2 m, or under half the net on a short one. */
function readPadHeight(netHeight: number) {
    return Math.min(2.2, netHeight * 0.45);
}
/** The antenna: its rise past the post, its radius and its stripes. */
const antennaRise = 1.2;
const antennaRadius = 0.05;
const antennaStripes = 6;
/** The slim bands up the net's sides, its bottom cord, how far above the
 *  sand that runs and how much it hides, and the band's foot tape. */
const sideBand = 0.06;
const bottomCord = 0.025;
const bottomLift = 0.15;
const bottomAlpha = 0.85;
const bandTape = 0.025;
/** The darker lip along the top tape's lower edge, metres tall, so the
 *  tape's edge stays crisp from above. */
const tapeLip = 0.03;
/** The top tape's glow and the binding's: enough on the binding that its
 *  sides, which the key barely reaches, stay mid grey, and on the tape
 *  that it leads the net at a ball's height and still reads darker than
 *  the sand from above. */
const topTapeGlow = 0.5;
const bindingGlow = 0.15;

/** The net's top and the reach of its top edge along z, or none for a net
 *  with no area. */
function readTop(outline: readonly Point[]) {
    if (outline.length === 0) return undefined;
    const top = Math.max(...outline.map((p) => p[1]));
    const zs = outline
        .filter((p) => Math.abs(p[1] - top) < 1e-6)
        .map((p) => p[2]);
    return { top, low: Math.min(...zs), high: Math.max(...zs) };
}

/** The trim for `numbers`: the top tape inside the collider with its top
 *  on the height a ball clears, over a darker lip, a tape at the band's
 *  foot, a slim band up each side, a tie from each end of
 *  the tape to its post, and the two posts outside the glass with a pad
 *  and a striped antenna. One geometry, so one draw. */
export function buildNetTrim(
    numbers: ArenaNumbers,
): BufferGeometry | undefined {
    const outline = buildNetWall(numbers);
    const edge = readTop(outline);
    if (!edge) return undefined;
    const { top, low, high } = edge;
    const thick = numbers.netThickness;
    const parts: BufferGeometry[] = [];
    const level = (
        y: number,
        across: number,
        deep: number,
        hex: string,
        glow: number,
    ) => {
        //  The net's reach along z at height `y`.
        const zs = crossAt(outline, y);
        if (zs)
            parts.push(
                beam(
                    new Vector3(0, y, zs[0]),
                    new Vector3(0, y, zs[1]),
                    across,
                    deep,
                    hex,
                    glow,
                ),
            );
    };
    const tapeY = top - tapeHeight / 2;
    //  The pale tape over its darker lip, one under the other.
    const paleY = top - (tapeHeight - tapeLip) / 2;
    parts.push(
        beam(
            new Vector3(0, paleY, low),
            new Vector3(0, paleY, high),
            thick + 0.01,
            tapeHeight - tapeLip,
            colors.topTape,
            topTapeGlow,
        ),
    );
    const lipY = top - tapeHeight + tapeLip / 2;
    const binding = beam(
        new Vector3(0, lipY, low),
        new Vector3(0, lipY, high),
        thick + 0.01,
        tapeLip,
        colors.tapeLip,
        topTapeGlow * 0.4,
    );
    // Sand bounce lights the underside of the binding. Its narrow
    // vertical edge stays dark against the white tape.
    const normals = binding.getAttribute("normal");
    const facing = binding.getAttribute("color");
    const bounce = new Color("#d6bf9f");
    for (let i = 0; i < normals.count; i++)
        if (normals.getY(i) < -0.9)
            facing.setXYZ(i, bounce.r, bounce.g, bounce.b);
    parts.push(binding);
    const bandFoot = top - tapeHeight - readBandDepth(top);
    level(bandFoot, thick * 0.5, bandTape, colors.binding, bindingGlow);
    //  A slim band along each side of the outline, neither its top nor its
    //  foot on the sand, set in from the edge by half its width so it stays
    //  inside the outline the collider fills.
    const middle = new Vector3(
        0,
        outline.reduce((sum, p) => sum + p[1], 0) / outline.length,
        outline.reduce((sum, p) => sum + p[2], 0) / outline.length,
    );
    outline.forEach((from, index) => {
        const to = outline[(index + 1) % outline.length] ?? from;
        const isLevel = Math.abs(from[1] - to[1]) < 1e-6;
        if (isLevel && (Math.abs(from[1] - top) < 1e-6 || from[1] < 1e-6))
            return;
        const a = new Vector3(...from);
        const b = new Vector3(...to);
        //  The in-plane normal of the edge, turned toward the middle.
        const run = b.clone().sub(a);
        const inward = new Vector3(0, -run.z, run.y).normalize();
        if (inward.dot(middle.clone().sub(a)) < 0) inward.negate();
        const shift = inward.multiplyScalar(sideBand / 2);
        parts.push(
            capAt(
                beam(
                    a.add(shift),
                    b.add(shift),
                    thick * 0.6,
                    sideBand,
                    colors.tape,
                    0.15,
                ),
                top,
            ),
        );
    });
    const postTop = top + postRise;
    for (const side of [-1, 1]) {
        const z = side * (numbers.width / 2 + postOut);
        const place = new Vector3(0, 0, z);
        parts.push(pole(place, -0.3, postTop, postRadius, colors.pole, 0.4));
        parts.push(
            pole(place, -0.3, readPadHeight(top), padRadius, colors.pad, 0.02),
        );
        //  The tie from the tape's end through the glass to the post.
        parts.push(
            beam(
                new Vector3(0, tapeY, side < 0 ? low : high),
                new Vector3(0, tapeY, z),
                0.04,
                0.04,
                colors.tie,
                0,
            ),
        );
        const stripe = antennaRise / antennaStripes;
        for (let i = 0; i < antennaStripes; i++)
            parts.push(
                pole(
                    place,
                    postTop + i * stripe,
                    postTop + (i + 1) * stripe,
                    antennaRadius,
                    i % 2 === 0 ? colors.antennaRed : colors.antennaWhite,
                    0.6,
                ),
            );
    }
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    merged.computeBoundingSphere();
    return merged;
}

/** Where the net's outline crosses height `y`, its low and high z, or
 *  none where it does not reach that height. */
function crossAt(outline: readonly Point[], y: number) {
    const zs: number[] = [];
    outline.forEach((from, index) => {
        const to = outline[(index + 1) % outline.length] ?? from;
        const [low, high] = from[1] <= to[1] ? [from, to] : [to, from];
        if (y < low[1] || y > high[1] || high[1] - low[1] < 1e-9) return;
        const t = (y - low[1]) / (high[1] - low[1]);
        zs.push(low[2] + (high[2] - low[2]) * t);
    });
    if (zs.length < 2) return undefined;
    return [Math.min(...zs), Math.max(...zs)] as const;
}

/** The net's plane inside its collider from the outline, both faces in
 *  one draw, and a strip on the sand either side of its foot for the
 *  shade, marked `onSand`. */
export function buildNetPlane(
    numbers: ArenaNumbers,
): BufferGeometry | undefined {
    const outline = buildNetWall(numbers);
    const first = outline[0];
    if (outline.length < 3 || !first) return undefined;
    const positions: number[] = [];
    const sand: number[] = [];
    for (let i = 1; i + 1 < outline.length; i++)
        for (const p of [first, outline[i], outline[i + 1]])
            if (p) {
                positions.push(0, p[1], p[2]);
                sand.push(0);
            }
    const foot = crossAt(outline, 1e-4);
    if (foot) {
        const [low, high] = foot;
        const quad: [number, number][] = [
            [-shadeReach, low],
            [shadeReach, low],
            [shadeReach, high],
            [-shadeReach, high],
        ];
        for (const at of [0, 1, 2, 0, 2, 3]) {
            const [x, z] = quad[at] ?? [0, 0];
            positions.push(x, 0.005, z);
            sand.push(1);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("onSand", new Float32BufferAttribute(sand, 1));
    geometry.computeBoundingSphere();
    return geometry;
}
