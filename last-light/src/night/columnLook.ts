import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    FrontSide,
    MathUtils,
    Sphere,
    Vector3,
} from "three";
import {
    atan,
    attribute,
    BRDF_Lambert,
    cameraPosition,
    cameraWorldMatrix,
    cos,
    cross,
    diffuseColor,
    dot,
    exp,
    float,
    floor,
    Fn,
    fract,
    log,
    max,
    mix,
    mod,
    modelWorldMatrix,
    modelWorldMatrixInverse,
    normalGeometry,
    normalView,
    positionGeometry,
    positionView,
    positionViewDirection,
    pow,
    property,
    saturate,
    select,
    sin,
    smoothstep,
    transformNormalToView,
    uniform,
    varyingProperty,
    vec2,
    vec3,
    vec4,
} from "three/tsl";
import {
    MeshBasicNodeMaterial,
    MeshLambertNodeMaterial,
    PhongLightingModel,
    type LightingModelDirectInput,
    type Node,
} from "three/webgpu";
import { setMaterialWeather } from "@spawnite/engine";
import {
    cosine,
    createSeededRandom,
    measureLength,
    sine,
} from "@spawnite/engine/core";
import { readSmokeFractal } from "../register/noise";
import { columnShape } from "./columnShape";

//  The first bell's column of dark as a body of smoke: one closed, opaque
//  surface, a wall from under the ground to its lid and a head of dark
//  cloud over it, whose billows roll up the wall and only ever push it
//  out, so it hides at least what the plain cylinder at its reach hid, the
//  same at every quality level. It stands still at its reach where a
//  character stands, and billows and swells only over their heads. At its
//  foot a skirt of mist lies on the ground below a crouching character's
//  0.8 m, decoration that hides no one.

/** The wall's radius at height `y` over its foot, for a column whose
 *  reach is `radius` and whose highest ground under its rim is `highest`. */
function readWallRadius(radius: number, y: number, highest: number): number {
    const { swellFrom, midSwell, headSwell, lidHeight } = columnShape;
    return (
        radius +
        midSwell *
            MathUtils.smoothstep(
                y,
                highest + swellFrom,
                highest + swellFrom + 22,
            ) +
        headSwell * MathUtils.smoothstep(y, lidHeight - 12, lidHeight)
    );
}

/** Segments round the column: 1.05 m apart at level 1's 32 m reach, finer
 *  than its smallest lump, so its outline rolls rather than steps. */
const segments = 192;
/** Metres between the wall's rings, alike. */
const ringStep = 1.1;
/** Rings up the cap, from the lid's edge to its top. */
const capRings = 12;
/** The skirt's rings out from the wall, and its sheets, each a slice of
 *  the mist at its own height. */
const skirtRings = 10;
const skirtSheets = [0.12, 0.38, 0.66] as const;

/** Each segment's direction round the column, read once: the engine's
 *  cosine and sine agree to the bit in every engine but cost far more
 *  than `Math.cos`, and a wall read them about 47,000 times a build. */
const segmentCosines = new Float64Array(segments);
const segmentSines = new Float64Array(segments);
/** Each segment's share of a turn, its uv's u. */
const segmentUs = new Float64Array(segments);
for (let step = 0; step < segments; step++) {
    const angle = (step / segments) * Math.PI * 2;
    segmentCosines[step] = cosine(angle);
    segmentSines[step] = sine(angle);
    segmentUs[step] = step / segments;
}

/** The ground's height under a point, in metres over the lantern's foot,
 *  from its offset from the foot. */
export type ReadGround = (x: number, z: number) => number;

/** The ground a column at `radius` stands on: its height, in metres over
 *  the lantern's foot, at every segment round the wall's rim, then round
 *  each of the skirt's rings out from it. The ground key and the three
 *  shapes read these alone, so a column reads the ground once. */
export interface GroundSample {
    radius: number;
    heights: Float64Array;
}

/** Metres from the foot to the skirt's `ring`, 0 at the wall and
 *  `skirtRings` at its edge. None of it stands inside the wall: the wall
 *  hides that part from outside, and from inside it would cross the wall
 *  as a dark line at each sheet's height. */
function readSkirtAcross(radius: number, ring: number) {
    return radius + columnShape.skirtReach * (ring / skirtRings);
}

/** The ground under a column at `radius`, read by `readGround`. */
export function readGroundSample(
    readGround: ReadGround,
    radius: number,
): GroundSample {
    const heights = new Float64Array((skirtRings + 2) * segments);
    for (let step = 0; step < segments; step++)
        heights[step] = readGround(
            segmentCosines[step] * radius,
            segmentSines[step] * radius,
        );
    //  The skirt's first ring stands on the wall's rim, so it takes the
    //  rim's heights rather than reading them again.
    heights.copyWithin(segments, 0, segments);
    for (let ring = 1; ring <= skirtRings; ring++) {
        const across = readSkirtAcross(radius, ring);
        const first = (ring + 1) * segments;
        for (let step = 0; step < segments; step++)
            heights[first + step] = readGround(
                segmentCosines[step] * across,
                segmentSines[step] * across,
            );
    }
    return { radius, heights };
}

/** The wall and cap's vertex groups. */
export const ColumnPart = { Wall: 0, Cap: 1 } as const;

/** An index buffer for `vertices` vertices, of the narrow kind where every
 *  index fits it, as three's own `setIndex` picks. */
function createIndices(vertices: number, count: number) {
    return vertices - 1 >= 65535
        ? new Uint32Array(count)
        : new Uint16Array(count);
}

/** The quads between each ring of a wall and the next, wound to face out,
 *  for as many rings as a column has needed: a wall's are the first of
 *  them, copied natively, since a bell runs its build as cold code. */
let wallQuads = new Uint32Array(0);

/** The first `rings` rings' quads, adding only the rings past those a
 *  column has needed so far. */
function readWallQuads(rings: number) {
    const count = rings * segments * 6;
    if (wallQuads.length < count) {
        const quads = new Uint32Array(count);
        quads.set(wallQuads);
        let at = wallQuads.length;
        for (let ring = at / (segments * 6); ring < rings; ring++)
            for (let step = 0; step < segments; step++) {
                const next = (step + 1) % segments;
                const lowNow = ring * segments + step;
                const lowNext = ring * segments + next;
                const highNow = (ring + 1) * segments + step;
                const highNext = (ring + 1) * segments + next;
                quads[at++] = lowNow;
                quads[at++] = highNow;
                quads[at++] = lowNext;
                quads[at++] = lowNext;
                quads[at++] = highNow;
                quads[at++] = highNext;
            }
        wallQuads = quads;
    }
    return wallQuads.subarray(0, count);
}

/** The sphere round points standing on rings about the column's axis,
 *  each ring's radius and its lowest and highest point, as three's
 *  `computeBoundingSphere` stands it: at the middle of their box, out to
 *  the farthest. Read from the rings rather than every vertex, which a
 *  cold page reads one at a time. */
function readRingSphere(
    rings: ArrayLike<number>,
    lows: ArrayLike<number>,
    highs: ArrayLike<number>,
): Sphere {
    let lowest = Infinity;
    let highest = -Infinity;
    for (let ring = 0; ring < rings.length; ring++) {
        lowest = Math.min(lowest, lows[ring]);
        highest = Math.max(highest, highs[ring]);
    }
    const middle = (lowest + highest) / 2;
    let farthest = 0;
    for (let ring = 0; ring < rings.length; ring++) {
        const up = Math.max(highs[ring] - middle, middle - lows[ring]);
        farthest = Math.max(farthest, rings[ring] * rings[ring] + up * up);
    }
    //  A millimetre over, for the vertices' rounding to 32-bit floats.
    return new Sphere(new Vector3(0, middle, 0), Math.sqrt(farthest) + 0.001);
}

/** The column's wall and cap round the lantern's foot at the origin, at
 *  the sample's radius and on its ground, as one closed surface with two
 *  groups: the wall, drawn from both sides so one inside it sees its dark,
 *  and the cap, from outside alone, so one inside still sees the sky. Each
 *  vertex carries the direction a billow pushes it, out of the surface,
 *  and `ground`, the ground's height under the rim at its angle. */
export function createColumnGeometry({
    radius,
    heights,
}: GroundSample): BufferGeometry {
    const { lidHeight, capHeight, footDepth } = columnShape;
    let lowest = Infinity;
    let highest = 0;
    for (let step = 0; step < segments; step++) {
        lowest = Math.min(lowest, heights[step]);
        highest = Math.max(highest, heights[step]);
    }
    const bottom = Math.min(-footDepth, lowest - 5);
    //  The profile, bottom to top: radius and height.
    const profile: [number, number][] = [];
    const wallRings = Math.ceil((lidHeight - bottom) / ringStep);
    for (let ring = 0; ring < wallRings; ring++) {
        const y = bottom + ((lidHeight - bottom) * ring) / wallRings;
        profile.push([readWallRadius(radius, y, highest), y]);
    }
    const head = readWallRadius(radius, lidHeight, highest);
    for (let ring = 0; ring < capRings; ring++) {
        const turn = (ring / capRings) * (Math.PI / 2);
        profile.push([
            //  A quarter ellipse: its billows round it into a cloud's head.
            head * cosine(turn),
            lidHeight + capHeight * sine(turn),
        ]);
    }
    //  The outward direction at each ring, square to the profile there.
    const outward = profile.map(([, y], ring) => {
        const [lowRadius, lowY] = profile[Math.max(ring - 1, 0)];
        const [highRadius, highY] =
            profile[Math.min(ring + 1, profile.length - 1)];
        const length = measureLength(highRadius - lowRadius, highY - lowY);
        return [
            (highY - lowY) / length,
            -(highRadius - lowRadius) / length,
        ] as const;
    });
    const capFirst = wallRings;
    const rimHeights = heights.subarray(0, segments);
    const vertices = profile.length * segments + 1;
    const positions = new Float32Array(vertices * 3);
    const normals = new Float32Array(vertices * 3);
    const ground = new Float32Array(vertices);
    const alongs = new Float32Array(vertices);
    //  Round the column and up it, for a material that reads a uv.
    const uvs = new Float32Array(vertices * 2);
    let along = lidHeight;
    for (const [ring, [ringRadius, y]] of profile.entries()) {
        const [radialNormal, verticalNormal] = outward[ring];
        //  Metres up the profile, the lid's ring at the lid's height, so
        //  the wall's reads its height and the cap's the arc over it.
        if (ring > capFirst) {
            const [lastRadius, lastY] = profile[ring - 1];
            along += measureLength(ringRadius - lastRadius, y - lastY);
        }
        const first = ring * segments;
        //  What a ring shares, copied natively.
        ground.set(rimHeights, first);
        alongs.fill(ring <= capFirst ? y : along, first, first + segments);
        const ringV = ring / profile.length;
        for (let step = 0; step < segments; step++) {
            const vertex = first + step;
            const towardX = segmentCosines[step];
            const towardZ = segmentSines[step];
            positions[vertex * 3] = towardX * ringRadius;
            positions[vertex * 3 + 1] = y;
            positions[vertex * 3 + 2] = towardZ * ringRadius;
            normals[vertex * 3] = towardX * radialNormal;
            normals[vertex * 3 + 1] = verticalNormal;
            normals[vertex * 3 + 2] = towardZ * radialNormal;
            uvs[vertex * 2] = segmentUs[step];
            uvs[vertex * 2 + 1] = ringV;
        }
    }
    const pole = vertices - 1;
    positions[pole * 3 + 1] = lidHeight + capHeight;
    normals[pole * 3 + 1] = 1;
    alongs[pole] = along + measureLength(profile[profile.length - 1][0], 0);
    uvs[pole * 2 + 1] = 1;
    const top = profile.length - 1;
    const indices = createIndices(vertices, top * segments * 6 + segments * 3);
    //  The wall's quads, the last joining the lid's ring to the cap's
    //  first, then the cap's, then the fan to the pole.
    indices.set(readWallQuads(top));
    let at = top * segments * 6;
    for (let step = 0; step < segments; step++) {
        indices[at++] = top * segments + step;
        indices[at++] = pole;
        indices[at++] = top * segments + ((step + 1) % segments);
    }
    const capStart = capFirst * segments * 6;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new BufferAttribute(normals, 3));
    geometry.setAttribute("ground", new BufferAttribute(ground, 1));
    geometry.setAttribute("along", new BufferAttribute(alongs, 1));
    geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometry.addGroup(0, capStart, ColumnPart.Wall);
    geometry.addGroup(capStart, indices.length - capStart, ColumnPart.Cap);
    const radii = profile.map(([ringRadius]) => ringRadius);
    const levels = profile.map(([, y]) => y);
    radii.push(0);
    levels.push(lidHeight + capHeight);
    geometry.boundingSphere = readRingSphere(radii, levels, levels);
    //  The billows push the surface out by up to the cap's billow.
    geometry.boundingSphere.radius += columnShape.capBillow;
    return geometry;
}

/** What every skirt shares whatever its radius or ground: its indices,
 *  each sheet's quads wound to face up, and its uvs. Laid once. */
let skirtLayout: { indices: Uint16Array; uvs: Float32Array } | undefined;

function readSkirtLayout() {
    if (skirtLayout) return skirtLayout;
    const sheetVertices = (skirtRings + 1) * segments;
    const indices = new Uint16Array(
        skirtSheets.length * skirtRings * segments * 6,
    );
    const uvs = new Float32Array(skirtSheets.length * sheetVertices * 2);
    let at = 0;
    for (let sheet = 0; sheet < skirtSheets.length; sheet++) {
        const first = sheet * sheetVertices;
        for (let ring = 0; ring <= skirtRings; ring++)
            for (let step = 0; step < segments; step++) {
                const vertex = first + ring * segments + step;
                uvs[vertex * 2] = step / segments;
                uvs[vertex * 2 + 1] = ring / skirtRings;
            }
        for (let ring = 0; ring < skirtRings; ring++)
            for (let step = 0; step < segments; step++) {
                const next = (step + 1) % segments;
                const lowNow = first + ring * segments + step;
                const lowNext = first + ring * segments + next;
                const highNow = first + (ring + 1) * segments + step;
                const highNext = first + (ring + 1) * segments + next;
                indices[at++] = lowNow;
                indices[at++] = lowNext;
                indices[at++] = highNow;
                indices[at++] = lowNext;
                indices[at++] = highNext;
                indices[at++] = highNow;
            }
    }
    skirtLayout = { indices, uvs };
    return skirtLayout;
}

/** The skirt of mist round the column's foot at the sample's radius:
 *  sheets lying on the ground, each at its own height under `skirtTop`,
 *  from the wall to `skirtReach` past it. Each vertex
 *  carries `reach`, 0 at the wall and 1 at the skirt's edge. */
export function createSkirtGeometry({
    radius,
    heights,
}: GroundSample): BufferGeometry {
    const { skirtReach } = columnShape;
    const layout = readSkirtLayout();
    const sheetVertices = (skirtRings + 1) * segments;
    const vertices = skirtSheets.length * sheetVertices;
    const positions = new Float32Array(vertices * 3);
    const reaches = new Float32Array(vertices);
    //  Each ring's reach and its lowest and highest ground, for the bound.
    const rings: number[] = [];
    const lows: number[] = [];
    const highs: number[] = [];
    for (const [sheet, height] of skirtSheets.entries()) {
        const first = sheet * sheetVertices;
        for (let ring = 0; ring <= skirtRings; ring++) {
            const across = readSkirtAcross(radius, ring);
            const start = first + ring * segments;
            reaches.fill(
                (across - radius) / skirtReach,
                start,
                start + segments,
            );
            const grounds = (ring + 1) * segments;
            let low = Infinity;
            let high = -Infinity;
            for (let step = 0; step < segments; step++) {
                const vertex = start + step;
                const y = heights[grounds + step] + height;
                positions[vertex * 3] = segmentCosines[step] * across;
                positions[vertex * 3 + 1] = y;
                positions[vertex * 3 + 2] = segmentSines[step] * across;
                low = Math.min(low, y);
                high = Math.max(high, y);
            }
            rings.push(across);
            lows.push(low);
            highs.push(high);
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("reach", new BufferAttribute(reaches, 1));
    geometry.setAttribute("uv", new BufferAttribute(layout.uvs.slice(), 2));
    geometry.setIndex(new BufferAttribute(layout.indices.slice(), 1));
    geometry.boundingSphere = readRingSphere(rings, lows, highs);
    return geometry;
}

/** The column's colours, linear: its smoke on its billows and in the
 *  creases between them, and the haze its foot takes from the ground's
 *  air. The scene's light does the rest. */
const billowColour = vec3(0.036, 0.039, 0.046);
const creaseColour = vec3(0.008, 0.008, 0.009);
const topColour = vec3(0.12, 0.125, 0.135);
const rimColour = vec3(0.05, 0.052, 0.056);
const footColour = vec3(0.05, 0.051, 0.054);
const thinSmokeColour = vec3(0.11, 0.112, 0.118);

/** How far the sun's light wraps round a billow, as `(N·L + w) / (1 + w)`:
 *  smoke scatters the light into its shaded side, so a lump shades softly
 *  from its lit top to its underside with no hard terminator. */
const lightWrap = 0.8;

/** Lambert's diffuse with wrap and no specular, so the smoke never takes
 *  a sheen. */
class ColumnLightingModel extends PhongLightingModel {
    constructor(
        private readonly broad: Node<"vec3"> | undefined,
        private readonly edgeShare: Node<"float"> | undefined,
        private readonly thinness: Node<"float"> | undefined,
    ) {
        super(false);
    }

    override direct({
        lightDirection,
        lightColor,
        reflectedLight,
    }: LightingModelDirectInput) {
        const toLight = lightDirection as Node<"vec3">;
        const light = lightColor as Node<"vec3">;
        let facing = normalView
            .dot(toLight)
            .add(lightWrap)
            .div(1 + lightWrap)
            .clamp();
        const directDiffuse = (
            reflectedLight as unknown as { directDiffuse: Node<"vec3"> }
        ).directDiffuse;
        if (this.broad) {
            //  The body as one mass: its side away from the sun falls into
            //  shade whatever its lumps face, and its sunward outline takes
            //  a bright edge where the smoke thins against the sky.
            const toward = this.broad.dot(toLight);
            facing = facing.mul(
                mix(
                    1,
                    toward
                        .add(broadWrap)
                        .div(1 + broadWrap)
                        .clamp(),
                    broadShare,
                ),
            );
            const edge = pow(
                float(1).sub(this.broad.dot(positionViewDirection).abs()),
                3,
            );
            directDiffuse.addAssign(
                light.mul(
                    edge
                        .mul(toward.add(0.3).clamp())
                        .mul(sunEdge)
                        .mul(this.edgeShare ?? float(1)),
                ),
            );
        }
        if (this.thinness) {
            //  Thin smoke between the eye and the sun scatters the sun's
            //  light forward, so a column seen against the sun takes a
            //  bright lining where it thins.
            const phase = pow(
                max(toLight.dot(positionViewDirection.negate()), 0),
                forwardSharpness,
            );
            directDiffuse.addAssign(
                light.mul(phase.mul(this.thinness).mul(forwardScatter)),
            );
        }
        directDiffuse.addAssign(
            facing.mul(light).mul(
                BRDF_Lambert({
                    diffuseColor: (diffuseColor as Node<"vec4">).rgb,
                }) as unknown as Node<"vec3">,
            ),
        );
    }
}

/** The forward scatter's strength, a share of the sun's light, and how
 *  near the sun the eye must look for it. */
const forwardScatter = 0.008;
const forwardSharpness = 4;

/** How far the head's shading leans to its smooth shape. */
const capSmoothing = 0.6;

/** How far the sun wraps round the body as one mass, and the light its
 *  sunward edge takes, a share of the sun's. */
const broadWrap = 0.6;
/** How much of the light the body's mass sets, against its lumps. */
const broadShare = 0.5;
const sunEdge = 0.08;

/** The wall's, the cap's and the puffs' material class: Lambert's, lit as
 *  smoke, the body's mass by `broad`, its smooth view normal, where given. */
class ColumnNodeMaterial extends MeshLambertNodeMaterial {
    broad: Node<"vec3"> | undefined;
    /** The share of the sunward edge's light, where some of the body
     *  takes less of it. */
    edgeShare: Node<"float"> | undefined;

    /** How thin the smoke is here, 0 to 1, for the forward scatter. */
    thinness: Node<"float"> | undefined;

    override setupLightingModel() {
        return new ColumnLightingModel(
            this.broad,
            this.edgeShare,
            this.thinness,
        );
    }
}

/** How far out a billow pushes the surface, 0 to 1, at `turn` round the
 *  column, 0 to 1, and `height` metres up its profile: the big lumps of
 *  its outline, a sheet of domes `billowSize` metres across rising at
 *  0.35 m a second by `clock`, with a little noise so no two lumps match.
 *  Inline rather than a shader function of its own, since it reads a
 *  uniform. */
function readBillow(
    turn: Node<"float">,
    height: Node<"float">,
    size: ColumnSize,
    clock: Node<"float">,
): { total: Node<"float">; great: Node<"float"> } {
    const [great, lumps, curls, wisps] = size.billows;
    const wander = readSmokeFractal(
        vec3(turn.mul(lumps).mul(0.6), height.mul(0.05), clock.mul(0.01)),
    ).sub(0.5);
    //  Four sizes of lump, each on the one before, so no two match and
    //  the outline breaks into a few great masses carrying smaller curls.
    const domes = [
        //  The few great masses that break the column's outline.
        { cells: great, size: billowSize * 2.4, seed: 89, weight: 1 },
        { cells: lumps, size: billowSize, seed: 101, weight: 0.35 },
        { cells: curls, size: billowSize / 2.6, seed: 131, weight: 0.25 },
        { cells: wisps, size: billowSize / 5.5, seed: 157, weight: 0.08 },
    ].map(({ cells: count, size, seed, weight }) => {
        const dome = readDome(
            vec2(
                turn.mul(count).add(wander.mul(1.4)),
                height.sub(clock.mul(0.35)).div(size).add(wander),
            ),
            count,
            seed,
        );
        const share = dome.distance.div(domeRadius * 1.1);
        return max(float(1).sub(share.mul(share)), 0).mul(weight);
    });
    return {
        total: domes[0].add(domes[1]).add(domes[2]).add(domes[3]).mul(0.6),
        great: domes[0],
    };
}

/** Metres across a big lump of the column's outline. */
const billowSize = 18;

/** A float uniform, as `uniform(0)` makes it. */
const makeFloatUniform = () => uniform(0);
type FloatUniform = ReturnType<typeof makeFloatUniform>;

/** A column's size as its materials read it: uniforms its view writes, so
 *  one material serves a column of any radius and a column rung again
 *  builds no shader. Its radius in metres, and the whole cells round it
 *  of each sheet of billows, largest first, and of domes, as
 *  `domeSheets` lists them. */
export interface ColumnSize {
    radius: FloatUniform;
    billows: readonly [FloatUniform, FloatUniform, FloatUniform, FloatUniform];
    domes: readonly [FloatUniform, FloatUniform, FloatUniform];
}

/** A column's size at `radius` metres. */
export function createColumnSize(radius: number): ColumnSize {
    const size: ColumnSize = {
        radius: uniform(0),
        billows: [uniform(0), uniform(0), uniform(0), uniform(0)],
        domes: [uniform(0), uniform(0), uniform(0)],
    };
    writeColumnSize(size, radius);
    return size;
}

/** Sets `size` to a column `radius` metres round: each sheet whole round
 *  it, so its billows close on themselves. */
export function writeColumnSize(size: ColumnSize, radius: number) {
    const lumps = Math.round((Math.PI * 2 * radius) / billowSize);
    size.radius.value = radius;
    [
        Math.round(lumps / 2.4),
        lumps,
        Math.round(lumps * 2.6),
        Math.round(lumps * 5.5),
    ].forEach((cells, at) => (size.billows[at].value = cells));
    domeSheets.forEach(
        ({ size: across }, at) =>
            (size.domes[at].value = Math.round(
                (Math.PI * 2 * radius) / across,
            )),
    );
}

/** The most a billow pushes the surface out at `point`, over `ground`:
 *  none where a character stands, so every page hides the same at that
 *  height, the plain column that stands while the smoke loads among them;
 *  rising over their heads to the head's under the lid and the cap's over
 *  it, the same for both materials so the two meet with no crack. */
function readReach(point: Node<"vec3">, ground: Node<"float">): Node<"float"> {
    const { lidHeight, swellFrom, headBillow, capBillow } = columnShape;
    return mix(
        mix(
            float(0),
            float(headBillow),
            smoothstep(
                ground.add(swellFrom),
                ground.add(swellFrom + 24),
                point.y,
            ),
        ),
        float(capBillow),
        smoothstep(lidHeight, lidHeight + 6, point.y),
    );
}

/** `hashColumnCell`: two values 0 to 1 for a cell, with no sine. */
const hashCell = Fn(([cell]: [Node<"vec2">]) => {
    const p = fract(
        vec3(cell.x, cell.y, cell.x).mul(vec3(0.1031, 0.103, 0.0973)),
    ).toVar();
    p.addAssign(dot(p, p.yzx.add(33.33)));
    return fract(vec2(p.x.add(p.y), p.y.add(p.z)).mul(p.zy));
}).setLayout({
    name: "hashColumnCell",
    type: "vec2",
    inputs: [{ name: "cell", type: "vec2" }],
});

/** The domes of a sheet of them near `point`, in cells, with `around`
 *  cells round the column so the sheet closes on itself, blended so their
 *  creases soften: the point's offset from the domes' middles, weighed by
 *  nearness, in cells, and its smoothed distance from them. */
function readDome(point: Node<"vec2">, around: Node<"float">, seed: number) {
    const cell = floor(point).toVar();
    const inside = fract(point).toVar();
    const weight = float(0).toVar();
    const offset = vec2(0).toVar();
    for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
            const id = vec2(mod(cell.x.add(dx), around), cell.y.add(dy));
            const middle = vec2(dx, dy).add(
                hashCell(id.add(seed)).mul(0.8).add(0.1),
            );
            const from = inside.sub(middle);
            //  A smooth minimum of the squared distances, as a weight.
            const near = exp(dot(from, from).mul(-domeSharpness));
            weight.addAssign(near);
            offset.addAssign(from.mul(near));
        }
    const total = max(weight, 1e-6);
    return {
        offset: offset.div(total),
        distance: log(total).div(-domeSharpness).max(0).sqrt(),
    };
}

/** The domes' sheets: each cell's size in metres, how far its dome
 *  stands proud of the surface, and the metres a second it rises. */
const domeSheets = [
    { size: 8, height: 0.9, rise: 0.4, seed: 0 },
    { size: 3.2, height: 0.3, rise: 0.55, seed: 37 },
    { size: 1.2, height: 0.08, rise: 0.7, seed: 71 },
] as const;
/** A dome's radius, in cells: past it lies the crease. */
const domeRadius = 0.7;
/** How sharply the domes' creases fold: the smooth minimum's weight. */
const domeSharpness = 9;

/** The uniforms the wall's glow reads, set by its view each frame. */
export interface ColumnGlowNodes {
    /** The wall's climb, 0 to 1: its glow as it rises. */
    climb: Node<"float">;
    /** Metres the wall still stands under the ground, so the glow lies
     *  where it boils out of the ground rather than on its hidden foot. */
    sunk: Node<"float">;
    /** The lanes' glow before a wave's call, 0 to 1, and up to four
     *  lanes' bearings as x and z pairs, none as 0, 0. */
    lane: Node<"float">;
    lanes: readonly [Node<"vec4">, Node<"vec4">];
    /** The seam at its foot, 0 to 1: gone as it draws in. */
    seam: Node<"float">;
}

/** The glow inside the wall's folds, linear: a fire's deep red, so it
 *  reads as something burning in the dark. */
export const columnGlowRgb = [1, 0.22, 0.04] as const;
export const columnGlowColour = vec3(...columnGlowRgb);
/** Its light at the climb's height, at a lane's and along the seam. */
export const climbLight = 0.6;
export const laneLight = 1.4;
export const seamLight = 0.9;
/** The most the glow's lights sum to, where a lane's foot, a fold's
 *  pocket and the seam meet: its colour's luminance there stays at the
 *  night's lowest bloom threshold, 0.8, so Low draws the cue as High does. */
export const columnGlowCeiling =
    0.8 /
    (0.2126 * columnGlowRgb[0] +
        0.7152 * columnGlowRgb[1] +
        0.0722 * columnGlowRgb[2]);
/** Metres over the ground the seam burns to, and the least of its glow
 *  on a fold's flat face, low so the seam breaks with the folds rather
 *  than reading as one even band. */
const seamHeight = 3;
const seamFloor = 0.1;
/** The faint glow left deep in the standing wall's lower folds, and the
 *  metres it fades by, so the wall's body shows against the night. */
export const pocketLight = 0.22;
const pocketHeight = 24;
/** Metres over the ground the climb's glow fades by, and a lane's. */
const climbGlowHeight = 28;
const laneGlowHeight = 16;
/** How narrow a lane's glow is round its bearing: about 18° to half. */
const laneSharpness = 40;

/** The wall's glow at `surface`, over `ground`, where `fold` says how
 *  deep in a fold it lies: the climb's, low on its face as it boils out
 *  of the ground, each lane's, at its bearing, and the seam's, where it
 *  meets the ground, so its line reads against the night's sky. */
function readColumnGlow(
    glow: ColumnGlowNodes,
    surface: Node<"vec3">,
    ground: Node<"float">,
    fold: Node<"float">,
): Node<"vec3"> {
    const over = surface.y.sub(ground).sub(glow.sunk);
    const above = smoothstep(-1, 1, over);
    const climb = glow.climb
        .mul(float(1).sub(smoothstep(0, climbGlowHeight, over)))
        .mul(climbLight);
    const bearing = surface.xz.normalize();
    const [first, second] = glow.lanes;
    const toward = (lane: Node<"vec2">) =>
        pow(max(bearing.dot(lane), 0), laneSharpness);
    const lanes = toward(first.xy)
        .add(toward(first.zw))
        .add(toward(second.xy))
        .add(toward(second.zw))
        .min(1)
        .mul(glow.lane)
        .mul(float(1).sub(smoothstep(0, laneGlowHeight, over)))
        .mul(laneLight);
    const seam = float(1)
        .sub(smoothstep(0, seamHeight, over))
        .mul(max(fold, seamFloor))
        .mul(glow.seam.mul(seamLight));
    const pockets = float(1)
        .sub(smoothstep(0, pocketHeight, over))
        .mul(pocketLight);
    return columnGlowColour.mul(
        climb
            .add(lanes)
            .add(pockets)
            .mul(fold)
            .add(seam)
            .mul(above)
            .min(columnGlowCeiling),
    );
}

/** The wall's material, or the cap's, for a column `radius` metres round,
 *  its billows moving by `clock`, the seconds since the column's dusk,
 *  which every page reads alike from the room's clock, so a billow that
 *  stands past the reach hides the same at the same moment on every page:
 *  opaque, lit by the scene, its surface pushed out by billows that roll
 *  up it. No alpha, mask or dither reaches it, so it hides what stands
 *  behind it whole. */
export function createColumnMaterial(
    part: number,
    size: ColumnSize,
    clock: Node<"float">,
    glow?: ColumnGlowNodes,
): MeshLambertNodeMaterial {
    const isCap = part === ColumnPart.Cap;
    const material = new ColumnNodeMaterial({
        side: isCap ? FrontSide : DoubleSide,
    });
    //  Smoke takes no rain's gloss and no snow.
    setMaterialWeather(material, { wetness: false, snowCover: false });
    material.name = isCap ? "first dusk cap" : "first dusk wall";
    const foot = varyingProperty("float", "vColumnFoot");
    const lump = varyingProperty("float", "vColumnLump");
    const bentNormal = varyingProperty("vec3", "vColumnNormal");
    const surface = varyingProperty("vec3", "vColumnSurface");
    const shapeNormal = varyingProperty("vec3", "vColumnShapeNormal");
    material.positionNode = Fn(() => {
        const point = positionGeometry;
        const out = normalGeometry;
        const height = attribute<"float">("along", "float");
        const ground = attribute<"float">("ground", "float");
        const turn = atan(point.z, point.x)
            .div(Math.PI * 2)
            .add(0.5);
        const across = max(point.xz.length(), 1);
        //  Two points a step along the surface, to bend the normal by the
        //  billows' slope.
        const around = vec3(point.z.negate(), 0, point.x)
            .add(vec3(0.0001, 0, 0))
            .normalize();
        const up = cross(around, out).normalize();
        const at = (
            offset: Node<"vec3">,
            onTurn: Node<"float">,
            onHeight: Node<"float">,
        ) =>
            offset.add(
                out
                    .mul(readBillow(onTurn, onHeight, size, clock).total)
                    .mul(readReach(offset, ground)),
            );
        const here = at(point, turn, height);
        lump.assign(readBillow(turn, height, size, clock).great);
        const side = at(
            point.add(around.mul(0.8)),
            turn.add(float(0.8 / (Math.PI * 2)).div(across)),
            height,
        );
        const above = at(point.add(up.mul(0.8)), turn, height.add(0.8));
        bentNormal.assign(cross(above.sub(here), side.sub(here)).normalize());
        surface.assign(point);
        shapeNormal.assign(out);
        //  The wall's lowest 6 m over the ground under it.
        foot.assign(
            float(1).sub(
                smoothstep(
                    0,
                    6,
                    point.y.sub(attribute<"float">("ground", "float")),
                ),
            ),
        );
        return here;
    })();
    //  The billows a vertex is too coarse for: two sheets of domes, the
    //  smoke's lumps, rising at about half a metre a second and wandering
    //  as they go, each bending the surface's normal so the scene's light
    //  lights a lump's top and leaves its underside and the creases dark.
    const crease = property("float", "columnCrease");
    const top = property("float", "columnTop");
    const shade = Fn(() => {
        const out = bentNormal.normalize();
        const around = vec3(surface.z.negate(), 0, surface.x)
            .add(vec3(0.0001, 0, 0))
            .normalize();
        const up = cross(around, out).normalize();
        const turn = atan(surface.z, surface.x)
            .div(Math.PI * 2)
            .add(0.5);
        const height = attribute<"float">("along", "float");
        const wander = readSmokeFractal(
            surface.mul(0.09).add(vec3(0, clock.mul(-0.02), 0)),
        ).sub(0.5);
        const slope = vec2(0).toVar();
        for (const [
            index,
            { size: across, height: proud, rise, seed },
        ] of domeSheets.entries()) {
            const cells = size.domes[index];
            const dome = readDome(
                vec2(
                    turn.mul(cells).add(wander.mul(2.2)),
                    height
                        .sub(clock.mul(rise))
                        .div(across)
                        .add(wander.mul(1.6)),
                ),
                cells,
                seed,
            );
            const inside = float(1).sub(
                smoothstep(domeRadius * 0.6, domeRadius * 1.5, dome.distance),
            );
            //  The dome's slope, in metres a metre: its height falls with
            //  the square of the distance from its middle.
            slope.addAssign(
                dome.offset
                    .mul((-0.6 * proud) / (domeRadius * domeRadius * across))
                    .mul(inside),
            );
            if (index === 0) {
                crease.assign(float(1).sub(inside));
                //  The upper half of a big dome, where the sky lights it.
                top.assign(smoothstep(-0.2, 0.5, dome.offset.y).mul(inside));
            }
        }
        //  The small billows soften with distance, as smoke does through
        //  the air, so the column reads by its big lumps from afar.
        //  They soften at a grazing view too, where the sheets crowd into
        //  streaks along the outline.
        const facingEye = transformNormalToView(out)
            .normalize()
            .dot(positionViewDirection)
            .abs();
        const grazing = smoothstep(0.15, 0.5, facingEye);
        crease.mulAssign(grazing);
        top.mulAssign(grazing);
        const near = float(1)
            .sub(smoothstep(70, 200, positionView.length()))
            .mul(grazing);
        const normal = out
            .sub(around.mul(slope.x.mul(near)))
            .sub(up.mul(slope.y.mul(near)))
            .normalize();
        //  The head is lit as one cloud, bright on top and dark under its
        //  overhang, its lumps only a hint, so it reads soft, not carved.
        return isCap
            ? mix(normal, shapeNormal, capSmoothing).normalize()
            : normal;
    });
    const normal = transformNormalToView(shade()).normalize();
    material.normalNode = normal;
    //  Lighter on a billow's top and at a grazing view, where the smoke
    //  thins against the sky; both lit by the scene, so they go dark with
    //  the night.
    //  The rim reads the column's own smooth shape, not each lump's, so it
    //  is one soft band along the outline rather than a sheen on every lump.
    const smooth = transformNormalToView(bentNormal).normalize();
    //  The smooth wall where a character stands, under the billows,
    //  takes none of the sunward edge, which would light it as a pale
    //  stalk.
    material.edgeShare = isCap
        ? float(0.25)
        : smoothstep(
              45,
              75,
              surface.y.sub(attribute<"float">("ground", "float")),
          );
    const overHeadsForScatter = smoothstep(
        20,
        50,
        surface.y.sub(attribute<"float">("ground", "float")),
    );
    //  The outline, where the eye grazes the surface, is the thin smoke.
    material.thinness = pow(
        float(1).sub(
            transformNormalToView(bentNormal)
                .normalize()
                .dot(positionViewDirection)
                .abs(),
        ),
        3,
    ).mul(isCap ? float(1) : overHeadsForScatter);
    material.broad = isCap
        ? transformNormalToView(shapeNormal).normalize()
        : smooth;
    const facing = max(smooth.dot(positionViewDirection).abs(), 0);
    const thin = pow(float(1).sub(facing), 2.5);
    //  Darker down in the folds between the big lumps, as smoke shades
    //  itself there.
    //  Round the cap's top, where the sheets' cells crowd toward its pole
    //  into rings, the folds and creases fade, so no ring of crease shows.
    const { lidHeight: lid, capHeight: cap } = columnShape;
    const pole = float(1).sub(
        smoothstep(lid + cap * 0.35, lid + cap, surface.y),
    );
    const fold = mix(0.2, 1, smoothstep(0.05, 0.8, lump))
        .add(pole.oneMinus())
        .min(1);
    //  Broad patches lighter and darker, rising with the billows, so the
    //  body reads as smoke of many thicknesses rather than one stuff.
    const patch = mix(
        0.6,
        1.4,
        smoothstep(
            0.3,
            0.7,
            readSmokeFractal(
                surface.mul(0.03).add(vec3(0, clock.mul(-0.015), 0)),
            ),
        ),
    );
    //  How near the head, 0 to 1: the wall below it takes no pale rim,
    //  which would light it as a smooth stalk; its puffs make its outline.
    const overHeads = smoothstep(
        45,
        75,
        surface.y.sub(attribute<"float">("ground", "float")),
    );
    //  A shade darker afar, so the air's haze lifts it to charcoal rather
    //  than to a pale grey.
    const afar = mix(1, 0.4, smoothstep(90, 240, positionView.length()));
    const body = mix(
        mix(billowColour, topColour, top.mul(0.55)),
        creaseColour,
        //  The creases soften with distance as the small billows do.
        crease
            .mul(mix(0.45, 0.15, smoothstep(80, 240, positionView.length())))
            .mul(pole),
    )
        .mul(fold)
        .mul(patch)
        .mul(afar)
        .add(
            rimColour.mul(thin).mul(isCap ? float(0.25) : overHeads.mul(0.25)),
        );
    //  Denser and darker low down, where the smoke is thickest and the
    //  wall stands smooth at its reach.
    const low = mix(
        0.7,
        1,
        smoothstep(8, 34, surface.y.sub(attribute<"float">("ground", "float"))),
    );
    //  The wall's flanks, seen edge on, darken into the body rather than
    //  catching the sun as a smooth stalk: the puffs make its outline.
    const flank = mix(0.8, 1, smoothstep(0.1, 0.45, facing));
    material.colorNode = isCap
        ? body
        : mix(body.mul(low).mul(flank), footColour, foot.mul(0.35));
    //  The fire inside the folds, deepest in the creases, on the wall only.
    if (glow && !isCap)
        material.emissiveNode = readColumnGlow(
            glow,
            surface,
            attribute<"float">("ground", "float"),
            mix(0.05, 1, crease).mul(float(1).sub(smoothstep(0.3, 0.9, lump))),
        );
    return material;
}

/** The skirt's material: dark mist, thinning to nothing at its edge,
 *  drifting out from the wall by `clock`. Translucent and under a
 *  crouching character's height, so it hides no one. */
export function createSkirtMaterial(
    clock: Node<"float">,
): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
    });
    material.name = "first dusk skirt";
    const reach = attribute<"float">("reach", "float");
    const drift = readSmokeFractal(
        positionGeometry
            .mul(vec3(0.16, 1.2, 0.16))
            .add(vec3(clock.mul(0.05), clock.mul(-0.02), clock.mul(0.035))),
    );
    material.colorNode = vec3(0.012, 0.015, 0.02);
    //  A dark haze on the ground nearest the wall, broken farther out into
    //  drifting tongues of mist.
    const fade = float(1).sub(smoothstep(0, 1, reach));
    material.opacityNode = fade
        .mul(fade)
        .mul(0.6)
        .add(fade.mul(smoothstep(0.3, 0.75, drift)).mul(0.35));
    return material;
}

/** Every ground height the column's wall and skirt read, to a
 *  centimetre, as one key: the wall's at its rim and the skirt's at each
 *  of its rings, at every segment. */
export function readGroundKey({ heights }: GroundSample): string {
    const rounded: number[] = [];
    for (const height of heights) rounded.push(Math.round(height * 100));
    return rounded.join(",");
}

/** The puffs over the column: soft translucent billows that ride up its
 *  wall over head height and break its outline against the sky, and
 *  wisps that rise off its head, grow and thin away. Each quad carries
 *  its puff's kind, its angle round the column, its phase in its life and
 *  a seed, and the ground under the rim at its angle. */
export const PuffKind = { Wall: 0, Head: 1, Streamer: 2 } as const;

/** Puffs on the wall and on the head. */
const wallPuffs = 700;
const headPuffs = 600;
/** Streamers: long thin wisps that peel off the head's downwind side and
 *  lean away with the air. */
const streamers = 160;
/** The air's direction over the head, and the share of a turn round the
 *  column the streamers start in about it. */
const wind = new Vector3(0.35, 0, -1).normalize();
const windTurn = Math.atan2(wind.z, wind.x) / (Math.PI * 2);

/** The lowest a wall puff's middle rides over the ground under the rim,
 *  and its largest half size there: its lowest edge stands 7 m up, over
 *  three times a character's height, so its translucency hides no one
 *  by halves. A puff grows as it rises, slower than it rises. */
const puffFloor = 11.5;
const puffHalfSize = 4.5;
export const wallPuffStart = { floor: puffFloor, halfSize: puffHalfSize };
/** The least height of any wall puff's corner over the ground under its
 *  rim, which the shader holds every corner to. */
export const puffClearance = 6;

/** How far out a wall puff rides, as a share of the billows' reach at its
 *  height: past most billows, so it softens the outline rather than
 *  sitting on the body as a ball. */
const puffOut = 0.8;

/** What every column's puffs share whatever their radius or ground: each
 *  quad's kind, angle, phase and seed, its corners and indices, and the
 *  wall's segment whose ground it reads. Laid once, on the first column. */
let puffLayout:
    | {
          puffs: Float32Array;
          corners: Float32Array;
          indices: Uint16Array;
          rims: Uint16Array;
      }
    | undefined;

function readPuffLayout() {
    if (puffLayout) return puffLayout;
    const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ] as const;
    const total = wallPuffs + headPuffs + streamers;
    const layout = {
        puffs: new Float32Array(total * 16),
        corners: new Float32Array(total * 8),
        indices: new Uint16Array(total * 6),
        rims: new Uint16Array(total),
    };
    //  A fixed sequence, so every page lays the puffs alike.
    const next = createSeededRandom(0x2545f491);
    for (let puff = 0; puff < total; puff++) {
        const kind =
            puff < wallPuffs
                ? PuffKind.Wall
                : puff < wallPuffs + headPuffs
                  ? PuffKind.Head
                  : PuffKind.Streamer;
        const turn =
            kind === PuffKind.Streamer
                ? windTurn + (next() - 0.5) * 0.3
                : (puff + next() * 0.8) /
                  (kind === PuffKind.Wall ? wallPuffs : headPuffs);
        //  The ground at the nearest of the wall's own angles, which the
        //  ground key reads, so a ground that moves stands new puffs too.
        layout.rims[puff] =
            Math.round((turn - Math.floor(turn)) * segments) % segments;
        const phase = next();
        const random = next();
        const first = puff * 4;
        for (const [corner, [x, y]] of corners.entries()) {
            layout.puffs.set([kind, turn, phase, random], (first + corner) * 4);
            layout.corners.set([x, y], (first + corner) * 2);
        }
        layout.indices.set(
            [first, first + 1, first + 2, first, first + 2, first + 3],
            puff * 6,
        );
    }
    puffLayout = layout;
    return layout;
}

export function createPuffGeometry({
    radius,
    heights,
}: GroundSample): BufferGeometry {
    const layout = readPuffLayout();
    const grounds = new Float32Array(layout.corners.length / 2);
    for (const [puff, rim] of layout.rims.entries())
        grounds.fill(heights[rim], puff * 4, puff * 4 + 4);
    const geometry = new BufferGeometry();
    //  Placed in the shader; the bound below covers them.
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(grounds.length * 3), 3),
    );
    geometry.setAttribute("puff", new BufferAttribute(layout.puffs.slice(), 4));
    geometry.setAttribute(
        "corner",
        new BufferAttribute(layout.corners.slice(), 2),
    );
    geometry.setAttribute("ground", new BufferAttribute(grounds, 1));
    geometry.setIndex(new BufferAttribute(layout.indices.slice(), 1));
    const { lidHeight, capHeight } = columnShape;
    geometry.boundingSphere = new Sphere(
        new Vector3(0, (lidHeight + capHeight) / 2 + 10, 0),
        radius + lidHeight + capHeight,
    );
    return geometry;
}

/** The lumps of a puff's cluster, at most this many. */
const clusterLumps = 6;
/** How sharply the lumps' normals keep to the highest lump. */
const clusterBlend = 6;

/** A puff's cluster of round lumps at `corner`, -1 to 1 across the quad,
 *  laid out by `seed`: its height over the quad, 0 outside every lump,
 *  and the lit lump's normal, facing the eye. */
function readPuffCluster(corner: Node<"vec2">, seed: Node<"float">) {
    const packed = Fn(() => {
        const height = float(0).toVar();
        const normal = vec3(0, 0, 0).toVar();
        const total = float(0).toVar();
        for (let lump = 0; lump < clusterLumps; lump++) {
            const random = hashCell(vec2(seed.mul(173.1), lump * 7.3 + 1));
            //  The first lump is the big middle one; the rest sit round it,
            //  smaller, toward the top more than the bottom.
            const middle =
                lump === 0
                    ? vec2(0, -0.05)
                    : random.sub(0.5).mul(vec2(1.1, 0.9)).add(vec2(0, 0.12));
            const radius =
                lump === 0 ? float(0.62) : random.y.mul(0.22).add(0.24);
            const from = corner.sub(middle);
            const rise = max(radius.mul(radius).sub(dot(from, from)), 0)
                .sqrt()
                .div(radius);
            //  A soft union: where two lumps meet their normals blend, as
            //  smoke's lumps run into each other.
            const weight = exp(rise.mul(clusterBlend));
            total.addAssign(weight);
            normal.addAssign(vec3(from.div(radius), rise.add(0.6)).mul(weight));
            height.assign(max(height, rise));
        }
        return vec4(normal.div(max(total, 1e-4)).normalize(), height);
    })();
    return { height: packed.w, normal: packed.xyz };
}

interface PuffContactFadeOptions {
    point: Node<"vec3">;
    radius: Node<"float">;
    ground: Node<"float">;
}

/** Fades a puff as it meets the column's opaque surface. */
export function readPuffContactFade({
    point,
    radius,
    ground,
}: PuffContactFadeOptions): Node<"float"> {
    const { lidHeight, capHeight, swellFrom, midSwell, headSwell, capBillow } =
        columnShape;
    const wallRadius = radius
        .add(
            smoothstep(
                ground.add(swellFrom),
                ground.add(swellFrom + 22),
                point.y,
            ).mul(midSwell),
        )
        .add(smoothstep(lidHeight - 12, lidHeight, point.y).mul(headSwell))
        .add(readReach(vec3(0, point.y, 0), ground).mul(puffOut - 0.15))
        .toVar();
    const headHeight = capHeight + capBillow * 0.6;
    // The cap's vertical term reaches zero at the lid, so both sides
    // share the wall's radial fade there.
    const aboveLid = max(point.y.sub(lidHeight), 0);
    const distanceToColumn = vec2(
        point.xz.length(),
        aboveLid.mul(wallRadius.div(headHeight)),
    )
        .length()
        .sub(wallRadius);
    return saturate(distanceToColumn.add(4).mul(0.25));
}

/** The puffs' material: Lambert's lit as the wall is, each puff a soft
 *  round billow whose normal is a sphere's facing the eye, so its top
 *  takes the sun and its underside the shade, fading where it meets the
 *  wall behind it so it shows no cut. Translucent and over head height.
 *  `shown`, 0 to 1, fades them while the column's head is low, so none
 *  rolls over a head that stands at the ground round a player. */
export function createPuffMaterial(
    columnSize: ColumnSize,
    clock: Node<"float">,
    shown: Node<"float"> = float(1),
): MeshLambertNodeMaterial {
    const material = new ColumnNodeMaterial({
        transparent: true,
        depthWrite: false,
    });
    material.name = "first dusk puffs";
    //  A puff is thin smoke, thinnest at its rim.
    material.thinness = smoothstep(
        0.7,
        1,
        attribute<"vec2">("corner", "vec2").length(),
    ).mul(0.6);
    setMaterialWeather(material, { wetness: false, snowCover: false });
    const { lidHeight, capHeight, swellFrom, midSwell, headSwell, capBillow } =
        columnShape;
    const puff = attribute<"vec4">("puff", "vec4");
    const corner = attribute<"vec2">("corner", "vec2");
    const ground = attribute<"float">("ground", "float");
    const fade = varyingProperty("float", "vPuffFade");
    const puffAt = varyingProperty("vec3", "vPuffAt");
    const isHead = puff.x.greaterThan(0.5);
    const isStreamer = puff.x.greaterThan(1.5);
    //  One puff in eight is a great one.
    const isGreat = fract(puff.w.mul(7.31)).greaterThan(0.875);
    material.positionNode = Fn(() => {
        const angle = puff.y.mul(Math.PI * 2);
        const toward = vec3(cos(angle), 0, sin(angle));
        //  A wall puff rides up from over head height to the lid in about
        //  two minutes, a head puff rises off the cap in forty seconds, and
        //  a streamer peels away downwind in thirty.
        const wallLife = fract(puff.z.add(clock.div(140)));
        const headLife = fract(
            puff.z.add(clock.div(select(isStreamer, 30, 90))),
        );
        const life = select(isHead, headLife, wallLife);
        const bottom = ground.add(puffFloor);
        const wallY = mix(bottom, float(lidHeight + 4), wallLife);
        const wallRadius = columnSize.radius
            .add(
                smoothstep(
                    ground.add(swellFrom),
                    ground.add(swellFrom + 22),
                    wallY,
                ).mul(midSwell),
            )
            .add(smoothstep(lidHeight - 12, lidHeight, wallY).mul(headSwell))
            .add(readReach(vec3(0, wallY, 0), ground).mul(puffOut))
            .add(1);
        const wallMiddle = toward.mul(wallRadius).add(vec3(0, wallY, 0));
        //  A head puff starts on the cap, at a height up its arc its seed
        //  picks, most near the cap's rim, and rises off it; a streamer
        //  starts on the downwind shoulder and leans away with the air.
        //  A head puff rolls up over the cap from its rim to near its top
        //  as it lives, as the wall's puffs ride up the wall.
        const arc = select(
            isStreamer,
            puff.w.mul(0.35).add(0.6),
            mix(puff.w.mul(0.3), float(1), headLife.sqrt()),
        ).mul(Math.PI / 2);
        const head = columnSize.radius.add(midSwell + headSwell);
        const outwardOnCap = toward.mul(cos(arc)).add(vec3(0, sin(arc), 0));
        const onCap = toward
            .mul(head.mul(cos(arc)))
            .add(vec3(0, sin(arc).mul(capHeight).add(lidHeight), 0));
        const drift = select(
            isStreamer,
            vec3(wind.x, 0.45, wind.z).mul(24),
            vec3(0, 3, 0),
        );
        //  Out from the cap by part of its billows, so a puff straddles
        //  the head's outline and softens it.
        const headMiddle = onCap
            .add(outwardOnCap.mul(capBillow * 0.9))
            .add(drift.mul(headLife));
        const middle = select(isHead, headMiddle, wallMiddle);
        const size = select(
            isStreamer,
            headLife.mul(5).add(4),
            select(
                isHead,
                //  A few great towers on the head among its smaller puffs.
                select(isGreat, puff.w.mul(6).add(12), puff.w.mul(4).add(7)),
                //  Three sizes on the wall, each no larger than
                //  `puffHalfSize` where it starts and growing as it rises,
                //  the great ones most.
                select(
                    isGreat,
                    float(puffHalfSize),
                    select(
                        puff.w.greaterThan(0.6),
                        puff.w.mul(3).add(1.5),
                        puff.w.mul(1.5).add(1.6),
                    ),
                ).mul(
                    smoothstep(bottom, float(lidHeight), wallY)
                        .mul(select(isGreat, 1.2, 0.6))
                        .add(1),
                ),
            ),
        );
        //  A puff shows on the outline, where the eye looks along the
        //  surface, and thins away where it faces the eye, so it breaks
        //  the silhouette and never sits on the body as a ball. A
        //  streamer stands clear of the head and shows from every side.
        const outward = select(isHead, outwardOnCap, toward);
        const fromEye = modelWorldMatrix
            .mul(vec4(middle, 1))
            .xyz.sub(cameraPosition)
            .normalize();
        const edgeOn = select(
            isStreamer,
            float(1),
            float(1).sub(
                smoothstep(0.35, 0.8, outward.dot(fromEye).abs()).mul(
                    select(isHead, 0.2, 0.3),
                ),
            ),
        );
        fade.assign(
            edgeOn.mul(
                select(
                    isStreamer,
                    smoothstep(0, 0.15, life).mul(pow(float(1).sub(life), 1.6)),
                    smoothstep(0, 0.12, life).mul(
                        float(1).sub(smoothstep(0.8, 1, life)),
                    ),
                ),
            ),
        );
        //  The quad is laid out in the world, facing the eye, and turned
        //  back into the column's own space, which its dawn scales across.
        const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
        const up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
        const worldDrift = modelWorldMatrix.mul(vec4(drift, 0)).xyz;
        //  A wisp draws out long as it rises, a strand rather than a ball,
        //  along the way it travels as the eye sees it.
        const travel = vec2(
            worldDrift.dot(right),
            worldDrift.dot(up),
        ).normalize();
        const along = select(
            isStreamer,
            right.mul(travel.x).add(up.mul(travel.y)),
            up,
        );
        const aside = select(
            isStreamer,
            right.mul(travel.y).sub(up.mul(travel.x)),
            right,
        );
        const length = select(isStreamer, headLife.mul(2).add(1.6), float(1));
        const width = select(isStreamer, headLife.mul(-0.35).add(1), float(1));
        //  Drawn a puff's size toward the eye, so where it hangs over the
        //  surface's outline it stands in front of it rather than cut by
        //  it.
        const towardEye = fromEye.negate().mul(size);
        const offset = towardEye.add(
            aside
                .mul(corner.x.mul(size).mul(width))
                .add(along.mul(corner.y.mul(size).mul(length))),
        );
        const placed = middle
            .add(modelWorldMatrixInverse.mul(vec4(offset, 0)).xyz)
            .toVar();
        //  No corner of a wall puff comes nearer the ground under its rim
        //  than `puffClearance`, whatever its growth, its pull toward the
        //  eye or the camera's pitch, so its translucency hides no one by
        //  halves.
        placed.y.assign(
            select(isHead, placed.y, max(placed.y, ground.add(puffClearance))),
        );
        puffAt.assign(placed);
        return placed;
    })();
    //  Each corner carries the same puff data. Interpolation can round
    //  the seed across a hash boundary and move a lump as the card rises.
    const puffData = puff.toVarying("vPuffData").setInterpolation("flat");
    //  A puff is a cauliflower billow, not one ball: a cluster of round
    //  lumps of several sizes, each with its own lit top, the creases
    //  between them shaded, laid out by the puff's seed.
    const cluster = readPuffCluster(corner, puffData.w);
    material.normalNode = cluster.normal;
    const breakup = readSmokeFractal(
        vec3(
            corner.mul(3.6).add(puffData.w.mul(17)),
            clock.mul(0.03).add(puffData.z.mul(5)),
        ),
    );
    const disc = cluster.height;
    const meet = readPuffContactFade({
        point: puffAt,
        radius: columnSize.radius,
        ground,
    });
    //  A wisp lightens as it thins, as thin smoke takes the sky's light.
    //  A shade darker afar, as the body is.
    material.colorNode = mix(
        //  One stuff top to bottom: its own sphere's light shades it, so
        //  no dark underside lines the outline it hangs over.
        mix(creaseColour.mul(2.5), topColour, 0.3).mul(
            mix(0.45, 1, smoothstep(0, 0.35, cluster.height)),
        ),
        thinSmokeColour,
        max(
            select(
                puffData.x.greaterThan(1.5),
                smoothstep(0.2, 1, fade.oneMinus()),
                float(0),
            ),
            //  Its thin rim takes the light as grey, not the sky's blue.
            float(1)
                .sub(smoothstep(0, 0.5, cluster.height))
                .mul(0.55),
        ),
    ).mul(mix(1, 0.4, smoothstep(90, 240, positionView.length())));
    //  A round puff whose edge the noise eats into curls, each puff its
    //  own thickness.
    material.opacityNode = smoothstep(
        0.05,
        0.6,
        disc.add(breakup.sub(0.5).mul(0.7)),
    )
        .mul(fade)
        .mul(meet)
        .mul(shown);
    return material;
}
