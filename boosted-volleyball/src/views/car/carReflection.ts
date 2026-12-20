import {
    Color,
    DataTexture,
    DataUtils,
    EquirectangularReflectionMapping,
    HalfFloatType,
    LinearFilter,
    LinearSRGBColorSpace,
    MathUtils,
    Mesh,
    MeshPhysicalMaterial,
    MeshStandardMaterial,
    RGBAFormat,
    Vector3,
    type Object3D,
    type Texture,
} from "three";
import {
    asin,
    attribute,
    cameraViewMatrix,
    cameraWorldMatrix,
    clearcoatNormalView,
    clearcoatRoughness,
    faceDirection,
    float,
    isolate,
    materialNormal,
    mix,
    modelWorldMatrix,
    normalLocal,
    normalView,
    normalWorld,
    pmremTexture,
    positionLocal,
    positionViewDirection,
    positionWorld,
    pow4,
    roughness,
    smoothstep,
    texture,
    uniform,
    uv,
    vec3,
    vec4,
} from "three/tsl";
import { EnvironmentNode, type Node, type NodeBuilder } from "three/webgpu";
import { type BaseBody, CarBody, readBaseBody } from "./carBodies";
import { decalMaterial } from "./carFinish";
import { bayPlane, seaLevel } from "../../arena/coast";
import { homeStage } from "../lobby/lobbyStage";
import { matchLight } from "../light/matchLight";
import { lobbyLight } from "../light/lobbyLight";

//  The car's own reflections: the court's environment is a blue sky,
//  so a clear coat lit by it reflects nothing and reads as plastic. This is
//  the court as the car's paint should see it, with a soft band of
//  stands round the horizon and the sunlit sand below. The body and
//  glass alone take this radiance in linear light.
//  ponytail: the engine has no reflection probe a creator can place over a
//  body, so the car carries its own map, painted once for the default
//  arena's stands. A probe with a baked or painted image, placed by the
//  arena, would replace it and follow a rebuilt court.

/** The map's size in texels: an equirectangular image, twice as wide as it
 *  is tall. Small, since three prefilters it once into its own cube. */
export const reflectionSize = { width: 256, height: 128 } as const;

/** Metres above the sand the car's roof stands, where the map is seen
 *  from. */
const carRoof = 0.6;
const toDegrees = 180 / Math.PI;
/** The walls and stands form a soft band up to about 20 degrees. */
const bandColor = new Color(matchLight.air);
const bandRadiance = 0.45;
const bandTop = 20;
/** The lit rim of the arena: a thin bright line a few degrees up, which a
 *  glossy side or shoulder draws as one sharp line along the car. */
const rimColor = new Color(
    matchLight.sunlit ? matchLight.flood.color : "#fff1dc",
);
const rimRadiance = 3;
const rimElevation = 6;
const rimHalfHeight = 1.5;
/** The sky above the band. */
const skyColor = new Color(matchLight.zenith).multiplyScalar(
    matchLight.sunlit ? 0.065 : 0.25,
);
/** The haze over the arena: a faint glow from the band's top
 *  that fades toward `hazeTop`, so a windscreen, which faces the sky from
 *  every camera but the low ones, carries the court's light rather than a
 *  black sky. */
const hazeColor = new Color(matchLight.air);
const hazeRadiance = 0.14;
const hazeTop = 90;
/** The haze's share left straight overhead, which a windscreen seen from
 *  above reflects. */
const hazeFloor = 0.3;
/** The sunlit sand below: the bounce that fills the tyres' and the bay's
 *  undersides. It holds to `sandFullDown` of the way down, brighter still
 *  at grazing angles, and darkens straight down, where the car's own
 *  shadow lies. */
const sandColor = new Color(matchLight.bounce);
const sandRadiance = 0.5;
const sandFullDown = 0.5;
const sandGrazing = { share: 0.25, below: 0.15 };

/** A panel's edge: `soft` is how many degrees past its edge it falls to 0. */
interface PanelOptions {
    soft?: number;
}

/** How much of a soft-edged panel covers an offset in degrees: 1 inside,
 *  falling to 0 `soft` degrees past its edge, a third of the half-size
 *  unless given. */
function panel(
    offset: number,
    half: number,
    { soft = half / 3 }: PanelOptions = {},
) {
    const past = Math.abs(offset) - half;
    return 1 - MathUtils.smoothstep(past, 0, soft);
}

/** The radiance the car's paint sees along a world direction, in linear
 *  light. */
export function reflectionRadiance(
    direction: Vector3,
    out = new Color(),
): Color {
    const unit = direction.clone().normalize();
    const elevation = Math.asin(MathUtils.clamp(unit.y, -1, 1)) * toDegrees;
    if (elevation < 0) {
        const down = -elevation / 90;
        const shade = 1 - MathUtils.smoothstep(down, sandFullDown, 1);
        const graze =
            1 + sandGrazing.share * Math.max(0, 1 - down / sandGrazing.below);
        return out.copy(sandColor).multiplyScalar(sandRadiance * shade * graze);
    }
    out.copy(skyColor);
    const haze =
        hazeFloor +
        (1 - hazeFloor) *
            (1 - MathUtils.smoothstep(elevation, bandTop * 0.4, hazeTop));
    out.add(hazeColor.clone().multiplyScalar(hazeRadiance * haze));
    const band = 1 - MathUtils.smoothstep(elevation, bandTop * 0.4, bandTop);
    out.add(bandColor.clone().multiplyScalar(bandRadiance * band));
    out.add(
        rimColor
            .clone()
            .multiplyScalar(
                rimRadiance * panel(elevation - rimElevation, rimHalfHeight),
            ),
    );
    return out;
}

/** A place on the equirectangular map, 0 to 1 each way: `u` along the
 *  bearing from +x toward +z, `v` from straight down to straight up. */
export interface MapPlace {
    u: number;
    v: number;
}

/** Writes the direction a place on the map looks along, as three's
 *  equirectangular lookup reads it. */
export function writeTexelDirection({ u, v }: MapPlace, out = new Vector3()) {
    const bearing = (u - 0.5) * 2 * Math.PI;
    const elevation = (v - 0.5) * Math.PI;
    return out.set(
        Math.cos(elevation) * Math.cos(bearing),
        Math.sin(elevation),
        Math.cos(elevation) * Math.sin(bearing),
    );
}

/** Paints the reflection map, one row at a time from the bottom, in half
 *  floats, which every WebGPU and WebGL2 device filters. */
export function createCarReflectionTexture(): DataTexture {
    return paintMap(reflectionSize, reflectionRadiance, carFillName);
}

/** The names of the rally buggy's two maps: the fill its diffuse reads,
 *  the map above, and the gloss its reflections read. */
export const carFillName = "carFill";
export const carGlossName = "carGloss";

/** The gloss map's size: finer than the fill's, so a coat's narrow
 *  reflection keeps the tiers' edges. */
export const glossSize = { width: 512, height: 256 } as const;

/** The lit arena round the horizon, the stands and walls up to about 10
 *  degrees. */
const glossBand = { radiance: 2.5, top: 10 };
/** The arena's lit tiers and rails above it: rings round the whole court
 *  with sharp edges and dark sky between, so a crowned plate draws a streak
 *  that holds as the car turns, rather than a pale sheet. Their heights are
 *  where the chase camera's view of the roof (about 0 to 43 degrees up) and
 *  of the rear plate (52 to 81) reflects. */
const glossTiers = [
    { elevation: 16, halfHeight: 2.5, radiance: 3 },
    { elevation: 34, halfHeight: 2, radiance: 2 },
    { elevation: 62, halfHeight: 3, radiance: 3.2 },
    { elevation: 76, halfHeight: 2, radiance: 3 },
];
/** How far a tier's edge fades past its half height, as a share of it: a
 *  sharp edge drew each ring's reflection as a hard band in the lobby. */
const glossTierSoftness = 0.6;
/** The arena's lit rim: one sharp line a long side or shoulder draws. */
const glossRim = { radiance: 3, elevation: 6, halfHeight: 1 };
/** The sand as a door mirrors it: bright near the car, up to a
 *  clean edge `edge` degrees down, and the far sand
 *  dark above it to the horizon, with the arena wall's lit foot as one
 *  lit line in it. A door seen from the lobby mirrors about 8 to 32 degrees
 *  down, so it draws one break, lit below and dark above, as a shipped car's
 *  door does. Straight down it darkens, where the car's own shadow lies. */
const glossSand = {
    near: 0.9,
    far: 0.12,
    edge: -19,
    soft: 1.5,
    line: { elevation: -11, halfHeight: 1, radiance: 1.2 },
    shadow: { from: -55, to: -85 },
};
const glossSky = new Color(matchLight.zenith).multiplyScalar(0.15);
/** How much brighter each of the rally buggy's materials sees the gloss
 *  map than its fill strength alone. The map feeds their reflections and
 *  nothing else, so it can stand bright enough to read in a coat without
 *  lifting the paint. At 3 the paint's sheen takes the hood under round
 *  6's saturation, at 6 the roof's hides its orange, and above 1.5 the
 *  trim's dark tubes and the kit's black rims read silver. */
export const glossStrength: ReadonlyMap<string, number> = new Map([
    ["paint", 2],
    ["livery", 2],
    ["gear", 1.5],
    ["trim", 1.5],
]);

/** The radiance a car's coat mirrors along a world direction, in linear
 *  light: the gloss map's picture of the court. */
export function glossRadiance(direction: Vector3, out = new Color()): Color {
    const unit = direction.clone().normalize();
    const elevation = Math.asin(MathUtils.clamp(unit.y, -1, 1)) * toDegrees;
    if (elevation < 0) {
        const lit = nearSandShare(elevation);
        const { line } = glossSand;
        return out
            .copy(sandColor)
            .multiplyScalar(
                glossSand.far + (glossSand.near - glossSand.far) * lit,
            )
            .add(
                rimColor
                    .clone()
                    .multiplyScalar(
                        line.radiance *
                            panel(elevation - line.elevation, line.halfHeight),
                    ),
            );
    }
    out.copy(glossSky);
    for (const tier of glossTiers)
        out.add(
            rimColor.clone().multiplyScalar(
                tier.radiance *
                    panel(elevation - tier.elevation, tier.halfHeight, {
                        soft: tier.halfHeight * glossTierSoftness,
                    }),
            ),
        );
    const band =
        1 - MathUtils.smoothstep(elevation, glossBand.top * 0.6, glossBand.top);
    out.add(bandColor.clone().multiplyScalar(glossBand.radiance * band));
    out.add(
        rimColor
            .clone()
            .multiplyScalar(
                glossRim.radiance *
                    panel(elevation - glossRim.elevation, glossRim.halfHeight),
            ),
    );
    return out;
}

/** How much of the lit near sand lies along a direction `elevation`
 *  degrees up: all of it below the gloss map's edge, none above it, and
 *  none straight down, where the car's shadow lies. */
function nearSandShare(elevation: number) {
    const { edge, soft, shadow } = glossSand;
    return (
        (1 - MathUtils.smoothstep(elevation, edge - soft, edge + soft)) *
        MathUtils.smoothstep(elevation, shadow.to, shadow.from)
    );
}

/** The lit near sand a coat sees on top of the gloss map, in the sand's
 *  colour: as bright as the stands' tiers the roof's coat draws. The
 *  map keeps its near sand dim, since the dark metals reflect it at two to
 *  three times the paint's share, and at this radiance the rims and the
 *  skid read silver. */
const coatSand = 4;

/** The near sand's radiance a coat adds along a direction `elevation`
 *  degrees up, as `coatSandNode` computes it in the coat's shader. */
export function coatSandRadiance(elevation: number) {
    return coatSand * nearSandShare(elevation);
}

/** The near sand a coat adds, along its own reflection: no texture, so a
 *  map's sampler stays free, and only a material with a coat draws it. The
 *  decal sheet takes none: its black wedge read olive with it. */
function coatSandNode(): Node<"vec3"> {
    const { edge, soft, shadow } = glossSand;
    const along = positionViewDirection
        .negate()
        .reflect(clearcoatNormalView)
        .transformDirection(cameraWorldMatrix);
    const elevation = asin(along.y.clamp(-1, 1)).mul(toDegrees);
    const share = float(1)
        .sub(smoothstep(edge - soft, edge + soft, elevation))
        .mul(smoothstep(shadow.to, shadow.from, elevation));
    return vec3(sandColor.r, sandColor.g, sandColor.b).mul(share.mul(coatSand));
}

const sun = new Vector3(...lobbyLight.sun.direction);
const sunlight = new Color(...lobbyLight.sun.linear);
const cloudColor = new Color(lobbyLight.sky.cloud);
const reflectionBlue = new Color(lobbyLight.zenith);
// The windshield reflects the upper sky. Keep enough blue in the
// filtered map to separate the glass from the black roof frame.
const horizon = new Color(lobbyLight.horizon).multiplyScalar(0.26);
const overhead = new Color(...lobbyLight.sky.linear)
    .lerp(reflectionBlue, 0.58)
    .multiplyScalar(0.225);
// From the parked buggy to the lookout's lantern, just under its
// eaves. The cabin windows make the broad gold patch round it.
const lantern = new Vector3(32, 7.8, 4.7).normalize();
const cabinLight = new Color(lobbyLight.lamp.color).lerp(
    new Color(1, 1, 1),
    0.78,
);
// The windshield looks up at a bright cloud above the sun. Keep the
// rest of the upper sky dark enough for the roof pillars to read.
const cloud = new Vector3(sun.x, sun.y + 0.8, sun.z).normalize();
// The sunlit edge of the lower cloud bank above the lookout. The
// hood's bevel looks up into it, the flatter panel sees the horizon.
const cloudEdge = new Vector3(sun.x, sun.y + 0.1, sun.z + 0.44).normalize();
// Cool light across the court's glass behind the side windows.
const court = new Vector3(0.06, 0.16, 1).normalize();

type SkyStrip = Pick<ImageData, "data" | "width" | "height">;

/** Project the clouds and sky into the car's reflection map. Blend to
 * the open sky at the sides of the painting, before the cube is filtered. */
function addSunset(out: Color, direction: Vector3, strip: SkyStrip) {
    if (direction.x <= 0.55 || direction.y < 0) return;
    const slot = homeStage.lineups[0][0];
    const reach = (bayPlane.x - slot.x) / direction.x;
    const rise = (carRoof - seaLevel + reach * direction.y) / bayPlane.height;
    // The painting ends below a windshield's reflected ray. Carry its
    // high streaks up over the car, fading out before the zenith.
    const high =
        MathUtils.smoothstep(rise, 0.8, 1.5) *
        (1 - MathUtils.smoothstep(rise, 2.5, 3));
    if (rise >= 3) return;
    const z = slot.z + reach * direction.z;
    const u =
        (z - bayPlane.origin) * bayPlane.scale +
        bayPlane.offset -
        MathUtils.smoothstep(rise, 0.16, 0.33) * 0.034;
    if (u <= 0 || u >= 1) return;
    const { data, width, height } = strip;
    const row = rise < 0.8 ? rise : 0.335 + rise * 0.14;
    const i = 4 * (Math.floor(row * height) * width + Math.floor(u * width));
    const edge = MathUtils.smoothstep(Math.min(u, 1 - u), 0, 0.15);
    const sky =
        MathUtils.smoothstep(rise, 0.024, 0.09) *
        (1 - MathUtils.smoothstep(rise, 0.54, 0.8));
    const weight = edge * sky;
    const color = sample
        .fromArray(data, i)
        .multiplyScalar(1 / 255)
        .convertSRGBToLinear();
    const streak = high * edge * MathUtils.smoothstep(color.r, 0.12, 0.6);
    out.r += streak * cloudColor.r * 1.12;
    out.g += streak * cloudColor.g * 0.83;
    out.b += streak * cloudColor.b * 0.76;
    out.r += weight * color.r * 0.74;
    out.g += weight * color.g * 0.41;
    out.b += weight * color.b * 0.33;
}
const sample = new Color();

/** The clear coat of a parked car mirrors the beach. Keep the broad
 *  strip of sand and the sky dim enough for dark trim, with a narrow
 *  bright reflection where the sun crosses a panel. */
export function beachRadiance(
    direction: Vector3,
    out = new Color(),
    strip?: SkyStrip,
): Color {
    // The coat sweeps through the horizon on the hood. Blend over
    // ten degrees there so a folded panel cannot cut the glare in two.
    const sky = MathUtils.smoothstep(direction.y, -0.07, 0.105);
    if (sky === 0) {
        const elevation = Math.asin(direction.y) * toDegrees;
        return out
            .copy(sandColor)
            .multiplyScalar(0.32 + 0.56 * nearSandShare(elevation));
    }
    const light = Math.max(0, direction.dot(sun));
    // A broad gradient stays smooth at the paint's mip level. A hot
    // point on the horizon paints a white slash across the hood.
    const glare = 0.48 * light ** 38 + 1.92 * light ** 360;
    const cabin = Math.max(0, direction.dot(lantern));
    // The cabin is a bank of windows, with no sharp panel boundary
    // reflected across the hood's folded edges.
    const windows = lobbyLight.lamp.gain * 0.168 * cabin ** 64;
    out.copy(horizon).lerp(overhead, MathUtils.smoothstep(direction.y, 0, 0.5));
    if (strip) addSunset(out, direction, strip);
    const wisp = Math.max(0, direction.dot(cloud)) ** 560;
    const pane = Math.max(0, direction.dot(court)) ** 35;
    // The parked windshield sees the high sky above the painted strip.
    // Fade from a rosy cloud into open blue, leaving the hood warm.
    const high =
        MathUtils.smoothstep(direction.y, 0.52, 0.72) *
        (1 - MathUtils.smoothstep(direction.y, 0.83, 1));
    const edge = 2.3 * Math.max(0, direction.dot(cloudEdge)) ** 480;
    const reflected = glare + edge;
    out.r +=
        sunlight.r * reflected +
        cabinLight.r * windows +
        wisp * cloudColor.r * 0.54 +
        pane * 0.13 +
        high * reflectionBlue.r * 0.18;
    out.g +=
        sunlight.g * reflected +
        cabinLight.g * windows +
        wisp * cloudColor.g * 0.61 +
        pane * 0.43 +
        high * reflectionBlue.g * 0.18;
    out.b +=
        sunlight.b * reflected +
        cabinLight.b * windows +
        wisp * cloudColor.b * 0.91 +
        pane * 0.72 +
        high * reflectionBlue.b * 0.26;
    if (sky === 1) return out;
    const ground = 0.32 * (1 - sky);
    return out.setRGB(
        out.r * sky + sandColor.r * ground,
        out.g * sky + sandColor.g * ground,
        out.b * sky + sandColor.b * ground,
    );
}

/** Paints the gloss map as the fill map is painted. */
export function createCarGlossTexture(): DataTexture {
    return paintMap(glossSize, glossRadiance, carGlossName);
}

/** An equirectangular map of a radiance, one row at a time from the
 *  bottom, in half floats, which every WebGPU and WebGL2 device filters. */
function paintMap(
    { width, height }: { width: number; height: number },
    radianceAlong: (direction: Vector3, out: Color) => Color,
    name: string,
) {
    const data = new Uint16Array(width * height * 4);
    const direction = new Vector3();
    const radiance = new Color();
    for (let row = 0; row < height; row++)
        for (let column = 0; column < width; column++) {
            writeTexelDirection(
                { u: (column + 0.5) / width, v: (row + 0.5) / height },
                direction,
            );
            radianceAlong(direction, radiance);
            const at = (row * width + column) * 4;
            data[at] = DataUtils.toHalfFloat(radiance.r);
            data[at + 1] = DataUtils.toHalfFloat(radiance.g);
            data[at + 2] = DataUtils.toHalfFloat(radiance.b);
            data[at + 3] = DataUtils.toHalfFloat(1);
        }
    const map = new DataTexture(data, width, height, RGBAFormat, HalfFloatType);
    map.name = name;
    map.mapping = EquirectangularReflectionMapping;
    map.colorSpace = LinearSRGBColorSpace;
    map.magFilter = LinearFilter;
    map.minFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
}

/** Where a reflection reads the map: along the view's reflection off the
 *  surface, bent toward the normal as the surface roughens, at a level as
 *  blurred as it is rough. Three's own environment reads it the same way. */
function reflectionLookup(rough: Node<"float">, normal: Node<"vec3">) {
    let along: Node<"vec3"> | undefined;
    return {
        getUV: () =>
            (along ??= pow4(rough)
                .mix(positionViewDirection.negate().reflect(normal), normal)
                .normalize()
                .transformDirection(cameraWorldMatrix)),
        getTextureLevel: () => rough,
    };
}

/** A car material's light from its two maps: its reflection and its
 *  coat's read the gloss map, its diffuse the fill map. One map would
 *  serve both, so a map bright enough to show in a coat would wash the
 *  paint pale.
 *  ponytail: the engine has no reflection probe whose image feeds a
 *  material's specular alone, as Unreal's reflection captures and Unity's
 *  reflection probes do, so this replaces three's environment on the
 *  rally buggy's materials. A specular-only engine probe would replace it. */
class CarEnvironment extends EnvironmentNode {
    constructor(
        private readonly gloss: Node<"vec3">,
        private readonly fill: Node<"vec3">,
        private readonly coat: Node<"vec3">,
    ) {
        super(gloss);
    }

    override setup(builder: NodeBuilder) {
        const lit = builder.context as {
            radiance: Node<"vec3">;
            iblIrradiance: Node<"vec3">;
            lightingModel: { clearcoatRadiance?: Node<"vec3"> | null };
        };
        //  Each read built once, as three's own does. The typings give an
        //  isolated node no value type, though it keeps its node's.
        const once = (node: Node<"vec3">) =>
            isolate(node) as unknown as Node<"vec3">;
        lit.radiance.addAssign(
            once(this.gloss.context(reflectionLookup(roughness, normalView))),
        );
        lit.iblIrradiance.addAssign(
            once(
                this.fill
                    .context({
                        getUV: () => normalWorld,
                        getTextureLevel: () => float(1),
                    })
                    .mul(Math.PI),
            ),
        );
        lit.lightingModel.clearcoatRadiance?.addAssign(
            once(
                this.gloss.context(
                    reflectionLookup(clearcoatRoughness, clearcoatNormalView),
                ),
            ).add(this.coat),
        );
        return null;
    }
}

let image: DataTexture | undefined;
let prefiltered: ReturnType<typeof pmremTexture> | undefined;
let gloss: ReturnType<typeof pmremTexture> | undefined;
let courtGloss: DataTexture | undefined;
let beachGloss: DataTexture | undefined;
let parked: DataTexture | undefined;
const beachFill = uniform(0);
const beachGlossSize = { width: 256, height: 128 };

/** The warm copy and the car must share this image. Three caches
 * the filtered cube by the source texture and renderer. */
export function readCourtGloss() {
    return (courtGloss ??= createCarGlossTexture());
}

// Keep one sampler. Three caches the filtered cubes by texture, so a
// return to the same view neither repaints nor filters the image again.
function readGloss() {
    return parked ?? readCourtGloss();
}

/** Switch the environment even if the car loaded before the stage. */
export function showParkedReflections(capture: (() => SkyStrip) | null) {
    if (capture && !beachGloss) {
        const sky = capture();
        beachGloss = paintMap(
            beachGlossSize,
            (dir, out) => beachRadiance(dir, out, sky),
            "beachGloss",
        );
    }
    parked = capture ? beachGloss : undefined;
    beachFill.value = parked ? 1 : 0;
    if (gloss) gloss.value = readGloss();
}

/** How many times the map a texel of a surface map's red channel of 1
 *  reflects. The buggy's file bakes each material's own strength there,
 *  so its dark metals reflect more than its paint and its tyres almost
 *  nothing, from one material.
 *  ponytail: three takes one reflection strength a material, so the game
 *  reads it from a channel the file fills. An engine piece that scales a
 *  material's reflection by a map would replace this. */
export const reflectionShareScale = 4;

/** How strongly the rally buggy's glass reflects the map: a coat's own
 *  reflection of the night's faint haze is too dark to see, and a glass a
 *  player reads as glass shows the court in it. */
export const glassReflection = 5;

type ReflectingMaterial = MeshStandardMaterial & {
    envNode?: Node | null;
    setupEnvironment?: () => Node | null;
};

/** Each body's materials that reflect the map, and how strongly: the
 *  rally hatch's painted body and glass in full, and the sprung hatch's
 *  paint at a share that keeps its colour, and its glass, trim and tail
 *  lamps' lenses in full, which show nothing in the night's dark sky
 *  without it. The desert buggy's paint, trim and running gear take their
 *  strength texel by texel from their surface map, and its lens the map
 *  in full. The rally buggy's paint and trim do the same, its running
 *  gear, side mesh and tyres take the map at one plain strength, its decal
 *  sheet at its paint's, and its glass at `glassReflection`. Without it a
 *  tyre's shaded side draws pure black (0.000 of the springs' cream in the
 *  lobby still, against the picture's 0.05). */
const reflectingMaterials: Record<BaseBody, ReadonlyMap<string, number>> = {
    [CarBody.RallyHatch]: new Map([
        ["body", 1],
        ["glass", 1],
    ]),
    [CarBody.SprungHatch]: new Map([
        ["paint", 0.9],
        ["glass", 1],
        ["trim", 1],
        ["lampBrake", 1],
    ]),
    [CarBody.DesertBuggy]: new Map([
        ["paint", 1],
        ["trim", 1],
        ["gear", 1],
        ["lampRed", 1],
    ]),
    [CarBody.RallyBuggy]: new Map([
        ["paint", 1],
        ["trim", 1],
        ["gear", 1],
        ["lampRed", 1],
        ["livery", 1.1],
        ["weave", 1],
        ["tyre", 1],
        ["glass", glassReflection],
    ]),
};

/** The materials whose surface map's red channel holds their reflection
 *  share. The rally buggy's gear reads a palette whose red is full on
 *  every swatch and carries no share, so it reflects at its plain
 *  strength. */
const shareMapped: Partial<Record<BaseBody, ReadonlySet<string>>> = {
    [CarBody.DesertBuggy]: new Set(["paint", "trim", "gear"]),
    [CarBody.RallyBuggy]: new Set(["paint", "trim"]),
};

/** A physical material with the coat's normal node three's types leave
 *  out. */
type CrownedCoat = MeshPhysicalMaterial & {
    clearcoatNormalNode?: Node | null;
    clearcoatRoughnessNode?: Node | null;
};

/** Reads the paint's coat roughness from the texture another material
 *  already reads from the same image on the first UV set, at the coat's
 *  own UV set. The loader clones a texture a material reads on a second UV
 *  set, and the renderer uploads each texture object, so the clone would
 *  upload the image a second time. */
function shareCoatMap(material: CrownedCoat, firstSet: Map<unknown, Texture>) {
    const map = material.clearcoatRoughnessMap;
    const own = map && map.channel !== 0 ? firstSet.get(map.image) : undefined;
    if (!map || !own) return;
    let byChannel = coatRoughness.get(own);
    if (!byChannel) {
        byChannel = new Map();
        coatRoughness.set(own, byChannel);
    }
    let node = byChannel.get(map.channel);
    if (!node) {
        node = texture(own, uv(map.channel)).g;
        byChannel.set(map.channel, node);
    }
    material.clearcoatRoughnessNode = node;
    material.clearcoatRoughnessMap = null;
}

//  Each node here is made once for what it reads and serves every car's
//  copy, as carPaint.ts explains.
const coatRoughness = new WeakMap<Texture, Map<number, Node<"float">>>();
let crownNormal: Node<"vec3"> | undefined;

/** Tilts the paint's coat toward each broad plate's edges by the file's
 *  `_crown` attribute, so a reflection runs across a plate as an even
 *  curve. The tilt is linear across a plate, so the attribute carries it
 *  exactly: a normal map's 8 bits a channel drew it in terraces, or in
 *  grain where dithered. The coat keeps the paint's own map for its
 *  rolled edges. The paint is double-sided, and a back face's normal is
 *  the front's turned over, so its tilt turns over with it. */
function crownCoat(material: CrownedCoat) {
    if (!crownNormal) {
        const crown = attribute<"vec3">("_crown", "vec3");
        const tilt = cameraViewMatrix
            .mul(modelWorldMatrix.mul(vec4(crown, 0)))
            .xyz.mul(faceDirection);
        crownNormal = materialNormal.add(tilt).normalize();
    }
    material.clearcoatNormalNode = crownNormal;
}

/** Sets the car's reflection map on its coats and glass, as `body`, a
 *  skin as the rally buggy it is built as. The file's materials are cached
 *  and shared by every car, so the map is made once and a material that
 *  has it is left alone. */
export function setCarReflections(
    car: Object3D,
    drawn: CarBody = CarBody.RallyHatch,
) {
    const body = readBaseBody(drawn);
    const strengths = reflectingMaterials[body];
    const firstSet = new Map<unknown, Texture>();
    car.traverse((item) => {
        const map =
            item instanceof Mesh &&
            item.material instanceof MeshStandardMaterial
                ? item.material.roughnessMap
                : null;
        if (map?.image && map.channel === 0) firstSet.set(map.image, map);
    });
    car.traverse((item) => {
        if (
            !(item instanceof Mesh) ||
            !(item.material instanceof MeshStandardMaterial) ||
            !strengths.has(item.material.name) ||
            item.material.envMap
        )
            return;
        image ??= createCarReflectionTexture();
        const material: ReflectingMaterial = item.material;
        material.envMap = image;
        const shareMap =
            shareMapped[body]?.has(material.name) && material.roughnessMap
                ? material.roughnessMap
                : null;
        const made = readReflection(
            body,
            material.name,
            strengths.get(material.name) ?? 1,
            shareMap,
        );
        material.envMapIntensity = made.envMapIntensity;
        if (made.envNode) material.envNode = made.envNode;
        //  Three copies a material's own fields onto the node material it
        //  draws with, so the override travels with it.
        if (made.setupEnvironment)
            material.setupEnvironment = made.setupEnvironment;
        const coat = item.material;
        if (
            body === CarBody.RallyBuggy &&
            material.name === "paint" &&
            coat instanceof MeshPhysicalMaterial
        ) {
            crownCoat(coat);
            shareCoatMap(coat, firstSet);
        }
    });
}

/** The reflection a material of `body` named `name` takes: its strength,
 *  and the environment nodes that replace three's own, where it has any. */
interface CarReflection {
    envMapIntensity: number;
    envNode?: Node;
    setupEnvironment?: () => Node | null;
}

/** Each reflection made, by the body, name and strength that shape it and
 *  the surface map a share-mapped one reads. */
const reflections = new Map<string, WeakMap<object, CarReflection>>();
const unmapped = {};

/** The reflection for a material of `body` named `name` at `strength`,
 *  reading its share from `shareMap` where one is given: made once for
 *  each, so every car's copy of a material keys one program. */
function readReflection(
    body: BaseBody,
    name: string,
    strength: number,
    shareMap: Texture | null,
): CarReflection {
    const key = `${body}|${name}|${strength}`;
    let byMap = reflections.get(key);
    if (!byMap) {
        byMap = new WeakMap();
        reflections.set(key, byMap);
    }
    let made = byMap.get(shareMap ?? unmapped);
    if (!made) {
        made = makeReflection(body, name, strength, shareMap);
        byMap.set(shareMap ?? unmapped, made);
    }
    return made;
}

function makeReflection(
    body: BaseBody,
    name: string,
    intensity: number,
    shareMap: Texture | null,
): CarReflection {
    prefiltered ??= pmremTexture((image ??= createCarReflectionTexture()));
    let strength: Node<"float"> = float(intensity);
    let envNode: Node | undefined;
    let envMapIntensity = intensity;
    if (shareMap) {
        //  The share is read at the mesh's own UVs and finest level:
        //  three reads the reflection under a context that moves every
        //  texture lookup without them to the reflected direction.
        const share = texture(shareMap, uv()).level(float(0)).r;
        strength = share.mul(reflectionShareScale);
        envNode = prefiltered.mul(strength);
        envMapIntensity = 1;
    }
    if (body !== CarBody.RallyBuggy) return { envMapIntensity, envNode };
    gloss ??= pmremTexture(readGloss());
    // Rough rubber spreads the sky over the whole sidewall. Keep
    // its tread readable at the beach without changing the coat.
    const glossGain =
        name === "tyre"
            ? beachFill.mul(1.6).add(1)
            : (glossStrength.get(name) ?? 1);
    let reflection = gloss.mul(strength).mul(glossGain);
    const panel = name === "paint" || name === decalMaterial;
    // The safety mesh is opaque in the file. Return the sky visible
    // through its openings, dimmer near the roof rail. The grille
    // shares the weave material but faces along the car.
    if (name === "weave") {
        const side = smoothstep(0.6, 0.9, normalLocal.x.abs());
        const open = smoothstep(0.18, 0.28, positionLocal.y).oneMinus();
        const through = vec3(...lobbyLight.sky.linear).mul(
            open.mul(2.6).add(1.3),
        );
        reflection = reflection.add(through.mul(side).mul(beachFill));
    }
    // Each plate's six-degree crown ends at a fold. Fade the
    // reflection into that crease before the adjacent face turns.
    if (name === "paint") {
        const crown = attribute<"vec3">("_crown", "vec3");
        const fold = smoothstep(0.032, 0.107, crown.length());
        reflection = reflection.mul(fold.mul(0.74).mul(beachFill).oneMinus());
    }
    // Keep the open suspension in warm reflected sand light.
    // The sky reaches upward faces, leaving only the creases dark.
    const up = normalWorld.y.mul(0.5).add(0.5);
    const bounce = mix(
        vec3(...lobbyLight.sand.linear),
        vec3(...lobbyLight.sky.linear),
        up,
    );
    // The sill sees less sky between the wheels. Carry that falloff
    // through the decals so the livery stays on the same metal.
    const fill = panel
        ? bounce
              .mul(smoothstep(0.13, 0.39, positionWorld.y).mul(0.92).add(0.36))
              // The upright doors face the bright sand beyond the
              // car's shadow. Keep this bounce off the roof and hood.
              .mul(normalLocal.x.abs().mul(0.58).add(1))
        : bounce;
    const diffuse = mix(prefiltered.mul(strength), fill, beachFill);
    const environment = reflection;
    return {
        envMapIntensity: 1,
        envNode: environment,
        setupEnvironment: () =>
            new CarEnvironment(
                environment,
                diffuse,
                name === decalMaterial
                    ? vec3(0, 0, 0)
                    : coatSandNode()
                          .mul(strength)
                          .mul(glossStrength.get(name) ?? 1),
            ),
    };
}
